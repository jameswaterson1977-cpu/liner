"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatNumber } from "@/lib/format";
import { db, label, NOUN, view, type GameData, type Kind } from "@/lib/games/data";
import * as G from "@/lib/games/generators";
import { cacheQuestion, cachedQuestion, deleteTournament, loadTournaments, saveTournament, type SavedTournament } from "@/lib/games/records";
import { makeRng, rngFor, shuffle } from "@/lib/games/rng";
import { statById } from "@/lib/games/stats";
import { formatWeekRange } from "@/lib/calc/weekLabels";
import { Segmented } from "@/components/ui/Controls";
import type { CustomProps } from "./GameShell";
import { EntityPicker, Feedback, Hud, ItemCard } from "./GameUi";

const store = () => (typeof window !== "undefined" ? window.localStorage : { getItem: () => null, setItem: () => undefined });

/* --------------------------------------------------------------- 1. higher or lower */

export function HigherLower({ data, cfg, finish }: CustomProps) {
  const kind: Kind = cfg.kind === "mixed" ? "tracks" : cfg.kind;
  const stat = statById(cfg.extra.stat ?? "total");
  const lives0 = cfg.mode === "endless" ? 3 : 1;
  const [step, setStep] = useState(0);
  const [pair, setPair] = useState<{ carried: G.HLEntry; next: G.HLEntry } | "none" | null>(null);
  const [verdict, setVerdict] = useState<{ guess: "higher" | "lower"; correct: boolean } | null>(null);
  const [lives, setLives] = useState(lives0);
  const [tally, setTally] = useState({ correct: 0, streak: 0, best: 0, total: 0 });
  const carried = useRef<G.HLEntry | null>(null);
  const done = useRef(false);

  useEffect(() => {
    setVerdict(null);
    const timer = setTimeout(() => {
      let made: { carried: G.HLEntry; next: G.HLEntry } | null = cfg.mode === "daily" ? cachedQuestion(store(), cfg.username, "higher-lower", cfg.date, step) : null;
      if (!made) {
        made = G.hlNext(data, rngFor(cfg.seed, step), cfg.difficulty, kind, stat.id, carried.current);
        if (made && cfg.mode === "daily") cacheQuestion(store(), cfg.username, "higher-lower", cfg.date, step, made);
      }
      if (made) carried.current = made.carried;
      setPair(made ?? "none");
    }, 0);
    return () => clearTimeout(timer);
  }, [step, cfg, data, kind, stat.id]);

  const end = (t = tally) => {
    if (done.current) return;
    done.current = true;
    finish({ score: t.correct, streak: t.best, correct: t.correct, total: t.total });
  };
  const guess = (g: "higher" | "lower") => {
    if (!pair || pair === "none" || verdict) return;
    const correct = (g === "higher") === (pair.next.value > pair.carried.value);
    setVerdict({ guess: g, correct });
    const streak = correct ? tally.streak + 1 : 0;
    const t = { correct: tally.correct + (correct ? 1 : 0), streak, best: Math.max(tally.best, streak), total: tally.total + 1 };
    setTally(t);
    if (!correct) setLives((l) => l - 1);
    carried.current = pair.next; // the revealed item becomes the next comparison
    if (!correct && lives - 1 <= 0) setTimeout(() => end(t), 1600);
  };

  if (pair === "none") return <div className="panel p-6"><p className="font-display text-lg font-bold">No more pairs available</p><p className="mt-1 text-sm text-muted">Your archive can&apos;t produce another valid comparison with these settings.</p><button type="button" className="btn btn-primary mt-4" onClick={() => end()}>Finish</button></div>;
  const over = verdict && !verdict.correct && lives <= 0;
  return (
    <div>
      <Hud score={tally.correct} streak={tally.streak} lives={cfg.mode === "endless" ? lives : undefined} />
      <p className="mb-3 font-display text-lg font-bold">Which has more {stat.label}?</p>
      {!pair ? <p className="text-sm text-muted" role="status">Finding a pair…</p> : (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <ItemCard data={data} kind={kind} id={pair.carried.id} size={72} />
            <p className="mt-2 text-center font-display text-3xl font-bold">{stat.fmt(pair.carried.value)}</p>
          </div>
          <div>
            <ItemCard data={data} kind={kind} id={pair.next.id} size={72} state={verdict ? (verdict.correct ? "correct" : "wrong") : "idle"} />
            <p className="mt-2 text-center font-display text-3xl font-bold">{verdict ? stat.fmt(pair.next.value) : "?"}</p>
          </div>
        </div>
      )}
      {pair && !verdict && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button type="button" className="btn btn-primary !py-4 !text-lg" onClick={() => guess("higher")}>▲ Higher</button>
          <button type="button" className="btn !py-4 !text-lg" onClick={() => guess("lower")}>▼ Lower</button>
        </div>
      )}
      {verdict && pair && (
        <>
          <Feedback correct={verdict.correct} title={verdict.correct ? "Correct!" : over ? "Game over." : "Wrong."}>
            <p>{view(data, kind, pair.next.id).title} has {stat.fmt(pair.next.value)}; {view(data, kind, pair.carried.id).title} has {stat.fmt(pair.carried.value)}.</p>
          </Feedback>
          <div className="mt-4 flex gap-3">
            {!over && <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>Continue with {view(data, kind, pair.next.id).title}</button>}
            {over && <button type="button" className="btn btn-primary" onClick={() => end()}>See results</button>}
            {!over && <button type="button" className="btn" onClick={() => end()}>Stop here</button>}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 12. the listening auction */

const WAGERS = [{ id: "10", label: "10 points" }, { id: "25", label: "25%" }, { id: "50", label: "50%" }, { id: "all", label: "All in" }];

export function Auction({ data, cfg, finish }: CustomProps) {
  const [bank, setBank] = useState(100);
  const [round, setRound] = useState(0);
  const [passes, setPasses] = useState(0);
  const [q, setQ] = useState<G.AuctionQ | null | "none">(null);
  const [wager, setWager] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; guess: string; delta: number } | null>(null);
  const [tally, setTally] = useState({ correct: 0, total: 0, streak: 0, best: 0 });
  const used = useRef(new Set<string>());
  const done = useRef(false);
  const ROUNDS = 8;

  useEffect(() => {
    setWager(null);
    setResult(null);
    const timer = setTimeout(() => {
      const slot = round + passes * 100;
      let made: G.AuctionQ | null = cfg.mode === "daily" ? cachedQuestion(store(), cfg.username, "auction", cfg.date, slot) : null;
      if (!made) {
        made = G.makeAuction(data, rngFor(cfg.seed, slot), cfg.difficulty, used.current);
        if (made && cfg.mode === "daily") cacheQuestion(store(), cfg.username, "auction", cfg.date, slot, made);
      }
      if (made) used.current.add(made.sig.replace(/^auc:\w+:/, "") + made.kind);
      setQ(made ?? "none");
    }, 0);
    return () => clearTimeout(timer);
  }, [round, passes, cfg, data]);

  const end = (b = bank, t = tally) => {
    if (done.current) return;
    done.current = true;
    finish({ score: b, streak: t.best, correct: t.correct, total: t.total });
  };
  const amountFor = (id: string) => Math.min(bank, id === "10" ? 10 : id === "all" ? bank : Math.max(1, Math.round((bank * Number(id)) / 100)));
  const answer = (kind: Kind, id: number) => {
    if (!q || q === "none" || wager === null || result) return;
    const ok = kind === q.kind && G.auctionAnswerOk(data, q, id);
    const delta = ok ? Math.round(wager * q.multiplier) : -wager;
    const t = { correct: tally.correct + (ok ? 1 : 0), total: tally.total + 1, streak: ok ? tally.streak + 1 : 0, best: Math.max(tally.best, ok ? tally.streak + 1 : 0) };
    setTally(t);
    setBank(bank + delta);
    setResult({ ok, guess: label(data, kind, id), delta });
  };
  const lastRound = round + 1 >= ROUNDS || bank <= 0;
  const next = () => (lastRound || (result && bank <= 0) ? end() : setRound(round + 1));

  if (q === "none") return <div className="panel p-6"><p className="font-display text-lg font-bold">No more challenges available</p><button type="button" className="btn btn-primary mt-4" onClick={() => end()}>Cash out {bank}</button></div>;
  return (
    <div>
      <Hud round={round + 1} rounds={ROUNDS} score={bank} streak={tally.streak} />
      <p className="mb-3 text-sm text-muted">Your bankroll is the score. Win and your wager pays out at the multiplier; lose and you forfeit it.</p>
      {!q ? <p className="text-sm text-muted" role="status">Preparing a challenge…</p> : (
        <>
          <div className="panel p-5">
            <p className="font-display text-xl font-bold">{q.prompt}</p>
            <p className="mt-2 text-sm text-muted">{formatNumber(q.qualifying)} {q.qualifying === 1 ? NOUN[q.kind].one : NOUN[q.kind].many} in your library qualify. Pays <strong className="text-ink">{q.multiplier}x</strong> your wager.</p>
          </div>
          {wager === null && !result && (
            <div className="mt-4">
              <p className="label mb-2">How much do you wager?</p>
              <div className="flex flex-wrap gap-2">
                {WAGERS.map((w) => <button key={w.id} type="button" className="btn" disabled={bank < 1} onClick={() => setWager(amountFor(w.id))}>{w.label} ({amountFor(w.id)})</button>)}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" className="btn btn-quiet" disabled={passes >= 2} onClick={() => { setPasses(passes + 1); setQ(null); }}>Pass on this challenge ({2 - passes} left)</button>
                <button type="button" className="btn" onClick={() => end()}>Bank {bank} and finish</button>
              </div>
            </div>
          )}
          {wager !== null && !result && (
            <div className="mt-4 max-w-md">
              <p className="label mb-2">You wagered {wager}. Name your answer:</p>
              <EntityPicker data={data} kinds={[q.kind]} onPick={answer} placeholder={`Type a ${NOUN[q.kind].one}…`} />
            </div>
          )}
          {result && (
            <>
              <Feedback correct={result.ok} title={result.ok ? `Correct! +${result.delta}` : `Wrong. ${result.delta}`}>
                <p>You answered {result.guess}. {result.ok ? "It qualifies." : "It doesn't meet the challenge."}</p>
              </Feedback>
              <button type="button" className="btn btn-primary mt-4" onClick={next}>{lastRound ? "See results" : "Next challenge"}</button>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 13. musical survivor */

const roundName = (size: number, r: number) => {
  const left = size / 2 ** r;
  return left === 2 ? "Final" : left === 4 ? "Semi-finals" : left === 8 ? "Quarter-finals" : `Round of ${left}`;
};

function participants(t: SavedTournament, r: number, m: number): [number | null, number | null] {
  if (r === 0) return [t.entrants[2 * m] ?? null, t.entrants[2 * m + 1] ?? null];
  return [t.winners[r - 1]?.[2 * m] ?? null, t.winners[r - 1]?.[2 * m + 1] ?? null];
}

export function Survivor({ data, cfg, finish }: CustomProps) {
  const kind: Kind = cfg.kind === "mixed" ? "tracks" : cfg.kind;
  const [size, setSize] = useState<16 | 32>(16);
  const [source, setSource] = useState<"random" | "period" | "week">("random");
  const [period, setPeriod] = useState("all12");
  const [weekValue, setWeekValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [t, setT] = useState<SavedTournament | null>(null);
  const [showCounts, setShowCounts] = useState(false);
  const [saved, setSaved] = useState<SavedTournament[]>(() => loadTournaments(store(), cfg.username));
  const d = db(data, "tracks");
  const years = useMemo(() => {
    const first = new Date(data.index.ts[0] * 1000).getFullYear();
    const last = new Date(data.refTs * 1000).getFullYear();
    return Array.from({ length: last - first + 1 }, (_, i) => last - i);
  }, [data]);

  const persist = (next: SavedTournament) => {
    saveTournament(store(), cfg.username, next);
    setSaved(loadTournaments(store(), cfg.username));
    setT(next);
  };
  const emptyWinners = (n: number) => Array.from({ length: Math.log2(n) }, (_, r) => new Array<number | null>(n / 2 ** (r + 1)).fill(null));

  const begin = () => {
    setError(null);
    const rng = cfg.mode === "daily" ? makeRng(cfg.seed) : makeRng(`${cfg.seed}:${size}:${source}:${period}`);
    const n = cfg.mode === "daily" ? 16 : size;
    let src: G.SurvivorSource = { type: "random" };
    let sourceLabel = "Random from your library";
    if (cfg.mode !== "daily" && source === "period") {
      const year = period === "all12" ? null : Number(period);
      const from = year ? new Date(year, 0, 1).getTime() / 1000 : data.refTs - 365 * 86400;
      const to = year ? new Date(year + 1, 0, 1).getTime() / 1000 : data.refTs + 1;
      src = { type: "period", from, to };
      sourceLabel = year ? `Played in ${year}` : "Played in the last 12 months of your archive";
    } else if (cfg.mode !== "daily" && source === "week") {
      const ts = (() => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(weekValue); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000 : data.refTs; })();
      const w = Math.max(0, d.slots.findIndex((s) => ts < s.end));
      src = { type: "week", week: w < 0 ? d.weekCount - 1 : w };
      sourceLabel = `Top of the weekly ${NOUN[kind].one} chart, ${formatWeekRange(d.slots[src.week].start, d.slots[src.week].end)}`;
    }
    const entrants = G.survivorEntrants(data, rng, kind, n, src);
    if (!entrants) {
      setError(source === "week" ? `That week's chart has fewer than ${n} ${NOUN[kind].many}. Pick a busier week.` : `Your archive doesn't have ${n} ${NOUN[kind].many} for that selection. Try 16, a longer period or a different category.`);
      return;
    }
    persist({ id: `${Date.now().toString(36)}`, createdAt: Date.now(), kind, size: n, source: sourceLabel, entrants: shuffle(rng, entrants), winners: emptyWinners(n), champion: null });
  };

  const current = (tt: SavedTournament): { r: number; m: number } | null => {
    for (let r = 0; r < tt.winners.length; r++) for (let m = 0; m < tt.winners[r].length; m++) if (tt.winners[r][m] === null) return { r, m };
    return null;
  };
  const pick = (id: number) => {
    if (!t) return;
    const c = current(t);
    if (!c) return;
    const winners = t.winners.map((row) => [...row]);
    winners[c.r][c.m] = id;
    const last = winners[winners.length - 1][0];
    persist({ ...t, winners, champion: last });
  };
  const undo = () => {
    if (!t) return;
    let lastR = -1, lastM = -1;
    t.winners.forEach((row, r) => row.forEach((w, m) => { if (w !== null) { lastR = r; lastM = m; } }));
    if (lastR < 0) return;
    const winners = t.winners.map((row) => [...row]);
    winners[lastR][lastM] = null;
    persist({ ...t, winners, champion: null });
  };

  if (!t) {
    return (
      <div>
        <div className="panel space-y-4 p-5">
          {cfg.mode === "daily" ? (
            <p className="text-sm text-muted">Today&apos;s bracket: 16 {NOUN[kind].many} drawn at random from your library, the same all day.</p>
          ) : (
            <>
              <div><p className="label mb-2">Size</p><Segmented label="Size" value={String(size)} onChange={(v) => setSize(Number(v) as 16 | 32)} options={[{ id: "16", label: "16 items" }, { id: "32", label: "32 items" }]} /></div>
              <div><p className="label mb-2">Where do the contenders come from?</p><Segmented label="Source" value={source} onChange={setSource} options={[{ id: "random", label: "Random" }, { id: "period", label: "A listening period" }, { id: "week", label: "A weekly chart" }]} /></div>
              {source === "period" && <select aria-label="Period" className="input max-w-xs" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all12">Last 12 months of your archive</option>{years.map((y) => <option key={y} value={y}>Played in {y}</option>)}</select>}
              {source === "week" && <label className="block"><span className="label mb-1 block">A date in the week (top of that week&apos;s chart)</span><input type="date" className="input !w-auto" value={weekValue} onChange={(e) => setWeekValue(e.target.value)} /><span className="mt-1 block text-xs text-muted">Leave empty for your latest week.</span></label>}
              <p className="text-sm text-muted">Category: {NOUN[kind].many} (change it on the previous screen).</p>
            </>
          )}
          {error && <p role="alert" className="text-sm text-rose">{error}</p>}
          <button type="button" className="btn btn-primary" onClick={begin}>Start tournament</button>
        </div>
        {saved.length > 0 && (
          <section className="mt-8" aria-labelledby="saved-t">
            <h2 id="saved-t" className="section-title mb-3">Saved tournaments</h2>
            <ul className="space-y-2">
              {saved.map((s) => (
                <li key={s.id} className="panel flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <span><strong>{s.champion !== null ? `Champion: ${label(data, s.kind, s.champion)}` : "In progress"}</strong><span className="block text-muted">{s.size} {NOUN[s.kind].many}. {s.source}. {new Date(s.createdAt).toLocaleDateString("en-GB")}</span></span>
                  <span className="flex gap-2"><button type="button" className="btn !py-1" onClick={() => setT(s)}>{s.champion !== null ? "View bracket" : "Resume"}</button><button type="button" className="btn btn-danger !py-1" onClick={() => { deleteTournament(store(), cfg.username, s.id); setSaved(loadTournaments(store(), cfg.username)); }}>Delete</button></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  const c = current(t);
  const [a, b] = c ? participants(t, c.r, c.m) : [null, null];
  const totalMatches = t.size - 1;
  const played = t.winners.flat().filter((w) => w !== null).length;
  const finalLoser = (() => {
    if (t.champion === null) return null;
    const [x, y] = participants(t, t.winners.length - 1, 0);
    return x === t.champion ? y : x;
  })();
  return (
    <div>
      <Hud round={Math.min(played + 1, totalMatches)} rounds={totalMatches} score={played} streak={0} />
      {c && a !== null && b !== null ? (
        <div>
          <p className="mb-1 font-display text-lg font-bold">{roundName(t.size, c.r)}: which do you prefer?</p>
          <p className="mb-3 text-sm text-muted">This is about your taste, not your statistics.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {[a, b].map((id) => <ItemCard key={id} data={data} kind={t.kind} id={id} size={88} onClick={() => pick(id)} extra={showCounts ? `${formatNumber(data.total[t.kind][id])} scrobbles` : undefined} />)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked={showCounts} onChange={(e) => setShowCounts(e.target.checked)} /> Show scrobble counts (for reference only)</label>
            <button type="button" className="btn btn-quiet !py-1" disabled={played === 0} onClick={undo}>Undo last pick</button>
          </div>
        </div>
      ) : (
        <div className="panel p-6 text-center game-pop">
          <p className="text-sm text-muted">Your champion</p>
          {t.champion !== null && <div className="mx-auto mt-3 max-w-md"><ItemCard data={data} kind={t.kind} id={t.champion} size={96} /></div>}
          {finalLoser !== null && <p className="mt-3 text-sm text-muted">Runner-up: {label(data, t.kind, finalLoser)}</p>}
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary" onClick={() => finish({ score: 0, streak: 0, correct: 0, total: 0 })}>Done</button>
            <button type="button" className="btn" onClick={() => setT(null)}>New tournament</button>
          </div>
          <p className="mt-3 text-xs text-muted">Saved on this device under &ldquo;Saved tournaments&rdquo;.</p>
        </div>
      )}
      <Bracket t={t} data={data} />
      <button type="button" className="mt-4 text-sm text-muted underline" onClick={() => setT(null)}>Leave (progress is saved)</button>
    </div>
  );
}

function Bracket({ t, data }: { t: SavedTournament; data: GameData }) {
  const rounds = t.winners.length;
  return (
    <div className="mt-8 overflow-x-auto" aria-label="Tournament bracket">
      <div className="flex min-w-max gap-4">
        {Array.from({ length: rounds }, (_, r) => (
          <div key={r} className="w-48">
            <p className="mb-2 text-xs font-medium text-muted">{roundName(t.size, r)}</p>
            <div className="flex h-full flex-col justify-around gap-2">
              {t.winners[r].map((winner, m) => {
                const [x, y] = participants(t, r, m);
                return (
                  <div key={m} className="rounded border border-line bg-surface text-xs">
                    {[x, y].map((id, i) => (
                      <div key={i} className={`truncate px-2 py-1 ${id !== null && id === winner ? "bg-cobalt-soft font-semibold" : id === null ? "text-faint" : winner !== null ? "text-muted line-through" : ""} ${i === 0 ? "border-b border-line" : ""}`}>{id === null ? "…" : view(data, t.kind, id).title}</div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
