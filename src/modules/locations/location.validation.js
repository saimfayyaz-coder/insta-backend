// Reads and checks location input. Pure functions: no database.
// These routes answer errors with code null, as they always have.
import AppError from "../../core/AppError.js";

// Zero counts as missing here, as it always has
const hasCoordinates = ({ latitude, longitude }) => Boolean(latitude && longitude);

export const readLiveLocation = (body) => {
  const { latitude, longitude } = body;
  if (!hasCoordinates(body)) {
    throw new AppError(400, "Latitude and longitude are required", null);
  }
  return { latitude, longitude };
};

export const readSavedLocation = (body) => {
  const { name, description, latitude, longitude, category, placeId, isPoi } = body;
  const errors = {};

  if (!name || !name.trim()) {
    errors.name = ["Name is required"];
  }
  if (!hasCoordinates(body)) {
    errors.location = ["Latitude and longitude are required"];
  }
  if (Object.keys(errors).length > 0) {
    throw new AppError(400, "Validation failed", null, errors);
  }

  return {
    name: name.trim(),
    description: description?.trim() || "",
    latitude,
    longitude,
    category: category || "other",
    placeId: placeId || null,
    isPoi: isPoi || false,
  };
};

// ?page and ?limit for another user's saved places; anything missing or not a number uses the default
export const readSavedPage = (query) => {
  const page = parseInt(query.page) || 1;
  const limit = parseInt(query.limit) || 6;
  return { page, limit, skip: (page - 1) * limit };
};
