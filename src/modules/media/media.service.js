// The rules for uploading post images. No req/res here, and no database queries: those are in the repository.
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { CLOUDINARY_FOLDERS, POST_ASPECT_RATIOS, POST_LIMITS } from "../../utils/postLimits.js";
import {
  createPostThumbnail,
  deleteManyFromCloudinary,
  isDecodableImage,
  optimizePostImage,
  uploadToCloudinary,
} from "../../integrations/images.js";
import * as mediaRepo from "./media.repository.js";

// Serverless has no cron, so each upload clears that user's abandoned images
const removeStalePendingMedia = async (ownerId) => {
  const cutoff = new Date(Date.now() - POST_LIMITS.PENDING_MEDIA_TTL_MS);
  const stale = await mediaRepo.findPendingBefore(ownerId, cutoff);
  if (stale.length === 0) return;

  await mediaRepo.removeByIds(stale.map((item) => item._id));
  await deleteManyFromCloudinary(stale.flatMap((item) => [item.publicId, item.thumbPublicId]));
};

// Stores a resized image and its thumbnail; the result stays pending until a post uses it
export const uploadPostImage = async (ownerId, file, aspectRatioInput) => {
  if (!file) {
    throw new AppError(400, "Image file is required", ErrorCodes.POST_MEDIA_REQUIRED);
  }

  const aspectRatio = Number(aspectRatioInput);
  if (!Object.values(POST_ASPECT_RATIOS).includes(aspectRatio)) {
    throw new AppError(400, "Unsupported aspect ratio", ErrorCodes.INVALID_ASPECT_RATIO);
  }

  if (!(await isDecodableImage(file.buffer))) {
    throw new AppError(400, "File is not a valid image", ErrorCodes.INVALID_IMAGE);
  }

  await removeStalePendingMedia(ownerId).catch((error) =>
    console.error("Stale media cleanup error:", error),
  );

  if ((await mediaRepo.countPending(ownerId)) >= POST_LIMITS.MAX_PENDING_MEDIA) {
    throw new AppError(429, "Too many unposted images", ErrorCodes.RATE_LIMITED);
  }

  const [optimized, thumbBuffer] = await Promise.all([
    optimizePostImage(file.buffer, aspectRatio),
    createPostThumbnail(file.buffer),
  ]);

  const [imageResult, thumbResult] = await Promise.allSettled([
    uploadToCloudinary(optimized.buffer, CLOUDINARY_FOLDERS.POSTS),
    uploadToCloudinary(thumbBuffer, CLOUDINARY_FOLDERS.POST_THUMBS),
  ]);

  if (imageResult.status === "rejected" || thumbResult.status === "rejected") {
    console.error("Post image upload error:", imageResult.reason || thumbResult.reason);
    // Don't leave half of the pair behind
    await deleteManyFromCloudinary([imageResult.value?.publicId, thumbResult.value?.publicId]);
    throw new AppError(502, "Failed to store image", ErrorCodes.UPLOAD_FAILED);
  }

  const image = imageResult.value;
  const thumb = thumbResult.value;

  const media = await mediaRepo.create({
    owner: ownerId,
    url: image.url,
    publicId: image.publicId,
    thumbUrl: thumb.url,
    thumbPublicId: thumb.publicId,
    width: optimized.width,
    height: optimized.height,
    aspectRatio,
  });

  return {
    id: media._id.toString(),
    url: media.url,
    thumbUrl: media.thumbUrl,
    width: media.width,
    height: media.height,
  };
};
