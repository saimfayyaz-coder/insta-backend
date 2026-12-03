// Fixed-window rate limiter kept in memory, shared by likes and comments.
// Enough for one server process; several servers would need a shared store such as Redis.
export const createRateLimiter = ({ max, windowMs }) => {
  const windows = new Map();

  // Counts this attempt and says whether it is over the limit
  return (userId) => {
    const key = userId.toString();
    const now = Date.now();
    const window = windows.get(key);

    if (!window || now - window.startedAt >= windowMs) {
      // Drop finished windows now and then so the map can't grow forever
      if (windows.size > max * 100) {
        windows.forEach((value, id) => {
          if (now - value.startedAt >= windowMs) windows.delete(id);
        });
      }
      windows.set(key, { startedAt: now, count: 1 });
      return false;
    }

    window.count += 1;
    return window.count > max;
  };
};
