# Games (the Listening Arcade)

Open it from **Games** in the main navigation (`/u/<username>/games`). Each game lives at `/u/<username>/games/<id>`.

## The 15 games

| # | Game | URL id | Modes |
|---|------|--------|-------|
| 1 | Higher or Lower | `higher-lower` | quick, daily, endless |
| 2 | Find the Connection | `connection` | quick, daily, endless |
| 3 | Odd One Out | `odd-one-out` | quick, daily, endless |
| 4 | Chronological Order | `chronological` | quick, daily, endless |
| 5 | Blind Listening History | `blind` | quick, daily, endless |
| 6 | Rank Them | `rank-them` | quick, daily, endless |
| 7 | When Did It Happen? | `when` | quick, daily, endless |
| 8 | The Statistician | `statistician` | quick, daily, endless |
| 9 | Match the Numbers | `match` | quick, daily, endless |
| 10 | Chart Predictor | `chart-predictor` | quick, daily, endless |
| 11 | The Listening Detective | `detective` | quick, daily, endless |
| 12 | The Listening Auction | `auction` | quick, daily |
| 13 | Musical Survivor | `survivor` | quick, daily |
| 14 | **Artist Bridge** (original) | `bridge` | quick, daily, endless |
| 15 | **Name That Curve** (original) | `curve` | quick, daily, endless |

### My two original games

**Artist Bridge.** *Mechanic:* you are given a start artist and a target artist and must travel from one to the other, choosing at each step one of up to six artists linked to where you are. *Data:* two artists are linked when you played one straight after the other, inside a single listening session (no gap over 30 minutes), at least 3 times. The graph is built from your raw scrobbles; every option shows the real count ("played back to back 17 times"). A breadth-first search finds the true shortest route. *Scoring:* 100 for a shortest route, scaled down for detours (100 x shortest / your steps, minimum 10), 0 if you exceed the step limit. *Different because* it is a multi-step navigation puzzle over relationships between artists, not a question about a single item's statistics.

**Name That Curve.** *Mechanic:* you see an unlabelled line chart of scrobbles over time (per month, or per week for young archives) and must name which of four artists or tracks it belongs to. *Data:* the curves are computed from your scrobbles; decoys are chosen by cosine similarity to the answer's curve, so hard mode shows genuinely similar shapes, and no two options ever have identical curves. *Scoring:* 100 for the right answer. After answering, all four curves are shown. *Different because* it tests recognition of listening *patterns over time*, a visual skill, not recall of numbers.

## Modes, difficulty, records
* **Quick play:** fresh random round. **Endless:** keep going until three lives are lost (or stop and bank the score). **Daily challenge:** the seed is `username|game|date`, difficulty is fixed at medium, and every generated question is saved the first time it is created, so the day's challenge stays identical even if you update your archive. The first attempt of the day is the official daily score; the day's best is also stored.
* **Difficulty is real, not a label:** it controls how familiar the items are (minimum scrobbles), how close the statistics are to each other (ratio or gap), how obscure the facts are, and how many clues you get.
* **Records** (high score, longest streak, games played, accuracy, best daily) and saved Survivor tournaments are stored in this browser (LocalStorage, namespaced by username). No accounts, no server.

## How questions stay correct
* All games read one cached `GameData` built from the raw scrobbles plus the existing weekly chart database. Nothing else is imported, and no mock data exists in the app.
* A **fact library** (`src/lib/games/descriptors.ts`) holds verifiable statements ("have at least 50 scrobbles", "were first scrobbled in March 2021", "reached the top 10 of a weekly chart"…) together with the exact set of items each is true for. Find the Connection, Odd One Out, the Detective and the Auction are built on it, so their answers are correct by construction. Connection distractors are checked to be false for the four items shown, so exactly one option is true.
* The Detective chooses clues until exactly one item in your **whole library** matches all of them, and the tests re-verify that by brute force.
* **Chart Predictor** only uses weeks where the week and the following week are complete (not partial, in progress or empty). It never uses the newest week, and the displayed chart contains only the week being predicted.
* "Recent" windows (last 7 / 30 days) end at your **latest scrobble**, so the games still work if you stopped scrobbling a while ago. They are labelled that way.
* Generators return nothing when the archive can't support a question; the Games page shows "Not available yet" and the game refuses to start, rather than inventing questions.

## Code map
`src/lib/games/`: `rng.ts` (seeded randomness), `data.ts` (GameData), `stats.ts` (statistic catalogue), `descriptors.ts` (fact library), `generators.ts` and `generators2.ts` (question generators), `scoring.ts`, `records.ts`, `registry.ts` (the 15 games).
`src/components/games/`: `GameShell.tsx` (menu, runner, results), `GameUi.tsx` (shared pieces), `Rounds.tsx` (12 round-based games), `CustomGames.tsx` (Higher or Lower, Auction, Survivor), `GamesLanding.tsx`.
Tests: `npm run test:games` (19 checks that recompute answers independently from raw scrobbles) plus an in-browser playthrough of every game.

## Not implemented, or limited (please read)
* **Find the Connection: free-text answers.** Multiple choice only. Free text would need fuzzy matching of descriptions, which can't be made unambiguous.
* **Match the Numbers: "total listening time".** Not possible: scrobbles carry no track lengths. The game matches scrobble counts, chart peaks, longest runs, first-scrobble dates and weeks played instead.
* **Drag and drop on touch screens.** Browser drag and drop doesn't work with a finger, so every sortable list also has up/down arrow buttons.
* **Musical Survivor daily bracket** is drawn from the daily seed but not stored, so after an archive update the "same" daily bracket could differ. All other daily games store their questions.
* **Statistician verification depth.** The tests independently recompute the weekday, rank-comparison and artist-by-month statements from raw scrobbles; the other statement types (top artist by year, weeks at #1, unique artists per month, chart peaks) reuse the same calculation functions as the rest of the site, which are separately tested, but were not re-derived inside the games test.
* **Tested on synthetic and mock data only.** The sandbox cannot reach Last.fm, so the games were run against a generated archive (3 years, 70 artists) and the dev mock server. Very large real archives will pause briefly the first time a game builds the fact library (it runs on the main thread, then is cached).
* Records use LocalStorage rather than IndexedDB: they are tiny and need no large-data features.
