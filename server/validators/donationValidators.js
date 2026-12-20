const { body, param, query, validationResult } = require("express-validator");
const ApiError = require("../utils/ApiError");
const { DONATION_STATUSES } = require("../models/Donation");

const CREATE_FIELDS = [
  "title",
  "description",
  "foodCategory",
  "quantity",
  "unit",
  "expiryDate",
  "pickupAddress",
  "imageUrl",
];
const UPDATE_FIELDS = CREATE_FIELDS;
const BROWSE_QUERY_FIELDS = [
  "q",
  "foodCategory",
  "status",
  "expiresBefore",
  "expiresAfter",
  "page",
  "limit",
];

const rejectInvalidInput = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    return next(
      new ApiError(
        400,
        "Validation failed",
        errors.array().map(({ path, param, msg }) => ({
          field: path || param,
          message: msg,
        }))
      )
    );
  }

  return next();
};

const allowOnlyKeys = (allowedKeys) =>
  body().custom((value, { req }) =>
    Object.keys(req.body || {}).every((key) => allowedKeys.includes(key))
  ).withMessage("Request contains unsupported fields");

const hasAtLeastOneUpdateField = body().custom((value, { req }) =>
  UPDATE_FIELDS.some((key) =>
    Object.prototype.hasOwnProperty.call(req.body || {}, key)
  )
).withMessage("At least one editable field is required");

const titleValidator = (field = "title") =>
  body(field).optional().isString().withMessage("Title must be a string").bail()
    .trim()
    .isLength({ min: 3, max: 120 })
    .withMessage("Title must be between 3 and 120 characters");

const descriptionValidator = (field = "description") =>
  body(field).optional().isString()
    .withMessage("Description must be a string")
    .bail()
    .trim()
    .isLength({ min: 5, max: 2000 })
    .withMessage("Description must be between 5 and 2000 characters");

const foodCategoryValidator = (field = "foodCategory") =>
  body(field).optional().isString()
    .withMessage("Food category must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 60 })
    .withMessage("Food category must be between 1 and 60 characters");

const quantityValidator = (field = "quantity") =>
  body(field).optional().isFloat({ gt: 0 })
    .withMessage("Quantity must be greater than zero")
    .bail()
    .toFloat();

const unitValidator = (field = "unit") =>
  body(field).optional().isString().withMessage("Unit must be a string").bail()
    .trim()
    .isLength({ min: 1, max: 30 })
    .withMessage("Unit must be between 1 and 30 characters");

const expiryDateValidator = (field = "expiryDate") =>
  body(field).optional().isISO8601()
    .withMessage("Expiry date must be a valid ISO date")
    .bail()
    .toDate()
    .custom((date) => date.getTime() > Date.now())
    .withMessage("Expiry date must be in the future");

const pickupAddressValidator = (field = "pickupAddress") =>
  body(field).optional().isString()
    .withMessage("Pickup address must be a string")
    .bail()
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Pickup address must be between 5 and 500 characters");

const imageUrlValidator = body("imageUrl").optional({ values: "falsy" })
  .isURL({ protocols: ["http", "https"], require_protocol: true })
  .withMessage("Image URL must be a valid HTTP or HTTPS URL");

const required = (validator) => validator.notEmpty().withMessage("This field is required");

const createDonationValidator = [
  allowOnlyKeys(CREATE_FIELDS),
  required(titleValidator().optional(false)),
  required(descriptionValidator().optional(false)),
  required(foodCategoryValidator().optional(false)),
  required(quantityValidator().optional(false)),
  required(unitValidator().optional(false)),
  required(expiryDateValidator().optional(false)),
  required(pickupAddressValidator().optional(false)),
  imageUrlValidator,
  rejectInvalidInput,
];

const updateDonationValidator = [
  allowOnlyKeys(UPDATE_FIELDS),
  hasAtLeastOneUpdateField,
  titleValidator(),
  descriptionValidator(),
  foodCategoryValidator(),
  quantityValidator(),
  unitValidator(),
  expiryDateValidator(),
  pickupAddressValidator(),
  imageUrlValidator,
  rejectInvalidInput,
];

const donationIdValidator = [
  param("id").isMongoId().withMessage("Donation ID must be a valid identifier"),
  rejectInvalidInput,
];

const browseDonationValidator = [
  query().custom((value, { req }) =>
    Object.keys(req.query || {}).every((key) => BROWSE_QUERY_FIELDS.includes(key))
  ).withMessage("Query contains unsupported filters"),
  query("q").optional().isString().withMessage("Search must be a string").bail()
    .trim()
    .isLength({ max: 100 })
    .withMessage("Search must not exceed 100 characters"),
  query("foodCategory").optional().isString()
    .withMessage("Food category must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 60 })
    .withMessage("Food category must be between 1 and 60 characters"),
  query("status").optional().isIn(DONATION_STATUSES)
    .withMessage("Status is invalid"),
  query("expiresBefore").optional().isISO8601()
    .withMessage("Expiry end date must be valid"),
  query("expiresAfter").optional().isISO8601()
    .withMessage("Expiry start date must be valid"),
  query("page").optional().isInt({ min: 1 }).withMessage("Page must be a positive integer")
    .bail()
    .toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100")
    .bail()
    .toInt(),
  rejectInvalidInput,
];

module.exports = {
  browseDonationValidator,
  createDonationValidator,
  donationIdValidator,
  updateDonationValidator,
};
