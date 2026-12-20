const mongoose = require("mongoose");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const Donation = require("../models/Donation");
const DonationRequest = require("../models/DonationRequest");
const User = require("../models/User");

const ACTIVE_REQUEST_STATUSES = ["PENDING", "ACCEPTED"];
const OPEN_DONATION_STATUSES = ["AVAILABLE", "PARTIALLY_RESERVED"];

const inSession = (query, session) => query.session(session);

const withTransaction = async (operation) => {
  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "An active request already exists for this donation");
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

const isSameId = (left, right) => String(left) === String(right);

const donationStatusExpression = (allocated, collected, now) => ({
  $switch: {
    branches: [
      { case: { $gte: [collected, "$quantity"] }, then: "COMPLETED" },
      { case: { $lte: ["$expiryDate", now] }, then: "EXPIRED" },
      { case: { $gte: [allocated, "$quantity"] }, then: "FULLY_RESERVED" },
      { case: { $gt: [allocated, 0] }, then: "PARTIALLY_RESERVED" },
    ],
    default: "AVAILABLE",
  },
});

const markExpired = (donation, session, now = new Date()) =>
  Donation.findOneAndUpdate(
    {
      _id: donation._id,
      expiryDate: { $lte: now },
      status: { $nin: ["COMPLETED", "CANCELLED"] },
    },
    { $set: { status: "EXPIRED" } },
    { session, new: true }
  );

const findDonationRequest = (id, session) =>
  inSession(DonationRequest.findOne({ _id: id }), session);

const findDonation = (id, session) =>
  inSession(Donation.findOne({ _id: id }), session);

const createRequest = asyncHandler(async (req, res) => {
  if (req.user.isVerified !== true) {
    throw new ApiError(403, "Verified recipient status is required to request food");
  }

  const outcome = await withTransaction(async (session) => {
    const donation = await findDonation(req.body.donationId, session);

    if (!donation) {
      throw new ApiError(404, "Donation not found");
    }

    if (isSameId(donation.donor, req.user._id)) {
      throw new ApiError(403, "You cannot request your own donation");
    }

    const now = new Date();
    if (donation.expiryDate <= now || donation.status === "EXPIRED") {
      if (donation.expiryDate <= now) {
        await markExpired(donation, session, now);
      }
      return { error: new ApiError(409, "Donation has expired") };
    }

    if (!OPEN_DONATION_STATUSES.includes(donation.status)) {
      throw new ApiError(409, "Donation is not available for requests");
    }

    const availableQuantity = donation.quantity - donation.allocatedQuantity;
    if (req.body.requestedQuantity > availableQuantity) {
      throw new ApiError(409, "Requested quantity exceeds available quantity");
    }

    const existing = await inSession(
      DonationRequest.findOne({
        recipient: req.user._id,
        donation: donation._id,
        status: { $in: ACTIVE_REQUEST_STATUSES },
      }),
      session
    );
    if (existing) {
      throw new ApiError(409, "An active request already exists for this donation");
    }

    const donationRequest = new DonationRequest({
      recipient: req.user._id,
      donation: donation._id,
      requestedQuantity: req.body.requestedQuantity,
      status: "PENDING",
      allocationHeld: false,
    });
    await donationRequest.save({ session });

    return { donationRequest };
  });

  if (outcome.error) {
    throw outcome.error;
  }

  res.status(201).json({ success: true, request: outcome.donationRequest });
});

const getMyRequests = asyncHandler(async (req, res) => {
  const requests = await DonationRequest.find({ recipient: req.user._id })
    .sort({ createdAt: -1 })
    .populate("donation");

  const safeRequests = requests.map((donationRequest) => {
    const result = donationRequest.toObject
      ? donationRequest.toObject()
      : {
          ...donationRequest,
          donation:
            donationRequest.donation &&
            typeof donationRequest.donation === "object"
              ? { ...donationRequest.donation }
              : donationRequest.donation,
        };

    if (
      result.donation &&
      !["ACCEPTED", "COLLECTED"].includes(result.status)
    ) {
      delete result.donation.pickupAddress;
    }

    return result;
  });

  res.status(200).json({ success: true, requests: safeRequests });
});

