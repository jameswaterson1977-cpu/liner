# Changelog

## Games update: the Listening Arcade (15 of 15 games)

New **Games** section. Full details, the two original games, modes and limitations are in **GAMES.md**.
* Games: Higher or Lower, Find the Connection, Odd One Out, Chronological Order, Blind Listening History, Rank Them, When Did It Happen?, The Statistician, Match the Numbers, Chart Predictor, The Listening Detective, The Listening Auction, Musical Survivor, plus original **Artist Bridge** and **Name That Curve**.
* Quick play, daily challenge (stored so it stays identical all day), endless mode, easy/medium/hard, personal records.
* Technical: new `src/lib/games/` and `src/components/games/`; new routes under `/u/<username>/games`; a **Games** item in the user navigation; a small CSS animation block in `globals.css`. No existing feature was changed. Tests: `npm run test:games`.

## Expansion update

Nothing from the original app was removed. Existing pages, the importer, storage and calculation engine are unchanged, except for two additions noted under "Changes to existing code".

### A. Weekly chart system: 10 of 10 features implemented

All live under **Weekly charts** (new sub-navigation: Weekly chart, Archive, Number ones, Records, Longevity, Eras, Timeline, Compare songs). All numbers come from raw scrobbles through one shared "chart database" (`src/lib/calc/chartDatabase.ts`).

| # | Feature | Where |
|---|---------|-------|
| 1 | Complete weekly chart archive: every week newest first, complete charts (not top N), rank/song/artist/plays/previous position/movement, search, sort, pagination, prev/next, incomplete-week flags | **Archive** tab (list of weeks) and **Weekly chart** tab (a week's full chart) |
| 2 | Individual song chart history: every charting week, peak, weeks charting, current and longest run, weeks at #1 and in the top 3/10/25/50, first and latest appearance, interactive rank-over-time graph (click a point to open that week) | Click any song anywhere → `/weekly/song` |
| 3 | All-time chart records: 12 categories, each a full ranked list | **Records** tab |
| 4 | Number-one history: every week's #1 with plays, previous rank, consecutive weeks, new/returning/continuing, the song it replaced, plus ranking of #1 weeks | **Number ones** tab |
| 5 | Weekly movement analysis: biggest risers and falls, new entries, re-entries, exits, unchanged positions, biggest scrobble gains and drops (all clickable) | Bottom of the **Weekly chart** tab |
| 6 | Song versus song: 2 to 6 songs, 12-row career table with best values bolded, shared interactive position graph | **Compare songs** tab (also "Compare with other songs" on a song page) |
| 7 | Chart longevity rankings: total weeks, longest run, longest top-10/25/50 runs, most successful re-entries, years charted (switchable) | **Longevity** tab |
| 8 | Historical explorer: date picker, previous/next, first/latest week, "find a week" text search, "find a song's position this week" | Top of the **Weekly chart** tab |
| 9 | Chart eras and dominance: turnover and artist-evenness graphs, two-period comparison, dominance periods with a user-adjustable rule and week-by-week evidence, unusually busy/quiet weeks (modified z-score), silent gaps, #1 streaks | **Eras** tab |
| 10 | Personal chart timeline: every week × rank for the top 10/25/50, artist and date filters, click a line to select it, click a week to open its chart | **Timeline** tab |

**Methodology (also in `chartDatabase.ts`):** weeks are Monday 00:00 to next Monday 00:00 in the browser's local time zone, found by binary search so every scrobble is in exactly one week. A week's chart ranks everything scrobbled that week; ties share a rank (1, 2, 2, 4) and the tie is listed in first-ever-heard order. A "new entry" never charted before; a "re-entry" charted earlier but not the previous week. Weeks are flagged *Partial week* (archive begins mid-week), *In progress*, or *No data* (no scrobbles, which can't be told apart from missing data). Track identity uses the MusicBrainz id when present, otherwise artist + title.

### B. The 50-feature expansion: 12 of 50 implemented (first batch)

Not finished. 12 are built and tested; 38 remain and are listed in `ROADMAP.md`. New section: **Explore** (main navigation).

| # | Feature | Notes |
|---|---------|-------|
| 1 | Artist loyalty index | share of months played since you first heard the artist, plus "within active span" |
| 2 | Abandoned artists + year-you-stopped chart | adjustable plays and silence thresholds |
| 3 | Song comebacks (track resurrection detector) | longest absence then return, plays before/after |
| 4 | Discovery timeline | new artists per month; per-year "fresh listening" share and biggest discovery |
| 5 | On this day | any calendar date, every year |
| 6 | Repeat behaviour | back-to-back repeat share, longest repeat runs, most-repeated songs |
| 7 | Listening sessions | adjustable pause threshold; sizes, start hours, longest sessions (span, not listening time) |
| 8 | Unusual days (listening anomaly detector) | modified z-score with a MAD-zero fallback |
| 9 | Artist rivalry | monthly head-to-head, yearly winners |
| 10 | Taste drift | year-to-year cosine similarity of artist counts, top 5 per year |
| 11 | Artist depth | distinct songs explored per artist; "known for one song" |
| 12 | Time capsule | first and last scrobble of every year |

### Changes to existing code
* `archiveIndex.ts`: track identity now also uses the MusicBrainz id when present (previously artist + title only). This was required by the chart brief. Archives need no migration; it is applied when the index is built.
* `UserNav.tsx`: added **Explore**. `weekly/page.tsx` now renders an upgraded explorer (complete charts for tracks, artists and albums, instead of top 100). The old top-100 helpers in `weekly.ts` remain because existing tests use them.

### Tests
`npm test` runs: 13 original checks, 9 chart-database checks (run in two time zones, Europe/Dublin and America/New_York, including a daylight-saving boundary), and 11 Explore checks. `scripts/test-import-e2e.ts` still passes against the mock server. All new pages were also exercised in headless Chromium with no script errors.
