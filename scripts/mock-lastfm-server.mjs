/**
 * DEVELOPMENT ONLY. A tiny stand-in for the Last.fm API so the app can be tested offline.
 *
 *   npm run mock-lastfm                      (starts on http://localhost:4010/2.0/)
 *   LASTFM_API_BASE=http://localhost:4010/2.0/ npm run dev
 *
 * Users: "demo" (synthetic history), "nobody" (unknown user), "hidden" (private history),
 * "empty" (no scrobbles), "flaky" (every 5th request fails with a temporary error).
 * Visit /__add?n=5 to give "demo" five new scrobbles (to test archive updates).
 *
 * The data is synthetic and exists only to exercise the code. It is never used by the real site.
 */
import http from "node:http";

const PORT = Number(process.env.PORT ?? 4010);
const ARTISTS = ["Alder Hill", "The Quiet Engines", "Mira Voss", "Lowlight", "Paper Satellites", "Nova Kelp", "Harbour & Hex", "Juno Marsh", "Static Orchard", "Tern", "Velvet Arithmetic", "Okra Club"];
const TRACKS = ["Morning Static", "Glass Houses", "Slow Tide", "Neon Garden", "Tin Roof", "Hollow Bells", "Afterimage", "Signal Fire", "Lantern", "Cold Open", "Drift", "Paper Moon"];
const SPECIALS = [{ name: "Ünïcode Träck", artist: "Bjørk-ish" }];

const hash = (n) => {
  let x = (n + 1) * 2654435761;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return Math.abs(x);
};

const users = new Map();
function buildDemo(count) {
  const list = [];
  let ts = 1_500_000_000;
  for (let i = 0; i < count; i++) {
    ts += 600 + (hash(i) % 7000);
    // Zipf-ish: low indexes are picked much more often.
    const a = Math.floor((hash(i * 3) % 1000) ** 2 / 1000 ** 2 * ARTISTS.length);
    const t = hash(i * 7) % TRACKS.length;
    const album = hash(i * 11) % 9 === 0 ? "" : `${ARTISTS[a]} LP ${(t % 3) + 1}`;
    list.push({ ts, artist: ARTISTS[a], track: TRACKS[t], album, art: album ? hash(a * 31 + (t % 3)).toString(16).padStart(8, "0").repeat(4).slice(0, 32) : "" });
    // A genuine repeat listen within the same second, to test duplicate handling.
    if (i % 400 === 0) list.push({ ts, artist: ARTISTS[a], track: TRACKS[t], album, art: "" });
  }
  list.push({ ts: ts + 100, artist: SPECIALS[0].artist, track: SPECIALS[0].name, album: "", art: "" });
  return list; // ascending
}
users.set("demo", buildDemo(5000));
users.set("flaky", buildDemo(800));
users.set("empty", []);
users.set("hidden", null);
let flakyCounter = 0;

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/__add") {
    const list = users.get("demo");
    const n = Number(url.searchParams.get("n") ?? 3);
    let ts = list[list.length - 1].ts;
    for (let i = 0; i < n; i++) {
      ts += 900;
      list.push({ ts, artist: "Mira Voss", track: "Fresh Arrival", album: "New LP", art: "" });
    }
    return send(res, 200, { added: n, total: list.length });
  }
  if (url.pathname !== "/2.0/") return send(res, 404, {});

  const method = url.searchParams.get("method");
  const name = (url.searchParams.get("user") ?? "").toLowerCase();
  if (!url.searchParams.get("api_key")) return send(res, 403, { error: 10, message: "Invalid API key" });
  if (!users.has(name)) return send(res, 200, { error: 6, message: "User not found" });
  if (name === "flaky" && ++flakyCounter % 5 === 0) return send(res, 200, { error: 29, message: "Rate limit exceeded" });

  if (method === "user.getInfo") {
    return send(res, 200, {
      user: { name: name === "demo" ? "Demo" : name, realname: "", url: `https://www.last.fm/user/${name}`, playcount: String(users.get(name)?.length ?? 0), registered: { unixtime: "1400000000" }, image: [] },
    });
  }
  if (method === "user.getRecentTracks") {
    const list = users.get(name);
    if (list === null) return send(res, 200, { error: 17, message: "Login: User required to be logged in" });
    const limit = Math.min(200, Number(url.searchParams.get("limit") ?? 50));
    const page = Number(url.searchParams.get("page") ?? 1);
    const from = url.searchParams.get("from") ? Number(url.searchParams.get("from")) : -Infinity;
    const to = url.searchParams.get("to") ? Number(url.searchParams.get("to")) : Infinity;
    const window = list.filter((s) => s.ts >= from && s.ts <= to).reverse(); // newest first
    const totalPages = Math.ceil(window.length / limit);
    const slice = window.slice((page - 1) * limit, page * limit).map((s) => ({
      artist: { mbid: "", "#text": s.artist },
      album: { mbid: "", "#text": s.album },
      name: s.track,
      mbid: "",
      image: s.art ? [{ size: "small", "#text": `https://lastfm.freetls.fastly.net/i/u/34s/${s.art}.png` }, { size: "extralarge", "#text": `https://lastfm.freetls.fastly.net/i/u/300x300/${s.art}.png` }] : [{ size: "small", "#text": "" }],
      date: { uts: String(s.ts), "#text": "" },
    }));
    // Page 1 also carries a "now playing" entry, which has no date and must never be counted.
    if (page === 1 && name === "demo") slice.unshift({ "@attr": { nowplaying: "true" }, artist: { "#text": "Now Playing Artist" }, name: "Playing Now", album: { "#text": "" }, image: [] });
    return send(res, 200, { recenttracks: { track: totalPages === 0 ? [] : slice, "@attr": { user: name, page: String(page), perPage: String(limit), totalPages: String(totalPages), total: String(window.length) } } });
  }
  return send(res, 200, { error: 3, message: "Invalid Method" });
});

server.listen(PORT, () => console.log(`Mock Last.fm API on http://localhost:${PORT}/2.0/  (development only)`));
