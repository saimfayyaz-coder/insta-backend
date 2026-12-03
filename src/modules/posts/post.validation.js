// Reads and checks what the app sends when creating a post. Pure functions: no database.
import mongoose from "mongoose";
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { POST_ASPECT_RATIOS, POST_LIMITS } from "../../utils/postLimits.js";
import { parseCaption } from "../../utils/caption.js";

const CLIENT_REQUEST_ID_MAX_LENGTH = 64;

// The first rule the body breaks, as an error code; null when it is valid
const findCreateError = (body) => {
  const { mediaIds, aspectRatio, caption = "", location = "", altTexts = [] } = body;

  if (!Array.isArray(mediaIds) || mediaIds.length === 0) {
    return ErrorCodes.POST_MEDIA_REQUIRED;
  }
  if (mediaIds.length > POST_LIMITS.MAX_MEDIA) {
    return ErrorCodes.POST_TOO_MANY_MEDIA;
  }
  if (!mediaIds.every((id) => mongoose.isValidObjectId(id)) || new Set(mediaIds).size !== mediaIds.length) {
    return ErrorCodes.MEDIA_NOT_FOUND;
  }
  if (!Object.values(POST_ASPECT_RATIOS).includes(Number(aspectRatio))) {
    return ErrorCodes.INVALID_ASPECT_RATIO;
  }
  if (typeof caption !== "string" || caption.length > POST_LIMITS.CAPTION_MAX_LENGTH) {
    return ErrorCodes.CAPTION_TOO_LONG;
  }

  const { hashtags, mentions } = parseCaption(caption);
  if (hashtags.length > POST_LIMITS.MAX_HASHTAGS) return ErrorCodes.TOO_MANY_HASHTAGS;
  if (mentions.length > POST_LIMITS.MAX_MENTIONS) return ErrorCodes.TOO_MANY_MENTIONS;

  if (
    typeof location !== "string" ||
    location.length > POST_LIMITS.LOCATION_MAX_LENGTH ||
    !Array.isArray(altTexts) ||
    altTexts.some((text) => typeof text !== "string" || text.length > POST_LIMITS.ALT_TEXT_MAX_LENGTH)
  ) {
    return ErrorCodes.VALIDATION_FAILED;
  }

  return null;
};

// The checked create-post input; throws a 400 "Invalid post" with the broken rule's code
export const readCreatePost = (body) => {
  const errorCode = findCreateError(body);
  if (errorCode) throw new AppError(400, "Invalid post", errorCode);

  const { mediaIds, caption = "", location = "", altTexts = [] } = body;
  return {
    mediaIds,
    aspectRatio: Number(body.aspectRatio),
    caption,
    location,
    altTexts,
    // The app's retry key; null when it isn't a string
    clientRequestId:
      typeof body.clientRequestId === "string"
        ? body.clientRequestId.slice(0, CLIENT_REQUEST_ID_MAX_LENGTH)
        : null,
  };
};
