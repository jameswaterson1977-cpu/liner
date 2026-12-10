/** Verifies the chart database against an independent brute-force calculation.  Run: npm run test:charts */
import assert from "node:assert/strict";
import { buildArchiveIndex } from "../src/lib/calc/archiveIndex";
import { getAllCareers, getChartDatabase, getNumberOnes, getWeekMovement, positionInWeek, rankSeries, scanCareer, weekEntries } from "../src/lib/calc/chartDatabase";
import { analyseActivity, findDominancePeriods, getWeekMetrics, summarizeRange } from "../src/lib/calc/chartEras";
import { buildRecordList, RECORD_DEFS } from "../src/lib/calc/chartRecords";
import type { Scrobble } from "../src/lib/types";

let passed = 0;
const test = (name: string, fn: () => void) => {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`FAIL  ${name}\n`, e);
    process.exitCode = 1;
  }
};

// Deterministic pseudo-random archive: 90 weeks across a DST change, with a break, ties, repeats and MBIDs.
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const ARTISTS = ["A", "B", "C", "D", "E", "F"];
const scrobbles: Scrobble[] = [];
const startMs = new Date(2023, 0, 4, 10).getTime(); // a Wednesday: first week is partial
for (let day = 0; day < 90 * 7; day++) {
  if (day > 200 && day < 230) continue; // a 30-day listening break → empty weeks
  const plays = Math.floor(rnd() * 12);
  for (let k = 0; k < plays; k++) {
    const artist = ARTISTS[Math.floor(rnd() ** 2 * ARTISTS.length)];
    const song = Math.floor(rnd() ** 2 * 8);
    const ts = Math.floor((new Date(startMs).getTime() + day * 86_400_000 + k * 600_000 + Math.floor(rnd() * 3_000_000)) / 1000);
    scrobbles.push({ username: "t", ts, artist, track: `${artist} song ${song}`, album: null, art: null, trackMbid: song === 3 ? `mbid-${artist}-3` : undefined });
  }
}
scrobbles.sort((a, b) => a.ts - b.ts);
const index = buildArchiveIndex("t", scrobbles);
const db = getChartDatabase(index, "tracks");

console.log(`TZ=${process.env.TZ ?? "system"}, ${scrobbles.length} scrobbles, ${db.weekCount} weeks`);

test("every scrobble lands in exactly one week and weeks start Monday 00:00 local", () => {
  let total = 0;
  for (let w = 0; w < db.weekCount; w++) for (const e of weekEntries(db, w)) total += e.count;
  assert.equal(total, scrobbles.length);
  db.slots.forEach((s, w) => {
    const d = new Date(s.start * 1000);
    assert.equal(d.getDay(), 1);
    assert.equal(d.getHours() + d.getMinutes(), 0);
    if (w > 0) assert.equal(s.start, db.slots[w - 1].end);
  });
  for (let i = 0; i < index.size; i += 97) {
    const w = db.slots.findIndex((s) => index.ts[i] >= s.start && index.ts[i] < s.end);
    assert.ok(i >= db.slots[w].lo && i < db.slots[w].hi);
  }
});

