// The rules for posts. No req/res here, and no database queries: those are in the repositories.
import AppError from "../../core/AppError.js";
import { parsePage, toPage } from "../../core/pagination.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { POST_LIMITS } from "../../utils/postLimits.js";
import { parseCaption } from "../../utils/caption.js";
import { formatPostResponse } from "../../utils/postFormatter.js";
import { deleteManyFromCloudinary } from "../../integrations/images.js";
import { deleteLikesForPost, getLikedPostIds, hasLikedPost } from "../likes/like.service.js";
import { deleteCommentsForPost } from "../comments/comment.service.js";
import { getFollowingIds } from "../follows/follow.service.js";
import * as postRepo from "./post.repository.js";
import * as userRepo from "../users/user.repository.js";
import * as mediaRepo from "../media/media.repository.js";

const HOUR_MS = 60 * 60 * 1000;

const postNotFound = () => new AppError(404, "Post not found", ErrorCodes.POST_NOT_FOUND);

// The viewer's like state for a page of posts, in one query
const formatPage = async (posts, viewerId, author) => {
  const likedIds = await getLikedPostIds(
    viewerId,
    posts.map((post) => post._id),
  );
  return posts.map((post) =>
    formatPostResponse(post, { author, viewerId, isLiked: likedIds.has(post._id.toString()) }),
  );
};

// A retry of the create that made this post: answered with the post as it is now
const alreadyCreated = async (post, viewer) => ({
  status: 200,
  message: "Post already created",
  post: formatPostResponse(post, {
    author: viewer,
    viewerId: viewer._id,
    isLiked: await hasLikedPost(viewer._id, post._id),
  }),
});

// ─── Used by the post routes ────────────────────────────────────────────────

// input is what post.validation's readCreatePost returned
export const createPost = async (viewer, input) => {
  const { mediaIds, aspectRatio, caption, location, altTexts, clientRequestId } = input;

  // A retry after a lost response gets the post that was already made
  if (clientRequestId) {
    const existing = await postRepo.findByClientRequestId(viewer._id, clientRequestId);
    if (existing) return alreadyCreated(existing, viewer);
  }

  const recentPosts = await postRepo.countByAuthorSince(viewer._id, new Date(Date.now() - HOUR_MS));
  if (recentPosts >= POST_LIMITS.MAX_POSTS_PER_HOUR) {
    throw new AppError(429, "Too many posts, try again later", ErrorCodes.RATE_LIMITED);
  }

  const mediaDocs = await mediaRepo.findPendingOwned(mediaIds, viewer._id);
  if (mediaDocs.length !== mediaIds.length) {
    throw new AppError(400, "Some images are missing or already used", ErrorCodes.MEDIA_NOT_FOUND);
  }
  if (mediaDocs.some((item) => item.aspectRatio !== aspectRatio)) {
    throw new AppError(400, "Images do not match the post shape", ErrorCodes.INVALID_ASPECT_RATIO);
  }

  const mediaById = new Map(mediaDocs.map((item) => [item._id.toString(), item]));
  const { hashtags, mentions } = parseCaption(caption);

  const post = await postRepo.create({
    author: viewer._id,
    // In the order the app sent them
    media: mediaIds.map((id, index) => {
      const item = mediaById.get(id);
      return {
        media: item._id,
        url: item.url,
        publicId: item.publicId,
        thumbUrl: item.thumbUrl,
        thumbPublicId: item.thumbPublicId,
        width: item.width,
        height: item.height,
        altText: (altTexts[index] || "").trim(),
      };
    }),
    aspectRatio,
    caption: caption.trim(),
    hashtags,
    mentions,
    location: location.trim(),
    clientRequestId,
  });
  if (!post) {
    // Two identical requests raced; return the one that won
    const existing = await postRepo.findByClientRequestId(viewer._id, clientRequestId);
    if (existing) return alreadyCreated(existing, viewer);
    throw new Error("Duplicate post request but no existing post found");
  }

  await mediaRepo.markAttached(mediaIds);
  await userRepo.incrementPostsCount(viewer._id);

  return {
    status: 201,
    message: "Post created",
    post: formatPostResponse(post, { author: viewer, viewerId: viewer._id }),
  };
};

// One user's posts, newest first (the profile grid)
export const getUserPosts = async (viewerId, userId, query) => {
  const author = await userRepo.findPostAuthor(userId);
  if (!author) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  const { limit, cursor } = parsePage(query, POST_LIMITS);
  const { page, nextCursor } = toPage(await postRepo.findAuthorPage(author._id, cursor, limit), limit);

  return { posts: await formatPage(page, viewerId, author), nextCursor };
};

// Posts from the people the user follows plus their own, newest first
export const getFeed = async (viewerId, query) => {
  const { limit, cursor } = parsePage(query, POST_LIMITS);
  const followingIds = await getFollowingIds(viewerId);

  const { page, nextCursor } = toPage(
    await postRepo.findFeedPage([...followingIds, viewerId], cursor, limit),
    limit,
  );

  return {
    // Posts whose author account is gone are skipped
    posts: await formatPage(
      page.filter((post) => post.author),
      viewerId,
    ),
    nextCursor,
  };
};

export const getPost = async (viewerId, postId) => {
  const post = await postRepo.findWithAuthor(postId);
  if (!post || !post.author) throw postNotFound();

  return formatPostResponse(post, {
    viewerId,
    isLiked: await hasLikedPost(viewerId, post._id),
  });
};

// Only the author may delete; the post's images, likes and comments go with it
export const deletePost = async (viewerId, postId) => {
  const post = await postRepo.findById(postId);
  if (!post) throw postNotFound();
  if (!post.author.equals(viewerId)) {
    throw new AppError(403, "You can only delete your own posts", ErrorCodes.FORBIDDEN);
  }

  // Database first so the post disappears even if image cleanup fails
  const removed = await postRepo.removeById(post._id);
  if (removed) {
    await userRepo.decrementPostsCount(viewerId);
    await mediaRepo.removeByIds(post.media.map((item) => item.media));
    await deleteLikesForPost(post._id);
    await deleteCommentsForPost(post._id);
    await deleteManyFromCloudinary(post.media.flatMap((item) => [item.publicId, item.thumbPublicId]));
  }
};
