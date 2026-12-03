// Test data helpers for E2E runs, shared by the test API (routes/e2e.routes.js) and scripts/seed-e2e.js.
// Nothing here is reachable in production: the test API is only mounted when E2E_TEST_API_ENABLED=true.
import crypto from "crypto";
import bcrypt from "bcryptjs";
import * as e2eRepo from "./e2e.repository.js";

export const E2E_CONFIG = {
  // Test data may only be written to a database whose name ends with this
  REQUIRED_DB_SUFFIX: "_e2e",
  USERNAME_PREFIX: "e2e_",
  RUN_ID_MAX_LENGTH: 12,
  USER_SUFFIX_BYTES: 3,
  PASSWORD_BYTES: 12,
  // Lower than real users (12): test users are throwaway and bcrypt is the slowest step
  BCRYPT_ROUNDS: 8,
  // Users left behind by crashed runs are removed after this long
  STALE_RUN_MS: 24 * 60 * 60 * 1000,
};

// Public Cloudinary demo image, so seeded posts show a real picture without uploading.
// The publicIds are fake on purpose: deleting a seeded post can never remove a real upload.
const SEED_IMAGE = {
  url: "https://res.cloudinary.com/demo/image/upload/w_1080,h_1080,c_fill/sample.jpg",
  thumbUrl: "https://res.cloudinary.com/demo/image/upload/w_480,h_640,c_fill/sample.jpg",
  publicId: "e2e-seed/post",
  thumbPublicId: "e2e-seed/post-thumb",
  width: 1080,
  height: 1080,
};

// Users created by the test API look like e2e_<runId>_<random>; the fixed seed user (e2e_user01) never matches
const RUN_USER_PATTERN = /^e2e_[a-z0-9]+_[a-z0-9]+$/;

export const isE2eDatabase = () =>
  e2eRepo.databaseName()?.endsWith(E2E_CONFIG.REQUIRED_DB_SUFFIX) ?? false;

// Lowercase letters and digits only, so it is safe inside a username and a regex
export const normalizeRunId = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, E2E_CONFIG.RUN_ID_MAX_LENGTH);

export const createSeedPost = (user) =>
  e2eRepo.createPostWithImage(user._id, SEED_IMAGE, "Seeded post for E2E tests");

// Removes what tests create for a user (posts, uploads, follows) but keeps the account
export const resetUserContent = (userId) => e2eRepo.removeUserContent(userId);

// A fresh, verified user with a random password; optionally with one post so their feed is not empty
export const createRunUser = async (runId, { withPost = false } = {}) => {
  const suffix = crypto.randomBytes(E2E_CONFIG.USER_SUFFIX_BYTES).toString("hex");
  const username = `${E2E_CONFIG.USERNAME_PREFIX}${runId}_${suffix}`;
  const password = crypto.randomBytes(E2E_CONFIG.PASSWORD_BYTES).toString("base64url");

  const user = await e2eRepo.createUser({
    username,
    email: `${username}@example.com`,
    name: username,
    password: await bcrypt.hash(password, E2E_CONFIG.BCRYPT_ROUNDS),
    isVerified: true,
    postsCount: withPost ? 1 : 0,
  });

  if (withPost) await createSeedPost(user);

  return { id: user._id.toString(), username, email: user.email, password };
};

export const deleteRunUsers = async (runId) =>
  e2eRepo.removeUsersWithContent(
    await e2eRepo.findUserIds(`^${E2E_CONFIG.USERNAME_PREFIX}${runId}_`),
  );

export const deleteStaleRunUsers = async () =>
  e2eRepo.removeUsersWithContent(
    await e2eRepo.findUserIds(RUN_USER_PATTERN, new Date(Date.now() - E2E_CONFIG.STALE_RUN_MS)),
  );
