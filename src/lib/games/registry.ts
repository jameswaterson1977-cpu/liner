/** The 15 games: names, descriptions, modes and how many rounds each plays. */
import { getGameData, type GameData } from "./data";
import * as G from "./generators";
import * as H from "./generators2";
import { makeRng } from "./rng";

export type Mode = "quick" | "daily" | "endless";

export interface GameDef {
  id: string;
  number: number;
  name: string;
  blurb: string;
  glyph: string;
  modes: Mode[];
  rounds: number;
  /** Whether the player can choose tracks/artists/albums. */
  kinds: boolean;
  original?: boolean;
  /** Returns a reason when the archive can't support the game yet, otherwise null. */
  needs: (data: GameData) => string | null;
}

const probe = (fn: (d: GameData) => unknown, reason: string) => (d: GameData) => (d.index.size > 0 && fn(d) ? null : reason);
const r = () => makeRng("availability-probe");

export const GAMES: GameDef[] = [
  { id: "higher-lower", number: 1, name: "Higher or Lower", blurb: "Two items, one hidden number. Is it higher or lower? Keep your streak alive.", glyph: "↕", modes: ["quick", "daily", "endless"], rounds: 1, kinds: true, needs: probe((d) => G.hlNext(d, r(), "easy", "tracks", "total", null), "Needs a few more tracks in your archive.") },
  { id: "connection", number: 2, name: "Find the Connection", blurb: "Four items share a hidden fact from your history. What links them?", glyph: "∷", modes: ["quick", "daily", "endless"], rounds: 8, kinds: true, needs: probe((d) => G.makeConnection(d, r(), "easy", "mixed"), "Needs more variety in your archive.") },
  { id: "odd-one-out", number: 3, name: "Odd One Out", blurb: "Three items fit the statement. One does not. Spot it.", glyph: "≠", modes: ["quick", "daily", "endless"], rounds: 8, kinds: true, needs: probe((d) => G.makeOdd(d, r(), "easy", "mixed"), "Needs more variety in your archive.") },
  { id: "chronological", number: 4, name: "Chronological Order", blurb: "Drag four items into the order they entered your listening history.", glyph: "⇅", modes: ["quick", "daily", "endless"], rounds: 6, kinds: false, needs: probe((d) => G.makeChronological(d, r(), "easy"), "Needs a longer listening history.") },
  { id: "blind", number: 5, name: "Blind Listening History", blurb: "Name the track or artist from clues, revealed one at a time.", glyph: "?", modes: ["quick", "daily", "endless"], rounds: 5, kinds: false, needs: probe((d) => G.makeBlind(d, r(), "easy"), "Needs more tracks in your archive.") },
  { id: "rank-them", number: 6, name: "Rank Them", blurb: "Arrange five items by a statistic, from most to fewest, highest to lowest.", glyph: "≡", modes: ["quick", "daily", "endless"], rounds: 6, kinds: true, needs: probe((d) => G.makeRankThem(d, r(), "easy", "mixed"), "Needs more variety in your archive.") },
  { id: "when", number: 7, name: "When Did It Happen?", blurb: "Pick the date of a milestone in your listening history.", glyph: "◷", modes: ["quick", "daily", "endless"], rounds: 6, kinds: false, needs: probe((d) => G.makeWhen(d, r(), "easy"), "Needs a longer listening history.") },
  { id: "statistician", number: 8, name: "The Statistician", blurb: "True or false? Statements about your listening, with the numbers revealed after.", glyph: "✓", modes: ["quick", "daily", "endless"], rounds: 10, kinds: false, needs: probe((d) => G.makeStatement(d, r(), "easy"), "Needs a longer listening history.") },
  { id: "match", number: 9, name: "Match the Numbers", blurb: "Match each item to its statistic, against the clock.", glyph: "⇄", modes: ["quick", "daily", "endless"], rounds: 4, kinds: true, needs: probe((d) => G.makeMatch(d, r(), "easy", "mixed"), "Needs more variety in your archive.") },
  { id: "chart-predictor", number: 10, name: "Chart Predictor", blurb: "Study a past weekly chart and predict the following week. The real answer is in your archive.", glyph: "↗", modes: ["quick", "daily", "endless"], rounds: 6, kinds: false, needs: probe((d) => H.makePrediction(d, r(), "easy"), "Needs several weeks of complete weekly charts.") },
  { id: "detective", number: 11, name: "The Listening Detective", blurb: "A mystery item. Each clue narrows the field to exactly one.", glyph: "◎", modes: ["quick", "daily", "endless"], rounds: 4, kinds: true, needs: probe((d) => G.makeDetective(d, r(), "easy", "mixed"), "Needs more variety in your archive.") },
  { id: "auction", number: 12, name: "The Listening Auction", blurb: "Wager points on naming something that fits the challenge. Bank or risk it.", glyph: "$", modes: ["quick", "daily"], rounds: 8, kinds: false, needs: probe((d) => G.makeAuction(d, r(), "easy", new Set()), "Needs more variety in your archive.") },
  { id: "survivor", number: 13, name: "Musical Survivor", blurb: "A 16 or 32 item knockout. Pick your favourite in every matchup until one remains.", glyph: "♛", modes: ["quick", "daily"], rounds: 1, kinds: true, needs: probe((d) => G.survivorEntrants(d, r(), "tracks", 16, { type: "random" }), "Needs at least 16 tracks played twice or more.") },
  { id: "bridge", number: 14, name: "Artist Bridge", blurb: "Travel from one artist to another through the artists you actually play back to back.", glyph: "⌁", modes: ["quick", "daily", "endless"], rounds: 3, kinds: false, original: true, needs: probe((d) => H.makeBridge(d, r(), "easy"), "Needs more artists you play in sequence.") },
  { id: "curve", number: 15, name: "Name That Curve", blurb: "Recognise who it is from the shape of their listening over time.", glyph: "∿", modes: ["quick", "daily", "endless"], rounds: 8, kinds: false, original: true, needs: probe((d) => H.makeCurve(d, r(), "easy", "artists"), "Needs more artists with a long history.") },
];

export const gameById = (id: string): GameDef | undefined => GAMES.find((g) => g.id === id);
export { getGameData };
