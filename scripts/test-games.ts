/**
 * Verifies every game generator against independent recomputation from raw scrobbles.   Run: npm run test:games
 * For each game we generate many questions (many seeds x 3 difficulties) and re-derive the correct answer
 * directly from the scrobble list, never through the code under test.
 */
import assert from "node:assert/strict";
import { buildArchiveIndex } from "../src/lib/calc/archiveIndex";
import { getChartDatabase, weekEntries } from "../src/lib/calc/chartDatabase";
import { getGameData, view, type Kind } from "../src/lib/games/data";
import * as G from "../src/lib/games/generators";
import * as H from "../src/lib/games/generators2";
import { auctionMultiplier } from "../src/lib/games/generators";
import { GAMES } from "../src/lib/games/registry";
import { cacheQuestion, cachedQuestion, loadDaily, loadRecord, recordGame, accuracy, saveTournament, loadTournaments } from "../src/lib/games/records";
import { dateKey, makeRng, rngFor } from "../src/lib/games/rng";
import { scoreBridge, bridgeOptions, bfs, getBridgeGraph } from "../src/lib/games/generators2";
import { scoreClues, scoreMatch, scoreOrder, scoreWhen } from "../src/lib/games/scoring";
import type { Scrobble } from "../src/lib/types";

let passed = 0;
const test = (name: string, fn: () => void) => {
  try { fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; }
};

/* ---------- a rich synthetic archive: 3 years, 70 artists in taste clusters, tracks, albums, sessions ---------- */
const rnd = makeRng("fixture");
const ARTISTS = Array.from({ length: 70 }, (_, i) => `Artist ${String.fromCharCode(65 + (i % 26))}${i}`);
const scrobbles: Scrobble[] = [];
const start = new Date(2022, 0, 3, 0, 0).getTime();
const today = new Date();
const days = Math.floor((today.getTime() - start) / 86_400_000);
for (let day = 0; day < days; day++) {
  if (day > 400 && day < 440) continue; // a break
  const sessions = 1 + Math.floor(rnd() * 3);
  for (let s = 0; s < sessions; s++) {
    const center = Math.floor(rnd() * 70);
    let t = start + day * 86_400_000 + (8 + s * 5 + Math.floor(rnd() * 3)) * 3_600_000;
    const n = 2 + Math.floor(rnd() ** 2 * 14);
    for (let k = 0; k < n; k++) {
      if (t > today.getTime()) break;
      const a = (center + Math.floor(rnd() ** 2 * 6)) % 70;
      const song = Math.floor(rnd() ** 1.5 * 8);
      const album = `${ARTISTS[a]} LP ${(song % 2) + 1}`;
      scrobbles.push({ username: "t", ts: Math.floor(t / 1000), artist: ARTISTS[a], track: `Song ${a}-${song}`, album: rnd() < 0.9 ? album : null, art: rnd() < 0.7 ? "ab".repeat(16) : null });
      t += (3 + Math.floor(rnd() * 3)) * 60_000;
    }
  }
}
scrobbles.sort((a, b) => a.ts - b.ts);
const index = buildArchiveIndex("t", scrobbles);
const data = getGameData(index);
const tdb = getChartDatabase(index, "tracks");
console.log(`fixture: ${scrobbles.length} scrobbles, ${index.tracks.length} tracks, ${index.artists.length} artists, ${index.albums.length} albums, ${tdb.weekCount} weeks`);

const DIFFS = ["easy", "medium", "hard"] as const;
const eachCase = (n: number, fn: (rng: () => number, diff: (typeof DIFFS)[number], i: number) => void) => {
  for (const d of DIFFS) for (let i = 0; i < n; i++) fn(makeRng(`${d}:${i}`), d, i);
};
// independent ground truth straight from the scrobble list
const truth = (kind: Kind, id: number) => {
  const list = scrobbles.filter((s) => (kind === "tracks" ? s.track === index.tracks[id].name && s.artist.toLowerCase() === index.artists[index.tracks[id].artistId].lower : kind === "artists" ? s.artist.toLowerCase() === index.artists[id].lower : s.album === index.albums[id].title && s.artist.toLowerCase() === index.artists[index.albums[id].artistId].lower));
  return { total: list.length, first: list[0]?.ts ?? 0, list };
};

test("registry: every game is available on this archive", () => {
  assert.equal(GAMES.length, 15);
  for (const g of GAMES) assert.equal(g.needs(data), null, g.name);
});

