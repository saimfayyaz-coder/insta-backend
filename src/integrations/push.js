// Push notifications through Firebase Cloud Messaging.
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    }),
  });
}

// FCM data values must be strings; high priority lets Android show it at once, even in Doze
export const sendPush = ({ token, title, body, data = {}, android = {} }) =>
  getMessaging().send({
    token,
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)])),
    android: {
      priority: "high",
      notification: {
        ...(android.channelId && { channelId: android.channelId }),
        ...(android.tag && { tag: android.tag }),
      },
    },
  });
