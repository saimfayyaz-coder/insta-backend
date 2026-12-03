// Reads and checks what the app sends when adding a comment. Pure functions: no database.
import AppError from "../../core/AppError.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import { COMMENT_LIMITS } from "../../utils/commentLimits.js";
import { parseCaption } from "../../utils/caption.js";

// Zero-width spaces and joiners, which would make an empty-looking comment pass the required check
const INVISIBLE_CHARACTERS = /[​-‍⁠﻿]/g;

// The app's retry key, trimmed and shortened; null when missing or blank
export const readClientRequestId = (body) =>
  typeof body?.clientRequestId === "string"
    ? body.clientRequestId.trim().slice(0, COMMENT_LIMITS.CLIENT_REQUEST_ID_MAX_LENGTH) || null
    : null;

// The cleaned comment text and its @mentions; throws a 400 when it can't be posted
export const readCommentText = (body) => {
  const text =
    typeof body?.text === "string" ? body.text.replace(INVISIBLE_CHARACTERS, "").trim() : "";

  if (!text) {
    throw new AppError(400, "Comment text is required", ErrorCodes.COMMENT_REQUIRED);
  }
  if (text.length > COMMENT_LIMITS.MAX_LENGTH) {
    throw new AppError(400, "Comment is too long", ErrorCodes.COMMENT_TOO_LONG);
  }

  const { mentions } = parseCaption(text);
  if (mentions.length > COMMENT_LIMITS.MAX_MENTIONS) {
    throw new AppError(400, "Too many mentions", ErrorCodes.TOO_MANY_MENTIONS);
  }

  return { text, mentions };
};
