// Creating an account: username check, signup, confirming the email with a one-time code.
// No req/res here, and no database queries: those are in the user repository.
import bcrypt from "bcryptjs";
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { formatUserResponse } from "../../utils/userFormatter.js";
import { sendOtpEmail } from "../../integrations/email.js";
import { generateOtp } from "./otp.js";
import { generateAccessToken, generateRefreshToken, generateResetToken } from "./token.js";
import * as userRepo from "../users/user.repository.js";

const PASSWORD_HASH_ROUNDS = 12;
const DUPLICATE_KEY_ERROR = 11000;

const usernameTaken = () =>
  new AppError(409, "This username is already taken", ErrorCodes.USERNAME_ALREADY_EXISTS, {
    username: ["This username is already taken"],
  });

// Whether a username is free; username is already checked by readUsernameToCheck
export const checkUsername = async (username) => {
  const existing = await userRepo.findByUsername(username);
  return { message: existing ? "Username is already taken" : "Username is available", isAvailable: !existing };
};

// input is what auth.validation's readSignup returned. The account stays unverified until the emailed code is entered.
export const signup = async ({ username, email, password, name }) => {
  const existingEmailUser = await userRepo.findByEmail(email);
  if (existingEmailUser && existingEmailUser.isVerified) {
    throw new AppError(409, "An account with this email already exists", ErrorCodes.EMAIL_ALREADY_EXISTS, {
      email: ["An account with this email already exists"],
    });
  }

  const existingUsernameUser = await userRepo.findByUsername(username);
  if (existingUsernameUser && existingUsernameUser.isVerified && existingUsernameUser.email !== email) {
    throw usernameTaken();
  }

  const hashedPassword = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);
  const { code: otpCode, expiresAt: otpExpiresAt } = generateOtp();

  try {
    if (existingEmailUser && !existingEmailUser.isVerified) {
      // An abandoned signup with the same email: reuse that draft account
      existingEmailUser.username = username;
      existingEmailUser.name = name.trim();
      existingEmailUser.password = hashedPassword;
      existingEmailUser.otp = { code: otpCode, expiresAt: otpExpiresAt };
      await userRepo.save(existingEmailUser);
    } else {
      await userRepo.create({
        username,
        name: name.trim(),
        email,
        password: hashedPassword,
        isVerified: false,
        otp: { code: otpCode, expiresAt: otpExpiresAt },
      });
    }
  } catch (error) {
    // Another signup took the username between our check and the save
    if (error.code === DUPLICATE_KEY_ERROR && error.keyPattern?.username) throw usernameTaken();
    throw error;
  }

  await sendOtpEmail(email, otpCode, "signup_verification");
  return { email, username, requiresOtp: true };
};

// Checks the emailed code. For signup it verifies the account and logs in;
// for a password reset (purpose "forgot_password") it hands out a short-lived reset token.
export const verifyOtp = async ({ email, otp, purpose }) => {
  if (!email || !otp) {
    throw new AppError(400, "Email and 6-digit verification code are required", ErrorCodes.VALIDATION_FAILED);
  }

  const user = await userRepo.findByEmailWithOtp(email.trim().toLowerCase());
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  if (!user.otp || !user.otp.code) {
    throw new AppError(400, "No verification code pending. Please request a new one.", ErrorCodes.INVALID_OTP);
  }
  if (new Date() > new Date(user.otp.expiresAt)) {
    throw new AppError(400, "Verification code has expired. Please request a new code.", ErrorCodes.OTP_EXPIRED);
  }
  if (user.otp.code !== otp.toString().trim()) {
    throw new AppError(400, "Incorrect verification code. Please check and try again.", ErrorCodes.INVALID_OTP, {
      otp: ["Incorrect verification code"],
    });
  }

  user.otp = { code: null, expiresAt: null };

  if (purpose === "forgot_password") {
    await userRepo.save(user);
    return {
      message: "Code verified",
      data: { resetToken: generateResetToken(user._id, user.email), email: user.email },
    };
  }

  user.isVerified = true;
  const accessToken = generateAccessToken(user._id);
  const refreshToken = generateRefreshToken(user._id);
  user.refreshToken = refreshToken;
  await userRepo.save(user);

  return {
    message: "Email verified successfully",
    data: { user: formatUserResponse(user), accessToken, refreshToken },
  };
};

// A fresh code for an unverified signup, or for a password reset
export const resendOtp = async ({ email, purpose }) => {
  if (!email || !email.trim()) {
    throw new AppError(400, "Email is required", ErrorCodes.VALIDATION_FAILED);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await userRepo.findByEmail(normalizedEmail);
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  if (user.isVerified && purpose !== "forgot_password") {
    throw new AppError(400, "Email is already verified", ErrorCodes.VALIDATION_FAILED);
  }

  const { code, expiresAt } = generateOtp();
  user.otp = { code, expiresAt };
  await userRepo.save(user);

  await sendOtpEmail(
    normalizedEmail,
    code,
    purpose === "forgot_password" ? "forgot_password" : "resend_verification",
  );

  return { email: normalizedEmail };
};
