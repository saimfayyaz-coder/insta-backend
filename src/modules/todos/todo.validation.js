// Reads and checks a todo from the request body. Pure functions: no database.
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";

const isFilled = (value) => typeof value === "string" && value.trim().length > 0;

export const readTodo = (body) => {
  const { title, description, completed = false } = body;
  if (!isFilled(title) || !isFilled(description)) {
    throw new AppError(400, "Title and description are required", ErrorCodes.VALIDATION_FAILED);
  }
  return { title, description, completed: Boolean(completed) };
};
