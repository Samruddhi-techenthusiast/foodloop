const mongoose = require("mongoose");

const REQUEST_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "CANCELLED",
  "COLLECTED",
];

const donationRequestSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    donation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Donation",
      required: true,
      index: true,
    },
    requestedQuantity: {
      type: Number,
      required: true,
      validate: {
        validator: (quantity) => Number.isFinite(quantity) && quantity > 0,
        message: "Requested quantity must be greater than zero",
      },
    },
    status: {
      type: String,
      enum: REQUEST_STATUSES,
      default: "PENDING",
      required: true,
    },
    allocationHeld: {
      type: Boolean,
      default: false,
      required: true,
    },
  },
  { timestamps: true }
);

donationRequestSchema.index(
  { recipient: 1, donation: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["PENDING", "ACCEPTED"] },
    },
  }
);
donationRequestSchema.index({ donation: 1, status: 1, createdAt: -1 });
donationRequestSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model("DonationRequest", donationRequestSchema);
module.exports.REQUEST_STATUSES = REQUEST_STATUSES;