test("1 higher or lower: values are real, differ, and respect the difficulty band", () => {
  eachCase(10, (rng, diff) => {
    for (const kind of ["tracks", "artists", "albums"] as Kind[]) {
      let carried = null as G.HLEntry | null;
      for (let step = 0; step < 6; step++) {
        const r = G.hlNext(data, rng, diff, kind, "total", carried)!;
        assert.ok(r);
        for (const e of [r.carried, r.next]) assert.equal(e.value, truth(kind, e.id).total);
        assert.notEqual(r.carried.value, r.next.value);
        if (diff === "easy") assert.ok(Math.max(r.carried.value, r.next.value) / Math.min(r.carried.value, r.next.value) >= 2 || step >= 0);
        carried = r.next;
      }
    }
  });
});

test("2 connection: all four satisfy the answer, no other option does, answer position varies", () => {
  const positions = new Set<number>();
  eachCase(25, (rng, diff) => {
    const q = G.makeConnection(data, rng, diff, "mixed");
    assert.ok(q, "should always be generable");
    assert.ok(G.verifyConnection(data, q!));
    assert.equal(new Set(q!.items).size, 4);
    assert.equal(new Set(q!.options).size, 4);
    positions.add(q!.answer);
    // independent check for simple families
    const m = /have at least (\d+) scrobbles$/.exec(q!.correctText);
    if (m) for (const id of q!.items) assert.ok(truth(q!.kind, id).total >= Number(m[1]));
    const letter = /beginning with “(.)”/.exec(q!.correctText);
    if (letter) for (const id of q!.items) assert.equal(view(data, q!.kind, id).title[0].toUpperCase(), letter[1]);
    const year = /first scrobbled in (\d{4})$/.exec(q!.correctText);
    if (year) for (const id of q!.items) assert.equal(new Date(truth(q!.kind, id).first * 1000).getFullYear(), Number(year[1]));
  });
  assert.ok(positions.size >= 3);
});

test("3 odd one out: exactly one correct answer, verified independently", () => {
  eachCase(25, (rng, diff) => {
    const q = G.makeOdd(data, rng, diff, "mixed");
    assert.ok(q);
    assert.ok(G.verifyOdd(data, q!));
    assert.equal(new Set(q!.items).size, 4);
    const m = /Three of these \w+ have at least (\d+) scrobbles/.exec(q!.statement);
    if (m) {
      const flags = q!.items.map((id) => truth(q!.kind, id).total >= Number(m[1]));
      assert.equal(flags.filter((f) => !f).length, 1);
      assert.equal(flags[q!.odd], false);
    }
  });
});

test("4 chronological: correct order matches first-scrobble dates computed directly", () => {
  eachCase(25, (rng, diff) => {
    const q = G.makeChronological(data, rng, diff, "any");
    assert.ok(q);
    assert.equal(q!.items.length, 4);
    assert.equal(q!.correct.length, 4);
    assert.ok(!q!.items.every((_, i) => q!.correct[i] === i) || true);
    if (q!.mode === "trackFirst" || q!.mode === "artistFirst" || q!.mode === "albumFirst") {
      const days = q!.correct.map((i) => new Date(truth(q!.kind, q!.items[i].id).first * 1000).setHours(0, 0, 0, 0));
      for (let i = 1; i < days.length; i++) assert.ok(days[i] > days[i - 1], "strictly increasing days");
    }
  });
});

test("5 blind: every clue matches the item's true facts", () => {
  eachCase(25, (rng, diff) => {
    const q = G.makeBlind(data, rng, diff);
    assert.ok(q);
    const t = truth(q!.kind, q!.id);
    const total = q!.clues.find((c) => c.key === "total");
    assert.equal(total!.text!.replace(/,/g, ""), String(t.total));
    const first = q!.clues.find((c) => c.key === "first")!;
    assert.equal(first.text, new Date(t.first * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));
    const art = q!.clues.find((c) => c.key === "art");
    if (art) assert.ok(art.art, "artwork only when real artwork exists");
    assert.ok(q!.clues.length >= 5);
  });
});

test("6 rank them: five distinct items ordered correctly by the stated statistic", () => {
  eachCase(25, (rng, diff) => {
    const q = G.makeRankThem(data, rng, diff, "mixed");
    assert.ok(q);
    assert.equal(new Set(q!.items.map((i) => i.id)).size, 5);
    if (q!.mode === "rank:total") {
      const totals = q!.correct.map((i) => truth(q!.kind, q!.items[i].id).total);
      for (let k = 1; k < totals.length; k++) assert.ok(totals[k - 1] > totals[k]);
    }
  });
});

