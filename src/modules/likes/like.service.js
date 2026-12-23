// The rules for liking posts. No req/res here, and no database queries: those are in the repositories.
import AppError from "../../core/AppError.js";
import { parsePage, toPage } from "../../core/pagination.js";
import { createRateLimiter } from "../../core/rateLimit.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { LIKE_LIMITS } from "../../utils/likeLimits.js";
import { NOTIFICATION_LIMITS, NOTIFICATION_TYPES } from "../../utils/notificationTypes.js";
import { visibleLikeCount } from "../../utils/postFormatter.js";
import { formatUserSummary } from "../../utils/userFormatter.js";
import { getFollowedIds } from "../follows/follow.service.js";
import { createAndSendNotification, markReadFromSender } from "../notifications/notification.service.js";
import { postLiked } from "../notifications/notificationMessages.js";
import * as likeRepo from "./like.repository.js";
import * as postRepo from "../posts/post.repository.js";
import * as notificationRepo from "../notifications/notification.repository.js";

const isLikeToggleRateLimited = createRateLimiter({
  max: LIKE_LIMITS.MAX_TOGGLES_PER_WINDOW,
  windowMs: LIKE_LIMITS.TOGGLE_WINDOW_MS,
});

// ─── Helpers ────────────────────────────────────────────────────────────────

const requirePost = async (postId) => {
  const post = await postRepo.findForLike(postId);
  if (!post) throw new AppError(404, "Post not found", ErrorCodes.POST_NOT_FOUND);
  return post;
};

// Checks shared by like and unlike; the rate limit counts even when the post is missing
const loadPostForToggle = async (userId, postId) => {
  if (isLikeToggleRateLimited(userId)) {
    throw new AppError(429, "Too many likes, try again later", ErrorCodes.RATE_LIMITED);
  }
  return requirePost(postId);
};

// What like and unlike answer with. updated is the post after its count changed, when it did.
const likeState = (message, { post, updated, viewerId, isLiked }) => ({
  message,
  data: {
    postId: post._id.toString(),
    isLiked,
    likeCount: visibleLikeCount(
      { author: post.author, hideLikeCount: post.hideLikeCount, likeCount: (updated || post).likeCount },
      viewerId,
    ),
  },
});

// Tells the author about a new like; liking, unliking and liking again sends one push, not three
const notifyPostLiked = async ({ post, liker }) => {
  if (post.author._id.equals(liker._id)) return;

  const alreadyNotified = await notificationRepo.existsForPostSince({
    recipient: post.author._id,
    sender: liker._id,
    type: NOTIFICATION_TYPES.POST_LIKE,
    postId: post._id,
    since: new Date(Date.now() - NOTIFICATION_LIMITS.LIKE_DEDUPE_MS),
  });
  if (alreadyNotified) return;

  await createAndSendNotification({
    recipient: post.author._id,
    sender: liker._id,
    ...postLiked({ post, liker }),
  });
};

// ─── Used by the like routes ────────────────────────────────────────────────

// Liking a post you already like just returns the current state
export const likePost = async (viewer, postId) => {
  const post = await loadPostForToggle(viewer._id, postId);

  const created = await likeRepo.create(post._id, viewer._id);
  if (!created) {
    return likeState("Already liked", { post, viewerId: viewer._id, isLiked: true });
  }

  const updated = await postRepo.incrementLikeCount(post._id);

  // The like is saved; a failed push must not fail the request, so it isn't awaited
  notifyPostLiked({ post, liker: viewer }).catch((error) =>
    console.error("Like notification error:", error),
  );

  return likeState("Liked", { post, updated, viewerId: viewer._id, isLiked: true });
};

// Unliking a post you don't like just returns the current state
export const unlikePost = async (viewer, postId) => {
  const post = await loadPostForToggle(viewer._id, postId);

  const removed = await likeRepo.remove(post._id, viewer._id);
  if (!removed) {
    return likeState("Not liked", { post, viewerId: viewer._id, isLiked: false });
  }

  const updated = await postRepo.decrementLikeCount(post._id);
  await markReadFromSender({
    recipient: post.author._id,
    sender: viewer._id,
    type: NOTIFICATION_TYPES.POST_LIKE,
    postId: post._id,
  });
  return likeState("Unliked", { post, updated, viewerId: viewer._id, isLiked: false });
};

// People who liked a post, newest first, each with the viewer's follow state
export const getLikers = async (viewerId, postId, query) => {
  const post = await requirePost(postId);
  const { limit, cursor } = parsePage(query, LIKE_LIMITS);

  const { page, nextCursor } = toPage(await likeRepo.findPage(post._id, cursor, limit), limit);
  // Likes from deleted accounts are skipped
  const users = page.map((like) => like.user).filter(Boolean);
  const followedIds = await getFollowedIds(
    viewerId,
    users.map((user) => user._id),
  );

  return {
    users: users.map((user) => formatUserSummary(user, followedIds.has(user._id.toString()))),
    nextCursor,
  };
};

// ─── Used by other features (posts) ─────────────────────────────────────────

export const getLikedPostIds = (viewerId, postIds) => likeRepo.findLikedPostIds(viewerId, postIds);

export const hasLikedPost = (viewerId, postId) => likeRepo.exists(viewerId, postId);

// Removes the likes and like notifications of a deleted post
export const deleteLikesForPost = async (postId) => {
  await likeRepo.removeAllForPost(postId);
  await notificationRepo.removeAllForPost(NOTIFICATION_TYPES.POST_LIKE, postId);
};
