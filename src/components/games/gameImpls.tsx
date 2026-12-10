"use client";

import { Auction, HigherLower, Survivor } from "./CustomGames";
import type { CustomProps } from "./GameShell";
import { ROUND_IMPLS } from "./Rounds";

export const ROUND_GAMES: Record<string, unknown> = ROUND_IMPLS;

/** Games with their own flow rather than a fixed series of questions. */
export function CustomGames({ id, ...props }: CustomProps & { id: string }) {
  if (id === "higher-lower") return <HigherLower {...props} />;
  if (id === "auction") return <Auction {...props} />;
  if (id === "survivor") return <Survivor {...props} />;
  return null;
}
