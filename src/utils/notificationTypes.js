// Must match the app's entities/notification constants
export const NOTIFICATION_TYPES = {
  POST_LIKE: "post_like",
  POST_COMMENT: "post_comment",
  USER_FOLLOW: "user_follow",
};

export const NOTIFICATION_CHANNELS = {
  LIKES: "likes",
  COMMENTS: "comments",
  FOLLOWS: "follows",
  GENERAL: "general",
};

export const NOTIFICATION_LIMITS = {
  // Repeat likes or follows inside these windows send no second push
  LIKE_DEDUPE_MS: 24 * 60 * 60 * 1000,
  FOLLOW_DEDUPE_MS: 60 * 60 * 1000,
  COMMENT_PREVIEW_LENGTH: 80,
  PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 50,
  // Pages read at most to fill one screen page when rows are hidden
  FILL_ROUNDS: 3,
};
