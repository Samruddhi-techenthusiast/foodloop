const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const Donation = require("../models/Donation");

const EDITABLE_FIELDS = [
  "title",
  "description",
  "foodCategory",
  "quantity",
  "unit",
  "expiryDate",
  "pickupAddress",
  "imageUrl",
];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const createBrowseFilter = (query, { publicOnly = false } = {}) => {
  const filter = {};

  if (publicOnly) {
    filter.status = "AVAILABLE";
    filter.expiryDate = { $gt: new Date() };
  } else if (query.status) {
    filter.status = query.status;
  }

  if (query.foodCategory) {
    filter.foodCategory = new RegExp(`^${escapeRegex(query.foodCategory)}$`, "i");
  }

  if (query.q) {
    const search = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ title: search }, { description: search }];
  }

  if (query.expiresAfter || query.expiresBefore) {
    filter.expiryDate = filter.expiryDate || {};
    if (query.expiresAfter) {
      const after = new Date(query.expiresAfter);
      if (!filter.expiryDate.$gt || after > filter.expiryDate.$gt) {
        filter.expiryDate.$gt = after;
      }
    }
    if (query.expiresBefore) {
      filter.expiryDate.$lt = new Date(query.expiresBefore);
    }
  }

  return filter;
};

const getPagination = (query) => ({
  page: query.page || 1,
  limit: query.limit || 20,
});

const getDonations = ({ filter, page, limit, sort, projection }) => {
  const query = Donation.find(filter);
  const findQuery = projection ? query.select(projection) : query;

  return Promise.all([
    findQuery.sort(sort).skip((page - 1) * limit).limit(limit),
    Donation.countDocuments(filter),
  ]);
};

const createDonation = asyncHandler(async (req, res) => {
  const donation = await Donation.create({
    title: req.body.title,
    description: req.body.description,
    foodCategory: req.body.foodCategory,
    quantity: req.body.quantity,
    unit: req.body.unit,
    expiryDate: req.body.expiryDate,
    pickupAddress: req.body.pickupAddress,
    imageUrl: req.body.imageUrl,
    donor: req.user._id,
    allocatedQuantity: 0,
    collectedQuantity: 0,
    status: "AVAILABLE",
  });

  res.status(201).json({ success: true, donation });
});

const browseDonations = asyncHandler(async (req, res) => {
  const { page, limit } = getPagination(req.query);

  if (req.query.status && req.query.status !== "AVAILABLE") {
    return res.status(200).json({
      success: true,
      donations: [],
      pagination: { page, limit, total: 0, totalPages: 0 },
    });
  }

  const filter = createBrowseFilter(req.query, { publicOnly: true });
  const [donations, total] = await getDonations({
    filter,
    page,
    limit,
    sort: { expiryDate: 1 },
    projection: "-pickupAddress",
  });

  return res.status(200).json({
    success: true,
    donations,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

const listMyDonations = asyncHandler(async (req, res) => {
  const { page, limit } = getPagination(req.query);
  const filter = {
    donor: req.user._id,
    ...createBrowseFilter(req.query),
  };
  const [donations, total] = await getDonations({
    filter,
    page,
    limit,
    sort: { createdAt: -1 },
  });

  res.status(200).json({
    success: true,
    donations,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

const updateDonation = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({
    _id: req.params.id,
    donor: req.user._id,
  });

  if (!donation) {
    throw new ApiError(404, "Donation not found");
  }

  if (["COMPLETED", "CANCELLED"].includes(donation.status)) {
    throw new ApiError(409, "Completed or cancelled donations cannot be edited");
  }

  if (
    req.body.quantity !== undefined &&
    req.body.quantity <
      Math.max(donation.allocatedQuantity || 0, donation.collectedQuantity || 0)
  ) {
    throw new ApiError(400, "Quantity cannot be less than allocated or collected quantity");
  }

  const updates = {};
  for (const field of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      updates[field] = req.body[field];
    }
  }

  const filter = {
    _id: req.params.id,
    donor: req.user._id,
    status: { $nin: ["COMPLETED", "CANCELLED"] },
  };
  if (req.body.quantity !== undefined) {
    filter.$expr = {
      $and: [
        {
          $lte: [
            { $ifNull: ["$allocatedQuantity", 0] },
            req.body.quantity,
          ],
        },
        {
          $lte: [
            { $ifNull: ["$collectedQuantity", 0] },
            req.body.quantity,
          ],
        },
      ],
    };
  }

  const updatedDonation = await Donation.findOneAndUpdate(
    filter,
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!updatedDonation) {
    throw new ApiError(409, "Donation changed and can no longer be updated");
  }

  res.status(200).json({ success: true, donation: updatedDonation });
});

const cancelDonation = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({
    _id: req.params.id,
    donor: req.user._id,
  });

  if (!donation) {
    throw new ApiError(404, "Donation not found");
  }

  if (donation.status !== "AVAILABLE") {
    throw new ApiError(409, "Only available donations can be cancelled");
  }

  if (donation.collectedQuantity > 0) {
    throw new ApiError(409, "A donation cannot be cancelled after food is collected");
  }

  const cancelledDonation = await Donation.findOneAndUpdate(
    {
      _id: req.params.id,
      donor: req.user._id,
      status: "AVAILABLE",
      allocatedQuantity: 0,
      collectedQuantity: 0,
    },
    { $set: { status: "CANCELLED" } },
    { new: true, runValidators: true }
  );
  if (!cancelledDonation) {
    throw new ApiError(409, "Donation changed and can no longer be cancelled");
  }

  res.status(200).json({ success: true, donation: cancelledDonation });
});

module.exports = {
  browseDonations,
  cancelDonation,
  createDonation,
  listMyDonations,
  updateDonation,
};
