const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { AUTH_COOKIE_NAME } = require("../controllers/authController");
const User = require("../models/User");

const authenticate = asyncHandler(async (req, res, next) => {
  const token = req.cookies && req.cookies[AUTH_COOKIE_NAME];

  if (!token) {
    throw new ApiError(401, "Authentication required");
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT secret is not configured");
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      throw new ApiError(401, "Invalid or expired authentication token");
    }
    throw error;
  }

  if (
    typeof payload.sub !== "string" ||
    !mongoose.isObjectIdOrHexString(payload.sub)
  ) {
    throw new ApiError(401, "Invalid or expired authentication token");
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new ApiError(401, "Invalid or expired authentication token");
  }
  if (user.isActive === false) {
    throw new ApiError(403, "Account is inactive");
  }

  req.user = user;
  next();
});

module.exports = authenticate;
