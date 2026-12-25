// Upload the Worker only, keeping the already-uploaded game files. (Plain `wrangler deploy` needs the 1.9 GB web/ folder.)
// usage: node tools/deploy.mjs [--dry]   env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
// --dry uploads a version without making it live. To undo: node tools/deploy.mjs --rollback <version id>
import { readFileSync, readdirSync } from "node:fs"; import { buildClient, buildOffline } from "./build.mjs";
const A = process.env.CLOUDFLARE_ACCOUNT_ID, B = `https://api.cloudflare.com/client/v4/accounts/${A}/workers/scripts/ispy`, H = { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` };
const call = async (p, o = {}) => { const r = await fetch(B + p, { ...o, headers: { ...H, ...o.headers } }), j = await r.json(); if (!j.success) throw Error(JSON.stringify(j.errors)); return j.result; };
const live = async (id) => call("/deployments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: id, percentage: 100 }] }) });
const i = process.argv.indexOf("--rollback"); if (i > 0) { await live(process.argv[i + 1]); console.log("live:", process.argv[i + 1]); process.exit(0); }
console.log("live before:", (await call("/deployments")).deployments[0].versions[0].version_id);
await buildClient(); await buildOffline();
const cfg = JSON.parse(readFileSync("site.config.json", "utf8")), f = new FormData();
// pages in site/ are served by the Worker, so they are left out of the static files
const files = JSON.parse(readFileSync("assets.manifest.json", "utf8")); for (const n of cfg.pages) delete files["/" + n];
const up = await call("/assets-upload-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ manifest: files }) });
if (!up.jwt || up.buckets?.flat().length) throw Error("Cloudflare is missing some game files; run the original full deploy, or npm run live-manifest");
const names = { js: "application/javascript+module", html: "text/plain", txt: "text/plain", json: "text/plain", svg: "text/plain", b64: "text/plain", ini: "text/plain" };
f.set("metadata", JSON.stringify({ main_module: "worker.js", compatibility_date: cfg.compatibility_date, assets: { jwt: up.jwt, config: { _headers: cfg.headers, run_worker_first: cfg.run_worker_first } }, bindings: [{ type: "assets", name: "ASSETS" }, { type: "kv_namespace", name: "SAVES", namespace_id: cfg.saves_kv }] }));
for (const [d, n] of [...readdirSync("src").map((n) => ["src", n]), ...cfg.pages.map((n) => ["site", n])]) f.set(n, new Blob([readFileSync(`${d}/${n}`)], { type: names[n.split(".").pop()] }), n);
const v = await call("/versions", { method: "POST", body: f }); console.log("uploaded version:", v.id, "#" + v.number);
const s = (await call("/versions/" + v.id)).resources; console.log(JSON.stringify(s.script_runtime.assets), JSON.stringify(s.bindings.map((b) => b.name)));
if (!s.script_runtime.assets?.raw_headers || s.script_runtime.assets.raw_run_worker_first.length !== cfg.run_worker_first.length || s.bindings.length !== 2) throw Error("assets or bindings missing: not going live");
if (!process.argv.includes("--dry")) { await live(v.id); console.log("live:", v.id); }
