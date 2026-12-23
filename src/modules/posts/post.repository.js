// Every Post query, grouped by the feature that needs them.
import mongoose from "mongoose";
import Post from "../../models/Post.js";
import { afterCursor } from "../../utils/cursor.js";

// ─── Likes ──────────────────────────────────────────────────────────────────

// Just enough of a post to like it and show its count
const LIKE_FIELDS = "author likeCount hideLikeCount";

// A post whose author account is gone counts as missing, so this returns null for it too
export const findForLike = async (postId) => {
  if (!mongoose.isValidObjectId(postId)) return null;
  const post = await Post.findById(postId).select(LIKE_FIELDS).populate("author", "_id");
  return post?.author ? post : null;
};

// Both return the post after the change
export const incrementLikeCount = (postId) =>
  Post.findByIdAndUpdate(
    postId,
    { $inc: { likeCount: 1 } },
    { returnDocument: "after", projection: LIKE_FIELDS },
  );

// The guard keeps the count from going below zero if it ever drifted; returns null then
export const decrementLikeCount = (postId) =>
  Post.findOneAndUpdate(
    { _id: postId, likeCount: { $gt: 0 } },
    { $inc: { likeCount: -1 } },
    { returnDocument: "after", projection: LIKE_FIELDS },
  );

// ─── Comments ───────────────────────────────────────────────────────────────

// Just enough of a post to list, add or delete its comments
const COMMENT_FIELDS = "author commentCount commentsDisabled";

// A post whose author account is gone counts as missing, so this returns null for it too
export const findForComment = async (postId) => {
  if (!mongoose.isValidObjectId(postId)) return null;
  const post = await Post.findById(postId).select(COMMENT_FIELDS).populate("author", "_id");
  return post?.author ? post : null;
};

// Both return the post after the change
export const incrementCommentCount = (postId) =>
  Post.findByIdAndUpdate(
    postId,
    { $inc: { commentCount: 1 } },
    { returnDocument: "after", projection: COMMENT_FIELDS },
  );

// The guard keeps the count from going below zero if it ever drifted; returns null then
export const decrementCommentCount = (postId) =>
  Post.findOneAndUpdate(
    { _id: postId, commentCount: { $gt: 0 } },
    { $inc: { commentCount: -1 } },
    { returnDocument: "after", projection: COMMENT_FIELDS },
  );

// ─── Posts ──────────────────────────────────────────────────────────────────

const DUPLICATE_KEY_ERROR = 11000;
// What a post card shows about its author
const AUTHOR_FIELDS = "username avatar";

const newestFirst = (query, limit) => query.sort({ createdAt: -1, _id: -1 }).limit(limit + 1);

// Returns null when the same clientRequestId was already used (a racing retry), so the caller can fetch that one
export const create = async (fields) => {
  try {
    return await Post.create(fields);
  } catch (error) {
    if (error.code === DUPLICATE_KEY_ERROR && fields.clientRequestId) return null;
    throw error;
  }
};

// The post an earlier attempt of the same request created
export const findByClientRequestId = (authorId, clientRequestId) =>
  Post.findOne({ author: authorId, clientRequestId });

export const countByAuthorSince = (authorId, since) =>
  Post.countDocuments({ author: authorId, createdAt: { $gt: since } });

// With its author's card fields; null for a bad or unknown id
export const findWithAuthor = (postId) =>
  mongoose.isValidObjectId(postId) ? Post.findById(postId).populate("author", AUTHOR_FIELDS) : null;

export const findById = (postId) => (mongoose.isValidObjectId(postId) ? Post.findById(postId) : null);

// Cover thumbnail of each given post that still exists, by post id
export const findCoverThumbs = async (postIds) => {
  if (postIds.length === 0) return new Map();
  const posts = await Post.find({ _id: { $in: postIds } }).select("media.thumbUrl");
  return new Map(posts.map((post) => [post._id.toString(), post.media[0]?.thumbUrl ?? null]));
};

// One page of a user's posts, newest first; fetches limit + 1 so the caller can tell whether another page exists
export const findAuthorPage = (authorId, cursor, limit) =>
  newestFirst(Post.find({ author: authorId, ...(cursor && afterCursor(cursor)) }), limit);

// One page of posts by any of these authors, newest first, with each author's card fields
export const findFeedPage = (authorIds, cursor, limit) =>
  newestFirst(
    Post.find({ author: { $in: authorIds }, ...(cursor && afterCursor(cursor)) }),
    limit,
  ).populate("author", AUTHOR_FIELDS);

// Returns false when it was already gone
export const removeById = async (postId) => {
  const { deletedCount } = await Post.deleteOne({ _id: postId });
  return deletedCount === 1;
};
