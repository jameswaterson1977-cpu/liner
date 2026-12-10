"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useReadyArchive } from "@/context/ArchiveContext";
import { formatNumber, formatPercent } from "@/lib/format";
import { getGameData, type GameData, type Kind } from "@/lib/games/data";
import type { Difficulty } from "@/lib/games/generators";
import { accuracy, cacheQuestion, cachedQuestion, loadDaily, loadRecord, recordGame, type GameSummary } from "@/lib/games/records";
import type { GameDef, Mode } from "@/lib/games/registry";
import { dateKey, randomSeed, rngFor, type Rng } from "@/lib/games/rng";
import { Segmented, Skeleton } from "@/components/ui/Controls";
import { useDerived } from "@/components/ui/useDerived";
import { Hud } from "./GameUi";
import { CustomGames, ROUND_GAMES } from "./gameImpls";
import { useBase } from "@/components/weekly/shared";

export interface Config {
  mode: Mode;
  difficulty: Difficulty;
  kind: Kind | "mixed";
  seed: string;
  username: string;
  date: string;
  extra: Record<string, string>;
}
export interface RoundResult {
  points: number;
  correct: boolean;
}
export interface RoundProps<Q> {
  q: Q;
  data: GameData;
  cfg: Config;
  resolve: (r: RoundResult) => void;
}
export interface CustomProps {
  data: GameData;
  cfg: Config;
  finish: (s: GameSummary) => void;
}
export interface RoundImpl<Q extends { sig: string }> {
  make: (data: GameData, rng: Rng, diff: Difficulty, kind: Kind | "mixed", cfg: Config) => Q | null;
  Round: ComponentType<RoundProps<Q>>;
}

const store = () => (typeof window !== "undefined" ? window.localStorage : { getItem: () => null, setItem: () => undefined });

/* --------------------------------------------------------------------- runner */

function RoundRunner<Q extends { sig: string }>({ game, data, cfg, impl, finish }: { game: GameDef; data: GameData; cfg: Config; impl: RoundImpl<Q>; finish: (s: GameSummary) => void }) {
  const endless = cfg.mode === "endless";
  const [k, setK] = useState(0);
  const [q, setQ] = useState<Q | null | "none">(null);
  const [resolved, setResolved] = useState(false);
  const [tally, setTally] = useState({ score: 0, streak: 0, best: 0, correct: 0, total: 0, lives: 3 });
  const used = useRef(new Set<string>());
  const done = useRef(false);

  // Build question k after the first paint so heavy first-time calculations show a loading state, not a frozen page.
  useEffect(() => {
    setQ(null);
    setResolved(false);
    const timer = setTimeout(() => {
      let made: Q | null = cfg.mode === "daily" ? cachedQuestion<Q>(store(), cfg.username, game.id, cfg.date, k) : null;
      for (let attempt = 0; !made && attempt < 8; attempt++) {
        const candidate = impl.make(data, rngFor(cfg.seed, k + attempt * 1000), cfg.difficulty, cfg.kind, cfg);
        if (candidate && !used.current.has(candidate.sig)) made = candidate;
      }
      if (made) {
        used.current.add(made.sig);
        if (cfg.mode === "daily") cacheQuestion(store(), cfg.username, game.id, cfg.date, k, made);
      }
      setQ(made ?? "none");
    }, 0);
    return () => clearTimeout(timer);
  }, [k, cfg, data, game.id, impl]);

  const end = (t = tally) => {
    if (done.current) return;
    done.current = true;
    finish({ score: t.score, streak: t.best, correct: t.correct, total: t.total });
  };

  const onResolve = (r: RoundResult) => {
    setResolved(true);
    setTally((t) => {
      const streak = r.correct ? t.streak + 1 : 0;
      return { score: t.score + r.points, streak, best: Math.max(t.best, streak), correct: t.correct + (r.correct ? 1 : 0), total: t.total + 1, lives: r.correct ? t.lives : t.lives - 1 };
    });
  };

  if (q === "none") {
    return (
      <div className="panel p-6">
        <p className="font-display text-lg font-bold">{k === 0 ? "Not enough data for this game yet" : "No more questions available"}</p>
        <p className="mt-1 text-sm text-muted">Your archive can&apos;t produce another valid question with these settings. Try a different difficulty or category.</p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => end()}>{k === 0 ? "Back" : "Finish"}</button>
      </div>
    );
  }
  const lastRound = !endless && k + 1 >= game.rounds;
  const outOfLives = endless && tally.lives <= 0;
  return (
    <div>
      <Hud round={k + 1} rounds={endless ? null : game.rounds} score={tally.score} streak={tally.streak} lives={endless ? tally.lives : undefined} />
      {q === null ? (
        <div className="space-y-3" role="status" aria-label="Preparing the next question">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <impl.Round key={`${cfg.seed}-${k}`} q={q} data={data} cfg={cfg} resolve={onResolve} />
          {resolved && (
            <div className="mt-6 flex flex-wrap gap-3">
              {lastRound || outOfLives ? (
                <button type="button" className="btn btn-primary" onClick={() => end()}>See results</button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setK(k + 1)}>Next question</button>
              )}
              {endless && !outOfLives && <button type="button" className="btn" onClick={() => end()}>Stop here</button>}
            </div>
          )}
        </>
      )}
      {!resolved && q !== null && endless && <button type="button" className="mt-6 text-sm text-muted underline" onClick={() => end()}>Stop here</button>}
    </div>
  );
}

