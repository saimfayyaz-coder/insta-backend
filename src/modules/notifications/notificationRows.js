// Rows of the notifications screen, built from one page of saved notifications.
import mongoose from "mongoose";
import { NOTIFICATION_TYPES } from "../../utils/notificationTypes.js";
import { formatUserSummary } from "../../utils/userFormatter.js";
import * as commentRepo from "../comments/comment.repository.js";
import * as followRepo from "../follows/follow.repository.js";
import * as likeRepo from "../likes/like.repository.js";
import * as postRepo from "../posts/post.repository.js";

const isId = (value) => typeof value === "string" && mongoose.isValidObjectId(value);
const unique = (values) => [...new Set(values)];
const likeKey = (postId, userId) => `${postId}:${userId}`;

const isWellFormed = (notification) => {
  const { type, data = {}, sender } = notification;
  if (!sender) return false;
  switch (type) {
    case NOTIFICATION_TYPES.POST_LIKE:
      return isId(data.postId);
    case NOTIFICATION_TYPES.POST_COMMENT:
      return isId(data.postId) && isId(data.commentId);
    case NOTIFICATION_TYPES.USER_FOLLOW:
      return true;
    default:
      return false;
  }
};

// An unlike or unfollow hides the row instead of deleting it, so the push limits still apply
export const buildNotificationRows = async (recipientId, notifications) => {
  const rows = notifications.filter(isWellFormed);
  const ofType = (type) => rows.filter((row) => row.type === type);
  const likes = ofType(NOTIFICATION_TYPES.POST_LIKE);
  const comments = ofType(NOTIFICATION_TYPES.POST_COMMENT);
  const follows = ofType(NOTIFICATION_TYPES.USER_FOLLOW);

  const [likeKeys, followerIds, followedIds, thumbs, commentTexts] = await Promise.all([
    likeRepo.findExistingLikeKeys(likes.map((row) => ({ postId: row.data.postId, userId: row.sender._id }))),
    followRepo.findFollowerIds(recipientId, follows.map((row) => row.sender._id)),
    followRepo.findFollowedIds(recipientId, unique(rows.map((row) => row.sender._id.toString()))),
    postRepo.findCoverThumbs(unique([...likes, ...comments].map((row) => row.data.postId))),
    commentRepo.findTexts(comments.map((row) => row.data.commentId)),
  ]);

  const isLive = ({ type, data, sender }) => {
    switch (type) {
      case NOTIFICATION_TYPES.POST_LIKE:
        return thumbs.has(data.postId) && likeKeys.has(likeKey(data.postId, sender._id));
      case NOTIFICATION_TYPES.POST_COMMENT:
        return thumbs.has(data.postId) && commentTexts.has(data.commentId);
      default:
        return followerIds.has(sender._id.toString());
    }
  };

  return rows.filter(isLive).map((row) => ({
    id: row._id.toString(),
    type: row.type,
    isRead: row.isRead,
    createdAt: row.createdAt,
    sender: formatUserSummary(row.sender, followedIds.has(row.sender._id.toString())),
    post: row.data.postId ? { id: row.data.postId, thumbUrl: thumbs.get(row.data.postId) } : null,
    comment: row.data.commentId ? { id: row.data.commentId, text: commentTexts.get(row.data.commentId) } : null,
  }));
};
