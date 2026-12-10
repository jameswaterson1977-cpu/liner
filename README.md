# Liner

A Last.fm statistics site where **every number is calculated from your individual scrobbles**.
Enter a username, Liner downloads the complete listening history through the official Last.fm API,
and all rankings, weekly charts and statistics are computed in your browser from those plays.

No accounts. No database. Your history stays in your browser (IndexedDB).

---

## 1. Install

Requires Node.js 18.18 or newer (developed on Node 22).

```bash
npm install
```

## 2. Configure `.env.local`

```bash
cp .env.example .env.local
```

Then edit `.env.local`:

```
LASTFM_API_KEY=your_key_here
LASTFM_API_SECRET=            # leave blank, not used yet
```

Get a key at https://www.last.fm/api/account/create. `.env.local` is git-ignored; never commit it.
The key is only ever read on the server (`src/lib/lastfm/server.ts`). It is not sent to the browser and
does not appear in any client bundle (verified by searching the production build output).

## 3. Run locally

```bash
npm run dev          # http://localhost:3000
```

## 4. Production build

```bash
npm run build
npm start
```

Other scripts: `npm run typecheck`, `npm test` (calculation, chart database, explore, dedupe, storage and export tests).

## 5. Deploy to Vercel

1. Push the project to GitHub (`.env.local` is ignored by `.gitignore`).
2. In Vercel choose **Add New, Project** and import the repository. Framework: Next.js (auto-detected).
3. Under **Settings, Environment Variables** add `LASTFM_API_KEY` (and optionally an empty `LASTFM_API_SECRET`).
4. Deploy. No database or other service is needed.

---

## Folder structure

```
src/
  app/                       Pages (Next.js App Router)
    page.tsx                 Homepage
    archives/                Archive management
    u/[username]/            Everything for one Last.fm user
      layout.tsx             Opens the user and shows import/error/ready screens
      page.tsx               Overview
      tracks | artists | albums | weekly | history | statistics | insights
    api/lastfm/              Server-side routes: profile, recent (the ONLY place the API key is used)
  components/                Reusable UI (ui/, layout/, import/, rankings/, weekly/, history/, stats/, insights/, charts/, archives/)
  context/ArchiveContext.tsx Which user is open and what state their archive is in
  lib/
    lastfm/                  server.ts (talks to Last.fm), normalize.ts (cleans responses), routeHelpers.ts
    import/                  importer.ts (full import), lastfmClient.ts (browser to our API), merge.ts (update dedupe)
    storage/                 db.ts, archives.ts, checkpoint.ts, exportImport.ts, preferences.ts (LocalStorage)
    calc/                    archiveIndex.ts, periods.ts, rankings.ts, weekly.ts, stats.ts, insights.ts, cache.ts
    types.ts, errors.ts, format.ts
scripts/                     test-calc.ts, test-import-e2e.ts, mock-lastfm-server.mjs
```

Layers never reach upward: `calc/` knows nothing about React or storage, `storage/` knows nothing about the
UI, and pages only call `calc/` functions on the loaded archive. To add a new statistic, write a function in
`lib/calc/` that takes an `ArchiveIndex`, then call it from a page.

## How the Last.fm integration works

* The browser calls **our** routes: `/api/lastfm/profile` (`user.getInfo`) and `/api/lastfm/recent` (`user.getRecentTracks`).
* The route adds the API key, calls `https://ws.audioscrobbler.com/2.0/`, retries temporary failures, maps Last.fm's error
  codes to friendly kinds (unknown user, private history, rate limit…), normalises the JSON and returns it.
* **Only individual scrobbles are imported.** No top-tracks, top-artists or chart endpoints are used.
* The now-playing entry (no timestamp) is skipped and never counted. Entries without a timestamp or name are skipped and **reported**.
* Pagination uses 200 per page. The import is **pinned to a time window** (`to` = the moment it starts), so scrobbling
  something new mid-import cannot shift pages and cause gaps or duplicates.
* Pages download 3 at a time; rate limits and network errors back off and retry automatically.
* "Complete" is only claimed when every page arrived **and** the count equals the total Last.fm reported. Otherwise the
  archive is labelled "Count differs from Last.fm" or "Incomplete", with an explanation.
* Cancelled or failed imports keep a checkpoint, so resuming only fetches missing pages. You can also choose
  "Use what's been retrieved so far", which keeps the unbroken, most recent stretch of history and marks it incomplete.
* **Updates** fetch from one second before your newest archived scrobble. At that boundary second, the importer counts
  how many identical scrobbles you already hold and skips only that many, so genuine repeat listens are kept.
  After an update it re-checks Last.fm's total to decide whether the archive is complete.