const getDonationRequests = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({
    _id: req.params.donationId,
    donor: req.user._id,
  });

  if (!donation) {
    throw new ApiError(404, "Donation not found");
  }

  const requests = await DonationRequest.find({ donation: donation._id })
    .sort({ createdAt: -1 });

  res.status(200).json({ success: true, requests });
});

const acceptRequest = asyncHandler(async (req, res) => {
  const outcome = await withTransaction(async (session) => {
    const donationRequest = await findDonationRequest(req.params.id, session);
    if (!donationRequest) {
      throw new ApiError(404, "Request not found");
    }
    if (donationRequest.status !== "PENDING") {
      throw new ApiError(409, "Only pending requests can be accepted");
    }

    const donation = await findDonation(donationRequest.donation, session);
    if (!donation) {
      throw new ApiError(404, "Donation not found");
    }
    if (!isSameId(donation.donor, req.user._id)) {
      throw new ApiError(404, "Request not found");
    }
    if (isSameId(donationRequest.recipient, donation.donor)) {
      throw new ApiError(409, "A donor cannot accept their own request");
    }

    const recipient = await inSession(
      User.findById(donationRequest.recipient),
      session
    );
    if (!recipient || recipient.role !== "RECIPIENT" || recipient.isVerified !== true) {
      throw new ApiError(409, "Only verified recipients can have requests accepted");
    }

    const now = new Date();
    if (donation.expiryDate <= now || donation.status === "EXPIRED") {
      if (donation.expiryDate <= now) {
        await markExpired(donation, session, now);
      }
      return { error: new ApiError(409, "Expired donations cannot accept requests") };
    }
    if (["CANCELLED", "COMPLETED"].includes(donation.status)) {
      throw new ApiError(409, "Cancelled or completed donations cannot accept requests");
    }
    if (!OPEN_DONATION_STATUSES.includes(donation.status)) {
      throw new ApiError(409, "Donation is not available for allocation");
    }

    const quantity = donationRequest.requestedQuantity;
    const allocatedAfter = {
      $add: [{ $ifNull: ["$allocatedQuantity", 0] }, quantity],
    };
    const updatedDonation = await Donation.findOneAndUpdate(
      {
        _id: donation._id,
        donor: req.user._id,
        status: { $in: OPEN_DONATION_STATUSES },
        expiryDate: { $gt: now },
        $expr: {
          $lte: [allocatedAfter, "$quantity"],
        },
      },
      [
        {
          $set: {
            allocatedQuantity: allocatedAfter,
            status: donationStatusExpression(
              allocatedAfter,
              { $ifNull: ["$collectedQuantity", 0] },
              now
            ),
          },
        },
      ],
      { session, new: true }
    );

    if (!updatedDonation) {
      throw new ApiError(409, "Donation availability changed; refresh and try again");
    }

    donationRequest.status = "ACCEPTED";
    donationRequest.allocationHeld = true;
    await donationRequest.save({ session });

    return { donationRequest, donation: updatedDonation };
  });

  if (outcome.error) {
    throw outcome.error;
  }

  res.status(200).json({
    success: true,
    request: outcome.donationRequest,
    donation: outcome.donation,
  });
});

const rejectRequest = asyncHandler(async (req, res) => {
  const outcome = await withTransaction(async (session) => {
    const donationRequest = await findDonationRequest(req.params.id, session);
    if (!donationRequest) {
      throw new ApiError(404, "Request not found");
    }
    if (donationRequest.status !== "PENDING") {
      throw new ApiError(409, "Only pending requests can be rejected");
    }

    const donation = await findDonation(donationRequest.donation, session);
    if (!donation) {
      throw new ApiError(404, "Donation not found");
    }
    if (!isSameId(donation.donor, req.user._id)) {
      throw new ApiError(404, "Request not found");
    }
    if (isSameId(donationRequest.recipient, donation.donor)) {
      throw new ApiError(409, "A donor cannot reject their own request");
    }

    donationRequest.status = "REJECTED";
    donationRequest.allocationHeld = false;
    await donationRequest.save({ session });

    return { donationRequest };
  });

  res.status(200).json({ success: true, request: outcome.donationRequest });
});

