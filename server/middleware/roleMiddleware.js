const ApiError = require("../utils/ApiError");

const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user) {
    return next(new ApiError(401, "Authentication required"));
  }

  if (!roles.includes(req.user.role)) {
    return next(new ApiError(403, "You are not authorized to access this resource"));
  }

  return next();
};

module.exports = authorizeRoles;
