/** Checks the Explore analytics against hand-computed expectations.  Run: npm run test:explore */
import assert from "node:assert/strict";
import { buildArchiveIndex } from "../src/lib/calc/archiveIndex";
import * as X from "../src/lib/calc/explore";
import type { Scrobble } from "../src/lib/types";

let passed = 0;
const test = (name: string, fn: () => void) => {
  try { fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; }
};
const at = (y: number, m: number, d: number, h = 12, min = 0) => Math.floor(new Date(y, m, d, h, min).getTime() / 1000);
const mk = (ts: number, artist: string, track: string): Scrobble => ({ username: "t", ts, artist, track, album: null, art: null });

const s: Scrobble[] = [];
for (let m = 0; m < 24; m++) s.push(mk(at(2022, m, 5), "Steady", "S1"));            // plays every month for 2 years
for (let k = 0; k < 40; k++) s.push(mk(at(2022, 0, 10, 10, k), "Gone", "G1"));        // 40 plays in Jan 2022, never again
s.push(mk(at(2022, 2, 1), "Comeback", "C1"), mk(at(2023, 8, 1), "Comeback", "C1"));  // 549-day silence then return
for (let k = 0; k < 4; k++) s.push(mk(at(2022, 5, 20, 20, k), "Rep", "R1"));          // 4 in a row (3 repeats)
s.push(mk(at(2022, 5, 20, 22, 0), "Rep", "R1"));                                      // a later session
s.sort((a, b) => a.ts - b.ts);
const idx = buildArchiveIndex("t", s);
const id = (name: string) => idx.artists.findIndex((a) => a.name === name);

test("loyalty: steady listener scores 1, abandoned artist scores low", () => {
  const rows = X.getArtistLoyalty(idx, 20, 6);
  const steady = rows.find((r) => r.artistId === id("Steady"))!;
  assert.equal(steady.activeMonths, 24);
  assert.ok(steady.loyalty > 0.95);
  const gone = rows.find((r) => r.artistId === id("Gone"))!;
  assert.equal(gone.activeMonths, 1);
  assert.ok(gone.loyalty < 0.1 && gone.continuity === 1);
});
test("abandoned artists listed with the year they stopped", () => {
  const { rows, byYear } = X.getAbandonedArtists(idx, 30, 365);
  assert.deepEqual(rows.map((r) => r.artistId), [id("Gone")]);
  assert.deepEqual(byYear, [{ year: 2022, count: 1 }]);
});
test("comebacks: finds the 549-day silence with plays before/after", () => {
  const c = X.getComebacks(idx, 365);
  assert.equal(c.length, 1);
  assert.equal(c[0].playsBefore, 1);
  assert.equal(c[0].playsAfter, 1);
  assert.ok(c[0].gapDays >= 548 && c[0].gapDays <= 550);
});
test("discovery: new artists per month and fresh-listening share", () => {
  const d = X.getDiscovery(idx);
  assert.equal(d.monthly.reduce((a, m) => a + m.count, 0), idx.artists.length);
  const y2022 = d.yearly.find((y) => y.year === 2022)!;
  assert.equal(y2022.newArtists, 4);
  assert.ok(y2022.freshShare > 0.9);
});
test("on this day: counts that exact date in each year", () => {
  const out = X.getOnThisDay(idx, 0, 10);
  assert.equal(out.find((o) => o.year === 2022)!.count, 40);
  assert.equal(out.find((o) => o.year === 2023)!.count, 0);
});
test("repeats: consecutive same-track plays", () => {
  const r = X.getRepeatStats(idx);
  assert.equal(r.longest[0].length >= 4, true);
  assert.equal(idx.tracks[r.longest[0].trackId].name === "G1" || idx.tracks[r.longest[0].trackId].name === "R1", true);
  assert.ok(r.repeatShare > 0.5);
});
test("sessions: 30-minute gap splits the evening plays from the late one", () => {
  const a = X.getSessions(idx, 30);
  assert.ok(a.sessions >= 24);
  assert.equal(a.longest[0].scrobbles, 40);
  assert.equal(a.sizeBuckets.reduce((n, b) => n + b.count, 0), a.sessions);
  assert.ok(X.getSessions(idx, 1).sessions >= a.sessions);
});
test("anomalous days: the 40-play day stands out", () => {
  const r = X.getAnomalousDays(idx);
  assert.equal(r.days[0]?.count, 40);
  assert.equal(r.days[0]?.topArtistId, id("Gone"));
});
test("rivalry: monthly head-to-head adds up", () => {
  const r = X.getRivalry(idx, id("Steady"), id("Gone"));
  assert.equal(r.totalA, 24);
  assert.equal(r.totalB, 40);
  assert.equal(r.monthsLedA + r.monthsLedB <= r.months.length, true);
});
test("taste drift: year similarity is between 0 and 1", () => {
  const t = X.getTasteDrift(idx);
  assert.equal(t.length, 2);
  assert.equal(t[0].similarityToPrevious, null);
  assert.ok(t[1].similarityToPrevious! >= 0 && t[1].similarityToPrevious! <= 1);
});
test("artist depth and time capsule", () => {
  assert.equal(X.getArtistDepth(idx, 20)[0].distinctTracks, 1);
  const tc = X.getTimeCapsule(idx);
  assert.deepEqual(tc.map((y) => y.year), [2022, 2023]);
  assert.equal(tc.reduce((n, y) => n + y.scrobbles, 0), idx.size);
});
console.log(`\n${passed} explore checks passed${process.exitCode ? ", some FAILED" : ""}.`);