const cancelRequest = asyncHandler(async (req, res) => {
  const outcome = await withTransaction(async (session) => {
    const donationRequest = await inSession(
      DonationRequest.findOne({
        _id: req.params.id,
        recipient: req.user._id,
      }),
      session
    );
    if (!donationRequest) {
      throw new ApiError(404, "Request not found");
    }
    if (!["PENDING", "ACCEPTED"].includes(donationRequest.status)) {
      throw new ApiError(409, "Only pending or accepted requests can be cancelled");
    }

    let donation;
    if (donationRequest.status === "ACCEPTED") {
      if (!donationRequest.allocationHeld) {
        throw new ApiError(409, "Request allocation is no longer held");
      }

      donation = await findDonation(donationRequest.donation, session);
      if (!donation) {
        throw new ApiError(404, "Donation not found");
      }

      const quantity = donationRequest.requestedQuantity;
      const allocatedAfter = {
        $subtract: [{ $ifNull: ["$allocatedQuantity", 0] }, quantity],
      };
      const now = new Date();
      const updatedDonation = await Donation.findOneAndUpdate(
        {
          _id: donation._id,
          $expr: {
            $and: [
              { $gte: [{ $ifNull: ["$allocatedQuantity", 0] }, quantity] },
              {
                $gte: [
                  allocatedAfter,
                  { $ifNull: ["$collectedQuantity", 0] },
                ],
              },
            ],
          },
        },
        [
          {
            $set: {
              allocatedQuantity: allocatedAfter,
              status: donationStatusExpression(
                allocatedAfter,
                { $ifNull: ["$collectedQuantity", 0] },
                now
              ),
            },
          },
        ],
        { session, new: true }
      );

      if (!updatedDonation) {
        throw new ApiError(409, "Request allocation cannot be released safely");
      }
      donation = updatedDonation;
      donationRequest.allocationHeld = false;
    }

    donationRequest.status = "CANCELLED";
    await donationRequest.save({ session });

    return { donationRequest, donation };
  });

  res.status(200).json({
    success: true,
    request: outcome.donationRequest,
    ...(outcome.donation ? { donation: outcome.donation } : {}),
  });
});

const collectRequest = asyncHandler(async (req, res) => {
  const outcome = await withTransaction(async (session) => {
    const donationRequest = await findDonationRequest(req.params.id, session);
    if (!donationRequest) {
      throw new ApiError(404, "Request not found");
    }
    if (
      donationRequest.status !== "ACCEPTED" ||
      donationRequest.allocationHeld !== true
    ) {
      throw new ApiError(409, "Only accepted, allocated requests can be collected");
    }

    const donation = await findDonation(donationRequest.donation, session);
    if (!donation) {
      throw new ApiError(404, "Donation not found");
    }
    if (!isSameId(donation.donor, req.user._id)) {
      throw new ApiError(404, "Request not found");
    }
    if (donation.status === "CANCELLED") {
      throw new ApiError(409, "Cancelled donations cannot be collected");
    }
    const now = new Date();
    if (donation.status === "EXPIRED" || donation.expiryDate <= now) {
      if (donation.expiryDate <= now) {
        await markExpired(donation, session, now);
      }
      return { error: new ApiError(409, "Expired donations cannot be collected") };
    }

    const quantity = donationRequest.requestedQuantity;
    const collectedAfter = {
      $add: [{ $ifNull: ["$collectedQuantity", 0] }, quantity],
    };
    const updatedDonation = await Donation.findOneAndUpdate(
      {
        _id: donation._id,
        donor: req.user._id,
        $expr: {
          $and: [
            { $lte: [collectedAfter, "$quantity"] },
            { $lte: [collectedAfter, { $ifNull: ["$allocatedQuantity", 0] }] },
          ],
        },
      },
      [
        {
          $set: {
            collectedQuantity: collectedAfter,
            status: donationStatusExpression(
              { $ifNull: ["$allocatedQuantity", 0] },
              collectedAfter,
              now
            ),
          },
        },
      ],
      { session, new: true }
    );

    if (!updatedDonation) {
      throw new ApiError(409, "Collected quantity exceeds the reserved donation quantity");
    }

    donationRequest.status = "COLLECTED";
    await donationRequest.save({ session });

    return { donationRequest, donation: updatedDonation };
  });

  if (outcome.error) {
    throw outcome.error;
  }

  res.status(200).json({
    success: true,
    request: outcome.donationRequest,
    donation: outcome.donation,
  });
});

module.exports = {
  acceptRequest,
  cancelRequest,
  collectRequest,
  createRequest,
  getDonationRequests,
  getMyRequests,
  rejectRequest,
};
