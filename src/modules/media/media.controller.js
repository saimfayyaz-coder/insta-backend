// HTTP layer for post image uploads: read the request, call the service, send the response.
// Route (in routes/media.routes.js): POST /api/media/images, after the upload middleware reads the file
import { handle, ok } from "../../core/http.js";
import * as mediaService from "./media.service.js";

export const uploadPostImage = handle("Failed to upload image", async (req, res) => {
  const media = await mediaService.uploadPostImage(req.user._id, req.file, req.body?.aspectRatio);
  return ok(res, 201, "Image uploaded", { media });
});