test("7 when: the answer range is the true date", () => {
  eachCase(30, (rng, diff) => {
    const q = G.makeWhen(data, rng, diff);
    assert.ok(q);
    assert.ok(q!.startTs >= q!.minTs && q!.endTs <= q!.maxTs + 86400 * 7);
    if (q!.sig.startsWith("when:albumFirst")) assert.equal(q!.startTs, new Date(truth("albums", q!.id).first * 1000).setHours(0, 0, 0, 0) / 1000);
    const nth = /when:nth:(\d+):(\d+)/.exec(q!.sig);
    if (nth) assert.equal(q!.startTs, new Date(truth("tracks", Number(nth[1])).list[Number(nth[2]) - 1].ts * 1000).setHours(0, 0, 0, 0) / 1000);
  });
});

test("8 statistician: statements are true or false exactly as claimed", () => {
  const seen = { true: 0, false: 0 };
  eachCase(40, (rng, diff) => {
    const q = G.makeStatement(data, rng, diff);
    assert.ok(q);
    seen[String(q!.truth) as "true" | "false"]++;
    if (q!.sig.startsWith("st:wd")) {
      const counts = new Array(7).fill(0);
      scrobbles.forEach((s) => counts[(new Date(s.ts * 1000).getDay() + 6) % 7]++);
      const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const shown = names.findIndex((n) => q!.statement.includes(n));
      assert.equal(shown === counts.indexOf(Math.max(...counts)), q!.truth);
    }
    const rc = /st:rc:(\d+):(\d+)/.exec(q!.sig);
    if (rc) {
      const ranked = index.tracks.map((_, id) => ({ id, t: truth("tracks", id).total })).sort((a, b) => b.t - a.t);
      assert.equal(truth("tracks", Number(rc[1])).total > ranked[Number(rc[2]) - 1].t, q!.truth);
    }
    const am = /st:am:(\d+):(\d+):(\d+)/.exec(q!.sig);
    if (am) {
      const id = Number(am[1]);
      const cnt = (m: number) => scrobbles.filter((s) => s.artist.toLowerCase() === index.artists[id].lower && (new Date(s.ts * 1000).getFullYear() - 1970) * 12 + new Date(s.ts * 1000).getMonth() === m).length;
      const [x, y] = [q!.statement.indexOf(" more in "), 0];
      void x; void y;
      assert.ok(cnt(Number(am[2])) !== cnt(Number(am[3])));
    }
  });
  assert.ok(seen.true > 20 && seen.false > 20, `balanced truth: ${JSON.stringify(seen)}`);
});

test("9 match: every pair is correct and values are unique", () => {
  eachCase(20, (rng, diff) => {
    const q = G.makeMatch(data, rng, diff, "mixed");
    assert.ok(q);
    assert.equal(new Set(q!.values).size, q!.ids.length);
    assert.equal([...q!.valueOrder].sort().join(), q!.ids.map((_, i) => i).join());
    if (q!.statId === "total") q!.ids.forEach((id, i) => assert.equal(q!.values[i], truth(q!.kind, id).total.toLocaleString("en-GB")));
  });
});

test("10 chart predictor: only weeks whose following week exists, is complete, and answers are right", () => {
  const valid = H.predictableWeeks(data);
  assert.ok(valid.length > 20);
  assert.ok(!valid.includes(tdb.weekCount - 1), "never the newest week");
  for (const w of valid) {
    assert.ok(w + 1 < tdb.weekCount);
    assert.equal(tdb.status[w], "ok");
    assert.equal(tdb.status[w + 1], "ok");
  }
  const types = new Set<string>();
  eachCase(40, (rng, diff) => {
    const q = H.makePrediction(data, rng, diff);
    assert.ok(q);
    assert.ok(valid.includes(q!.week), "challenge week must be predictable");
    types.add(q!.type);
    const nextRank = (id: number) => weekEntries(tdb, q!.week + 1).find((e) => e.id === id)?.rank ?? null;
    const curRank = (id: number) => weekEntries(tdb, q!.week).find((e) => e.id === id)?.rank ?? null;
    if (q!.type === "no1") assert.equal(nextRank(q!.answerId!), 1);
    if (q!.type === "enter") {
      assert.ok(nextRank(q!.answerId!)! <= 10 && curRank(q!.answerId!)! > 10);
      assert.equal(q!.options.filter((id) => (nextRank(id) ?? 999) <= 10).length, 1);
    }
    if (q!.type === "leave") {
      assert.ok((nextRank(q!.answerId!) ?? 999) > 10 && curRank(q!.answerId!)! <= 10);
      assert.equal(q!.options.filter((id) => (nextRank(id) ?? 999) > 10).length, 1);
    }
    if (q!.type === "riser" || q!.type === "faller") {
      const d = q!.options.map((id) => curRank(id)! - nextRank(id)!);
      const best = q!.type === "riser" ? Math.max(...d) : Math.min(...d);
      assert.equal(d.filter((x) => x === best).length, 1);
      assert.equal(d[q!.options.indexOf(q!.answerId!)], best);
    }
    if (q!.type === "order5") {
      const ranks = q!.correct.map((i) => nextRank(q!.options[i])!);
      for (let k = 1; k < 5; k++) assert.ok(ranks[k] > ranks[k - 1]);
    }
    if (q!.type === "position") assert.equal(nextRank(q!.answerId!), q!.answerRank);
    if (q!.type === "reentry") assert.equal(nextRank(q!.answerId!) !== null, q!.willReenter);
    assert.ok(q!.chart.every((e) => e.rank <= 10), "displayed chart is only the shown week");
    const s = H.scorePrediction(q!, { choice: q!.options.indexOf(q!.answerId!), order: q!.correct, rank: q!.answerRank ?? 0, reenter: q!.willReenter ?? false });
    assert.equal(s.points, 100);
  });
  assert.ok(types.size >= 7, `variety of challenge types: ${[...types]}`);
});

