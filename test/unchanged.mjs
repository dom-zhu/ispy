// Proves that a change leaves the four first games as they were: same corrections to engine and game files, same way of loading, same
// settings, same static files. test/unchanged.json holds a fingerprint per game.
// usage: node test/unchanged.mjs            after a change you meant to make to those games: node test/unchanged.mjs --update
import { readFileSync, writeFileSync, existsSync } from "node:fs"; import { createHash } from "node:crypto"; import PATCHES from "../src/patches.js";
const page = readFileSync("site/scummvm.html", "utf8"), ini = readFileSync("site/scummvm.ini", "utf8").replace(/\r/g, ""), F = "test/unchanged.json";
const cut = (a, b) => { const i = page.indexOf(a), j = page.indexOf(b, i); if (i < 0 || j < 0) throw Error("not found in scummvm.html: " + a); return page.slice(i, j); };
const sort = (x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x, sha = (x) => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(sort(x))).digest("hex").slice(0, 16);
const files = existsSync("assets.manifest.json") ? JSON.parse(readFileSync("assets.manifest.json")) : null; // not in the repository (npm run live-manifest makes it)
const now = {}; for (const g of ["ispytreasure", "ispyspooky", "ispyfantasy", "ispymystery"]) {
  const r = new Function("GAME", cut("  var CFGVER", "\n") + cut("  var EDITS = {", "  function corrected") + "var SPLIT" + page.match(/SPLIT( = \{.*?\})[;,]/s)[1] + "; return { BUILD, CFGVER, me: GAMES[GAME], EDITS, SPLIT, converts: !(" + page.match(/var SWA = (.*?) \? null/)[1] + ") };")(g);
  const mine = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !/\/data\/games\//.test(k) || k.includes(`/games/${g}/`)));
  now[g] = { build: r.BUILD + " " + r.CFGVER, loading: sha(r.me), corrections: sha(mine(r.EDITS)), worker: sha(mine(PATCHES)), split: sha(mine(r.SPLIT)), settings: sha(ini.split(/\n(?=\[)/).filter((s) => s.startsWith("[scummvm]") || s.startsWith(`[${g}]`)).map((s) => s.trim()).join("\n")),
    sound: r.converts && sha(["entry.js", "swa.js", "pictures.js", "swa-sizes.json"].map((f) => readFileSync("client/" + f, "utf8")).join()), files: files && sha(Object.entries(mine(files)).filter(([p]) => p.includes(`/games/${g}/`) || /^\/(scummvm\.(js|wasm)|data\/[^/]+|data\/(?!games)[^/]+\/.*)$/.test(p)).map(([p, f]) => p + f.hash)) };
}
if (process.argv.includes("--update")) { writeFileSync(F, JSON.stringify(now, null, 1) + "\n"); console.log("noted"); process.exit(0); }
const was = JSON.parse(readFileSync(F)); let bad = 0;
for (const g in was) for (const k in was[g]) { if (now[g][k] == null) { console.log("not checked (no assets.manifest.json):", g, k); continue; } if (was[g][k] !== now[g][k]) { bad++; console.log("CHANGED:", g, k); } }
console.log(bad ? bad + " differences" : "the four first games are exactly as they were"); process.exit(bad ? 1 : 0);
