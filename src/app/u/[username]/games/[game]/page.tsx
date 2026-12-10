"use client";

import { useParams } from "next/navigation";
import { GameShell } from "@/components/games/GameShell";
import { EmptyState } from "@/components/ui/Controls";
import { gameById } from "@/lib/games/registry";

export default function Page() {
  const { game } = useParams<{ game: string }>();
  const def = gameById(game);
  return def ? <GameShell game={def} /> : <EmptyState title="Game not found">There is no game with that name.</EmptyState>;
}
