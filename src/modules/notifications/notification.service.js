// Saving notifications and pushing them to the recipient's phone.
import AppError from "../../core/AppError.js";
import { sendPush } from "../../integrations/push.js";
import * as notificationRepo from "./notification.repository.js";
import * as userRepo from "../users/user.repository.js";

// Saves the notification, then pushes it if the recipient has a device; a failed push is only logged
export const createAndSendNotification = async ({ recipient, sender = null, type, title, body, data = {} }) => {
  const notification = await notificationRepo.create({ recipient, sender, type, title, body, data });

  const deviceToken = await userRepo.findDeviceToken(recipient);
  if (!deviceToken) return notification;

  try {
    await sendPush({ token: deviceToken, title, body, data });
    console.log("FCM notification sent successfully");
  } catch (error) {
    console.error("FCM notification failed:", error);
  }

  return notification;
};

// ─── Used by the notification routes ────────────────────────────────────────

export const getNotifications = (userId) => notificationRepo.findForRecipient(userId);

export const markAsRead = async (userId, notificationId) => {
  const notification = await notificationRepo.markRead(notificationId, userId);
  if (!notification) throw new AppError(404, "Notification not found", null);
  return notification;
};

export const markAllAsRead = (userId) => notificationRepo.markAllRead(userId);

// A fixed notification for checking push setup by hand; the ids are real accounts in the dev database
export const sendTestNotification = () =>
  createAndSendNotification({
    recipient: "6a96b6223a3e7e8f8ddef84b", // saim2@gmail.com
    sender: "6a97d46be83eef18cb68d461", // Saim Fayyaz
    type: "FRIEND_REQUEST",
    title: "New Friend Request",
    body: "Saim Fayyaz sent you a friend request",
    data: {
      type: "FRIEND_REQUEST",
      requestId: "mock-request-001",
      senderId: "6a97d46be83eef18cb68d461",
    },
  });
