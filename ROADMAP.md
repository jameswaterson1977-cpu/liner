# Roadmap: remaining 38 of the 50 features (NOT implemented)

Items 1 to 12 are built (see CHANGELOG.md). Everything below is a plan, not a feature: none of it exists yet. Each can be built from individual scrobbles alone. Where a tempting idea needs data scrobbles lack (track length, listening time, release dates, genres, global popularity) it was excluded.

**Advanced analytics**
13 Musical eras detector: split history where yearly/quarterly artist-vectors stop resembling each other
14 Binge-versus-steady score: Gini coefficient of daily scrobble counts
15 Weekend versus weekday taste: artists skewed to either
16 Time-of-day artist fingerprints: night versus morning artists
17 Seasonality index and seasonal artists
18 Listening regularity score: spread of listening hours per month
19 Artist attention half-life: how fast plays decay after an artist's peak month
20 Obsession index: share of an artist's plays in their peak month
21 Slow-burn versus flash artists: time to reach 50% of lifetime plays
22 Track longevity index: span between first and last play relative to plays
23 Earworm index: plays in the first 7 days after first hearing a song
24 One-play songs versus replay rate

**Albums**
25 Album listen-through detector: several of an album's songs within one session
26 Album concentration: share of plays from the top song
27 Album popularity over time
28 Album replay rate

**Artists and discovery**
29 First-impression analysis: which song introduced you to each artist
30 Gateway songs: first-heard songs that led to long loyalty
31 Artist streaks: longest run of consecutive days per artist
32 Artist co-listening graph: artists often played in the same session
33 Rank-stability across years

**Tracks**
34 Track transitions: what you tend to play after a given song
35 Library long-tail curve (Lorenz) with Gini coefficient

**Visualisation**
36 Listening clock (radial 24-hour chart)
37 Multi-level heatmap: year → month → day drill-down
38 Historical chart race (animated cumulative top artists)
39 Artist stream graph
40 Year-to-year artist migration (Sankey)
41 Cumulative scrobble curve with milestones

**Interactive tools and rankings**
42 Personal chronology: scrollable timeline of firsts, milestones, comebacks
43 Year-in-review pages ("rewind")
44 Global date-range filter applied to every page
45 Recency-weighted "right now" score with adjustable half-life
46 Rolling 30-day chart history
47 New-artist spike detector
48 Custom lists (stored only in the browser)
49 Saved views and filters (browser-only)
50 Compare two time periods across the whole app (extends the Eras comparison)
