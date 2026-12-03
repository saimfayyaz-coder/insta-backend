// Notification queries.
import Notification from "../../models/Notification.js";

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

export const removeAllForPost = (type, postId) =>
  Notification.deleteMany({ type, "data.postId": postId.toString() });

export const removeAllForComment = (type, commentId) =>
  Notification.deleteMany({ type, "data.commentId": commentId.toString() });

// ─── Notification list ──────────────────────────────────────────────────────

export const create = (fields) => Notification.create(fields);

// A user's notifications, newest first, with the sender's name
export const findForRecipient = (recipientId) =>
  Notification.find({ recipient: recipientId }).populate("sender", "name").sort({ createdAt: -1 });

// Returns the updated notification, or null when it isn't this user's
export const markRead = (notificationId, recipientId) =>
  Notification.findOneAndUpdate({ _id: notificationId, recipient: recipientId }, { isRead: true }, { new: true });

export const markAllRead = (recipientId) =>
  Notification.updateMany({ recipient: recipientId, isRead: false }, { isRead: true });
