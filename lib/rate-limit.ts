import { memoryCacheStore, sharedCache, type CacheStore } from "@/lib/shared-cache";

const fallbackStore = memoryCacheStore();

/**
 * Sliding window of 10 requests per 60 seconds, matching the previous in-memory limiter.
 * The window is stored in the shared cache, so instances in the same Vercel region share it.
 * A read-then-write is not atomic: two requests at the same moment can both pass, so a
 * burst can exceed the limit by a few requests. The counter still survives cold starts.
 */
const DEFAULT_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;

export function clientKey(headers: Headers): string {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "local";
}

function freshHits(value: unknown, now: number, windowMs: number): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((t): t is number => typeof t === "number" && Number.isFinite(t) && now - t < windowMs);
}

async function consume(store: CacheStore, key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const hits = freshHits(await store.get(key), now, windowMs);
  hits.push(now);
  await store.set(key, hits, Math.max(1, Math.ceil(windowMs / 1000)));
  return hits.length > limit;
}

export async function limited(
  scope: string,
  id: string,
  opts: { limit?: number; windowMs?: number; store?: CacheStore } = {},
): Promise<boolean> {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const store = opts.store ?? (await sharedCache());
  const key = `rl:${scope}:${id}`;
  try {
    return await consume(store, key, limit, windowMs);
  } catch (error) {
    if (opts.store) throw error;
    console.error("[rate-limit] shared store failed; using in-memory fallback", error);
    return consume(fallbackStore, key, limit, windowMs);
  }
}
