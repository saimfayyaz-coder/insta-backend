// The rules for profiles, avatars and links. No req/res here, and no database queries: those are in the repository.
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { FOLLOW_LIMITS } from "../../utils/followLimits.js";
import { formatPublicProfile, formatUserResponse, formatUserSummary } from "../../utils/userFormatter.js";
import { deleteFromCloudinary, optimizeAvatar, uploadToCloudinary } from "../../integrations/images.js";
import { getFollowedIds, isFollowingUser } from "../follows/follow.service.js";
import {
  MAX_LINKS,
  bioError,
  cleanTitle,
  escapeRegex,
  genderError,
  isBlankUrl,
  nameError,
  usernameError,
} from "./user.validation.js";
import * as userRepo from "./user.repository.js";

// FIXME: the avatar routes wait 6 seconds before doing anything. It looks like a leftover from
// testing loading states; it is kept only so this refactor changes no behaviour.
const AVATAR_DEBUG_DELAY_MS = 6000;

const requireUser = async (userId) => {
  const user = await userRepo.findById(userId);
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);
  return user;
};

const linkNotFound = () => new AppError(404, "Link not found", ErrorCodes.VALIDATION_FAILED);

const validationFailed = (errors) =>
  new AppError(400, "Validation failed", ErrorCodes.VALIDATION_FAILED, errors);

// A 400 with its own message and field errors
const validationFailedWith = (message, errors) =>
  new AppError(400, message, ErrorCodes.VALIDATION_FAILED, errors);

// ─── Profiles ───────────────────────────────────────────────────────────────

export const getPublicProfile = async (viewerId, username) => {
  const user = await userRepo.findByUsername(username?.trim().toLowerCase());
  if (!user) throw new AppError(404, "User not found", ErrorCodes.USER_NOT_FOUND);

  const isFollowing = user._id.equals(viewerId) ? false : await isFollowingUser(viewerId, user._id);
  return formatPublicProfile(user, isFollowing);
};

// Usernames starting with the query, or names containing it
export const searchUsers = async (viewerId, rawQuery) => {
  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";
  if (!query) return [];

  const pattern = escapeRegex(query.slice(0, FOLLOW_LIMITS.SEARCH_MAX_LENGTH));
  const users = await userRepo.search(pattern, viewerId, FOLLOW_LIMITS.SEARCH_LIMIT);
  const followedIds = await getFollowedIds(
    viewerId,
    users.map((user) => user._id),
  );

  return users.map((user) => formatUserSummary(user, followedIds.has(user._id.toString())));
};

// Only the fields sent are changed; if any is invalid nothing is saved and every error is returned
export const updateProfile = async (userId, { name, username, bio, website, gender }) => {
  const user = await requireUser(userId);
  const errors = {};

  if (name !== undefined) {
    const error = nameError(name);
    if (error) errors.name = [error];
    else user.name = name.trim();
  }

  if (username !== undefined) {
    const cleanUsername = username.trim().toLowerCase();
    const error = usernameError(cleanUsername);
    if (error) {
      errors.username = [error];
    } else if (cleanUsername !== user.username) {
      if (await userRepo.isUsernameTakenByOther(cleanUsername, user._id)) {
        errors.username = ["Username already in use"];
      } else {
        user.username = cleanUsername;
      }
    }
  }

  if (bio !== undefined) {
    const error = bioError(bio);
    if (error) errors.bio = [error];
    else user.bio = bio;
  }

  if (website !== undefined) {
    user.website = typeof website === "string" ? website.trim() : "";
  }

  if (gender !== undefined) {
    const error = genderError(gender);
    if (error) errors.gender = [error];
    else user.gender = gender;
  }

  if (Object.keys(errors).length > 0) throw validationFailed(errors);

  await userRepo.save(user);
  return formatUserResponse(user);
};

// ─── Avatar ─────────────────────────────────────────────────────────────────

const debugDelay = () => new Promise((resolve) => setTimeout(resolve, AVATAR_DEBUG_DELAY_MS));

export const updateAvatar = async (userId, file) => {
  await debugDelay();
  if (!file) throw new AppError(400, "Image file is required", ErrorCodes.VALIDATION_FAILED);

  const user = await requireUser(userId);
  const optimized = await optimizeAvatar(file.buffer);
  const { url, publicId } = await uploadToCloudinary(optimized);

  // Clean up the previous image if there was one
  if (user.avatar?.publicId) {
    await deleteFromCloudinary(user.avatar.publicId);
  }

  user.avatar = { url, publicId };
  await userRepo.save(user);
  return formatUserResponse(user);
};

export const removeAvatar = async (userId) => {
  await debugDelay();
  const user = await requireUser(userId);

  if (user.avatar?.publicId) {
    await deleteFromCloudinary(user.avatar.publicId);
  }

  user.avatar = { url: null, publicId: null };
  await userRepo.save(user);
  return formatUserResponse(user);
};

// ─── Links ──────────────────────────────────────────────────────────────────

export const addLink = async (userId, { url, title }) => {
  const user = await requireUser(userId);

  if (!url || isBlankUrl(url)) {
    throw validationFailedWith("URL is required", { url: ["URL is required"] });
  }
  if (user.links && user.links.length >= MAX_LINKS) {
    throw validationFailedWith("You can only add up to 5 links", { links: ["Maximum 5 links allowed"] });
  }

  user.links.push({ url: url.trim(), title: cleanTitle(title) });
  await userRepo.save(user);
  return formatUserResponse(user);
};

// Only the fields sent are changed
export const editLink = async (userId, linkId, { url, title }) => {
  const user = await requireUser(userId);
  const link = user.links.id(linkId);
  if (!link) throw linkNotFound();

  if (url !== undefined) {
    if (isBlankUrl(url)) {
      throw validationFailedWith("URL cannot be empty", { url: ["URL cannot be empty"] });
    }
    link.url = url.trim();
  }
  if (title !== undefined) {
    link.title = cleanTitle(title);
  }

  await userRepo.save(user);
  return formatUserResponse(user);
};

export const deleteLink = async (userId, linkId) => {
  const user = await requireUser(userId);
  const initialLength = user.links.length;
  user.links = user.links.filter((link) => link._id.toString() !== linkId);
  if (user.links.length === initialLength) throw linkNotFound();

  await userRepo.save(user);
  return formatUserResponse(user);
};
