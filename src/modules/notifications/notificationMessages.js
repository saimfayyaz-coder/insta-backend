import { NOTIFICATION_CHANNELS, NOTIFICATION_LIMITS, NOTIFICATION_TYPES } from "../../utils/notificationTypes.js";

const preview = (text) =>
  text.length > NOTIFICATION_LIMITS.COMMENT_PREVIEW_LENGTH
    ? `${text.slice(0, NOTIFICATION_LIMITS.COMMENT_PREVIEW_LENGTH - 1).trimEnd()}…`
    : text;

const senderData = (sender) => ({
  senderId: sender._id.toString(),
  senderUsername: sender.username,
});

// A newer push with the same tag replaces the older one on the phone
export const postLiked = ({ post, liker }) => ({
  type: NOTIFICATION_TYPES.POST_LIKE,
  title: "New like",
  body: `${liker.username} liked your post`,
  data: { type: NOTIFICATION_TYPES.POST_LIKE, postId: post._id.toString(), ...senderData(liker) },
  android: { channelId: NOTIFICATION_CHANNELS.LIKES, tag: `like:${post._id}` },
});

export const postCommented = ({ post, comment, commenter }) => ({
  type: NOTIFICATION_TYPES.POST_COMMENT,
  title: "New comment",
  body: `${commenter.username} commented: "${preview(comment.text)}"`,
  data: {
    type: NOTIFICATION_TYPES.POST_COMMENT,
    postId: post._id.toString(),
    commentId: comment._id.toString(),
    ...senderData(commenter),
  },
  android: { channelId: NOTIFICATION_CHANNELS.COMMENTS, tag: `comment:${comment._id}` },
});

export const userFollowed = ({ follower }) => ({
  type: NOTIFICATION_TYPES.USER_FOLLOW,
  title: "New follower",
  body: `${follower.username} started following you`,
  data: { type: NOTIFICATION_TYPES.USER_FOLLOW, ...senderData(follower) },
  android: { channelId: NOTIFICATION_CHANNELS.FOLLOWS, tag: `follow:${follower._id}` },
});
