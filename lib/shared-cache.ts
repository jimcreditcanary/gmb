/**
 * Shared key-value store for the car-loan API routes.
 *
 * On Vercel (VERCEL=1) this is the Runtime Cache already available to the project:
 * one store per region, shared by every function instance in that region. It is not
 * a new database. Vercel meters reads and writes (Hobby includes a monthly allowance;
 * Pro draws on the existing infrastructure credit). Entries are regional, so a limit
 * or a cached estimate in one region is not visible in another.
 *
 * Off Vercel, and if the Runtime Cache call fails, the same interface uses memory
 * inside this process. That fallback is what local dev and the tests run against.
 */

export type CacheStore = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
};

export function memoryCacheStore(): CacheStore {
  const rows = new Map<string, { value: unknown; expires: number }>();
  return {
    async get(key) {
      const row = rows.get(key);
      if (!row) return null;
      if (row.expires <= Date.now()) {
        rows.delete(key);
        return null;
      }
      return row.value;
    },
    async set(key, value, ttlSeconds) {
      rows.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
    },
  };
}

const processCache = memoryCacheStore();

async function vercelCacheStore(): Promise<CacheStore | null> {
  if (process.env.VERCEL !== "1") return null;
  try {
    const { getCache } = await import("@vercel/functions");
    const cache = getCache({ namespace: "gmb" });
    return {
      async get(key) {
        return (await cache.get(key)) ?? null;
      },
      async set(key, value, ttlSeconds) {
        await cache.set(key, value, { ttl: ttlSeconds });
      },
    };
  } catch (error) {
    console.error("[cache] Vercel Runtime Cache unavailable; using in-memory fallback", error);
    return null;
  }
}

let resolved: Promise<CacheStore> | undefined;

/** The store for this process: Runtime Cache on Vercel, otherwise memory. */
export function sharedCache(): Promise<CacheStore> {
  if (!resolved) resolved = vercelCacheStore().then((store) => store ?? processCache);
  return resolved;
}