## How storage works

IndexedDB database `liner` with four stores: `archives` (one small metadata record per user), `chunks` (the scrobbles, in blocks
of 5,000 oldest-first, so a 300,000-scrobble archive is ~60 records and appending rewrites at most one block), and
`importJobs`/`importPages` (checkpoints for unfinished imports, deleted when finished). The metadata record is written last, so
a failed save never leaves a half-written archive in the list. LocalStorage only holds recent usernames and the page-size preference.

In memory, scrobbles are turned into an `ArchiveIndex`: each distinct artist/track/album gets an integer id and the archive becomes
parallel typed arrays sorted by time. A time period is a slice found by binary search, so counting plays is a tight loop over integers,
and results are cached per archive. Lists are paginated, never rendered in full.

## Time periods (how they are calculated)

* 7 days = now minus 7×24 hours. 1/3/6/12 months = the same clock time that many **calendar months** ago (local time; 31 Mar minus a month clamps to the last day of Feb).
* Overall = every scrobble. These are rolling windows ending now, **not** Last.fm's own chart periods, so numbers can differ from last.fm.
* Weekly charts use real calendar weeks, Monday 00:00 to the next Monday 00:00 in your browser's time zone. "On the chart" means that week's top 100.
* Hour/weekday statistics also use your browser's local time zone.

## Implemented features

**MVP (all calculated from scrobbles):** top tracks, artists and albums for six periods with search, sorting (most/least played, A to Z), adjustable page size and pagination;
recent/history browser with text, artist, track, album and date filters and ordering; weekly charts (new/re-entry/movement, last week, peak, weeks on chart, unique counts, week timeline);
general statistics (totals, uniques, most-played, averages, most active day, weekday and hour charts, weekday×hour heat map, daily/monthly/yearly charts, calendar heat map).

**Extras (fully working):** listening concentration and variety score, daily streaks and longest break, top-artists-over-time stacked chart, artist explorer (first/last scrobble, longest gap, peak month, top tracks),
fallen-out-of-favour tracks, biggest single-day replays, milestones (#1, #100, #1,000…), most consistent artists across years, month-by-month recap, most weeks at #1 for tracks/artists/albums.

**Archives:** save to this device, load, update, delete, export to `.json`, import (with overwrite confirmation), per-user archives, delete-everything button, storage estimate, freshness (up to date / N new on Last.fm / couldn't check) and completeness badges.

## Games

See **GAMES.md** for the 15 games, the two original ones, and their limitations.

## Expansion update

See **CHANGELOG.md** for the weekly chart system (10 of 10) and the Explore section (12 of the 50-feature list; 38 remain in **ROADMAP.md**).

## Limitations (please read)

* **Not yet tested against the live Last.fm API.** The build environment could not reach Last.fm. Everything was verified against a faithful local mock (`scripts/mock-lastfm-server.mjs`) that reproduces the documented response shapes, error codes, now-playing entries and rate limiting, plus unit tests and a real-browser run. Please run one real import and tell me about anything unexpected.
* `user.getRecentTracks` provides **no album artist, track duration or player source**, so these are not stored. Albums are identified by (track artist, album title), so compilation albums split by artist. No listening-time totals are shown.
* Last.fm no longer serves artist photos, so an artist's picture is the artwork of their most-scrobbled release (letter tile if none).
* Updates cannot see scrobbles that were **back-dated** to before your newest archived scrobble (for example imported from another service later). Re-import from scratch to capture those.
* An unsaved archive lives only in the current tab. Save it, or you'll re-import after a refresh.
* Heavy calculations run on the main thread (after first paint, cached). Very large accounts may pause briefly on first load. A Web Worker would be the next step.
* Last.fm's `total` can differ slightly from the number of rows it returns (deleted scrobbles, etc). Liner reports this instead of hiding it.
* On Vercel each API call is one short request, so serverless time limits are not an issue, but very large accounts take a few minutes to import (200 scrobbles per request).

## Ideas not implemented yet

Time-zone selector for hour statistics; Web Worker for calculations; comparing two users' archives; shareable image cards; per-artist and per-album pages; yearly "wrapped" summaries; merging an imported file into an existing archive instead of replacing; scrobble-backfill detection; light/dark toggle (the design is deliberately light only).

## Testing without Last.fm

```bash
npm run mock-lastfm                                   # terminal 1: fake Last.fm on :4010 (users: demo, nobody, hidden, empty, flaky)
LASTFM_API_BASE=http://localhost:4010/2.0/ npm run dev # terminal 2
```
The mock exists only for development. Without `LASTFM_API_BASE` the site always uses the real API.
