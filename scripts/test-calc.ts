/**
 * Automated checks for the pure logic (no browser, no network to the real Last.fm):
 *   npm test
 * Storage tests run on an in-memory IndexedDB. The importer test talks to the dev mock server if it is running.
 */
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { buildArchiveIndex } from "../src/lib/calc/archiveIndex";
import { getDiversity, getBinges, getArtistTimeline } from "../src/lib/calc/insights";
import { rangeForPeriod, periodStartTs } from "../src/lib/calc/periods";
import { rankAlbums, rankArtists, rankTracks } from "../src/lib/calc/rankings";
import { getActivity, getStreaks } from "../src/lib/calc/stats";
import { buildChartHistory, buildChartRows, buildWeekSlots, startOfWeekLocal } from "../src/lib/calc/weekly";
import { normalizeRecentTracks } from "../src/lib/lastfm/normalize";
import { assemblePages, contiguousPrefix } from "../src/lib/import/importer";
import { scrobblesAtBoundary, selectNewScrobbles } from "../src/lib/import/merge";
import { appendToArchive, buildMeta, deleteArchive, getArchiveMeta, loadArchiveScrobbles, saveArchive } from "../src/lib/storage/archives";
import { buildExportBlob, parseArchiveFile } from "../src/lib/storage/exportImport";
import { CHUNK_SIZE } from "../src/lib/storage/db";
import type { Scrobble } from "../src/lib/types";

let passed = 0;
const test = async (name: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`FAIL  ${name}\n`, error);
    process.exitCode = 1;
  }
};

const mk = (ts: number, artist: string, track: string, album: string | null = null): Scrobble => ({ username: "t", ts, artist, track, album, art: null });
const DAY = 86400;

