// HTTP layer for posts: read the request, call the service, send the response.
// Routes: POST /api/posts, GET /api/posts/feed, GET and DELETE /api/posts/:postId (routes/post.routes.js),
// GET /api/users/:userId/posts (routes/user.routes.js)
import { handle, ok } from "../../core/http.js";
import { readCreatePost } from "./post.validation.js";
import * as postService from "./post.service.js";

export const createPost = handle("Failed to create post", async (req, res) => {
  const input = readCreatePost(req.body);
  const { status, message, post } = await postService.createPost(req.user, input);
  return ok(res, status, message, { post });
});

export const getUserPosts = handle("Failed to fetch posts", async (req, res) => {
  const data = await postService.getUserPosts(req.user._id, req.params.userId, req.query);
  return ok(res, 200, "Posts fetched", data);
});

export const getFeed = handle("Failed to fetch feed", async (req, res) => {
  const data = await postService.getFeed(req.user._id, req.query);
  return ok(res, 200, "Feed fetched", data);
});

export const getPost = handle("Failed to fetch post", async (req, res) => {
  const post = await postService.getPost(req.user._id, req.params.postId);
  return ok(res, 200, "Post fetched", { post });
});

export const deletePost = handle("Failed to delete post", async (req, res) => {
  await postService.deletePost(req.user._id, req.params.postId);
  return ok(res, 200, "Post deleted", { postId: req.params.postId });
});
