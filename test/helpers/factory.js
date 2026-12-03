// Fake data written straight to the test database, so a feature's tests don't depend on other features' routes.
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import User from "../../src/models/User.js";
import Post from "../../src/models/Post.js";
import Media from "../../src/models/Media.js";
import Follow from "../../src/models/Follow.js";
import PostLike from "../../src/models/PostLike.js";
import Comment from "../../src/models/Comment.js";
import Notification from "../../src/models/Notification.js";
import sharp from "sharp";
import { generateAccessToken } from "../../src/modules/auth/token.js";
import { MEDIA_STATUS, POST_ASPECT_RATIOS } from "../../src/utils/postLimits.js";

export const TEST_PASSWORD = "password123";

// Low cost keeps tests fast; login compares the same way at any cost
const passwordHash = bcrypt.hashSync(TEST_PASSWORD, 4);

// A verified user and an Authorization header for them
export const createUser = async (username, overrides = {}) => {
  const user = await User.create({
    username,
    name: `${username} name`,
    email: `${username}@test.dev`,
    password: passwordHash,
    isVerified: true,
    ...overrides,
  });
  return { user, auth: `Bearer ${generateAccessToken(user._id)}` };
};

let mediaCount = 0;

const fakeImage = (owner) => {
  mediaCount += 1;
  return {
    owner,
    url: `https://cdn.test/post-${mediaCount}.webp`,
    publicId: `instagram/posts/post-${mediaCount}`,
    thumbUrl: `https://cdn.test/thumb-${mediaCount}.webp`,
    thumbPublicId: `instagram/posts/thumbs/thumb-${mediaCount}`,
    width: 1080,
    height: 1080,
    aspectRatio: POST_ASPECT_RATIOS.SQUARE,
  };
};

// An uploaded image not yet used by a post, as POST /api/media/images leaves it
export const createPendingMedia = (owner) =>
  Media.create({ ...fakeImage(owner._id), status: MEDIA_STATUS.PENDING });

// A post with one image; createdAt can be set to control feed order
export const createPost = async (author, overrides = {}) => {
  const media = await Media.create({ ...fakeImage(author._id), status: MEDIA_STATUS.ATTACHED });
  const post = await Post.create({
    author: author._id,
    media: [
      {
        media: media._id,
        url: media.url,
        publicId: media.publicId,
        thumbUrl: media.thumbUrl,
        thumbPublicId: media.thumbPublicId,
        width: media.width,
        height: media.height,
      },
    ],
    aspectRatio: POST_ASPECT_RATIOS.SQUARE,
    caption: "a test post",
    ...overrides,
  });
  await User.updateOne({ _id: author._id }, { $inc: { postsCount: 1 } });
  return post;
};

export const follow = async (follower, following) => {
  await Follow.create({ follower: follower._id, following: following._id });
  await User.updateOne({ _id: follower._id }, { $inc: { followingCount: 1 } });
  await User.updateOne({ _id: following._id }, { $inc: { followersCount: 1 } });
};

export const like = async (user, post) => {
  await PostLike.create({ post: post._id, user: user._id });
  await Post.updateOne({ _id: post._id }, { $inc: { likeCount: 1 } });
};

export const comment = async (author, post, text, overrides = {}) => {
  const created = await Comment.create({ post: post._id, author: author._id, text, ...overrides });
  await Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });
  return created;
};

export const notify = (recipient, sender, overrides = {}) =>
  Notification.create({
    recipient: recipient._id,
    sender: sender?._id ?? null,
    type: "post_like",
    title: "New like",
    body: `${sender?.username} liked your post`,
    ...overrides,
  });

// A real image file, so sharp can decode, resize and thumbnail it
export const imageFile = (width = 1200, height = 1200, format = "png") =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    [format]()
    .toBuffer();

export const randomId = () => new mongoose.Types.ObjectId().toString();

// Fire-and-forget work (notifications) finishes shortly after the response
export const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

// Distinct, increasing timestamps so "newest first" order is predictable
export const minutesAgo = (minutes) => new Date(Date.UTC(2026, 0, 1, 12, 0) - minutes * 60_000);