(async () => {
  console.log("Normalisation");
  await test("skips now-playing and entries without timestamps, handles lone-object track lists", () => {
    const raw = { recenttracks: { track: { artist: { "#text": "A" }, name: "S", album: { "#text": "" }, date: { uts: "100" }, image: [] }, "@attr": { page: "1", totalPages: "1", total: "1" } } };
    assert.equal(normalizeRecentTracks(raw, "u").scrobbles.length, 1);
    const mixed = { recenttracks: { track: [{ "@attr": { nowplaying: "true" }, artist: { "#text": "A" }, name: "Now" }, { artist: { "#text": "A" }, name: "NoDate" }, { artist: { "#text": "A" }, name: "Ok", date: { uts: "5" }, album: { "#text": "Alb" } }], "@attr": { total: "1", totalPages: "1", page: "1" } } };
    const page = normalizeRecentTracks(mixed, "u");
    assert.equal(page.scrobbles.length, 1);
    assert.equal(page.nowPlayingSkipped, 1);
    assert.equal(page.skippedEntries, 1);
    assert.equal(page.scrobbles[0].album, "Alb");
  });
  await test("extracts art hash and ignores the placeholder star", () => {
    const hash = "a".repeat(32);
    const raw = (url: string) => ({ recenttracks: { track: [{ artist: { "#text": "A" }, name: "S", date: { uts: "1" }, image: [{ "#text": url }] }], "@attr": {} } });
    assert.equal(normalizeRecentTracks(raw(`https://x/i/u/300x300/${hash}.png`), "u").scrobbles[0].art, hash);
    assert.equal(normalizeRecentTracks(raw("https://x/i/u/300x300/2a96cbd8b46e442fc41c2b86b821562f.png"), "u").scrobbles[0].art, null);
  });

  console.log("Rankings and periods");
  const now = 1_700_000_000;
  const data: Scrobble[] = [];
  for (let i = 0; i < 10; i++) data.push(mk(now - 400 * DAY + i, "Old Band", "Old Song", "Old LP"));
  for (let i = 0; i < 5; i++) data.push(mk(now - 40 * DAY + i, "Mid Band", "Mid Song", "Mid LP"));
  for (let i = 0; i < 3; i++) data.push(mk(now - 2 * DAY + i, "New Band", "New Song"));
  data.push(mk(now - 2 * DAY + 10, "Mid Band", "Other Song", "Mid LP"));
  data.push(mk(now - 2 * DAY + 10, "mid band", "other song", "mid lp")); // same second, different case: a legitimate repeat
  const index = buildArchiveIndex("t", data);
  await test("counts every scrobble, case-insensitively, without dropping repeats", () => {
    const tracks = rankTracks(index, { lo: 0, hi: index.size });
    assert.equal(tracks.totalScrobbles, 20);
    assert.equal(index.tracks[tracks.entries[0].id].name, "Old Song");
    const other = tracks.entries.find((e) => index.tracks[e.id].name === "Other Song");
    assert.equal(other?.count, 2);
  });
  await test("artist ranking sums across tracks; ranks share ties", () => {
    const artists = rankArtists(index, { lo: 0, hi: index.size });
    const mid = artists.entries.find((e) => index.artists[e.id].name === "Mid Band")!;
    assert.equal(mid.count, 7);
    assert.deepEqual(artists.entries.map((e) => e.rank), [1, 2, 3]);
  });
  await test("albums exclude scrobbles with no album", () => {
    const albums = rankAlbums(index, { lo: 0, hi: index.size });
    assert.equal(albums.coveredScrobbles, 17);
    assert.equal(albums.totalScrobbles, 20);
  });
  await test("rolling periods slice the archive by timestamp", () => {
    const week = rangeForPeriod(index, "7d", now);
    assert.equal(week.hi - week.lo, 5); // New Band x3 + 2 Other Song
    const month3 = rangeForPeriod(index, "3m", now);
    assert.equal(month3.hi - month3.lo, 10);
    assert.equal(rangeForPeriod(index, "overall", now).lo, 0);
    assert.equal(periodStartTs("1m", Date.UTC(2024, 2, 31, 12) / 1000) <= Date.UTC(2024, 1, 29, 12) / 1000 + 1, true); // 31 Mar - 1 month clamps to 29 Feb
  });

  console.log("Weekly charts");
  await test("weeks start on Monday and cover every scrobble exactly once", () => {
    const slots = buildWeekSlots(index);
    assert.equal(slots.reduce((sum, s) => sum + (s.hi - s.lo), 0), index.size);
    for (const s of slots) assert.equal(new Date(s.start * 1000).getDay(), 1);
    assert.equal(startOfWeekLocal(slots[3].start + 3 * DAY), slots[3].start);
  });
  await test("chart movement: new entries then re-entries", () => {
    const s: Scrobble[] = [];
    const week = (n: number) => new Date(2024, 0, 1 + 7 * n, 12).getTime() / 1000; // Mondays
    s.push(mk(week(0), "A", "x"), mk(week(0) + 1, "A", "x"), mk(week(0) + 2, "B", "y"));
    s.push(mk(week(1), "B", "y"), mk(week(1) + 1, "B", "y"), mk(week(1) + 2, "A", "x"));
    s.push(mk(week(3), "A", "x"));
    const idx = buildArchiveIndex("t", s);
    const history = buildChartHistory(idx, "tracks");
    const rows0 = buildChartRows(history, 0);
    assert.equal(rows0[0].movement, "new");
    const rows1 = buildChartRows(history, 1);
    assert.equal(rows1[0].movement, "up");
    assert.equal(rows1[0].delta, 1);
    assert.equal(buildWeekSlots(idx).length, 4);
    const rows3 = buildChartRows(history, 3);
    assert.equal(rows3[0].movement, "re");
    assert.equal(rows3[0].weeksOnChart, 3);
  });

  console.log("Statistics and insights");
  await test("activity totals, streaks and binges", () => {
    const s: Scrobble[] = [];
    for (let d = 0; d < 5; d++) s.push(mk(Date.UTC(2024, 0, 10 + d, 12) / 1000, "A", "x"));
    for (let k = 0; k < 4; k++) s.push(mk(Date.UTC(2024, 0, 20, 12, k) / 1000, "B", "y"));
    const idx = buildArchiveIndex("t", s);
    const act = getActivity(idx);
    assert.equal(act.byWeekday.reduce((a, b) => a + b, 0), 9);
    assert.equal(act.byHour.reduce((a, b) => a + b, 0), 9);
    assert.equal(act.activeDays, 6);
    assert.equal(getStreaks(idx).longest?.length, 5);
    assert.equal(getBinges(idx)[0].count, 4);
    const timeline = getArtistTimeline(idx, 0)!;
    assert.equal(timeline.total, 5);
    assert.equal(getDiversity(idx).totalArtists, 2);
  });

  console.log("Import assembly and duplicate handling");
  await test("pages are stitched oldest-first with nothing lost", () => {
    const pages = new Map<number, Scrobble[]>([
      [1, [mk(30, "A", "c"), mk(20, "A", "b")]],
      [2, [mk(10, "A", "a"), mk(10, "A", "a")]],
    ]);
    const all = assemblePages(pages, [1, 2]);
    assert.deepEqual(all.map((s) => s.ts), [10, 10, 20, 30]);
    assert.equal(contiguousPrefix(new Map([[2, pages.get(2)!]])).pageCount, 0);
    assert.equal(contiguousPrefix(pages).scrobbles.length, 4);
  });
  await test("update boundary: skips what we hold, keeps genuine repeats", () => {
    const archive = [mk(10, "A", "a"), mk(20, "A", "b"), mk(20, "A", "b")];
    const incoming = [mk(20, "A", "b"), mk(20, "A", "b"), mk(20, "A", "b") /* a third real listen */, mk(20, "A", "z"), mk(25, "A", "c"), mk(5, "A", "old")];
    const fresh = selectNewScrobbles(20, scrobblesAtBoundary(archive, 20), incoming);
    assert.deepEqual(fresh.map((s) => `${s.ts}:${s.track}`), ["20:b", "20:z", "25:c"]);
  });

  console.log("Storage (in-memory IndexedDB)");
  const big: Scrobble[] = Array.from({ length: CHUNK_SIZE * 2 + 17 }, (_, i) => mk(1000 + i, `Artist ${i % 5}`, `Track ${i % 50}`, i % 3 ? `Album ${i % 7}` : null));
  const meta = buildMeta("Tester", big, { completeness: "complete", reportedTotal: big.length, skippedEntries: 0, profile: null });
  await test("save, load, append and delete an archive", async () => {
    await saveArchive(meta, big);
    const stored = await getArchiveMeta("tester");
    assert.equal(stored?.scrobbleCount, big.length);
    const loaded = await loadArchiveScrobbles(stored!);
    assert.equal(loaded.length, big.length);
    assert.equal(loaded[5].track, big[5].track);
    const extra = Array.from({ length: CHUNK_SIZE }, (_, i) => mk(900_000 + i, "New", `N${i}`));
    const next = await appendToArchive(stored!, extra, {});
    assert.equal(next.scrobbleCount, big.length + extra.length);
    assert.equal((await loadArchiveScrobbles(next)).length, next.scrobbleCount);
    await deleteArchive("Tester");
    assert.equal(await getArchiveMeta("tester"), null);
  });
  await test("export then re-import round-trips; garbage is rejected", async () => {
    const blob = buildExportBlob(meta, big);
    const parsed = await parseArchiveFile(new File([blob], "x.json"));
    assert.equal(parsed.scrobbles.length, big.length);
    assert.deepEqual(parsed.scrobbles[7], { ...big[7], username: "Tester" });
    await assert.rejects(() => parseArchiveFile(new File(["not json"], "x.json")), /valid JSON/);
    await assert.rejects(() => parseArchiveFile(new File([JSON.stringify({ format: "other" })], "x.json")), /wasn't exported by Liner/);
    await assert.rejects(() => parseArchiveFile(new File([JSON.stringify({ format: "liner-archive", version: 1, meta: { username: "ok_user" }, scrobbles: [[1, "t"]] })], "x.json")), /malformed/);
  });

  console.log(`\n${passed} checks passed${process.exitCode ? ", some FAILED" : ""}.`);
})();
