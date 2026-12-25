// List every file the live site serves, with Cloudflare's own fingerprint (etag) and size, into assets.manifest.json.
// The deploy script uses it to publish a new Worker without uploading the 1.9 GB of game files again.
// usage: SITE_URL=https://... npm run live-manifest
import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { createRequire } from "node:module"; import PATCHES from "../src/patches.js";
const { hash: b3 } = createRequire(import.meta.url)("blake3-wasm");
export const fingerprint = (buf, name) => b3(buf.toString("base64") + extname(name).slice(1)).toString("hex").slice(0, 32); // same as wrangler
const B = process.env.SITE_URL || (() => { throw Error("set SITE_URL to the live site, e.g. https://name.workers.dev"); })(), enc = (p) => p.split("/").map(encodeURIComponent).join("/"), files = new Map(), get = async (u, o) => { for (let i = 0; ; i++) try { return await fetch(B + enc(u), { redirect: "manual", signal: AbortSignal.timeout(20000), ...o }); } catch (e) { if (i > 3) throw Error(u + " " + e.message); } };
const SPLIT = JSON.parse(readFileSync("site/scummvm.html", "utf8").match(/SPLIT = (\{.*?\})[;,]/s)[1]);
async function walk(d) { const p = d + "/index.json", r = await get(p); if (r.status !== 200) throw Error("no listing " + d); files.set(p, null); const j = await r.json(); await Promise.all(Object.entries(j).map(([n, s]) => { const f = d + "/" + n; if (typeof s === "object") return walk(f); if (SPLIT[f]) for (let i = 0; i < SPLIT[f][0]; i++) files.set(f + ".part" + i, Math.min(SPLIT[f][1], s - SPLIT[f][1] * i)); else files.set(f, s); })); }
await walk("/data");
for (const f of ["scummvm.js", "scummvm.wasm", "scummvm.ini", "favicon.svg", "favicon.ico", "logo.svg", "scummvm-192.png", "scummvm-512.png", ...["treasure", "spooky", "fantasy", "mystery", "school", "junior", "puppet"].map((g) => `thumbs/ispy${g}.png`)]) files.set("/" + f, null);
const L = [...files], out = {}; let i = 0, bad = 0;
await Promise.all(Array.from({ length: 32 }, async () => { while (i < L.length) { let [p, s] = L[i++]; const q = p === "/index.html" ? "/" : p.replace(/^\/scummvm\.html$/, "/scummvm"); const r = await get(q, { method: "HEAD", headers: { "accept-encoding": "identity" } }); let h = (r.headers.get("etag") || "").replace(/^W\/|"/g, ""); if (r.status === 200 && !h) { const b = Buffer.from(await (await get(q)).arrayBuffer()); for (const [o, was] of PATCHES[p]?.edits ?? []) Buffer.from(was, "hex").copy(b, o); /* the uploaded original, without the Worker's corrections */ h = fingerprint(b, p); s = b.length; }
 if (r.status !== 200 || !/^[0-9a-f]{32}$/.test(h)) { bad++; console.log("BAD", r.status, p, h, r.headers.get("location")); continue; } if (s == null) { const n = r.headers.get("content-length"); s = n != null ? +n : (await (await get(q)).arrayBuffer()).byteLength; } out[p] = { hash: h, size: s }; } }));
{ const t = "/data/games/ispyfantasy/DATA/CASTS/EXTERNAL.cxt"; if (fingerprint(Buffer.from(await (await get(t)).arrayBuffer()), t) !== out[t].hash) throw Error("fingerprints do not match Cloudflare's"); }
writeFileSync("assets.manifest.json", "{\n" + Object.keys(out).sort().map((k) => JSON.stringify(k) + ": " + JSON.stringify(out[k])).join(",\n") + "\n}\n"); console.log(Object.keys(out).length, "files", bad, "bad");
