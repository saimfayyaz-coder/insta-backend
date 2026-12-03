// The rules for following people. No req/res here, and no database queries: those are in the repositories.
import AppError from "../../core/AppError.js";
import { parsePage, toPage } from "../../core/pagination.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { FOLLOW_LIMITS } from "../../utils/followLimits.js";
import { formatUserSummary } from "../../utils/userFormatter.js";
import * as followRepo from "./follow.repository.js";
import * as userRepo from "../users/user.repository.js";

const userNotFound = () => new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

const followState = (message, target, isFollowing) => ({
  message,
  data: {
    userId: target._id.toString(),
    isFollowing,
    followersCount: target.followersCount || 0,
  },
});

// ─── Used by the follow routes ──────────────────────────────────────────────

// Following someone you already follow just returns the current state
export const followUser = async (viewer, userId) => {
  if (viewer._id.equals(userId)) {
    throw new AppError(400, "You can't follow yourself", ErrorCodes.CANNOT_FOLLOW_SELF);
  }

  const target = await userRepo.findFollowTarget(userId);
  if (!target) throw userNotFound();

  const created = await followRepo.create(viewer._id, target._id);
  if (!created) return followState("Already following", target, true);

  const updated = await userRepo.incrementFollowersCount(target._id);
  await userRepo.incrementFollowingCount(viewer._id);

  return followState("Followed", updated || target, true);
};

// Unfollowing someone you don't follow just returns the current state
export const unfollowUser = async (viewer, userId) => {
  const target = await userRepo.findFollowTarget(userId);
  if (!target) throw userNotFound();

  const removed = await followRepo.remove(viewer._id, target._id);
  if (!removed) return followState("Not following", target, false);

  const updated = await userRepo.decrementFollowersCount(target._id);
  await userRepo.decrementFollowingCount(viewer._id);

  return followState("Unfollowed", updated || target, false);
};

// Followers and following share this; ownField is the side matching the profile owner
const listFollows = (ownField, otherField) => async (viewerId, userId, query) => {
  if (!(await userRepo.existsById(userId))) throw userNotFound();
  const { limit, cursor } = parsePage(query, FOLLOW_LIMITS);

  const { page, nextCursor } = toPage(
    await followRepo.findPage(ownField, otherField, userId, cursor, limit),
    limit,
  );
  // Accounts deleted since the follow are skipped
  const users = page.map((follow) => follow[otherField]).filter(Boolean);
  const followedIds = await getFollowedIds(
    viewerId,
    users.map((user) => user._id),
  );

  return {
    users: users.map((user) => formatUserSummary(user, followedIds.has(user._id.toString()))),
    nextCursor,
  };
};

export const getFollowers = listFollows("following", "follower");
export const getFollowing = listFollows("follower", "following");

// ─── Used by other features (users, likes, posts) ───────────────────────────

// Ids (as strings) of the given users that the viewer follows, in one query
export const getFollowedIds = (viewerId, userIds) => followRepo.findFollowedIds(viewerId, userIds);

export const isFollowingUser = (viewerId, userId) => followRepo.exists(viewerId, userId);

// Everyone this user follows, as ObjectIds (the home feed is built from these)
export const getFollowingIds = (userId) => followRepo.findFollowingIds(userId);
