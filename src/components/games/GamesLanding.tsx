"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { formatNumber } from "@/lib/format";
import { getGameData } from "@/lib/games/data";
import { loadDaily, loadRecord } from "@/lib/games/records";
import { GAMES, type GameDef } from "@/lib/games/registry";
import { dateKey } from "@/lib/games/rng";
import { PageHeader, Skeleton } from "@/components/ui/Controls";
import { useDerived } from "@/components/ui/useDerived";
import { useBase } from "@/components/weekly/shared";

export function GamesLanding() {
  const { index, meta } = useReadyArchive();
  const base = useBase();
  const reasons = useDerived(() => {
    const data = getGameData(index);
    return Object.fromEntries(GAMES.map((g) => [g.id, g.needs(data)]));
  }, [index]);
  const today = dateKey();
  const stored = useMemo(() => Object.fromEntries(GAMES.map((g) => [g.id, { rec: loadRecord(window.localStorage, meta.username, g.id), daily: loadDaily(window.localStorage, meta.username, g.id, today) }])), [meta.username, today]);
  const dailyDone = GAMES.filter((g) => stored[g.id].daily).length;
  const dailyGames = GAMES.filter((g) => g.modes.includes("daily")).length;

  const card = (g: GameDef) => {
    const { rec, daily } = stored[g.id];
    const reason = reasons ? reasons[g.id] : undefined;
    return (
      <li key={g.id} className="panel flex flex-col p-4">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded font-display text-2xl font-bold ${g.original ? "bg-lemon" : "bg-cobalt-soft text-cobalt-dark"}`}>{g.glyph}</span>
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold leading-tight">{g.name}</h3>
            <p className="mt-1 text-sm text-muted">{g.blurb}</p>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">
          {rec.gamesPlayed > 0 ? `Best ${formatNumber(rec.highScore)}, longest streak ${rec.longestStreak}, played ${rec.gamesPlayed}x` : "Not played yet"}
          {daily ? `. Today's daily: ${formatNumber(daily.score)}` : ""}
        </p>
        <div className="mt-3 flex flex-1 items-end justify-between gap-3">
          <span className="text-xs text-muted">{g.modes.map((m) => (m === "quick" ? "Quick" : m === "daily" ? "Daily" : "Endless")).join(", ")}</span>
          {reasons === null ? <Skeleton className="h-9 w-20" /> : reason ? <span className="text-xs text-muted" title={reason}>Not available yet</span> : <Link href={`${base}/games/${g.id}`} className="btn btn-primary">Play</Link>}
        </div>
      </li>
    );
  };

  return (
    <>
      <PageHeader title="Games" description="Fifteen games played with your own listening history. Every question comes from your scrobbles, so no two archives play alike." />
      <p className="mb-6 rounded border border-line bg-surface px-4 py-3 text-sm">Daily challenges done today: <strong>{dailyDone} of {dailyGames}</strong>. Each game has one fixed challenge per day; your records stay in this browser.</p>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{GAMES.filter((g) => !g.original).map(card)}</ul>
      <h2 className="section-title mb-1 mt-10">Original to Liner</h2>
      <p className="mb-4 text-sm text-muted">Two games made for this site, using relationships and shapes hidden in your history.</p>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{GAMES.filter((g) => g.original).map(card)}</ul>
    </>
  );
}
