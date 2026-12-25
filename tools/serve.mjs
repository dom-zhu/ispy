// Runs the real Worker code on this computer, for testing. Static files come from another web server or folder copy (ORIGIN);
// saves live in memory / a local json file, so nothing touches the live site's saves.
// usage: ORIGIN=http://127.0.0.1:8940 node tools/serve.mjs <port> [saves.json]     (saves.json = {"files":{...}} given to every player)
import http from "node:http"; import { existsSync, readFileSync } from "node:fs"; import { build } from "esbuild"; import { buildClient, buildOffline } from "./build.mjs";
await buildClient(); await buildOffline();
const flat = { name: "flat", setup(b) { b.onResolve({ filter: /^\.\// }, (a) => { for (const d of ["src", "site"]) { const p = `${process.cwd()}/${d}/${a.path.slice(2)}`; if (existsSync(p)) return { path: p }; } }); } };
const { outputFiles: [o] } = await build({ entryPoints: ["src/worker.js"], bundle: true, write: false, format: "esm", plugins: [flat], loader: { ".html": "text", ".txt": "text", ".svg": "text", ".json": "text", ".b64": "text", ".ini": "text" } });
const W = (await import("data:text/javascript;base64," + Buffer.from(o.text).toString("base64"))).default, O = process.env.ORIGIN, cfg = JSON.parse(readFileSync("site.config.json"));
const kv = new Map(), seed = process.argv[3] && readFileSync(process.argv[3], "utf8"); let offline = false;
const env = { SAVES: { get: async (k) => JSON.parse(kv.get(k) ?? (k.startsWith("saves:") && seed || "null")), put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } }, ASSETS: { fetch: async (q) => { const r = await fetch(O + new URL(q.url).pathname, { method: q.method }); const h = new Headers(r.headers); if (/^\/data\//.test(new URL(q.url).pathname)) h.set("cache-control", "public, max-age=604800"); return new Response(r.body, { status: r.status, headers: h }); } } };
http.createServer(async (q, r) => {
  if (q.url === "/__offline") { offline = true; return r.end("offline"); } if (q.url === "/__online") { offline = false; return r.end("online"); } if (q.url === "/__saves") return r.end(JSON.stringify([...kv]));
  if (offline) return q.socket.destroy();
  try {
    const body = []; for await (const c of q) body.push(c);
    const a = await W.fetch(new Request("http://" + q.headers.host + q.url, { method: q.method, headers: q.headers, body: body.length ? Buffer.concat(body) : undefined }), env, { waitUntil() {} });
    a.headers.forEach((v, k) => { if (!/^(content-encoding|transfer-encoding|connection|keep-alive)$/.test(k)) r.setHeader(k, v); }); r.statusCode = a.status; r.end(q.method === "HEAD" ? undefined : Buffer.from(await a.arrayBuffer()));
  } catch (e) { console.log(q.url, e.message); r.statusCode = 500; r.end(String(e)); }
}).listen(+process.argv[2], "127.0.0.1", () => console.log("http://127.0.0.1:" + process.argv[2]));
