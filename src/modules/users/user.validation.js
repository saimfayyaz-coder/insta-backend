// Rules for profile fields and links. Pure functions: each returns an error message or null.
export const USERNAME_REGEX = /^[a-zA-Z0-9._]+$/;
const GENDERS = ["male", "female", "custom", "prefer_not_to_say"];
export const MAX_LINKS = 5;

export const nameError = (name) =>
  typeof name !== "string" || name.trim().length > 50 ? "Name cannot exceed 50 characters" : null;

// cleanUsername is already trimmed and lowercased
export const usernameError = (cleanUsername) => {
  if (!cleanUsername) return "Username is required";
  if (cleanUsername.length < 3 || cleanUsername.length > 30) {
    return "Username must be between 3 and 30 characters";
  }
  if (!USERNAME_REGEX.test(cleanUsername)) {
    return "Username can only contain letters, numbers, periods, and underscores";
  }
  return null;
};

export const bioError = (bio) =>
  typeof bio !== "string" || bio.length > 150 ? "Bio cannot exceed 150 characters" : null;

export const genderError = (gender) => (GENDERS.includes(gender) ? null : "Invalid gender option");

export const isBlankUrl = (url) => typeof url !== "string" || !url.trim();

export const cleanTitle = (title) => (typeof title === "string" ? title.trim() : "");

// Regex special characters in a search are matched literally
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
