// Queries for E2E test data. Touches many collections because deleting a test user removes everything they made.
import mongoose from "mongoose";
import User from "../../models/User.js";
import Post from "../../models/Post.js";
import Media from "../../models/Media.js";
import Follow from "../../models/Follow.js";
import Notification from "../../models/Notification.js";
import Location from "../../models/Location.js";
import SavedLocation from "../../models/SavedLocation.js";
import { MEDIA_STATUS, POST_ASPECT_RATIOS } from "../../utils/postLimits.js";

// Name of the database the server is connected to
export const databaseName = () => mongoose.connection.name;

export const createUser = (fields) => User.create(fields);

// A one-image square post using the given image fields
export const createPostWithImage = async (userId, image, caption) => {
  const media = await Media.create({
    owner: userId,
    ...image,
    aspectRatio: POST_ASPECT_RATIOS.SQUARE,
    status: MEDIA_STATUS.ATTACHED,
  });

  return Post.create({
    author: userId,
    media: [{ media: media._id, ...image }],
    aspectRatio: POST_ASPECT_RATIOS.SQUARE,
    caption,
  });
};

// Ids of users whose username matches, optionally only those created before a cutoff
export const findUserIds = async (usernamePattern, createdBefore = null) => {
  const filter = { username: { $regex: usernamePattern } };
  if (createdBefore) filter.createdAt = { $lt: createdBefore };
  const users = await User.find(filter).select("_id");
  return users.map((user) => user._id);
};

// Removes a user's posts, uploads and follows but keeps the account
export const removeUserContent = async (userId) => {
  await Post.deleteMany({ author: userId });
  await Media.deleteMany({ owner: userId });
  await Follow.deleteMany({ $or: [{ follower: userId }, { following: userId }] });
};

// Deletes the accounts and everything that points at them; returns how many accounts went
export const removeUsersWithContent = async (userIds) => {
  if (userIds.length === 0) return 0;

  await Post.deleteMany({ author: { $in: userIds } });
  await Media.deleteMany({ owner: { $in: userIds } });
  await Follow.deleteMany({
    $or: [{ follower: { $in: userIds } }, { following: { $in: userIds } }],
  });
  await Notification.deleteMany({
    $or: [{ recipient: { $in: userIds } }, { sender: { $in: userIds } }],
  });
  await Location.deleteMany({ userId: { $in: userIds } });
  await SavedLocation.deleteMany({ userId: { $in: userIds } });
  const { deletedCount } = await User.deleteMany({ _id: { $in: userIds } });
  return deletedCount;
};
