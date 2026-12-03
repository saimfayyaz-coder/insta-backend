// Reads and checks what the auth screens send. Pure functions: no database.
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { USERNAME_REGEX } from "../users/user.validation.js";

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const BAD_USERNAME_CHARACTERS = "Username can only contain letters, numbers, periods, and underscores";

export const isEmail = (value) => EMAIL_REGEX.test(value);

const validationFailed = (errors) =>
  new AppError(400, "Validation failed", ErrorCodes.VALIDATION_FAILED, errors);

const throwIfAny = (errors) => {
  if (Object.keys(errors).length > 0) throw validationFailed(errors);
};

// ?username for the live "is it available" check; returns it trimmed and lowercased
export const readUsernameToCheck = (rawUsername) => {
  if (!rawUsername || !rawUsername.trim()) {
    throw new AppError(400, "Username is required", ErrorCodes.USERNAME_REQUIRED, {
      username: ["Username is required"],
    });
  }

  const username = rawUsername.trim().toLowerCase();
  // These answer with isAvailable: false so the screen can show the field as taken
  const invalid = (message) =>
    new AppError(400, message, ErrorCodes.INVALID_USERNAME, { username: [message] }, { isAvailable: false });

  if (username.length < 3) throw invalid("Username must be at least 3 characters");
  if (username.length > 30) throw invalid("Username cannot exceed 30 characters");
  if (!USERNAME_REGEX.test(username)) throw invalid(BAD_USERNAME_CHARACTERS);
  return username;
};

// The email is checked as typed, before trimming, as it always has been
export const readSignup = ({ username, email, password, name = "" }) => {
  const errors = {};

  if (!username || !username.trim()) {
    errors.username = ["Username is required"];
  } else if (username.trim().length < 3) {
    errors.username = ["Username must be at least 3 characters"];
  } else if (!USERNAME_REGEX.test(username.trim())) {
    errors.username = [BAD_USERNAME_CHARACTERS];
  }

  if (!email || !email.trim()) {
    errors.email = ["Email is required"];
  } else if (!isEmail(email)) {
    errors.email = ["Please enter a valid email address"];
  }

  if (!password) {
    errors.password = ["Password is required"];
  } else if (password.length < 6) {
    errors.password = ["Password must be at least 6 characters"];
  }

  throwIfAny(errors);

  return {
    username: username.trim().toLowerCase(),
    email: email.trim().toLowerCase(),
    password,
    // Trimmed by the service when it saves, after the duplicate checks
    name,
  };
};

// Login accepts identifier (username or email) or, from older app versions, email
export const readLogin = ({ identifier, email, password }) => {
  const loginIdentifier = (identifier || email || "").trim();
  const errors = {};

  if (!loginIdentifier) errors.identifier = ["Username or email is required"];
  if (!password) errors.password = ["Password is required"];
  throwIfAny(errors);

  return { identifier: loginIdentifier.toLowerCase(), isEmail: isEmail(loginIdentifier), password };
};

export const readResetPassword = ({ email, resetToken, newPassword }) => {
  const errors = {};

  if (!email || !email.trim()) {
    errors.email = ["Email is required"];
  }
  if (!resetToken || !resetToken.trim()) {
    errors.resetToken = ["Reset token is required"];
  }
  if (!newPassword) {
    errors.newPassword = ["Password is required"];
  } else if (newPassword.length < 6) {
    errors.newPassword = ["Password must be at least 6 characters"];
  }

  throwIfAny(errors);
  return { email: email.trim().toLowerCase(), resetToken, newPassword };
};
