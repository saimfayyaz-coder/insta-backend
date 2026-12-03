// Response helpers used by every controller. The JSON shape is the ApiResponse the app already relies on.
import ApiResponse from "../utils/ApiResponse.js";
import { ErrorCodes } from "../utils/ErrorCodes.js";
import AppError from "./AppError.js";

export const ok = (res, status, message, data) =>
  res.status(status).json(new ApiResponse(true, message, data));

export const fail = (res, status, message, code, errors = null, data = null) =>
  res.status(status).json(new ApiResponse(false, message, data, errors, code));

// Wraps a controller so it needs no try/catch of its own:
// an AppError becomes its own status and code, anything else is logged and becomes a 500 with serverErrorMessage.
// Older routes (locations, notifications) answer a 500 with code null; legacyNullCode keeps that,
// because the app may depend on it.
export const handle =
  (serverErrorMessage, controller, { legacyNullCode = false } = {}) =>
  async (req, res) => {
    try {
      return await controller(req, res);
    } catch (error) {
      if (error instanceof AppError) {
        return fail(res, error.status, error.message, error.code, error.errors, error.data);
      }
      console.error(`${serverErrorMessage}:`, error);
      return fail(res, 500, serverErrorMessage, legacyNullCode ? null : ErrorCodes.SERVER_ERROR);
    }
  };
