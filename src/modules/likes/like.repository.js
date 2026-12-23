// Every PostLike query. One document per "user likes post"; a unique index stops double likes.
import PostLike from "../../models/PostLike.js";
import { afterCursor } from "../../utils/cursor.js";
import { USER_SUMMARY_FIELDS } from "../../utils/userFormatter.js";

const DUPLICATE_KEY_ERROR = 11000;

// Returns false when the user already liked the post (the unique index refused it)
export const create = async (postId, userId) => {
  try {
    await PostLike.create({ post: postId, user: userId });
    return true;
  } catch (error) {
    if (error.code === DUPLICATE_KEY_ERROR) return false;
    throw error;
  }
};

// Returns false when there was no like to remove
export const remove = async (postId, userId) => {
  const { deletedCount } = await PostLike.deleteOne({ post: postId, user: userId });
  return deletedCount > 0;
};

// One page of a post's likes, newest first, with each liker's summary fields.
// Fetches limit + 1 so the caller can tell whether another page exists.
export const findPage = (postId, cursor, limit) =>
  PostLike.find({ post: postId, ...(cursor && afterCursor(cursor)) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("user", USER_SUMMARY_FIELDS);

// Ids (as strings) of the given posts that the viewer liked, in one query
export const findLikedPostIds = async (viewerId, postIds) => {
  if (postIds.length === 0) return new Set();
  const likes = await PostLike.find({ user: viewerId, post: { $in: postIds } }).select("post");
  return new Set(likes.map((like) => like.post.toString()));
};

// "postId:userId" keys of the given likes that still exist, in one query
export const findExistingLikeKeys = async (pairs) => {
  if (pairs.length === 0) return new Set();
  const likes = await PostLike.find({ $or: pairs.map(({ postId, userId }) => ({ post: postId, user: userId })) }).select(
    "post user",
  );
  return new Set(likes.map((like) => `${like.post}:${like.user}`));
};

export const exists = async (viewerId, postId) =>
  Boolean(await PostLike.exists({ user: viewerId, post: postId }));

export const removeAllForPost = (postId) => PostLike.deleteMany({ post: postId });
