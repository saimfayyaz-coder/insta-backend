// One-time codes for confirming an email or resetting a password.
import crypto from "crypto";

const OTP_TTL_MS = 10 * 60 * 1000;

// A random 6-digit code and when it stops working
export const generateOtp = () => {
  const code = crypto.randomInt(100000, 999999).toString();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  return { code, expiresAt };
};
