/**
 * End-to-end check of the importer through the real Next.js API routes.
 *
 *   terminal 1:  npm run mock-lastfm
 *   terminal 2:  LASTFM_API_BASE=http://localhost:4010/2.0/ npm run dev      (or build + start -p 3100)
 *   terminal 3:  APP=http://localhost:3100 npx tsx scripts/test-import-e2e.ts
 */
import "fake-indexeddb/auto";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:3000";
const MOCK = process.env.MOCK ?? "http://localhost:4010";
const realFetch = globalThis.fetch;
// The importer calls relative URLs like /api/lastfm/...; in Node we point them at the running app.
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  realFetch(typeof input === "string" && input.startsWith("/") ? APP + input : input, init)) as typeof fetch;

async function main() {
  const { importScrobbles, ImportInterrupted, contiguousPrefix } = await import("../src/lib/import/importer");
  const { fetchProfile } = await import("../src/lib/import/lastfmClient");
  const { selectNewScrobbles, scrobblesAtBoundary } = await import("../src/lib/import/merge");
  const { getImportJob, countImportPages } = await import("../src/lib/storage/checkpoint");
  const { AppError } = await import("../src/lib/errors");

  const run = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      console.log(`  ok  ${name}`);
    } catch (e) {
      console.error(`FAIL  ${name}`, e);
      process.exitCode = 1;
    }
  };
  const noop = () => undefined;
  const baseOptions = (username: string, to: number) => ({ username, to, signal: new AbortController().signal, onProgress: noop, checkpoint: false, profile: null });
  const now = () => Math.floor(Date.now() / 1000);

  await run("full import retrieves every scrobble, in order, without now-playing", async () => {
    const profile = await fetchProfile("demo");
    assert.equal(profile.name, "Demo");
    const progress: number[] = [];
    const out = await importScrobbles({ ...baseOptions("Demo", now()), onProgress: (p) => progress.push(p.scrobblesRetrieved) });
    assert.equal(out.scrobbles.length, out.reportedTotal);
    assert.equal(out.completeness, "complete");
    assert.equal(out.scrobbles.length, 5014); // 5000 + 13 deliberate same-second repeats + 1 unicode track
    for (let i = 1; i < out.scrobbles.length; i++) assert.ok(out.scrobbles[i].ts >= out.scrobbles[i - 1].ts);
    assert.ok(!out.scrobbles.some((s) => s.track === "Playing Now"));
    assert.ok(progress.length > 5 && progress[progress.length - 1] <= 5014);
  });

  await run("cancelling keeps a checkpoint; resuming only fetches the missing pages", async () => {
    const controller = new AbortController();
    const to = now();
    let cancelled = false;
    try {
      await importScrobbles({ ...baseOptions("Demo", to), signal: controller.signal, checkpoint: true, onProgress: (p) => { if (p.pagesDone >= 8) controller.abort(); } });
    } catch (e) {
      cancelled = e instanceof ImportInterrupted && e.reason.kind === "cancelled";
    }
    assert.ok(cancelled, "should be interrupted by cancel");
    const job = await getImportJob("demo");
    const saved = await countImportPages("demo");
    assert.ok(job && saved >= 8 && saved < job.totalPages, `checkpoint should hold some pages (${saved})`);
    let resumedFlag = 0;
    const out = await importScrobbles({ ...baseOptions("Demo", job!.to), checkpoint: true, resumeJob: job, onProgress: (p) => (resumedFlag = p.resumedPages) });
    assert.equal(resumedFlag, saved);
    assert.equal(out.scrobbles.length, 5014);
    assert.equal(await getImportJob("demo"), null, "checkpoint is cleared on success");
  });

  await run("an interrupted import can be used as a contiguous partial", async () => {
    const controller = new AbortController();
    try {
      await importScrobbles({ ...baseOptions("Demo", now()), signal: controller.signal, onProgress: (p) => { if (p.pagesDone >= 6) controller.abort(); } });
      assert.fail("expected interruption");
    } catch (e) {
      assert.ok(e instanceof ImportInterrupted);
      const { scrobbles, pageCount } = contiguousPrefix(e.snapshot.pages);
      assert.equal(scrobbles.length, Math.min(pageCount * 200, 5014));
    }
  });

  await run("update fetches only newer scrobbles and never duplicates the boundary", async () => {
    const full = await importScrobbles(baseOptions("Demo", now()));
    const lastTs = full.scrobbles[full.scrobbles.length - 1].ts;
    await realFetch(`${MOCK}/__add?n=4`);
    const update = await importScrobbles({ ...baseOptions("Demo", now() + 5), from: lastTs - 1 });
    assert.ok(update.scrobbles.length < 20, "update downloads a tiny window, not the full history");
    const fresh = selectNewScrobbles(lastTs, scrobblesAtBoundary(full.scrobbles, lastTs), update.scrobbles);
    assert.equal(fresh.length, 4);
    assert.equal(full.scrobbles.length + fresh.length, 5018);
  });

  await run("temporary Last.fm errors and rate limits are retried automatically", async () => {
    const out = await importScrobbles(baseOptions("flaky", now()));
    assert.equal(out.scrobbles.length, out.reportedTotal);
    assert.equal(out.completeness, "complete");
  });

  await run("unknown, private and empty accounts give the right errors", async () => {
    await assert.rejects(() => importScrobbles(baseOptions("nobody", now())), (e) => e instanceof AppError && e.kind === "user_not_found");
    await assert.rejects(() => importScrobbles(baseOptions("hidden", now())), (e) => e instanceof AppError && e.kind === "private_history");
    const empty = await importScrobbles(baseOptions("empty", now()));
    assert.equal(empty.scrobbles.length, 0);
  });

  if (!process.exitCode) console.log("\nEnd-to-end import checks passed.");
}
main();
