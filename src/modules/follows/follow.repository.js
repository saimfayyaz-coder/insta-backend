// Every Follow query. One document per "follower follows following"; a unique index stops doubles.
import Follow from "../../models/Follow.js";
import { afterCursor } from "../../utils/cursor.js";
import { USER_SUMMARY_FIELDS } from "../../utils/userFormatter.js";

const DUPLICATE_KEY_ERROR = 11000;

// Returns false when the follow already exists (the unique index refused it)
export const create = async (followerId, followingId) => {
  try {
    await Follow.create({ follower: followerId, following: followingId });
    return true;
  } catch (error) {
    if (error.code === DUPLICATE_KEY_ERROR) return false;
    throw error;
  }
};

// Returns false when there was no follow to remove
export const remove = async (followerId, followingId) => {
  const { deletedCount } = await Follow.deleteOne({ follower: followerId, following: followingId });
  return deletedCount > 0;
};

// One page of a follow list, newest first. ownField is the side matching the profile owner
// ("following" lists their followers), otherField is populated with each listed user's summary.
// Fetches limit + 1 so the caller can tell whether another page exists.
export const findPage = (ownField, otherField, userId, cursor, limit) =>
  Follow.find({ [ownField]: userId, ...(cursor && afterCursor(cursor)) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate(otherField, USER_SUMMARY_FIELDS);

// Ids (as strings) of the given users that the viewer follows, in one query
export const findFollowedIds = async (viewerId, userIds) => {
  if (userIds.length === 0) return new Set();
  const follows = await Follow.find({ follower: viewerId, following: { $in: userIds } }).select(
    "following",
  );
  return new Set(follows.map((follow) => follow.following.toString()));
};

// Ids (as strings) of the given users that follow this user, in one query
export const findFollowerIds = async (userId, candidateIds) => {
  if (candidateIds.length === 0) return new Set();
  const follows = await Follow.find({ following: userId, follower: { $in: candidateIds } }).select("follower");
  return new Set(follows.map((follow) => follow.follower.toString()));
};

export const exists = async (followerId, followingId) =>
  Boolean(await Follow.exists({ follower: followerId, following: followingId }));

// Everyone this user follows, as ObjectIds
export const findFollowingIds = (userId) => Follow.find({ follower: userId }).distinct("following");
