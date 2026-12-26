/**
 * A small in-memory cache for slow results, one per server instance. It holds
 * the promise, so callers asking at the same moment share one load. Failures
 * are not kept.
 */
const MAX_ENTRIES = 20;

const entries = new Map<
  string,
  { expiresAt: number; value: Promise<unknown> }
>();

export function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  { refresh = false }: { refresh?: boolean } = {},
): Promise<T> {
  const now = Date.now();
  const hit = entries.get(key);
  if (!refresh && hit && hit.expiresAt > now) return hit.value as Promise<T>;

  for (const [k, e] of entries) if (e.expiresAt <= now) entries.delete(k);
  entries.delete(key);
  // Oldest first: a Map keeps insertion order
  if (entries.size >= MAX_ENTRIES) {
    entries.delete(entries.keys().next().value!);
  }

  const value = load();
  entries.set(key, { expiresAt: now + ttlMs, value });
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key);
  });
  return value;
}

export const clearTtlCache = () => entries.clear();
