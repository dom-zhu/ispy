// 1. Bundles client/swa.js (Mystery's sound converter) into src/swa.txt, which the Worker serves as /swa.js. 
// 2. Writes src/offline.json, the list of files each game needs to work without internet: [path, bytes, fingerprint].
// Run by deploy.mjs and serve.mjs.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs"; import { createHash } from "node:crypto";
export async function buildClient() {
  await build({ entryPoints: ["client/entry.js"], bundle: true, minify: true, format: "iife", globalName: "ispySwa", target: "safari15", outfile: "src/swa.txt", legalComments: "none", logLevel: "error" });
}
const SKIP = /\/(I SPY User Guide|User Guide|I SPY Installer|AppleShare PDS|AutoStart|Read Me|License)(\/|$)/;
export async function buildOffline() {
  const files = JSON.parse(readFileSync("assets.manifest.json")), PATCHES = (await import("../src/patches.js")).default;
  const engine = readFileSync("site/scummvm.html", "utf8").match(/BUILD = "(\w+)"/)[1], out = { shared: [], games: {} };
  for (const [p, { hash, size }] of Object.entries(files)) {
    const h = PATCHES[p] ? createHash("sha1").update(hash + JSON.stringify(PATCHES[p])).digest("hex").slice(0, 10) : hash.slice(0, 10), g = /^\/data\/games\/([^/]+)\/./.exec(p);
    if (SKIP.test(p) && !p.endsWith("/index.json")) continue; // manuals and installers; the engine does read every folder list
    if (g) (out.games[g[1]] ??= []).push([p, size, h]);
    else if (/^\/data\//.test(p)) out.shared.push([p, size, h]);
    else if (/^\/scummvm\.(js|wasm)$/.test(p)) out.shared.push([p + "?v=" + engine, size, ""]);
    else if (/^\/thumbs\//.test(p)) out.shared.push([p, size, h]);
  }
  writeFileSync("src/offline.json", JSON.stringify(out));
}
if (import.meta.url === "file://" + process.argv[1]) { await buildClient(); await buildOffline(); }
