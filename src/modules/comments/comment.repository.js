// Every Comment query.
import Comment from "../../models/Comment.js";
import { afterCursor } from "../../utils/cursor.js";
import { USER_SUMMARY_FIELDS } from "../../utils/userFormatter.js";

const DUPLICATE_KEY_ERROR = 11000;

// Returns null when the same clientRequestId was already used (a racing retry), so the caller can fetch that one
export const create = async (fields) => {
  try {
    return await Comment.create(fields);
  } catch (error) {
    if (error.code === DUPLICATE_KEY_ERROR && fields.clientRequestId) return null;
    throw error;
  }
};

// The comment an earlier attempt of the same request created
export const findByClientRequestId = (postId, authorId, clientRequestId) =>
  Comment.findOne({ post: postId, author: authorId, clientRequestId });

// One page of a post's comments, newest first, with each author's summary fields.
// Fetches limit + 1 so the caller can tell whether another page exists.
export const findPage = (postId, cursor, limit) =>
  Comment.find({ post: postId, ...(cursor && afterCursor(cursor)) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("author", USER_SUMMARY_FIELDS);

// A comment on this post, with just its author
export const findAuthorOnPost = (commentId, postId) =>
  Comment.findOne({ _id: commentId, post: postId }).select("author");

// Atomic, so two racing deletes can't both succeed; returns null for the one that lost
// Text of each given comment that still exists, by comment id
export const findTexts = async (commentIds) => {
  if (commentIds.length === 0) return new Map();
  const comments = await Comment.find({ _id: { $in: commentIds } }).select("text");
  return new Map(comments.map((comment) => [comment._id.toString(), comment.text]));
};

export const removeOnPost = (commentId, postId) => Comment.findOneAndDelete({ _id: commentId, post: postId });

export const removeAllForPost = (postId) => Comment.deleteMany({ post: postId });
