const { body, validationResult } = require("express-validator");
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

const REGISTER_FIELDS = ["name", "email", "password", "phone", "role"];

const registerValidator = [
  body().custom((value) =>
    Object.keys(value || {}).every((key) => REGISTER_FIELDS.includes(key))
  ).withMessage("Request contains unsupported fields"),
  body("name").isString().withMessage("Name is required").bail().trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Name must be between 2 and 100 characters"),
  body("email").trim().isEmail().withMessage("A valid email is required").bail()
    .normalizeEmail(),
  body("password").isString().withMessage("Password is required").bail()
    .isLength({ min: 8, max: 72 })
    .withMessage("Password must be between 8 and 72 characters"),
  body("phone").isString().withMessage("Phone is required").bail().trim()
    .isLength({ min: 7, max: 32 })
    .withMessage("Phone must be between 7 and 32 characters")
    .matches(/^[+]?[-0-9 ()]+$/)
    .withMessage("Phone must contain only valid phone characters"),
  body("role").isString().withMessage("Role is required").bail()
    .trim()
    .toUpperCase()
    .isIn(["DONOR", "RECIPIENT"])
    .withMessage("Role must be DONOR or RECIPIENT"),
  rejectInvalidInput,
];

const loginValidator = [
  body("email").trim().isEmail().withMessage("A valid email is required").bail()
    .normalizeEmail(),
  body("password").isString().withMessage("Password is required").bail()
    .isLength({ min: 1, max: 72 })
    .withMessage("Password is required"),
  rejectInvalidInput,
];

module.exports = { loginValidator, registerValidator };
