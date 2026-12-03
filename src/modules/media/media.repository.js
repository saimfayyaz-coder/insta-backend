// Every Media query. A Media document is an uploaded image; it stays pending until a post uses it.
import Media from "../../models/Media.js";
import { MEDIA_STATUS } from "../../utils/postLimits.js";

// ─── Posts ──────────────────────────────────────────────────────────────────

// The owner's images among these ids that no post uses yet
export const findPendingOwned = (mediaIds, ownerId) =>
  Media.find({ _id: { $in: mediaIds }, owner: ownerId, status: MEDIA_STATUS.PENDING });

export const markAttached = (mediaIds) =>
  Media.updateMany({ _id: { $in: mediaIds } }, { $set: { status: MEDIA_STATUS.ATTACHED } });

export const removeByIds = (mediaIds) => Media.deleteMany({ _id: { $in: mediaIds } });

// ─── Uploads ────────────────────────────────────────────────────────────────

export const create = (fields) => Media.create(fields);

export const countPending = (ownerId) => Media.countDocuments({ owner: ownerId, status: MEDIA_STATUS.PENDING });

// The owner's images uploaded before the cutoff and never posted
export const findPendingBefore = (ownerId, cutoff) =>
  Media.find({ owner: ownerId, status: MEDIA_STATUS.PENDING, createdAt: { $lt: cutoff } }).lean();
