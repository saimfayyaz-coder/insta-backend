// Being logged in: login, refreshing the access token, logout, the current user, the push device.
// No req/res here, and no database queries: those are in the user repository.
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { formatUserResponse } from "../../utils/userFormatter.js";
import { sendOtpEmail } from "../../integrations/email.js";
import { generateOtp } from "./otp.js";
import { generateAccessToken, generateRefreshToken } from "./token.js";
import * as userRepo from "../users/user.repository.js";

// The short account summary returned by /me and after a password reset
export const formatAccount = (user) => ({
  id: user._id,
  name: user.name,
  username: user.username,
  email: user.email,
  isVerified: user.isVerified,
});

// input is what auth.validation's readLogin returned
export const login = async ({ identifier, isEmail, password }) => {
  const user = await userRepo.findByIdentifierWithPassword(identifier, isEmail);
  if (!user) {
    throw new AppError(400, "No account found with this username or email", ErrorCodes.USER_NOT_FOUND, {
      identifier: ["USER_NOT_FOUND"],
    });
  }

  if (!(await bcrypt.compare(password, user.password))) {
    throw new AppError(400, "Incorrect password", ErrorCodes.INCORRECT_PASSWORD, {
      password: ["INCORRECT_PASSWORD"],
    });
  }

  // Not verified yet: send a fresh code and send the app to the code screen
  if (!user.isVerified) {
    const { code, expiresAt } = generateOtp();
    user.otp = { code, expiresAt };
    await userRepo.save(user);
    await sendOtpEmail(user.email, code, "unverified_login");

    throw new AppError(
      403,
      "Your email is not verified. A new confirmation code has been sent.",
      ErrorCodes.EMAIL_NOT_VERIFIED,
      null,
      { email: user.email, username: user.username, requiresVerification: true },
    );
  }

  const accessToken = generateAccessToken(user._id);
  const refreshToken = generateRefreshToken(user._id);
  user.refreshToken = refreshToken;
  await userRepo.save(user);

  return { user: formatUserResponse(user), accessToken, refreshToken };
};

// A new access token for a refresh token that is valid and still the user's current one.
// Anything unexpected (even a request with no body) also answers "expired", so the app logs the person out.
export const refreshAccessToken = async (body) => {
  try {
    const { refreshToken } = body;
    if (!refreshToken) {
      throw new AppError(401, "Refresh token is required", ErrorCodes.REFRESH_TOKEN_REQUIRED);
    }

    const decoded = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);
    const user = await userRepo.findByIdWithRefreshToken(decoded.userId);

    if (!user || user.refreshToken !== refreshToken) {
      throw new AppError(401, "Invalid refresh token", ErrorCodes.REFRESH_TOKEN_INVALID);
    }

    return generateAccessToken(user._id);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(401, "Invalid or expired refresh token", ErrorCodes.REFRESH_TOKEN_EXPIRED);
  }
};

// A bad or expired refresh token is ignored
export const logout = async (refreshToken) => {
  if (!refreshToken) return;
  try {
    const decoded = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);
    await userRepo.clearSessionTokens(decoded.userId);
  } catch {
    // Continue even if the token already expired
  }
};

// The phone that receives this user's push notifications
export const registerDeviceToken = async (userId, token) => {
  if (typeof token !== "string" || !token.trim()) {
    throw new AppError(400, "Device token is required", ErrorCodes.DEVICE_TOKEN_REQUIRED);
  }

  const user = await userRepo.findById(userId);
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  await userRepo.releaseDeviceToken(token, userId);
  user.deviceToken = token;
  await userRepo.save(user);
};
