import { logger } from "../utils/logger.js";

export const errorHandler = (err, req, res, _next) => {
  const statusCode = err.statusCode || 500;
  const code = err.code || "INTERNAL_ERROR";

  logger.error("HTTP request failed", {
    method: req.method,
    path: req.originalUrl,
    statusCode,
    code,
    error: err.message,
  });

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message:
        err.isOperational || process.env.NODE_ENV !== "production"
          ? err.message
          : "Something went wrong on the server.",
      ...(err.details ? { details: err.details } : {}),
    },
  });
};