/* ----------------------------------------------------------------------- shell */

export function GameShell({ game }: { game: GameDef }) {
  const { index, meta } = useReadyArchive();
  const base = useBase();
  const data = useDerived(() => getGameData(index), [index]);
  const username = meta.username;
  const [phase, setPhase] = useState<"menu" | "play" | "done">("menu");
  const [mode, setMode] = useState<Mode>("quick");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [kind, setKind] = useState<Kind | "mixed">("mixed");
  const [stat, setStat] = useState("total");
  const [cfg, setCfg] = useState<Config | null>(null);
  const [summary, setSummary] = useState<GameSummary | null>(null);
  const [tick, setTick] = useState(0); // refreshes records after a game
  const today = dateKey();

  const unavailable = useMemo(() => (data ? game.needs(data) : null), [data, game]);
  const record = useMemo(() => loadRecord(store(), username, game.id), [username, game.id, tick, phase]);
  const daily = useMemo(() => loadDaily(store(), username, game.id, today), [username, game.id, today, tick, phase]);

  const start = (m: Mode = mode) => {
    const seed = m === "daily" ? `${username.toLowerCase()}|${game.id}|${today}` : randomSeed();
    const needsKind = game.id === "higher-lower" || game.id === "survivor";
    setCfg({ mode: m, difficulty: m === "daily" ? "medium" : difficulty, kind: game.kinds ? (needsKind && kind === "mixed" ? "tracks" : kind) : "mixed", seed, username, date: today, extra: { stat } });
    setSummary(null);
    setPhase("play");
  };
  const finish = (s: GameSummary) => {
    if (cfg && (s.total > 0 || game.id === "survivor")) recordGame(store(), username, game.id, s, cfg.mode === "daily" ? { date: today } : undefined);
    setSummary(s);
    setTick((t) => t + 1);
    setPhase("done");
  };

  const title = (
    <div className="mb-6">
      <Link href={`${base}/games`} className="text-sm text-muted hover:text-ink">← All games</Link>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{game.name}</h1>
      <p className="mt-2 max-w-2xl text-muted">{game.blurb}</p>
    </div>
  );

  if (!data) return <>{title}<Skeleton className="h-48 w-full" /></>;

  if (phase === "play" && cfg) {
    const round = ROUND_GAMES[game.id];
    return (
      <>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h1 className="font-display text-xl font-bold">{game.name} <span className="text-sm font-normal text-muted">{cfg.mode === "daily" ? "Daily challenge" : cfg.mode === "endless" ? "Endless" : "Quick play"}, {cfg.difficulty}</span></h1>
          <button type="button" className="btn btn-quiet" onClick={() => setPhase("menu")}>Quit</button>
        </div>
        {round ? <RoundRunner game={game} data={data} cfg={cfg} impl={round as RoundImpl<{ sig: string }>} finish={finish} /> : <CustomGames id={game.id} data={data} cfg={cfg} finish={finish} />}
      </>
    );
  }

  if (phase === "done" && summary && cfg) {
    const acc = summary.total ? summary.correct / summary.total : 0;
    return (
      <>
        {title}
        <div className="panel p-6">
          <p className="text-sm text-muted">{cfg.mode === "daily" ? "Daily challenge complete" : "Game over"}</p>
          <p className="mt-1 font-display text-5xl font-extrabold">{formatNumber(summary.score)}</p>
          <p className="mt-2 text-muted">{summary.correct} of {summary.total} successful ({formatPercent(acc, 0)}). Best streak {summary.streak}.</p>
          {record.highScore === summary.score && summary.score > 0 && <p className="mt-2 font-semibold text-cobalt">New personal best!</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" onClick={() => start(cfg.mode === "daily" ? "quick" : cfg.mode)}>Play again</button>
            <button type="button" className="btn" onClick={() => setPhase("menu")}>Change settings</button>
            <Link href={`${base}/games`} className="btn btn-quiet">All games</Link>
          </div>
          {cfg.mode === "daily" && <p className="mt-4 text-xs text-muted">Your first attempt of the day is your official daily score. Replays use a random quick-play round.</p>}
        </div>
      </>
    );
  }

  const acc = accuracy(record);
  return (
    <>
      {title}
      {unavailable && <p className="mb-6 rounded border border-lemon bg-lemon-soft px-4 py-3 text-sm" role="note">This game isn&apos;t available yet. {unavailable}</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <section className="panel space-y-5 p-5" aria-label="Game settings">
          <div>
            <p className="label mb-2">Mode</p>
            <Segmented label="Mode" value={mode} onChange={setMode} options={game.modes.map((m) => ({ id: m, label: m === "quick" ? "Quick play" : m === "daily" ? "Daily challenge" : "Endless" }))} />
            <p className="mt-2 text-sm text-muted">
              {mode === "quick" && (game.rounds > 1 ? `A fresh random round of ${game.rounds}.` : "A fresh random game.")}
              {mode === "daily" && (daily ? `Today's challenge is done: you scored ${daily.score}${daily.attempts > 1 ? ` (best ${daily.best})` : ""}. You can replay it; it's the same questions all day.` : "One fixed challenge per day, identical all day. Medium difficulty.")}
              {mode === "endless" && "Keep going until you lose three lives. Stop any time to bank your score."}
            </p>
          </div>
          {mode !== "daily" && game.id !== "survivor" && (
            <div>
              <p className="label mb-2">Difficulty</p>
              <Segmented label="Difficulty" value={difficulty} onChange={setDifficulty} options={[{ id: "easy", label: "Easy" }, { id: "medium", label: "Medium" }, { id: "hard", label: "Hard" }]} />
              <p className="mt-2 text-sm text-muted">Harder levels use less familiar items and answers that are closer together in your own statistics.</p>
            </div>
          )}
          {game.kinds && (
            <div>
              <p className="label mb-2">Category</p>
              <Segmented label="Category" value={kind} onChange={setKind} options={[...(game.id === "higher-lower" || game.id === "survivor" ? [] : [{ id: "mixed" as const, label: "Mixed" }]), { id: "tracks" as const, label: "Tracks" }, { id: "artists" as const, label: "Artists" }, { id: "albums" as const, label: "Albums" }]} />
            </div>
          )}
          {game.id === "higher-lower" && (
            <label className="block"><span className="label mb-2 block">Statistic</span>
              <select className="input max-w-sm" value={stat} onChange={(e) => setStat(e.target.value)}>
                <option value="total">All-time scrobbles</option>
                <option value="last30">Scrobbles in the last 30 days of your archive</option>
                <option value="last7">Scrobbles in the last 7 days of your archive</option>
                <option value="avgDaily">Average scrobbles per day</option>
                <option value="weeksCharted">Weeks played</option>
              </select>
            </label>
          )}
          <button type="button" className="btn btn-primary !px-8 !py-3 !text-base" disabled={Boolean(unavailable)} onClick={() => start()}>Play</button>
          {game.id === "higher-lower" && kind === "mixed" && <p className="text-sm text-muted">Pick tracks, artists or albums to start.</p>}
        </section>
        <aside className="panel h-fit p-5" aria-label="Personal records">
          <h2 className="font-display text-lg font-bold">Your records</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <Row label="High score" value={record.highScore ? formatNumber(record.highScore) : "None yet"} />
            <Row label="Longest streak" value={record.longestStreak ? String(record.longestStreak) : "None yet"} />
            <Row label="Games played" value={String(record.gamesPlayed)} />
            <Row label="Accuracy" value={acc === null ? "n/a" : formatPercent(acc, 0)} />
            <Row label="Best daily" value={record.bestDaily !== null ? formatNumber(record.bestDaily) : "None yet"} />
          </dl>
          <p className="mt-3 text-xs text-muted">Saved only in this browser.</p>
        </aside>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3 border-b border-line pb-2 last:border-0"><dt className="text-muted">{label}</dt><dd className="font-semibold">{value}</dd></div>;
}
