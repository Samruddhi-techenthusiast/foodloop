const ApiError = require("../utils/ApiError");

const notFound = (req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
};

const errorHandler = (error, req, res, next) => {
  let statusCode = error.statusCode || 500;
  let message = error.message || "Internal server error";
  let details = error.details;

  // Mongoose validation errors
  if (error.name === "ValidationError") {
    statusCode = 400;
    message = "Validation failed";
    details = Object.values(error.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
  }

  // MongoDB duplicate-key errors
  if (error.code === 11000) {
    statusCode = 409;
    const fields = error.keyValue ? Object.keys(error.keyValue) : [];
    message = "Duplicate value";
    details = fields.length
      ? fields.map((field) => ({ field, message: `${field} already exists` }))
      : undefined;
  }

  // Invalid Mongoose ObjectId
  if (error.name === "CastError" && error.kind === "ObjectId") {
    statusCode = 400;
    message = "Invalid resource identifier";
    details = undefined;
  }

  // Malformed JSON request bodies
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    statusCode = 400;
    message = "Malformed JSON request body";
    details = undefined;
  }

  if (!error.isOperational && statusCode === 500) {
    message = "Internal server error";
    details = undefined;
  }

  const response = {
    success: false,
    statusCode,
    message,
  };

  if (details) {
    response.details = details;
  }

  if (process.env.NODE_ENV !== "production" && error.stack) {
    response.stack = error.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = { notFound, errorHandler };
