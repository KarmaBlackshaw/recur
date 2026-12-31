// Single-flight loader that caches only a success: concurrent callers share one in-flight
// load, a resolved value is kept forever, and a rejection is dropped so the next call retries.
export function cacheResolved<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | null = null;

  return async () => {
    if (cached === null) {
      // The async wrapper turns a synchronous throw from `load` into a rejection, so it is cleared too.
      cached = (async () => load())();
    }
    const pending = cached;
    try {
      return await pending;
    } catch (error) {
      // Only clear our own failed attempt; a retry another caller already started stays cached.
      if (cached === pending) {
        cached = null;
      }
      throw error;
    }
  };
}
