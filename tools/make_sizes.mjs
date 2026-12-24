// Works out how big each repaired file becomes and writes client/swa-sizes.json: {name: [original bytes, repaired bytes]}.
// The engine checks sizes against the folder lists, so run this after changing client/swa.js or client/pictures.js.
// usage: node tools/make_sizes.mjs <folder with the original data/games> [folder to put the repaired files in]
import { convert } from "../client/swa.js"; import { PICTURES } from "../client/pictures.js"; import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs"; import { join, basename } from "node:path";
const [, , root, out] = process.argv, sizes = {};
if (out) mkdirSync(out, { recursive: true });
const seen = new Set(), files = ["ispymystery/DATA", "ispymystery/DATA/CASTS", "ispyspooky/DATA/CASTS", "ispytreasure/DATA/casts"].flatMap((d) => readdirSync(join(root, d)).filter((f) => /\.(cct|dcr|cxt)(\.part0)?$/.test(f)).map((f) => join(root, d, f)));
for (const f of files) {
  const name = basename(f).replace(/\.part0$/, ""); if (seen.has(name)) continue;
  if (/\.cxt$/.test(name) && !PICTURES[name]) continue;
  const b = f.endsWith(".part0") ? Buffer.concat([0, 1].map((i) => readFileSync(f.replace(/0$/, i)))) : readFileSync(f), t = Date.now();
  const r = await convert(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), name);
  if (r.byteLength === b.length) continue;
  seen.add(name); sizes[name] = [b.length, r.byteLength]; if (out) writeFileSync(join(out, name), Buffer.from(r));
  console.log(name, b.length, "->", r.byteLength, Date.now() - t + " ms", convert.last ? JSON.stringify(convert.last) : ""); convert.last = null;
}
writeFileSync("client/swa-sizes.json", JSON.stringify(sizes)); console.log(Object.keys(sizes).length, "files");
