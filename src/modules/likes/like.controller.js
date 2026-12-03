// HTTP layer for likes: read the request, call the service, send the response.
// Routes: POST and DELETE /api/posts/:postId/like, GET /api/posts/:postId/likes (in routes/post.routes.js)
import { handle, ok } from "../../core/http.js";
import * as likeService from "./like.service.js";

export const likePost = handle("Failed to like post", async (req, res) => {
  const { message, data } = await likeService.likePost(req.user, req.params.postId);
  return ok(res, 200, message, data);
});

export const unlikePost = handle("Failed to unlike post", async (req, res) => {
  const { message, data } = await likeService.unlikePost(req.user, req.params.postId);
  return ok(res, 200, message, data);
});

export const getPostLikers = handle("Failed to fetch likes", async (req, res) => {
  const data = await likeService.getLikers(req.user._id, req.params.postId, req.query);
  return ok(res, 200, "Likers fetched", data);
});
