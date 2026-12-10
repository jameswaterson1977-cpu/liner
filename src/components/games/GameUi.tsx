"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Artwork } from "@/components/ui/Artwork";
import { KINDS, NOUN, poolOf, view, type GameData, type Kind } from "@/lib/games/data";

export type CardState = "idle" | "correct" | "wrong" | "dim";

const STATE_STYLE: Record<CardState, string> = {
  idle: "border-line bg-surface",
  correct: "border-cobalt bg-cobalt-soft game-pop",
  wrong: "border-rose bg-rose/5 game-shake",
  dim: "border-line bg-surface opacity-50",
};

/** One library item as a card: artwork, title and (for tracks and albums) the artist. */
export function ItemCard({ data, kind, id, extra, onClick, state = "idle", disabled, size = 52 }: { data: GameData; kind: Kind; id: number; extra?: ReactNode; onClick?: () => void; state?: CardState; disabled?: boolean; size?: number }) {
  const v = view(data, kind, id);
  const body = (
    <>
      <Artwork art={v.art} name={v.title} size={size} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate font-medium">{v.title}</span>
        {v.subtitle && <span className="block truncate text-sm text-muted">{v.subtitle}</span>}
        {extra && <span className="block text-sm font-semibold">{extra}</span>}
      </span>
    </>
  );
  const cls = `flex w-full items-center gap-3 rounded border p-3 transition-colors ${STATE_STYLE[state]}`;
  return onClick ? (
    <button type="button" onClick={onClick} disabled={disabled} className={`${cls} ${disabled ? "" : "hover:border-ink"}`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Heads-up display: round, score, streak, lives. */
export function Hud({ round, rounds, score, streak, lives }: { round?: number; rounds?: number | null; score: number; streak: number; lives?: number | null }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm" aria-live="polite">
      {round !== undefined && <span className="text-muted">Round <strong className="text-ink">{round}</strong>{rounds ? ` of ${rounds}` : ""}</span>}
      <span className="text-muted">Score <strong className="text-ink">{score}</strong></span>
      <span className="text-muted">Streak <strong className="text-ink">{streak}</strong></span>
      {lives !== undefined && lives !== null && <span className="text-muted">Lives <strong className="text-ink">{"●".repeat(Math.max(0, lives))}{"○".repeat(Math.max(0, 3 - lives))}</strong></span>}
    </div>
  );
}

export function Feedback({ correct, title, children }: { correct: boolean; title: string; children?: ReactNode }) {
  return (
    <div role="status" className={`mt-4 rounded border p-4 ${correct ? "border-cobalt/40 bg-cobalt-soft game-pop" : "border-rose/40 bg-rose/5"}`}>
      <p className="font-display text-lg font-bold">{title}</p>
      {children && <div className="mt-1 space-y-1 text-sm">{children}</div>}
    </div>
  );
}

/**
 * Reorder a list by dragging (mouse) or with the arrow buttons (touch, keyboard).
 * `order` holds indices into the original items; the parent owns it.
 */
export function SortableList({ order, setOrder, render, disabled, markers }: { order: number[]; setOrder: (o: number[]) => void; render: (index: number, position: number) => ReactNode; disabled?: boolean; markers?: (position: number) => ReactNode }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setOrder(next);
  };
  return (
    <ol className="space-y-2">
      {order.map((idx, pos) => (
        <li
          key={idx}
          draggable={!disabled}
          onDragStart={() => setDragging(pos)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (dragging !== null) move(dragging, pos);
            setDragging(null);
          }}
          className={`flex items-center gap-2 ${dragging === pos ? "opacity-40" : ""}`}
        >
          <span className="w-6 text-right font-display text-lg font-bold text-muted">{pos + 1}</span>
          <div className={`min-w-0 flex-1 ${disabled ? "" : "cursor-grab"}`}>{render(idx, pos)}</div>
          {markers?.(pos)}
          {!disabled && (
            <span className="flex flex-col">
              <button type="button" className="rounded px-2 py-0.5 text-muted hover:bg-wash hover:text-ink disabled:opacity-30" aria-label="Move up" disabled={pos === 0} onClick={() => move(pos, pos - 1)}>▲</button>
              <button type="button" className="rounded px-2 py-0.5 text-muted hover:bg-wash hover:text-ink disabled:opacity-30" aria-label="Move down" disabled={pos === order.length - 1} onClick={() => move(pos, pos + 1)}>▼</button>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Search-as-you-type picker over the player's own library. Choosing a suggestion calls onPick. */
export function EntityPicker({ data, kinds, onPick, disabled, placeholder = "Type a name…" }: { data: GameData; kinds: Kind[]; onPick: (kind: Kind, id: number) => void; disabled?: boolean; placeholder?: string }) {
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    const out: { kind: Kind; id: number }[] = [];
    for (const kind of kinds) {
      for (const id of poolOf(data, kind, 1)) {
        const name = kind === "tracks" ? data.index.tracks[id].lower : kind === "artists" ? data.index.artists[id].lower : data.index.albums[id].lower;
        if (name.includes(needle)) out.push({ kind, id });
        if (out.length >= 8) return out;
      }
    }
    return out;
  }, [q, kinds, data]);
  return (
    <div>
      <label className="sr-only" htmlFor="entity-picker">Your answer</label>
      <input id="entity-picker" className="input" placeholder={placeholder} value={q} disabled={disabled} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {matches.length > 0 && (
        <ul className="mt-1 divide-y divide-line rounded border border-line bg-surface text-sm">
          {matches.map((m) => {
            const v = view(data, m.kind, m.id);
            return (
              <li key={`${m.kind}${m.id}`}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-wash" onClick={() => { onPick(m.kind, m.id); setQ(""); }}>
                  <span className="min-w-0 truncate"><strong>{v.title}</strong>{v.subtitle ? <span className="text-muted"> {v.subtitle}</span> : null}</span>
                  {kinds.length > 1 && <span className="shrink-0 text-xs text-muted">{NOUN[m.kind].one}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-1 text-xs text-muted">Pick one of the suggestions to submit it.</p>
    </div>
  );
}

export const ALL_KINDS = KINDS;
