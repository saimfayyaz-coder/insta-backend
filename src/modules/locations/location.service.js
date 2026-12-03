// The rules for live locations and saved places. No req/res here, and no database queries.
import AppError from "../../core/AppError.js";
import * as locationRepo from "./location.repository.js";

const DAY_MS = 1000 * 60 * 60 * 24;

// "Today", "Yesterday", "3 days ago", "2 weeks ago"...
const formatDate = (date) => {
  const diffDays = Math.floor((new Date() - new Date(date)) / DAY_MS);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
  return `${Math.floor(diffDays / 365)} years ago`;
};

const formatLive = (location) => ({
  latitude: location.latitude,
  longitude: location.longitude,
  updatedAt: location.updatedAt,
});

// A saved place in a list
const formatSavedItem = (place) => ({
  id: place._id,
  name: place.name,
  description: place.description,
  latitude: place.latitude,
  longitude: place.longitude,
  category: place.category,
  createdAt: place.createdAt,
  formattedDate: formatDate(place.createdAt),
});

// ─── Live location ──────────────────────────────────────────────────────────

export const saveMyLocation = async (userId, { latitude, longitude }) =>
  formatLive(await locationRepo.upsertLive(userId, latitude, longitude));

// null when the user never shared one
export const getMyLocation = async (userId) => {
  const location = await locationRepo.findLive(userId);
  return location ? formatLive(location) : null;
};

// Everyone else's live location; accounts deleted since are skipped
export const getOthersLocations = async (userId) => {
  const locations = await locationRepo.findOthersLive(userId);
  return locations
    .filter((location) => location.userId)
    .map((location) => ({
      userId: location.userId._id,
      name: location.userId.name,
      ...formatLive(location),
    }));
};

// ─── Saved places ───────────────────────────────────────────────────────────

// fields is what location.validation's readSavedLocation returned
export const savePlace = async (userId, fields) => {
  const place = await locationRepo.createSaved({ userId, ...fields });
  return {
    id: place._id,
    name: place.name,
    description: place.description,
    latitude: place.latitude,
    longitude: place.longitude,
    category: place.category,
    placeId: place.placeId,
    isPoi: place.isPoi,
    createdAt: place.createdAt,
  };
};

export const getMyPlaces = async (userId) =>
  (await locationRepo.findSavedNewestFirst(userId)).map(formatSavedItem);

export const deletePlace = async (userId, locationId) => {
  const place = await locationRepo.removeSavedOwned(locationId, userId);
  if (!place) throw new AppError(404, "Location not found", null);
};

// Another user's saved places, a page at a time
export const getUserPlaces = async (userId, { page, limit, skip }) => {
  const total = await locationRepo.countSaved(userId);
  const locations = (await locationRepo.findSavedPage(userId, skip, limit)).map(formatSavedItem);
  return {
    locations,
    pagination: { page, limit, total, hasMore: skip + locations.length < total },
  };
};
