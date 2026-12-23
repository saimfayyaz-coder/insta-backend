// Notification queries.
import Notification from "../../models/Notification.js";
import { afterCursor } from "../../utils/cursor.js";
import { NOTIFICATION_TYPES } from "../../utils/notificationTypes.js";
import { USER_SUMMARY_FIELDS } from "../../utils/userFormatter.js";

// Older types (e.g. test pushes) have no row on the notifications screen
const listed = (recipient) => ({ recipient, type: { $in: Object.values(NOTIFICATION_TYPES) } });

// Whether this sender already notified this recipient about this post since a given time
export const existsForPostSince = async ({ recipient, sender, type, postId, since }) =>
  Boolean(
    await Notification.exists({
      recipient,
      sender,
      type,
      "data.postId": postId.toString(),
      createdAt: { $gt: since },
    }),
  );

export const existsFromSenderSince = async ({ recipient, sender, type, since }) =>
  Boolean(await Notification.exists({ recipient, sender, type, createdAt: { $gt: since } }));

export const removeAllForPost = (type, postId) =>
  Notification.deleteMany({ type, "data.postId": postId.toString() });

export const removeAllForComment = (type, commentId) =>
  Notification.deleteMany({ type, "data.commentId": commentId.toString() });

// ─── Notification list ──────────────────────────────────────────────────────

export const create = (fields) => Notification.create(fields);

// One page, newest first, with each sender's summary; fetches limit + 1 so the caller can tell whether another page exists
export const findPage = (recipientId, cursor, limit) =>
  Notification.find({ ...listed(recipientId), ...(cursor && afterCursor(cursor)) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("sender", USER_SUMMARY_FIELDS);

export const countUnread = (recipientId) => Notification.countDocuments({ ...listed(recipientId), isRead: false });

// After an unlike or unfollow, so the unread dot doesn't point at a hidden row
export const markReadFromSender = ({ recipient, sender, type, postId }) =>
  Notification.updateMany(
    { recipient, sender, type, isRead: false, ...(postId && { "data.postId": postId.toString() }) },
    { isRead: true },
  );

// Returns the updated notification, or null when it isn't this user's
export const markRead = (notificationId, recipientId) =>
  Notification.findOneAndUpdate({ _id: notificationId, recipient: recipientId }, { isRead: true }, { new: true });

export const markAllRead = (recipientId) =>
  Notification.updateMany({ recipient: recipientId, isRead: false }, { isRead: true });
