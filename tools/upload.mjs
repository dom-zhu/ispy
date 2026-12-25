// Uploads new or changed static files (game files, thumbnails) from a folder laid out like the site, and adds them to assets.manifest.json.
// They go live with the next deploy that uses the manifest; until then nothing changes for players.
// usage: node tools/upload.mjs <folder> [--check]     (--check: only say what would be sent)   env: as for deploy.mjs
// UPLOAD_VIA, UPLOAD_KEY (optional): send the files through a relay, where a proxy replaces this program's authorization header.
// Files over 25 MiB are skipped: Cloudflare doesn't take them, so they are served as .part0, .part1, ... (SPLIT in site/scummvm.html).
import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs"; import { extname, join } from "node:path"; import { createRequire } from "node:module";
const { hash: b3 } = createRequire(import.meta.url)("blake3-wasm"), fingerprint = (buf, name) => b3(buf.toString("base64") + extname(name).slice(1)).toString("hex").slice(0, 32); // same as wrangler
const A = process.env.CLOUDFLARE_ACCOUNT_ID, API = `https://api.cloudflare.com/client/v4/accounts/${A}/workers`, H = { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, MAX = 25 * 1024 * 1024;
const [dir] = process.argv.slice(2).filter((a) => !a.startsWith("--")), check = process.argv.includes("--check"), M = JSON.parse(readFileSync("assets.manifest.json")), cfg = JSON.parse(readFileSync("site.config.json"));
const list = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? list(join(d, e.name)) : [join(d, e.name)]), byHash = new Map(); let add = 0, change = 0, skip = [];
for (const f of list(dir)) {
  const p = "/" + f.slice(dir.replace(/\/$/, "").length + 1), size = statSync(f).size; if (size > MAX) { skip.push(p); continue; }
  const hash = fingerprint(readFileSync(f), p); if (M[p]?.hash === hash) continue;
  if (M[p]) { change++; console.log("changed:", p); } else add++; M[p] = { hash, size }; byHash.set(hash, f);
}
console.log(add, "new files,", change, "changed,", Object.keys(M).length, "in all; too big, so not sent:", skip.length); if (check) process.exit(0);
const files = { ...M }; for (const n of cfg.pages) delete files["/" + n];
const post = async (url, o) => { for (let i = 0; ; i++) try { const r = await fetch(url, { method: "POST", signal: AbortSignal.timeout(110000), ...o }), j = await r.json(); if (!j.success) throw Error(r.status + " " + JSON.stringify(j.errors)); return j.result; } catch (e) { if (i > 3) throw e; await new Promise((r) => setTimeout(r, 2000 * 2 ** i)); } };
const up = await post(`${API}/scripts/ispy/assets-upload-session`, { headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ manifest: files }) });
const want = up.buckets || [], n = want.flat().length; console.log("to send:", n, "files in", want.length, "batches"); let i = 0, done = 0;
await Promise.all([1, 2, 3].map(async () => { while (i < want.length) {
  const b = want[i++], f = new FormData(); for (const h of b) { const file = byHash.get(h); if (!file) throw Error("Cloudflare asks for a file that isn't in this folder: " + Object.keys(M).find((p) => M[p].hash === h)); f.set(h, new File([readFileSync(file).toString("base64")], h, { type: "application/octet-stream" })); }
  const via = process.env.UPLOAD_VIA; await post(via || `${API}/assets/upload?base64=true`, { headers: via ? { "x-key": process.env.UPLOAD_KEY, "x-jwt": up.jwt } : { authorization: `Bearer ${up.jwt}` }, body: f }); done += b.length; console.log(done + "/" + n);
} }));
writeFileSync("assets.manifest.json", "{\n" + Object.keys(M).sort().map((k) => JSON.stringify(k) + ": " + JSON.stringify(M[k])).join(",\n") + "\n}\n"); console.log("manifest updated");
