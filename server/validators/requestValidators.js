const { body, param, validationResult } = require("express-validator");
const ApiError = require("../utils/ApiError");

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

const createRequestValidator = [
  body().custom((value, { req }) =>
    Object.keys(req.body || {}).every((key) =>
      ["donationId", "requestedQuantity"].includes(key)
    )
  ).withMessage("Request contains unsupported fields"),
  body("donationId").isMongoId().withMessage("Donation ID must be a valid identifier"),
  body("requestedQuantity").isFloat({ gt: 0 })
    .withMessage("Requested quantity must be greater than zero")
    .bail()
    .toFloat(),
  rejectInvalidInput,
];

const requestIdValidator = [
  param("id").isMongoId().withMessage("Request ID must be a valid identifier"),
  rejectInvalidInput,
];

const donationIdValidator = [
  param("donationId").isMongoId()
    .withMessage("Donation ID must be a valid identifier"),
  rejectInvalidInput,
];

module.exports = {
  createRequestValidator,
  donationIdValidator,
  requestIdValidator,
};