test("weekly ranks match a brute-force count, with shared ranks for ties", () => {
  for (const w of [0, 1, 17, 40, 63, 80]) {
    const slot = db.slots[w];
    const counts = new Map<number, number>();
    for (const s of scrobbles) if (s.ts >= slot.start && s.ts < slot.end) {
      const id = index.tracks.findIndex((t) => t.lower === s.track.toLowerCase());
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const entries = weekEntries(db, w);
    assert.equal(entries.length, counts.size);
    entries.forEach((e) => {
      assert.equal(e.count, counts.get(e.id));
      const higher = [...counts.values()].filter((c) => c > e.count).length;
      assert.equal(e.rank, higher + 1);
    });
  }
});

test("track with a MusicBrainz id keeps one identity", () => {
  const withMbid = index.tracks.filter((t) => t.mbid);
  assert.ok(withMbid.length > 0);
  const merged = buildArchiveIndex("t", [
    { username: "t", ts: 1, artist: "X", track: "Song", album: null, art: null, trackMbid: "m1" },
    { username: "t", ts: 2, artist: "X", track: "SONG (renamed)", album: null, art: null, trackMbid: "m1" },
    { username: "t", ts: 3, artist: "x", track: "song", album: null, art: null },
  ]);
  assert.equal(merged.tracks.length, 1);
});

test("careers match brute force: peak, tiers, runs, re-entries", () => {
  for (const id of [0, 1, 5, 9, 20]) {
    const series = rankSeries(db, id);
    const career = scanCareer(db, id)!;
    const ranks = series.filter((r): r is number => r !== null);
    assert.equal(career.weeks, ranks.length);
    assert.equal(career.peak, Math.min(...ranks));
    assert.equal(career.top10, ranks.filter((r) => r <= 10).length);
    let best = 0, cur = 0, reEntries = 0, seen = false, gap = false;
    series.forEach((r) => {
      if (r !== null) { cur++; best = Math.max(best, cur); if (gap && seen) reEntries++; seen = true; gap = false; }
      else { cur = 0; if (seen) gap = true; }
    });
    assert.equal(career.longestRun.length, best);
    assert.equal(career.reEntries, reEntries);
    assert.equal(positionInWeek(db, id, career.firstWeek)?.rank, series[career.firstWeek]);
  }
});

test("number ones: every non-empty week has a #1, streak and new/returning flags are consistent", () => {
  const ones = getNumberOnes(index, db);
  assert.equal(ones.length, db.status.filter((s) => s !== "empty").length);
  const seen = new Set<number>();
  ones.forEach((n) => {
    n.ids.forEach((id, i) => {
      assert.equal(positionInWeek(db, id, n.week)?.rank, 1);
      assert.equal(n.kinds[i] === "new", !seen.has(id));
      assert.ok(n.streaks[i] >= 1);
    });
    n.ids.forEach((id) => seen.add(id));
  });
  const careers = getAllCareers(index, db);
  const totalNo1 = careers.reduce((s, c) => s + c.at1, 0);
  assert.equal(totalNo1, ones.reduce((s, n) => s + n.ids.length, 0));
});

test("movement: new vs re-entry vs exit are classified by the previous week only", () => {
  for (let w = 1; w < db.weekCount; w++) {
    const m = getWeekMovement(db, w);
    m.newEntries.forEach((e) => assert.ok(db.appWeek[db.entityOffsets[e.id]] === w));
    m.reEntries.forEach((e) => {
      assert.ok(db.appWeek[db.entityOffsets[e.id]] < w);
      assert.equal(positionInWeek(db, e.id, w - 1), null);
    });
    m.exits.forEach((x) => assert.equal(positionInWeek(db, x.id, w), null));
    m.risers.forEach((r) => assert.ok(r.delta > 0 && positionInWeek(db, r.id, w - 1)?.rank === r.lastRank));
    const cur = weekEntries(db, w).length;
    assert.equal(cur, m.newEntries.length + m.reEntries.length + m.risers.length + m.falls.length + m.unchanged.length);
  }
});

test("empty weeks and partial first week are flagged, never invented", () => {
  assert.equal(db.status[0], "partial-start");
  const empties = db.status.filter((s) => s === "empty").length;
  assert.ok(empties >= 3);
  const activity = analyseActivity(index);
  assert.ok(activity.silences.some((s) => s.weeks >= 3));
});

test("records lists are complete, sorted, and clicking data is consistent", () => {
  const careers = getAllCareers(index, db, 100);
  for (const def of RECORD_DEFS) {
    const list = buildRecordList(careers, def);
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].value >= list[i].value);
  }
  const rise = buildRecordList(careers, RECORD_DEFS.find((d) => d.id === "rise")!)[0];
  if (rise) assert.ok(rise.career.bestRise!.from - rise.career.bestRise!.to === rise.value);
});

test("eras: metrics, dominance and range summaries are internally consistent", () => {
  const metrics = getWeekMetrics(index);
  assert.equal(metrics.length, db.weekCount);
  assert.equal(metrics.reduce((s, m) => s + m.scrobbles, 0), scrobbles.length);
  findDominancePeriods(index, 10, 3).forEach((p) => assert.ok(p.weeks >= 3 && p.endWeek >= p.startWeek));
  const all = summarizeRange(index, 0, db.weekCount - 1);
  assert.equal(all.scrobbles, scrobbles.length);
  const half = summarizeRange(index, 0, 40);
  const rest = summarizeRange(index, 41, db.weekCount - 1);
  assert.equal(half.scrobbles + rest.scrobbles, scrobbles.length);
});

console.log(`\n${passed} chart checks passed${process.exitCode ? ", some FAILED" : ""}.`);
