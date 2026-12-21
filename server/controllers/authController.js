const jwt = require("jsonwebtoken");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const User = require("../models/User");

const AUTH_COOKIE_NAME = "foodloop_token";
const TOKEN_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: TOKEN_LIFETIME_SECONDS * 1000,
});

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT secret is not configured");
  }

  return process.env.JWT_SECRET;
};

const safeUser = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isVerified: user.isVerified,
  verificationStatus: user.verificationStatus,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const createToken = (user) =>
  jwt.sign({ sub: String(user._id) }, getJwtSecret(), {
    expiresIn: TOKEN_LIFETIME_SECONDS,
  });

const register = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role } = req.body;
  const user = await User.create({
    name,
    email,
    password,
    phone,
    role,
  });

  res.status(201).json({
    success: true,
    user: safeUser(user),
  });
});

const login = asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select("+password");
  const passwordMatches =
    user && (await user.comparePassword(req.body.password));

  if (!passwordMatches) {
    throw new ApiError(401, "Invalid email or password");
  }

  res.cookie(AUTH_COOKIE_NAME, createToken(user), cookieOptions());
  res.status(200).json({
    success: true,
    user: safeUser(user),
  });
});

const logout = (req, res) => {
  const { maxAge, ...clearOptions } = cookieOptions();
  res.clearCookie(AUTH_COOKIE_NAME, clearOptions);
  res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
};

const getCurrentUser = (req, res) => {
  res.status(200).json({
    success: true,
    user: safeUser(req.user),
  });
};

module.exports = {
  AUTH_COOKIE_NAME,
  getCurrentUser,
  login,
  logout,
  register,
};
