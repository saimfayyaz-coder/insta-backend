// Saving notifications and pushing them to the recipient's phone.
import AppError from "../../core/AppError.js";
import { parsePage, toPage } from "../../core/pagination.js";
import { decodeCursor } from "../../utils/cursor.js";
import { sendPush } from "../../integrations/push.js";
import * as notificationRepo from "./notification.repository.js";
import * as userRepo from "../users/user.repository.js";
import { buildNotificationRows } from "./notificationRows.js";
import { NOTIFICATION_CHANNELS, NOTIFICATION_LIMITS } from "../../utils/notificationTypes.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";

// Firebase returns these once the app is uninstalled or the token is replaced
const DEAD_TOKEN_ERRORS = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const pushToUser = async (recipient, { title, body, data = {}, android }) => {
  const deviceToken = await userRepo.findDeviceToken(recipient);
  if (!deviceToken) return false;

  try {
    await sendPush({ token: deviceToken, title, body, data, android });
    return true;
  } catch (error) {
    console.error("FCM notification failed:", error);
    if (DEAD_TOKEN_ERRORS.has(error?.code)) {
      await userRepo.clearDeviceToken(recipient, deviceToken);
    }
    return false;
  }
};

// A failed push is only logged; the saved notification still stands
export const createAndSendNotification = async ({ recipient, sender = null, type, title, body, data = {}, android }) => {
  const notification = await notificationRepo.create({ recipient, sender, type, title, body, data });
  await pushToUser(recipient, { title, body, data, android });
  return notification;
};

// ─── Used by the notification routes ────────────────────────────────────────

// Hidden rows can leave a page short, so a few more pages are read to fill it
export const getNotifications = async (userId, query) => {
  const { limit, cursor } = parsePage(query, NOTIFICATION_LIMITS);
  const notifications = [];
  let after = cursor;
  let nextCursor = null;
  for (let round = 0; round < NOTIFICATION_LIMITS.FILL_ROUNDS; round += 1) {
    const result = toPage(await notificationRepo.findPage(userId, after, limit), limit);
    notifications.push(...(await buildNotificationRows(userId, result.page)));
    nextCursor = result.nextCursor;
    if (!nextCursor || notifications.length >= limit) break;
    after = decodeCursor(nextCursor);
  }
  return { notifications, nextCursor };
};

export const getUnreadCount = async (userId) => ({ count: await notificationRepo.countUnread(userId) });

export const markAsRead = async (userId, notificationId) => {
  const notification = await notificationRepo.markRead(notificationId, userId);
  if (!notification) throw new AppError(404, "Notification not found", null);
  return notification;
};

export const markAllAsRead = (userId) => notificationRepo.markAllRead(userId);

// ─── Used by other features (likes, follows) ────────────────────────────────

export const markReadFromSender = (fields) => notificationRepo.markReadFromSender(fields);

export const sendTestPush = async (userId) => {
  const sent = await pushToUser(userId, {
    title: "Test notification",
    body: "Push notifications are working",
    data: { type: "test" },
    android: { channelId: NOTIFICATION_CHANNELS.GENERAL },
  });
  if (!sent) throw new AppError(400, "No phone is registered for push notifications", ErrorCodes.DEVICE_TOKEN_NOT_FOUND);
};
