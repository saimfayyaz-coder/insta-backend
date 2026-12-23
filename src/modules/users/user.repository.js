// User queries. Grouped by the feature that needs them.
import mongoose from "mongoose";
import User from "../../models/User.js";
import { USER_SUMMARY_FIELDS } from "../../utils/userFormatter.js";

// ─── Follow counts ──────────────────────────────────────────────────────────

// The user being followed, with just their follower count; null for a bad or unknown id
export const findFollowTarget = (userId) =>
  mongoose.isValidObjectId(userId) ? User.findById(userId).select("followersCount") : null;

export const existsById = async (userId) =>
  mongoose.isValidObjectId(userId) && Boolean(await User.exists({ _id: userId }));

// Both return the user (follower count only) after the change
export const incrementFollowersCount = (userId) =>
  User.findByIdAndUpdate(
    userId,
    { $inc: { followersCount: 1 } },
    { returnDocument: "after", projection: "followersCount" },
  );

// The guard keeps the count from going below zero if it ever drifted; returns null then
export const decrementFollowersCount = (userId) =>
  User.findOneAndUpdate(
    { _id: userId, followersCount: { $gt: 0 } },
    { $inc: { followersCount: -1 } },
    { returnDocument: "after", projection: "followersCount" },
  );

export const incrementFollowingCount = (userId) =>
  User.updateOne({ _id: userId }, { $inc: { followingCount: 1 } });

export const decrementFollowingCount = (userId) =>
  User.updateOne({ _id: userId, followingCount: { $gt: 0 } }, { $inc: { followingCount: -1 } });

// ─── Posts ──────────────────────────────────────────────────────────────────

// A post author with what a post card shows; null for a bad or unknown id
export const findPostAuthor = (userId) =>
  mongoose.isValidObjectId(userId) ? User.findById(userId).select("username avatar") : null;

export const incrementPostsCount = (userId) =>
  User.updateOne({ _id: userId }, { $inc: { postsCount: 1 } });

// The guard keeps the count from going below zero if it ever drifted
export const decrementPostsCount = (userId) =>
  User.updateOne({ _id: userId, postsCount: { $gt: 0 } }, { $inc: { postsCount: -1 } });

// ─── Notifications ──────────────────────────────────────────────────────────

// The phone to push to, or null
export const findDeviceToken = async (userId) => (await User.findById(userId))?.deviceToken ?? null;

// A phone belongs to one account at a time
export const releaseDeviceToken = (token, exceptUserId) =>
  User.updateMany({ deviceToken: token, _id: { $ne: exceptUserId } }, { deviceToken: null });

// Matches the token too, so one registered meanwhile is kept
export const clearDeviceToken = (userId, token) =>
  User.updateOne({ _id: userId, deviceToken: token }, { deviceToken: null });

// ─── Profiles ───────────────────────────────────────────────────────────────

export const findById = (userId) => User.findById(userId);

export const findByUsername = (username) => User.findOne({ username });

export const isUsernameTakenByOther = async (username, userId) =>
  Boolean(await User.findOne({ username, _id: { $ne: userId } }));

// Saves changes made to a user document the service loaded
export const save = (user) => user.save();

// Usernames starting with the pattern, or names containing it; most followed first, never the viewer
export const search = (pattern, viewerId, limit) =>
  User.find({
    _id: { $ne: viewerId },
    $or: [
      { username: { $regex: `^${pattern}`, $options: "i" } },
      { name: { $regex: pattern, $options: "i" } },
    ],
  })
    .select(USER_SUMMARY_FIELDS)
    .sort({ followersCount: -1, username: 1 })
    .limit(limit);

// ─── Auth ───────────────────────────────────────────────────────────────────

export const create = (fields) => User.create(fields);

export const findByEmail = (email) => User.findOne({ email });

// By email or by username, whichever the person typed
export const findByIdentifier = (identifier, isEmail) =>
  User.findOne(isEmail ? { email: identifier } : { username: identifier });

// Same, including the password hash (which is never loaded otherwise)
export const findByIdentifierWithPassword = (identifier, isEmail) =>
  findByIdentifier(identifier, isEmail).select("+password");

export const findByEmailWithOtp = (email) => User.findOne({ email }).select("+otp");

// Including the stored refresh token (which is never loaded otherwise)
export const findByIdWithRefreshToken = (userId) => User.findById(userId).select("+refreshToken");

export const clearSessionTokens = (userId) =>
  User.findByIdAndUpdate(userId, { refreshToken: null, deviceToken: null });