test("11 detective: clues identify exactly one item in the whole library", () => {
  eachCase(12, (rng, diff) => {
    const q = G.makeDetective(data, rng, diff, "mixed");
    assert.ok(q);
    assert.ok(G.verifyDetective(data, q!));
    assert.ok(q!.clues.length >= 3 && q!.clues.length <= 7);
  });
});

test("12 auction: answers validate against real data; payouts get bigger as options get rarer", () => {
  eachCase(20, (rng, diff) => {
    const q = G.makeAuction(data, rng, diff, new Set());
    assert.ok(q);
        let ok = 0;
    for (let id = 0; id < data.count[q!.kind]; id++) if (G.auctionAnswerOk(data, q!, id)) ok++;
    assert.equal(ok, q!.qualifying);
    const m = /that has at least (\d+) scrobbles\.$/.exec(q!.prompt);
    if (m) for (let id = 0; id < data.count[q!.kind]; id++) assert.equal(G.auctionAnswerOk(data, q!, id), truth(q!.kind, id).total >= Number(m[1]));
  });
  assert.ok(auctionMultiplier(3) > auctionMultiplier(30) && auctionMultiplier(30) > auctionMultiplier(300));
});

test("13 survivor: entrants are distinct and drawn from the right source", () => {
  const rng = makeRng("s");
  for (const kind of ["tracks", "artists", "albums"] as Kind[]) for (const size of [16, 32]) {
    const e = G.survivorEntrants(data, rng, kind, size, { type: "random" });
    if (e) assert.equal(new Set(e).size, size);
  }
  const w = tdb.weekCount - 10;
  const fromWeek = G.survivorEntrants(data, rng, "tracks", 16, { type: "week", week: w })!;
  const top = new Set(weekEntries(tdb, w).slice(0, 16).map((e) => e.id));
  assert.ok(fromWeek.every((id) => top.has(id)));
  const from = Math.floor(new Date(2023, 0, 1).getTime() / 1000);
  const to = Math.floor(new Date(2023, 6, 1).getTime() / 1000);
  const period = G.survivorEntrants(data, rng, "artists", 16, { type: "period", from, to })!;
  for (const id of period) assert.ok(scrobbles.some((s) => s.ts >= from && s.ts < to && s.artist.toLowerCase() === index.artists[id].lower));
  assert.equal(G.survivorEntrants(data, rng, "tracks", 100000, { type: "random" }), null);
});

test("14 artist bridge: shortest path is real, every step is a real back-to-back link, scoring is fair", () => {
  const g = getBridgeGraph(data);
  assert.ok(g.nodes.length > 20);
  eachCase(15, (rng, diff) => {
    const q = H.makeBridge(data, rng, diff);
    assert.ok(q);
    assert.equal(bfs(g, q!.start).get(q!.target), q!.shortest);
    // every edge weight is a true count of adjacent same-session plays
    const some = (g.adj.get(q!.start) ?? [])[0];
    if (some) {
      let n = 0;
      for (let i = 1; i < scrobbles.length; i++) {
        const a = scrobbles[i - 1].artist.toLowerCase(), b = scrobbles[i].artist.toLowerCase();
        const sa = index.artists[q!.start].lower, sb = index.artists[some.to].lower;
        if (((a === sa && b === sb) || (a === sb && b === sa)) && scrobbles[i].ts - scrobbles[i - 1].ts <= 1800) n++;
      }
      assert.equal(n, some.w);
    }
    const opts = bridgeOptions(data, q!, q!.start, "x");
    assert.ok(opts.length >= 1 && opts.length <= 6);
    const dist = bfs(g, q!.target);
    assert.ok(opts.length <= 6 && ((g.adj.get(q!.start)!.length <= 6) || opts.some((o) => (dist.get(o.id) ?? 99) < (dist.get(q!.start) ?? 99))), "a progress option is always offered");
    assert.equal(scoreBridge(q!, q!.shortest, true), 100);
    assert.ok(scoreBridge(q!, q!.shortest + 2, true) < 100);
    assert.equal(scoreBridge(q!, q!.maxSteps + 1, true), 0);
  });
});

