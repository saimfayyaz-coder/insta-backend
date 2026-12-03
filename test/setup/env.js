// Loaded with --import before any test file, so the app reads these instead of .env.
// Nothing here is a real secret: tests run against an in-memory database and faked services.
import { generateKeyPairSync } from "node:crypto";

// firebase-admin parses the key when the app loads, so it must be a real RSA key; it is thrown away
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

Object.assign(process.env, {
  NODE_ENV: "test",
  ACCESS_TOKEN_SECRET: "test-access-secret",
  REFRESH_TOKEN_SECRET: "test-refresh-secret",
  RESET_TOKEN_SECRET: "test-reset-secret",
  ACCESS_TOKEN_EXPIRY: "15m",
  REFRESH_TOKEN_EXPIRY: "7d",
  // Empty SMTP: OTP codes are only logged, and tests read them from the database
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  FIREBASE_PROJECT_ID: "test-project",
  FIREBASE_CLIENT_EMAIL: "test@test-project.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: privateKey,
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_API_SECRET: "test",
  E2E_TEST_API_ENABLED: "true",
  E2E_TEST_TOKEN: "test-e2e-token",
});

// The app logs every request; set TEST_VERBOSE=1 to see it
if (!process.env.TEST_VERBOSE) {
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
}
