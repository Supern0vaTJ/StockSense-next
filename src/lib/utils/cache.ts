/** In-memory cache with TTL. For multi-instance deploys swap with Vercel KV / Upstash. */

type CacheEntry = { value: any; expires: number };
const store = new Map<string, CacheEntry>();
const DEFAULT_TTL = parseInt(process.env.CACHE_TTL_SECONDS || "900", 10);

export function cacheGet<T = any>(key: string): T | null {
  const e = store.get(key);
  if (!e) return null;
  if (Date.now() > e.expires) {
    store.delete(key);
    return null;
  }
  return e.value as T;
}

export function cacheSet(key: string, value: any, ttlSec = DEFAULT_TTL): void {
  store.set(key, { value, expires: Date.now() + ttlSec * 1000 });
  if (store.size > 500) {
    // basic cleanup
    const now = Date.now();
    for (const [k, v] of store) {
      if (v.expires < now) store.delete(k);
    }
  }
}
