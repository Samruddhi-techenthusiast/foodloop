const mongoose = require("mongoose");

const DONATION_STATUSES = [
  "AVAILABLE",
  "PARTIALLY_RESERVED",
  "FULLY_RESERVED",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
];

const donationSchema = new mongoose.Schema(
  {
    donor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 2000,
    },
    foodCategory: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    quantity: {
      type: Number,
      required: true,
      validate: {
        validator: (quantity) => Number.isFinite(quantity) && quantity > 0,
        message: "Quantity must be greater than zero",
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      maxlength: 30,
    },
    allocatedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    collectedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    expiryDate: {
      type: Date,
      required: true,
    },
    pickupAddress: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 500,
    },
    imageUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
      validate: {
        validator: (value) =>
          !value || /^https?:\/\/\S+$/i.test(value),
        message: "Image URL must use HTTP or HTTPS",
      },
    },
    status: {
      type: String,
      enum: DONATION_STATUSES,
      default: "AVAILABLE",
      required: true,
    },
  },
  { timestamps: true }
);

donationSchema.index({ status: 1, expiryDate: 1 });
donationSchema.index({ donor: 1, createdAt: -1 });

module.exports = mongoose.model("Donation", donationSchema);
module.exports.DONATION_STATUSES = DONATION_STATUSES;
