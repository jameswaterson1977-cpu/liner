/**
 * Personal records and daily results, kept in this browser only (LocalStorage; they are tiny).
 * Everything is namespaced by Last.fm username so each archive has its own history. No accounts, no server.
 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GameRecord {
  highScore: number;
  longestStreak: number;
  gamesPlayed: number;
  correct: number;
  answered: number;
  bestDaily: number | null;
}

export interface DailyResult {
  date: string;
  score: number;
  best: number;
  correct: number;
  total: number;
  attempts: number;
}

export interface GameSummary {
  score: number;
  streak: number;
  correct: number;
  total: number;
}

const base = (user: string) => `liner:games:${user.toLowerCase()}`;
const EMPTY: GameRecord = { highScore: 0, longestStreak: 0, gamesPlayed: 0, correct: 0, answered: 0, bestDaily: null };

function read<T>(store: KeyValueStore, key: string, fallback: T): T {
  try {
    const raw = store.getItem(key);
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(store: KeyValueStore, key: string, value: unknown): void {
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: records are optional */
  }
}

export const loadRecord = (store: KeyValueStore, user: string, game: string): GameRecord => read(store, `${base(user)}:rec:${game}`, EMPTY);
export const loadDaily = (store: KeyValueStore, user: string, game: string, date: string): DailyResult | null => read<DailyResult | null>(store, `${base(user)}:daily:${game}:${date}`, null);

/** Records a finished game. For a daily challenge, the day's best score is kept as well. */
export function recordGame(store: KeyValueStore, user: string, game: string, summary: GameSummary, daily?: { date: string }): GameRecord {
  const rec = loadRecord(store, user, game);
  const next: GameRecord = {
    highScore: Math.max(rec.highScore, summary.score),
    longestStreak: Math.max(rec.longestStreak, summary.streak),
    gamesPlayed: rec.gamesPlayed + 1,
    correct: rec.correct + summary.correct,
    answered: rec.answered + summary.total,
    bestDaily: rec.bestDaily,
  };
  if (daily) {
    const prev = loadDaily(store, user, game, daily.date);
    const result: DailyResult = {
      date: daily.date,
      score: prev ? prev.score : summary.score, // the first attempt of the day is the official score
      best: Math.max(prev?.best ?? 0, summary.score),
      correct: prev ? prev.correct : summary.correct,
      total: prev ? prev.total : summary.total,
      attempts: (prev?.attempts ?? 0) + 1,
    };
    write(store, `${base(user)}:daily:${game}:${daily.date}`, result);
    next.bestDaily = Math.max(next.bestDaily ?? 0, summary.score);
  }
  write(store, `${base(user)}:rec:${game}`, next);
  return next;
}

export const accuracy = (r: GameRecord): number | null => (r.answered ? r.correct / r.answered : null);

/** Daily questions are saved when first generated, so they stay identical all day even if the archive is updated. */
export function cachedQuestion<T>(store: KeyValueStore, user: string, game: string, date: string, round: number): T | null {
  try {
    const raw = store.getItem(`${base(user)}:dq:${game}:${date}:${round}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export const cacheQuestion = (store: KeyValueStore, user: string, game: string, date: string, round: number, q: unknown): void => write(store, `${base(user)}:dq:${game}:${date}:${round}`, q);

/** Saved Musical Survivor tournaments. */
export interface SavedTournament {
  id: string;
  createdAt: number;
  kind: "tracks" | "artists" | "albums";
  size: number;
  source: string;
  entrants: number[];
  /** winners[round][match] = chosen entrant id */
  winners: (number | null)[][];
  champion: number | null;
}

export function loadTournaments(store: KeyValueStore, user: string): SavedTournament[] {
  try {
    const raw = store.getItem(`${base(user)}:survivor`);
    return raw ? (JSON.parse(raw) as SavedTournament[]) : [];
  } catch {
    return [];
  }
}
export function saveTournament(store: KeyValueStore, user: string, t: SavedTournament): void {
  const all = loadTournaments(store, user).filter((x) => x.id !== t.id);
  write(store, `${base(user)}:survivor`, [t, ...all].slice(0, 40));
}
export function deleteTournament(store: KeyValueStore, user: string, id: string): void {
  write(store, `${base(user)}:survivor`, loadTournaments(store, user).filter((x) => x.id !== id));
}
