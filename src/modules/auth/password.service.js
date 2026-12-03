// Forgot password: email a code, then (after verify-otp hands out a reset token) set the new password.
// No req/res here, and no database queries: those are in the user repository.
import bcrypt from "bcryptjs";
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { sendOtpEmail } from "../../integrations/email.js";
import { isEmail } from "./auth.validation.js";
import { generateOtp } from "./otp.js";
import { generateAccessToken, generateRefreshToken, verifyResetToken } from "./token.js";
import { formatAccount } from "./session.service.js";
import * as userRepo from "../users/user.repository.js";

const PASSWORD_HASH_ROUNDS = 12;

// Finds the account by username or email and emails it a reset code
export const forgotPassword = async (identifier) => {
  if (!identifier || !identifier.trim()) {
    throw new AppError(400, "Username or email is required", ErrorCodes.VALIDATION_FAILED, {
      identifier: ["Username or email is required"],
    });
  }

  const cleanIdentifier = identifier.trim().toLowerCase();
  const user = await userRepo.findByIdentifier(cleanIdentifier, isEmail(cleanIdentifier));
  if (!user) {
    throw new AppError(404, "No account found with this username or email", ErrorCodes.USER_NOT_FOUND, {
      identifier: ["No account found with this username or email"],
    });
  }

  const { code, expiresAt } = generateOtp();
  user.otp = { code, expiresAt };
  await userRepo.save(user);
  await sendOtpEmail(user.email, code, "forgot_password");

  return { email: user.email };
};

// input is what auth.validation's readResetPassword returned. Setting the password also verifies
// the account (the code proved the email) and logs the person in.
export const resetPassword = async ({ email, resetToken, newPassword }) => {
  let decoded;
  try {
    decoded = verifyResetToken(resetToken);
  } catch {
    throw new AppError(
      401,
      "Reset link or token has expired or is invalid. Please request a new code.",
      ErrorCodes.INVALID_RESET_TOKEN,
    );
  }

  if (!decoded || decoded.purpose !== "reset_password" || decoded.email.toLowerCase() !== email) {
    throw new AppError(401, "Invalid reset token.", ErrorCodes.INVALID_RESET_TOKEN);
  }

  const user = await userRepo.findByIdWithRefreshToken(decoded.userId);
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  user.password = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS);
  user.isVerified = true;

  const accessToken = generateAccessToken(user._id);
  const refreshToken = generateRefreshToken(user._id);
  user.refreshToken = refreshToken;
  await userRepo.save(user);

  return { user: formatAccount(user), accessToken, refreshToken };
};