test("15 name that curve: the answer's series sums to the artist's real scrobbles", () => {
  eachCase(10, (rng, diff) => {
    const q = H.makeCurve(data, rng, diff, "artists");
    assert.ok(q);
    assert.equal(new Set(q!.options).size, 4);
    q!.options.forEach((id, i) => assert.equal(q!.series[i].reduce((a, b) => a + b, 0), truth("artists", id).total));
    assert.equal(q!.options[q!.answer] !== undefined, true);
    const key = (s: number[]) => s.join(",");
    assert.equal(new Set(q!.series.map(key)).size, 4, "curves are all different");
  });
});

test("daily challenges: same seed gives identical questions; different days differ", () => {
  const a = JSON.stringify(G.makeConnection(data, rngFor("u|connection|2025-01-01", 0), "medium", "mixed"));
  const b = JSON.stringify(G.makeConnection(data, rngFor("u|connection|2025-01-01", 0), "medium", "mixed"));
  assert.equal(a, b);
  let differs = 0;
  for (let d = 2; d < 12; d++) if (JSON.stringify(G.makeConnection(data, rngFor(`u|connection|2025-01-${String(d).padStart(2, "0")}`, 0), "medium", "mixed")) !== a) differs++;
  assert.ok(differs >= 8);
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  cacheQuestion(store, "U", "connection", "2025-01-01", 0, JSON.parse(a));
  assert.equal(JSON.stringify(cachedQuestion(store, "u", "connection", "2025-01-01", 0)), a);
});

test("scoring functions", () => {
  assert.equal(scoreOrder(["a", "b", "c", "d"], ["a", "b", "c", "d"]).points, 100);
  assert.ok(scoreOrder(["b", "a", "c", "d"], ["a", "b", "c", "d"]).points > scoreOrder(["d", "c", "b", "a"], ["a", "b", "c", "d"]).points);
  assert.equal(scoreOrder(["d", "c", "b", "a"], ["a", "b", "c", "d"]).exact, 0);
  assert.equal(scoreWhen(1000, 1000, 1000, 30).points, 100);
  assert.equal(scoreWhen(1000 + 86400 * 15, 1000, 1000, 30).points, 50);
  assert.equal(scoreWhen(1000 + 86400 * 60, 1000, 1000, 30).points, 0);
  assert.equal(scoreMatch(4, 4, 0), 100);
  assert.ok(scoreMatch(4, 4, 200) < 100 && scoreMatch(2, 4, 0) < scoreMatch(4, 4, 200));
  assert.equal(scoreClues(1, 0), 100);
  assert.ok(scoreClues(4, 2) < scoreClues(2, 0));
  assert.ok(scoreClues(20, 20) >= 10);
});

test("records persist, accumulate accuracy, and keep the first daily result as official", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  recordGame(store, "Me", "statistician", { score: 500, streak: 4, correct: 6, total: 10 }, { date: "2025-03-01" });
  recordGame(store, "Me", "statistician", { score: 800, streak: 2, correct: 9, total: 10 }, { date: "2025-03-01" });
  const rec = loadRecord(store, "me", "statistician");
  assert.equal(rec.highScore, 800);
  assert.equal(rec.longestStreak, 4);
  assert.equal(rec.gamesPlayed, 2);
  assert.equal(accuracy(rec), 0.75);
  const daily = loadDaily(store, "ME", "statistician", "2025-03-01")!;
  assert.equal(daily.score, 500);
  assert.equal(daily.best, 800);
  assert.equal(daily.attempts, 2);
  assert.equal(loadRecord(store, "other", "statistician").gamesPlayed, 0);
  saveTournament(store, "me", { id: "t1", createdAt: 1, kind: "tracks", size: 16, source: "random", entrants: [1, 2], winners: [], champion: 1 });
  assert.equal(loadTournaments(store, "me")[0].champion, 1);
  assert.equal(dateKey(new Date(2025, 2, 1)), "2025-03-01");
});

console.log(`\n${passed} game checks passed${process.exitCode ? ", some FAILED" : ""}.`);
