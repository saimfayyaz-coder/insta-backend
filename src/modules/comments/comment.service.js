// The rules for comments. No req/res here, and no database queries: those are in the repositories.
import mongoose from "mongoose";
import AppError from "../../core/AppError.js";
import { parsePage, toPage } from "../../core/pagination.js";
import { createRateLimiter } from "../../core/rateLimit.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { COMMENT_LIMITS, COMMENT_NOTIFICATION_TYPES } from "../../utils/commentLimits.js";
import { formatCommentResponse } from "../../utils/commentFormatter.js";
import { createAndSendNotification } from "../notifications/notification.service.js";
import { readClientRequestId, readCommentText } from "./comment.validation.js";
import * as commentRepo from "./comment.repository.js";
import * as postRepo from "../posts/post.repository.js";
import * as notificationRepo from "../notifications/notification.repository.js";

const isCommentRateLimited = createRateLimiter({
  max: COMMENT_LIMITS.MAX_COMMENTS_PER_WINDOW,
  windowMs: COMMENT_LIMITS.WINDOW_MS,
});

// ─── Helpers ────────────────────────────────────────────────────────────────

const requirePost = async (postId) => {
  const post = await postRepo.findForComment(postId);
  if (!post) throw new AppError(404, "Post not found", ErrorCodes.POST_NOT_FOUND);
  return post;
};

// What add answers with; status 201 for a new comment, 200 for a retry
const createdComment = (status, message, { comment, post, author, commentCount }) => ({
  status,
  message,
  data: {
    comment: formatCommentResponse(comment, {
      author,
      postAuthorId: post.author._id,
      viewerId: author._id,
    }),
    commentCount,
  },
});

const retriedComment = (comment, post, author) =>
  createdComment(200, "Comment already added", { comment, post, author, commentCount: post.commentCount });

const deletedComment = (commentId, post, commentCount) => ({
  commentId: commentId.toString(),
  postId: post._id.toString(),
  commentCount,
});

const formatPreview = (text) =>
  text.length > COMMENT_LIMITS.NOTIFICATION_PREVIEW_LENGTH
    ? `${text.slice(0, COMMENT_LIMITS.NOTIFICATION_PREVIEW_LENGTH - 1).trimEnd()}…`
    : text;

// Tells the post author about a new comment
const notifyPostCommented = async ({ post, comment, commenter }) => {
  if (post.author._id.equals(commenter._id)) return;

  await createAndSendNotification({
    recipient: post.author._id,
    sender: commenter._id,
    type: COMMENT_NOTIFICATION_TYPES.POST_COMMENT,
    title: "New comment",
    body: `${commenter.username} commented: "${formatPreview(comment.text)}"`,
    data: {
      type: COMMENT_NOTIFICATION_TYPES.POST_COMMENT,
      postId: post._id.toString(),
      commentId: comment._id.toString(),
    },
  });
};

// ─── Used by the comment routes ─────────────────────────────────────────────

// Comments on a post, newest first
export const getComments = async (viewerId, postId, query) => {
  const post = await requirePost(postId);

  // Like Instagram, turning comments off hides them from everyone but the post author
  if (post.commentsDisabled && !post.author._id.equals(viewerId)) {
    return {
      message: "Comments are turned off",
      data: { comments: [], nextCursor: null, commentCount: post.commentCount, commentsDisabled: true },
    };
  }

  const { limit, cursor } = parsePage(query, COMMENT_LIMITS);
  const { page, nextCursor } = toPage(await commentRepo.findPage(post._id, cursor, limit), limit);

  return {
    message: "Comments fetched",
    data: {
      // Comments from deleted accounts are skipped
      comments: page
        .filter((comment) => comment.author)
        .map((comment) => formatCommentResponse(comment, { postAuthorId: post.author._id, viewerId })),
      nextCursor,
      commentCount: post.commentCount,
      commentsDisabled: post.commentsDisabled,
    },
  };
};

export const addComment = async (viewer, postId, body) => {
  const post = await requirePost(postId);
  const clientRequestId = readClientRequestId(body);

  // A retry after a lost response gets the comment that was already created,
  // checked first so a rate limit or comments turned off since can't refuse it
  if (clientRequestId) {
    const existing = await commentRepo.findByClientRequestId(post._id, viewer._id, clientRequestId);
    if (existing) return retriedComment(existing, post, viewer);
  }

  if (isCommentRateLimited(viewer._id)) {
    throw new AppError(429, "Too many comments, try again later", ErrorCodes.RATE_LIMITED);
  }
  if (post.commentsDisabled) {
    throw new AppError(403, "Comments are disabled for this post", ErrorCodes.COMMENTS_DISABLED);
  }

  const { text, mentions } = readCommentText(body);

  const comment = await commentRepo.create({
    post: post._id,
    author: viewer._id,
    text,
    mentions,
    clientRequestId,
  });
  if (!comment) {
    // Two identical requests raced; return the one that won
    const existing = await commentRepo.findByClientRequestId(post._id, viewer._id, clientRequestId);
    if (existing) return retriedComment(existing, post, viewer);
    throw new Error("Duplicate comment request but no existing comment found");
  }

  const updated = await postRepo.incrementCommentCount(post._id);

  // The comment is saved; a failed push must not fail the request, so it isn't awaited
  notifyPostCommented({ post, comment, commenter: viewer }).catch((error) =>
    console.error("Comment notification error:", error),
  );

  return createdComment(201, "Comment added", {
    comment,
    post,
    author: viewer,
    commentCount: updated?.commentCount ?? post.commentCount + 1,
  });
};

// The comment's author or the post's author may delete it
export const deleteComment = async (viewerId, postId, commentId) => {
  const post = await requirePost(postId);

  if (!mongoose.isValidObjectId(commentId)) {
    throw new AppError(404, "Comment not found", ErrorCodes.COMMENT_NOT_FOUND);
  }

  const comment = await commentRepo.findAuthorOnPost(commentId, post._id);
  // Already gone, e.g. a retry after a lost response: deleting is done, so report the current count
  if (!comment) return deletedComment(commentId, post, post.commentCount);

  const isCommentAuthor = comment.author.equals(viewerId);
  const isPostAuthor = post.author._id.equals(viewerId);
  if (!isCommentAuthor && !isPostAuthor) {
    throw new AppError(403, "You cannot delete this comment", ErrorCodes.FORBIDDEN);
  }

  const deleted = await commentRepo.removeOnPost(comment._id, post._id);
  // A racing request deleted it first and already lowered the count
  if (!deleted) return deletedComment(comment._id, post, post.commentCount);

  const updated = await postRepo.decrementCommentCount(post._id);

  notificationRepo
    .removeAllForComment(COMMENT_NOTIFICATION_TYPES.POST_COMMENT, comment._id)
    .catch((error) => console.error("Delete comment notification error:", error));

  return deletedComment(comment._id, post, updated?.commentCount ?? 0);
};

// ─── Used by other features (posts) ─────────────────────────────────────────

// Removes the comments and comment notifications of a deleted post
export const deleteCommentsForPost = async (postId) => {
  await commentRepo.removeAllForPost(postId);
  await notificationRepo.removeAllForPost(COMMENT_NOTIFICATION_TYPES.POST_COMMENT, postId);
};
