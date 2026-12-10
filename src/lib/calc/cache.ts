/**
 * A tiny cache for derived calculations.
 *
 * Results are stored per ArchiveIndex, so when an archive is updated (a new index is built)
 * the old cached results disappear automatically with the old index.
 */
import type { ArchiveIndex } from "./archiveIndex";

const caches = new WeakMap<ArchiveIndex, Map<string, unknown>>();

export function memo<T>(index: ArchiveIndex, key: string, compute: () => T): T {
  let cache = caches.get(index);
  if (!cache) {
    cache = new Map();
    caches.set(index, cache);
  }
  if (cache.has(key)) return cache.get(key) as T;
  const value = compute();
  cache.set(key, value);
  return value;
}
