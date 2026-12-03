// HTTP layer for follows: read the request, call the service, send the response.
// Routes (in routes/user.routes.js): POST and DELETE /api/users/:userId/follow,
// GET /api/users/:userId/followers and /following
import { handle, ok } from "../../core/http.js";
import * as followService from "./follow.service.js";

export const followUser = handle("Failed to follow", async (req, res) => {
  const { message, data } = await followService.followUser(req.user, req.params.userId);
  return ok(res, 200, message, data);
});

export const unfollowUser = handle("Failed to unfollow", async (req, res) => {
  const { message, data } = await followService.unfollowUser(req.user, req.params.userId);
  return ok(res, 200, message, data);
});

export const getFollowers = handle("Failed to fetch users", async (req, res) => {
  const data = await followService.getFollowers(req.user._id, req.params.userId, req.query);
  return ok(res, 200, "Users fetched", data);
});

export const getFollowing = handle("Failed to fetch users", async (req, res) => {
  const data = await followService.getFollowing(req.user._id, req.params.userId, req.query);
  return ok(res, 200, "Users fetched", data);
});
