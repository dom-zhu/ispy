// The Worker's saves, backups and restore, with a pretend clock and store.   node --test test/saves.test.mjs
import test from "node:test"; import assert from "node:assert/strict"; import { existsSync } from "node:fs"; import { build } from "esbuild";
const flat = { name: "flat", setup(b) { b.onResolve({ filter: /^\.\// }, (a) => { if (a.kind === "entry-point") return; for (const d of ["src", "site"]) { const p = `${process.cwd()}/${d}/${a.path.slice(2)}`; if (existsSync(p)) return { path: p }; } return { path: a.path, namespace: "none" }; }); b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default ''" })); } };
const { outputFiles: [o] } = await build({ entryPoints: ["src/worker.js"], bundle: true, write: false, format: "esm", plugins: [flat], loader: { ".html": "text", ".txt": "text", ".json": "text", ".b64": "text", ".ini": "text" } });
const W = (await import("data:text/javascript;base64," + Buffer.from(o.text).toString("base64"))).default;
const H = 3600e3, real = Date.now; let now = Date.UTC(2030, 0, 1, 9);
Date.now = () => now; test.after(() => { Date.now = real; });
const b = (s) => Buffer.from(s).toString("base64"), F = "ispyfantasy-A.txt", M = "ispymystery-B.txt";
function world(seed) {
  const kv = new Map(seed ? [["saves:ann", JSON.stringify(seed)]] : []), env = { fail: null, SAVES: { get: async (k) => JSON.parse(kv.get(k) ?? "null"), put: async (k, v) => { if (env.fail?.test(k)) throw Error("limit"); kv.set(k, v); }, delete: async (k) => { kv.delete(k); } } };
  const call = async (method, path, body) => { const r = await W.fetch(new Request("http://x/api/" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) }), env); return { status: r.status, ...(await r.json()) }; };
  const put = (files, device) => call("PUT", "saves/Ann", { files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v === null ? null : b(v)])), device });
  const files = async () => Object.fromEntries(Object.entries((await call("GET", "saves/ann")).files).map(([k, v]) => [k, Buffer.from(v, "base64") + ""]));
  return { kv, env, call, put, files, list: async () => (await call("GET", "backups/ann")).backups };
}
test("a record from before backups gets one at its first change", async () => {
  const w = world({ files: { [F]: b("old") }, updated: now - 100 * H });
  assert.deepEqual(await w.list(), []);
  assert.equal((await w.put({ [F]: "old" }, "a")).written, false); assert.equal((await w.list()).length, 0);
  await w.put({ [F]: "new" }, "a"); const l = await w.list();
  assert.equal(l.length, 1); assert.equal(l[0].at, now - 100 * H);
  now += 60e3; await w.put({ [F]: "new2" }, "a"); assert.equal((await w.list()).length, 1, "same visit: no more");
  assert.equal((await w.call("POST", "restore/ann", { id: l[0].id })).status, 200);
  assert.deepEqual(await w.files(), { [F]: "old" });
  now += 60e3; const l2 = await w.list(); assert.equal(l2.length, 2);
  await w.call("POST", "restore/ann", { id: l2[0].id }); assert.deepEqual(await w.files(), { [F]: "new2" }, "undo");
});
test("one game only", async () => {
  const w = world({ files: { [F]: b("f1"), [M]: b("m1") }, updated: 1 });
  await w.put({ [F]: "f2", [M]: "m2", "ispyfantasy-C.txt": "c" }, "a"); const [x] = await w.list(); now += 1000;
  await w.call("POST", "restore/Ann", { id: x.id, game: "ispyfantasy" }); assert.deepEqual(await w.files(), { [F]: "f1", [M]: "m2" });
});
test("another device taking over keeps a copy first", async () => {
  const w = world(); await w.put({ [F]: "ipad" }, "ipad"); now += 10 * 60e3; await w.put({ [F]: "ipad2" }, "ipad"); const n = (await w.list()).length;
  now += 5 * 60e3; await w.put({ [F]: "phone, from offline" }, "phone"); const l = await w.list(); assert.equal(l.length, n + 1);
  now += 1000; await w.call("POST", "restore/ann", { id: l[0].id }); assert.deepEqual(await w.files(), { [F]: "ipad2" });
});
test("30 days, 3 visits a day: old ones go, about ten days stay, nothing is left behind", async () => {
  const w = world(); let v = 0;
  for (let d = 0; d < 30; d++) { for (let i = 0; i < 3; i++) { for (let k = 0; k < 4; k++) { await w.put({ [F]: "v" + ++v }, "a"); now += 60e3; } now += 4 * H; } now += 12 * H - 12 * 60e3; }
  const l = await w.list(), days = new Set(l.map((x) => new Date(x.at).toISOString().slice(0, 10)));
  assert.ok(days.size >= 9 && days.size <= 11, "days " + days.size); assert.ok(l.length <= 16);
  assert.equal([...w.kv.keys()].filter((k) => k.startsWith("backup:")).length, l.length);
  for (const x of l) assert.ok(w.kv.has("backup:ann:" + x.id));
});
test("a failed backup doesn't stop saving; a failed restore changes nothing", async () => {
  const w = world({ files: { [F]: b("a") }, updated: 1 }); w.env.fail = /^backup/;
  assert.equal((await w.put({ [F]: "b" }, "a")).status, 200); assert.deepEqual(await w.files(), { [F]: "b" });
  w.env.fail = null; now += 4 * H; await w.put({ [F]: "c" }, "a"); const [x] = await w.list();
  w.env.fail = /^backup/; now += 1000; assert.equal((await w.call("POST", "restore/ann", { id: x.id })).status, 503); assert.deepEqual(await w.files(), { [F]: "c" });
  w.env.fail = /^saves/; assert.equal((await w.put({ [F]: "d" }, "a")).status, 503);
});
test("bad requests", async () => {
  const w = world({ files: { [F]: b("a") }, updated: 1 });
  assert.equal((await w.call("POST", "restore/ann", { id: "nope" })).status, 404); assert.equal((await w.call("POST", "restore/ann", { id: "../x" })).status, 404);
  assert.equal((await w.call("GET", "backups/..%2Fx")).status, 400); assert.equal((await w.call("PUT", "saves/ann", { files: { "../a": "" } })).status, 400);
  assert.equal((await w.call("GET", "other/ann")).status, 404); assert.deepEqual(await w.files(), { [F]: "a" });
});
