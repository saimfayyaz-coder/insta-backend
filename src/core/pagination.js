// Cursor paging shared by every "newest first" list: likers, comments, posts, followers.
import AppError from "./AppError.js";
import { ErrorCodes } from "../utils/ErrorCodes.js";
import { decodeCursor, encodeCursor } from "../utils/cursor.js";

// Reads ?limit and ?cursor. limits is a feature's { PAGE_SIZE, MAX_PAGE_SIZE }.
// A missing or zero limit means PAGE_SIZE; anything else is clamped between 1 and MAX_PAGE_SIZE.
export const parsePage = (query, limits) => {
  const limit = Math.min(
    Math.max(parseInt(query.limit, 10) || limits.PAGE_SIZE, 1),
    limits.MAX_PAGE_SIZE,
  );

  if (!query.cursor) return { limit, cursor: null };

  const cursor = decodeCursor(query.cursor);
  if (!cursor) {
    throw new AppError(400, "Invalid cursor", ErrorCodes.VALIDATION_FAILED);
  }
  return { limit, cursor };
};

// Repositories fetch limit + 1 items; the extra one only tells whether another page exists
export const toPage = (items, limit) => {
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  return { page, nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null };
};
