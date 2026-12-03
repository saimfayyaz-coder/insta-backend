// HTTP layer for profiles: read the request, call the service, send the response.
// Routes (in routes/user.routes.js): /api/users/profile (GET, PATCH, PUT), /profile/avatar (POST, DELETE),
// /profile/links and /profile/links/:linkId, /search, /:username
import { handle, ok } from "../../core/http.js";
import { formatUserResponse } from "../../utils/userFormatter.js";
import * as userService from "./user.service.js";

export const getProfile = handle("Failed to fetch profile", async (req, res) =>
  ok(res, 200, "Profile fetched successfully", { user: formatUserResponse(req.user) }),
);

export const getPublicProfile = handle("Failed to fetch profile", async (req, res) => {
  const user = await userService.getPublicProfile(req.user._id, req.params.username);
  return ok(res, 200, "Public profile fetched successfully", { user });
});

export const searchUsers = handle("Failed to search users", async (req, res) => {
  const users = await userService.searchUsers(req.user._id, req.query.q);
  return ok(res, 200, "Users fetched", { users });
});

export const updateProfile = handle("Failed to update profile", async (req, res) => {
  const user = await userService.updateProfile(req.user._id, req.body);
  return ok(res, 200, "Profile updated successfully", { user });
});

export const updateAvatar = handle("Failed to upload avatar", async (req, res) => {
  const user = await userService.updateAvatar(req.user._id, req.file);
  return ok(res, 200, "Avatar updated successfully", { user });
});

export const removeAvatar = handle("Failed to remove avatar", async (req, res) => {
  const user = await userService.removeAvatar(req.user._id);
  return ok(res, 200, "Avatar removed successfully", { user });
});

export const addLink = handle("Failed to add link", async (req, res) => {
  const user = await userService.addLink(req.user._id, req.body);
  return ok(res, 200, "Link added successfully", { user });
});

export const editLink = handle("Failed to update link", async (req, res) => {
  const user = await userService.editLink(req.user._id, req.params.linkId, req.body);
  return ok(res, 200, "Link updated successfully", { user });
});

export const deleteLink = handle("Failed to delete link", async (req, res) => {
  const user = await userService.deleteLink(req.user._id, req.params.linkId);
  return ok(res, 200, "Link deleted successfully", { user });
});
