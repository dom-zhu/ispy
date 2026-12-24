import PATCHES from "./patches.js";
import HOME from "./index.html";
import PLAYER from "./scummvm.html";
import SWA from "./swa.txt";
import SW from "./sw.txt";
import OFFLINE from "./offline.json";
import MANIFEST from "./manifest.json";
import I180 from "./icon-180.b64";
import I192 from "./icon-192.b64";
import I512 from "./icon-512.b64";

var USER_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,23}$/;
var MAX_NAME = 128;
var MAX_FILE = 256 * 1024;
var MAX_TOTAL = 4 * 1024 * 1024;
var MAX_FILES = 200;
var MAX_BODY = 6 * 1024 * 1024;
var json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});
var bad = (msg, status = 400) => json({ error: msg }, status);
function validName(n) {
  return typeof n === "string" && n.length > 0 && n.length <= MAX_NAME && n !== "." && n !== ".." && !/[\/\\\x00-\x1f\x7f]/.test(n);
}
function b64Size(s) {
  if (typeof s !== "string" || s.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return -1;
  return s.length / 4 * 3 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0);
}
async function load(env, key) {
  const v = await env.SAVES.get(key, "json");
  return v && typeof v.files === "object" && v.files ? v : { files: {} };
}
// Game files with small corrections (see tools/patch_director.py). The originals stay as uploaded; edits are applied on the way out.
async function patched(request, env, p) {
  const r = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
  if (r.status !== 200) return r;
  const h = new Headers(r.headers);
  h.delete("etag");
  h.set("cache-control", "public, max-age=604800");
  if (request.method === "HEAD") return new Response(null, { status: 200, headers: h });
  const b = new Uint8Array(await r.arrayBuffer());
  const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
  // if the file was ever replaced by a different build, leave it alone rather than damage it
  if (b.length === p.size && p.edits.every(([o, was]) => hex(was).every((v, i) => b[o + i] === v))) {
    for (const [o, , now] of p.edits) b.set(hex(now), o);
    h.set("x-ispy-patch", String(p.edits.length));
  }
  h.set("content-length", String(b.length));
  return new Response(b, { status: 200, headers: h });
}
const text = (body, type) => new Response(body, { headers: { "content-type": type + "; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" } });
const page = (html) => text(html, "text/html");
const TEXTS = { "/swa.js": [SWA, "text/javascript"], "/sw.js": [SW, "text/javascript"], "/offline.json": [OFFLINE, "application/json"], "/manifest.json": [MANIFEST, "application/manifest+json"] };
const ICONS = { "/icon-180.png": I180, "/icon-192.png": I192, "/icon-512.png": I512 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      if (PATCHES[url.pathname]) return patched(request, env, PATCHES[url.pathname]);
      if (url.pathname === "/") return page(HOME);
      if (url.pathname === "/scummvm") return page(PLAYER);
      if (TEXTS[url.pathname]) return text(...TEXTS[url.pathname]);
      if (ICONS[url.pathname]) return new Response(Uint8Array.from(atob(ICONS[url.pathname]), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
      if (url.pathname === "/index.html" || url.pathname === "/scummvm.html") return Response.redirect(url.origin + (url.pathname === "/index.html" ? "/" : "/scummvm") + url.search, 307);
      if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    }
    const m = url.pathname.match(/^\/api\/saves\/([^/]+)$/);
    if (!m) return bad("not found", 404);
    let user;
    try {
      user = decodeURIComponent(m[1]).trim();
    } catch {
      return bad("bad user");
    }
    if (!USER_RE.test(user)) return bad("bad user");
    const key = "saves:" + user.toLowerCase();
    if (request.method === "GET") {
      const rec = await load(env, key);
      return json({ files: rec.files });
    }
    if (request.method === "PUT") {
      if (!/^application\/json\b/.test(request.headers.get("content-type") || "")) return bad("expected JSON", 415);
      const len = Number(request.headers.get("content-length") || 0);
      if (len > MAX_BODY) return bad("too large", 413);
      const text = await request.text();
      if (text.length > MAX_BODY) return bad("too large", 413);
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        return bad("bad JSON");
      }
      const changes = body && body.files;
      if (!changes || typeof changes !== "object" || Array.isArray(changes)) return bad("missing files");
      const names = Object.keys(changes);
      if (names.length > MAX_FILES) return bad("too many files", 413);
      for (const n of names) {
        if (!validName(n)) return bad("bad file name");
        const v = changes[n];
        if (v === null) continue;
        const sz = b64Size(v);
        if (sz < 0) return bad("bad file data");
        if (sz > MAX_FILE) return bad("file too large", 413);
      }
      const rec = await load(env, key);
      const files = { ...rec.files };
      let changed = false;
      for (const n of names) {
        const v = changes[n];
        if (v === null) {
          if (n in files) {
            delete files[n];
            changed = true;
          }
        } else if (files[n] !== v) {
          files[n] = v;
          changed = true;
        }
      }
      const count = Object.keys(files).length;
      if (count > MAX_FILES) return bad("too many files", 413);
      const total = Object.values(files).reduce((t, v) => t + b64Size(v), 0);
      if (total > MAX_TOTAL) return bad("quota exceeded", 413);
      if (changed) await env.SAVES.put(key, JSON.stringify({ files, updated: Date.now() }));
      return json({ ok: true, files: count, written: changed });
    }
    return new Response(null, { status: 405, headers: { allow: "GET, PUT" } });
  }
};
