const mongoose = require("mongoose");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const Donation = require("../models/Donation");
const DonationRequest = require("../models/DonationRequest");
const User = require("../models/User");

const ACTIVE_REQUEST_STATUSES = ["PENDING", "ACCEPTED"];
const SAFE_USER_FIELDS =
  "name email phone role isVerified verificationStatus isActive createdAt updatedAt";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pageParams = (query) => ({
  page: query.page || 1,
  limit: query.limit || 20,
});

const safeUser = (user) => {
  const value = typeof user.toObject === "function" ? user.toObject() : user;
  return {
    _id: value._id,
    name: value.name,
    email: value.email,
    phone: value.phone,
    role: value.role,
    isVerified: value.isVerified,
    verificationStatus: value.verificationStatus,
    isActive: value.isActive,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
};

const getPendingRecipients = asyncHandler(async (req, res) => {
  const users = await User.find({
    role: "RECIPIENT",
    isVerified: { $ne: true },
    $or: [
      { verificationStatus: "PENDING" },
      { verificationStatus: { $exists: false } },
      { verificationStatus: null },
    ],
  })
    .select(SAFE_USER_FIELDS)
    .sort({ createdAt: 1 })
    .lean();

  res.status(200).json({ success: true, users: users.map(safeUser) });
});

const setRecipientVerification = asyncHandler(async (req, res) => {
  const approved = req.body.status === "APPROVED";
  const user = await User.findOneAndUpdate(
    {
      _id: req.params.id,
      role: "RECIPIENT",
    },
    {
      $set: {
        isVerified: approved,
        verificationStatus: approved ? "APPROVED" : "REJECTED",
      },
    },
    { new: true, runValidators: true }
  ).select(SAFE_USER_FIELDS);

  if (!user) {
    throw new ApiError(404, "Recipient account not found");
  }

  res.status(200).json({ success: true, user: safeUser(user) });
});

const listUsers = asyncHandler(async (req, res) => {
  const { page, limit } = pageParams(req.query);
  const filter = {};

  if (req.query.role) filter.role = req.query.role;
  if (req.query.isVerified !== undefined) {
    filter.isVerified = req.query.isVerified;
  }
  if (req.query.isActive !== undefined) filter.isActive = req.query.isActive;
  if (req.query.q) {
    const search = new RegExp(escapeRegex(req.query.q), "i");
    filter.$or = [{ name: search }, { email: search }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .select(SAFE_USER_FIELDS)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    users: users.map(safeUser),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

const updateUserStatus = asyncHandler(async (req, res) => {
  if (String(req.user._id) === req.params.id && req.body.isActive === false) {
    throw new ApiError(400, "You cannot deactivate your own account");
  }

  const user = await User.findOneAndUpdate(
    { _id: req.params.id },
    { $set: { isActive: req.body.isActive } },
    { new: true, runValidators: true }
  ).select(SAFE_USER_FIELDS);

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  res.status(200).json({ success: true, user: safeUser(user) });
});

const listDonations = asyncHandler(async (req, res) => {
  const { page, limit } = pageParams(req.query);
  const filter = {};

  if (req.query.status) filter.status = req.query.status;
  if (req.query.foodCategory) {
    filter.foodCategory = new RegExp(`^${escapeRegex(req.query.foodCategory)}$`, "i");
  }
  if (req.query.q) {
    const search = new RegExp(escapeRegex(req.query.q), "i");
    filter.$or = [{ title: search }, { description: search }];
  }

  const [donations, total] = await Promise.all([
    Donation.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("donor", "name email"),
    Donation.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    donations,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

const cancelDonation = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  let outcome;

  try {
    await session.withTransaction(async () => {
      const donation = await Donation.findById(req.params.id).session(session);
      if (!donation) {
        throw new ApiError(404, "Donation not found");
      }
      if (donation.status === "CANCELLED") {
        throw new ApiError(409, "Donation is already cancelled");
      }
      if (
        donation.status === "COMPLETED" ||
        (donation.collectedQuantity || 0) > 0
      ) {
        throw new ApiError(409, "A donation cannot be cancelled after food is collected");
      }

      const requests = await DonationRequest.find({
        donation: donation._id,
        status: { $in: ACTIVE_REQUEST_STATUSES },
      }).session(session);
      let heldQuantity = 0;
      for (const donationRequest of requests) {
        if (donationRequest.status === "ACCEPTED") {
          if (donationRequest.allocationHeld !== true) {
            throw new ApiError(409, "Donation allocations are inconsistent");
          }
          heldQuantity += donationRequest.requestedQuantity;
        } else if (donationRequest.allocationHeld === true) {
          throw new ApiError(409, "Donation allocations are inconsistent");
        }
      }

      if (heldQuantity !== (donation.allocatedQuantity || 0)) {
        throw new ApiError(409, "Donation allocations are inconsistent");
      }

      const cancelledDonation = await Donation.findOneAndUpdate(
        {
          _id: donation._id,
          status: { $nin: ["CANCELLED", "COMPLETED"] },
          collectedQuantity: 0,
          allocatedQuantity: donation.allocatedQuantity || 0,
        },
        { $set: { allocatedQuantity: 0, status: "CANCELLED" } },
        { session, new: true, runValidators: true }
      );
      if (!cancelledDonation) {
        throw new ApiError(409, "Donation changed and can no longer be cancelled");
      }

      if (requests.length > 0) {
        const requestIds = requests.map((donationRequest) => donationRequest._id);
        const updated = await DonationRequest.updateMany(
          {
            _id: { $in: requestIds },
            status: { $in: ACTIVE_REQUEST_STATUSES },
          },
          { $set: { status: "CANCELLED", allocationHeld: false } },
          { session }
        );
        if (updated.modifiedCount !== requests.length) {
          throw new ApiError(409, "Donation requests changed and could not be cancelled");
        }
      }

      outcome = { donation: cancelledDonation, cancelledRequests: requests.length };
    });
  } finally {
    await session.endSession();
  }

  res.status(200).json({
    success: true,
    donation: outcome.donation,
    cancelledRequests: outcome.cancelledRequests,
  });
});

const getDashboardStats = asyncHandler(async (req, res) => {
  const [userStats = {}] = await User.aggregate([
    {
      $group: {
        _id: null,
        totalUsers: { $sum: 1 },
        totalDonors: { $sum: { $cond: [{ $eq: ["$role", "DONOR"] }, 1, 0] } },
        totalRecipients: {
          $sum: { $cond: [{ $eq: ["$role", "RECIPIENT"] }, 1, 0] },
        },
        verifiedRecipients: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$role", "RECIPIENT"] },
                  { $eq: ["$isVerified", true] },
                ],
              },
              1,
              0,
            ],
          },
        },
        pendingRecipientVerifications: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$role", "RECIPIENT"] },
                  { $ne: ["$isVerified", true] },
                  {
                    $in: [
                      { $ifNull: ["$verificationStatus", "PENDING"] },
                      ["PENDING", null],
                    ],
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  const [donationStats = {}] = await Donation.aggregate([
    {
      $group: {
        _id: null,
        totalDonations: { $sum: 1 },
        availableDonations: {
          $sum: { $cond: [{ $eq: ["$status", "AVAILABLE"] }, 1, 0] },
        },
        completedDonations: {
          $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] },
        },
        cancelledDonations: {
          $sum: { $cond: [{ $eq: ["$status", "CANCELLED"] }, 1, 0] },
        },
        totalFoodQuantity: { $sum: "$quantity" },
        totalAllocatedQuantity: { $sum: "$allocatedQuantity" },
        totalCollectedQuantity: { $sum: "$collectedQuantity" },
      },
    },
  ]);

  res.status(200).json({
    success: true,
    stats: {
      totalUsers: userStats.totalUsers || 0,
      totalDonors: userStats.totalDonors || 0,
      totalRecipients: userStats.totalRecipients || 0,
      verifiedRecipients: userStats.verifiedRecipients || 0,
      pendingRecipientVerifications:
        userStats.pendingRecipientVerifications || 0,
      totalDonations: donationStats.totalDonations || 0,
      availableDonations: donationStats.availableDonations || 0,
      completedDonations: donationStats.completedDonations || 0,
      cancelledDonations: donationStats.cancelledDonations || 0,
      totalFoodQuantity: donationStats.totalFoodQuantity || 0,
      totalAllocatedQuantity: donationStats.totalAllocatedQuantity || 0,
      totalCollectedQuantity: donationStats.totalCollectedQuantity || 0,
    },
  });
});

module.exports = {
  cancelDonation,
  getDashboardStats,
  getPendingRecipients,
  listDonations,
  listUsers,
  setRecipientVerification,
  updateUserStatus,
};
