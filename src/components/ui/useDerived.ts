"use client";

import { useEffect, useState } from "react";

/**
 * Runs an expensive calculation AFTER the first paint, so the page shows a loading state
 * instead of freezing. Results are cached per ArchiveIndex inside the calculation functions,
 * so revisiting a page is instant.
 *
 * Returns null while computing.
 */
export function useDerived<T>(compute: () => T, deps: unknown[]): T | null {
  const [state, setState] = useState<{ deps: unknown[]; value: T } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const value = compute();
      if (!cancelled) setState({ deps, value });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const fresh = state && state.deps.length === deps.length && state.deps.every((d, i) => Object.is(d, deps[i]));
  return fresh ? state.value : null;
}

/** A fixed "now" for the lifetime of a page, so period windows don't shift while you browse. */
export function useNowSec(): number {
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  return now;
}
