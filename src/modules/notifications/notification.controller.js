// HTTP layer for notifications: read the request, call the service, send the response.
// Routes (in routes/notification.routes.js): GET /api/notifications, GET /unread-count, PATCH /:id/read, PATCH /read-all, POST /test.
// These routes answer errors with code null, as they always have.
import { handle, ok } from "../../core/http.js";
import * as notificationService from "./notification.service.js";

const legacy = { legacyNullCode: true };

export const getNotifications = handle(
  "Failed to fetch notifications",
  async (req, res) => {
    const data = await notificationService.getNotifications(req.user._id, req.query);
    return ok(res, 200, "Notifications fetched successfully", data);
  },
  legacy,
);

export const getUnreadNotificationCount = handle(
  "Failed to fetch unread notifications",
  async (req, res) => {
    const data = await notificationService.getUnreadCount(req.user._id);
    return ok(res, 200, "Unread notifications counted", data);
  },
  legacy,
);

export const markNotificationAsRead = handle(
  "Failed to mark notification as read",
  async (req, res) => {
    const notification = await notificationService.markAsRead(req.user._id, req.params.id);
    return ok(res, 200, "Notification marked as read", notification);
  },
  legacy,
);

export const markAllNotificationsAsRead = handle(
  "Failed to mark notifications as read",
  async (req, res) => {
    await notificationService.markAllAsRead(req.user._id);
    return ok(res, 200, "All notifications marked as read");
  },
  legacy,
);

export const sendTestNotificationController = handle(
  "Failed to send test notification",
  async (req, res) => {
    await notificationService.sendTestPush(req.user._id);
    return ok(res, 200, "Test notification sent successfully");
  },
  legacy,
);
