// HTTP layer for comments: read the request, call the service, send the response.
// Routes (in routes/post.routes.js): GET and POST /api/posts/:postId/comments,
// DELETE /api/posts/:postId/comments/:commentId
import { handle, ok } from "../../core/http.js";
import * as commentService from "./comment.service.js";

export const getPostComments = handle("Failed to fetch comments", async (req, res) => {
  const { message, data } = await commentService.getComments(req.user._id, req.params.postId, req.query);
  return ok(res, 200, message, data);
});

export const createComment = handle("Failed to add comment", async (req, res) => {
  const { status, message, data } = await commentService.addComment(req.user, req.params.postId, req.body);
  return ok(res, status, message, data);
});

export const deleteComment = handle("Failed to delete comment", async (req, res) => {
  const data = await commentService.deleteComment(req.user._id, req.params.postId, req.params.commentId);
  return ok(res, 200, "Comment deleted", data);
});
