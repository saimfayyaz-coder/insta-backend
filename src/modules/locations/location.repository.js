// Location queries: each user's live location (Location) and their saved places (SavedLocation).
import Location from "../../models/Location.js";
import SavedLocation from "../../models/SavedLocation.js";

// ─── Live location ──────────────────────────────────────────────────────────

// One per user: updates it, or creates it the first time
export const upsertLive = (userId, latitude, longitude) =>
  Location.findOneAndUpdate({ userId }, { latitude, longitude }, { new: true, upsert: true });

export const findLive = (userId) => Location.findOne({ userId });

// Everyone else's live location, with their name and email
export const findOthersLive = (userId) =>
  Location.find({ userId: { $ne: userId } }).populate("userId", "name email");

// ─── Saved places ───────────────────────────────────────────────────────────

export const createSaved = (fields) => SavedLocation.create(fields);

export const findSavedNewestFirst = (userId) => SavedLocation.find({ userId }).sort({ createdAt: -1 });

export const findSavedPage = (userId, skip, limit) =>
  SavedLocation.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit);

export const countSaved = (userId) => SavedLocation.countDocuments({ userId });

// Only the owner's place is deleted; returns null when it isn't theirs or is gone
export const removeSavedOwned = (locationId, userId) =>
  SavedLocation.findOneAndDelete({ _id: locationId, userId });
