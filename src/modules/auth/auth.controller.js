// HTTP layer for auth: read the request, call the service, send the response.
// Routes (in routes/auth.routes.js), all under /api/auth.
// The rules live in three services: signup.service (account creation and codes),
// session.service (login, tokens, device) and password.service (forgot and reset).
import { handle, ok } from "../../core/http.js";
import { formatUserResponse } from "../../utils/userFormatter.js";
import { readLogin, readResetPassword, readSignup, readUsernameToCheck } from "./auth.validation.js";
import * as signupService from "./signup.service.js";
import * as sessionService from "./session.service.js";
import * as passwordService from "./password.service.js";

const SERVER_ERROR = "Internal server error";

// ─── Signup ─────────────────────────────────────────────────────────────────

// GET /check-username?username=
export const checkUsername = handle(SERVER_ERROR, async (req, res) => {
  const username = readUsernameToCheck(req.query.username);
  const { message, isAvailable } = await signupService.checkUsername(username);
  return ok(res, 200, message, { username, isAvailable });
});

// POST /signup
export const signup = handle(SERVER_ERROR, async (req, res) => {
  const data = await signupService.signup(readSignup(req.body));
  return ok(res, 201, "Verification code sent to your email", data);
});

// POST /verify-otp
export const verifyOtp = handle(SERVER_ERROR, async (req, res) => {
  const { message, data } = await signupService.verifyOtp(req.body);
  return ok(res, 200, message, data);
});

// POST /resend-otp
export const resendOtp = handle(SERVER_ERROR, async (req, res) => {
  const data = await signupService.resendOtp(req.body);
  return ok(res, 200, "A new verification code has been sent to your email", data);
});

// ─── Session ────────────────────────────────────────────────────────────────

// POST /login
export const login = handle(SERVER_ERROR, async (req, res) => {
  const data = await sessionService.login(readLogin(req.body));
  return ok(res, 200, "Login successful", data);
});

// POST /refresh-token
export const refreshAccessToken = handle(SERVER_ERROR, async (req, res) => {
  const accessToken = await sessionService.refreshAccessToken(req.body);
  return ok(res, 200, "Token refreshed successfully", { accessToken });
});

// POST /logout
export const logout = handle("Logout failed", async (req, res) => {
  await sessionService.logout(req.body.refreshToken);
  return ok(res, 200, "Logout successful");
});

// GET /me
export const getCurrentUser = handle(SERVER_ERROR, async (req, res) =>
  ok(res, 200, "Current user fetched successfully", { user: formatUserResponse(req.user) }),
);

// POST /me/device-token
export const registerDeviceToken = handle("Failed to register device token", async (req, res) => {
  await sessionService.registerDeviceToken(req.user._id, req.body.token);
  return ok(res, 200, "Device token registered successfully");
});

// ─── Password ───────────────────────────────────────────────────────────────

// POST /forgot-password
export const forgotPassword = handle(SERVER_ERROR, async (req, res) => {
  const data = await passwordService.forgotPassword(req.body.identifier);
  return ok(res, 200, "Verification code sent to your email", data);
});

// POST /reset-password
export const resetPassword = handle(SERVER_ERROR, async (req, res) => {
  const data = await passwordService.resetPassword(readResetPassword(req.body));
  return ok(res, 200, "Password reset successfully", data);
});
