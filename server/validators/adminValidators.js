const { body, param, query, validationResult } = require("express-validator");
const ApiError = require("../utils/ApiError");
const { DONATION_STATUSES } = require("../models/Donation");
const { USER_ROLES } = require("../models/User");

const USER_QUERY_FIELDS = [
  "q",
  "role",
  "isVerified",
  "isActive",
  "page",
  "limit",
];
const DONATION_QUERY_FIELDS = [
  "q",
  "foodCategory",
  "status",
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

const paginationValidators = [
  query("page").optional().isInt({ min: 1 })
    .withMessage("Page must be a positive integer")
    .bail()
    .toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100")
    .bail()
    .toInt(),
];

const adminIdValidator = [
  param("id").isMongoId().withMessage("ID must be a valid identifier"),
  rejectInvalidInput,
];

const recipientVerificationValidator = [
  body().custom((value, { req }) =>
    Object.keys(req.body || {}).every((key) => key === "status")
  ).withMessage("Request contains unsupported fields"),
  body("status").isString().withMessage("Verification status is required")
    .bail()
    .toUpperCase()
    .isIn(["APPROVED", "REJECTED"])
    .withMessage("Status must be APPROVED or REJECTED"),
  rejectInvalidInput,
];

const userStatusValidator = [
  allowOnlyKeys(["isActive"]),
  body("isActive").isBoolean().withMessage("isActive must be a boolean")
    .bail()
    .toBoolean(),
  rejectInvalidInput,
];

const userListValidator = [
  query().custom((value, { req }) =>
    Object.keys(req.query || {}).every((key) => USER_QUERY_FIELDS.includes(key))
  ).withMessage("Query contains unsupported filters"),
  query("q").optional().isString().withMessage("Search must be a string")
    .bail()
    .trim()
    .isLength({ max: 100 })
    .withMessage("Search must not exceed 100 characters"),
  query("role").optional().isString().withMessage("Role must be a string")
    .bail()
    .toUpperCase()
    .isIn(USER_ROLES)
    .withMessage("Role is invalid"),
  query("isVerified").optional().isBoolean()
    .withMessage("isVerified must be a boolean")
    .bail()
    .toBoolean(),
  query("isActive").optional().isBoolean()
    .withMessage("isActive must be a boolean")
    .bail()
    .toBoolean(),
  ...paginationValidators,
  rejectInvalidInput,
];

const donationListValidator = [
  query().custom((value, { req }) =>
    Object.keys(req.query || {}).every((key) =>
      DONATION_QUERY_FIELDS.includes(key)
    )
  ).withMessage("Query contains unsupported filters"),
  query("q").optional().isString().withMessage("Search must be a string")
    .bail()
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
  ...paginationValidators,
  rejectInvalidInput,
];

module.exports = {
  adminIdValidator,
  donationListValidator,
  recipientVerificationValidator,
  userListValidator,
  userStatusValidator,
};
