import PATCHES from "./patches.js";
import HOME from "./index.html";
import PLAYER from "./scummvm.html";
import SAVES_JS from "./saves.txt";
import INI from "./scummvm.ini";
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
// ---- backups. The player's record in KV is {files, updated, by, backups: [{id, at, taken, games}]}; each backup's files are in their own
// key. A backup is what was there just before a change, taken when a new visit starts (nothing changed for 3 hours), when another
// device takes over (e.g. one that was offline), once a day whatever happens, and before going back to a backup.
const HOUR = 3600e3, KEEP_DAYS = 10, KEEP_LAST = 6;
const backupKey = (user, id) => `backup:${user}:${id}`;
const gameOf = (n) => (/^(ispy[a-z]+)-/.exec(n) || [, "other"])[1];
async function fingerprints(files) { // {game: hash of all its files}
  const by = {};
  for (const n of Object.keys(files).sort()) (by[gameOf(n)] ??= []).push(n, files[n]);
  for (const g in by) by[g] = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(by[g].join("\n"))))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
  return by;
}
const sameGames = (a, b) => Object.keys({ ...a, ...b }).every((g) => a[g] === b[g]);
async function backup(env, user, rec, now) { // -> the new list
  const list = rec.backups || [];
  if (!Object.keys(rec.files).length) return list;
  const games = await fingerprints(rec.files);
  if (list[0] && sameGames(list[0].games, games)) return list;
  const id = now.toString(36);
  await env.SAVES.put(backupKey(user, id), JSON.stringify({ files: rec.files }));
  const all = [{ id, at: rec.updated || 0, taken: now, games }, ...list], days = new Set(), keep = [], drop = [];
  all.forEach((b, i) => { // the newest few, and the last one of each of the last days played
    const d = Math.floor((b.at || b.taken) / (24 * HOUR));
    const ok = i < KEEP_LAST || (!days.has(d) && days.size < KEEP_DAYS);
    if (ok) days.add(d);
    (ok ? keep : drop).push(b);
  });
  await Promise.all(drop.map((b) => env.SAVES.delete(backupKey(user, b.id)).catch(() => {})));
  return keep;
}
function backupDue(rec, by, now) {
  const last = rec.backups?.[0]?.taken || 0, since = now - (rec.updated || 0);
  return since > 3 * HOUR || now - last > 24 * HOUR || (by && rec.by && by !== rec.by && now - last > 60e3);
}
async function readJson(request) {
  if (!/^application\/json\b/.test(request.headers.get("content-type") || "")) throw bad("expected JSON", 415);
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) throw bad("too large", 413);
  const t = await request.text();
  if (t.length > MAX_BODY) throw bad("too large", 413);
  try {
    return JSON.parse(t);
  } catch {
    throw bad("bad JSON");
  }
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
const page = (html) => text(html.replace("<!--saves-->", () => "<script>\n" + SAVES_JS + "</script>"), "text/html");
const TEXTS = { "/scummvm.ini": [INI, "text/plain"], "/swa.js": [SWA, "text/javascript"], "/sw.js": [SW, "text/javascript"], "/offline.json": [OFFLINE, "application/json"], "/manifest.json": [MANIFEST, "application/manifest+json"] };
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
    try {
      return await api(request, env, url);
    } catch (e) {
      if (e instanceof Response) return e;
      console.log(String(e));
      return bad("couldn't reach the saves", 503);
    }
  }
};
async function api(request, env, url) {
    const m = url.pathname.match(/^\/api\/(saves|backups|restore)\/([^/]+)$/);
    if (!m) return bad("not found", 404);
    let user;
    try {
      user = decodeURIComponent(m[2]).trim();
    } catch {
      return bad("bad user");
    }
    if (!USER_RE.test(user)) return bad("bad user");
    user = user.toLowerCase();
    const key = "saves:" + user, now = Date.now();
    if (m[1] === "backups") {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
      const rec = await load(env, key);
      return json({ updated: rec.updated || 0, games: await fingerprints(rec.files), backups: (rec.backups || []).map(({ id, at, taken, games }) => ({ id, at, taken, games })) });
    }
    if (m[1] === "restore") {
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
      const { id, game } = await readJson(request) || {}, rec = await load(env, key);
      if (!(rec.backups || []).some((b) => b.id === id)) return bad("that save isn't there any more", 404);
      const old = await env.SAVES.get(backupKey(user, id), "json");
      if (!old?.files) return bad("that save isn't there any more", 404);
      let files = old.files;
      if (game) {
        files = Object.fromEntries(Object.entries(rec.files).filter(([n]) => gameOf(n) !== game));
        for (const n in old.files) if (gameOf(n) === game) files[n] = old.files[n];
      }
      const updated = Math.max(now, (rec.updated || 0) + 1);
      // the backup being restored stays in reach even if the list is full: its files are now the current ones
      await env.SAVES.put(key, JSON.stringify({ files, updated, by: "restore", backups: await backup(env, user, rec, now) }));
      return json({ files, updated });
    }
    if (request.method === "GET") {
      const rec = await load(env, key);
      return json({ files: rec.files, updated: rec.updated || 0 });
    }
    if (request.method === "PUT") {
      const body = await readJson(request);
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
      let updated = rec.updated || 0;
      if (changed) {
        const by = typeof body.device === "string" && body.device.length <= 40 ? body.device : undefined;
        let backups = rec.backups;
        // a failed backup mustn't stop the progress itself from being saved
        if (backupDue(rec, by, now)) backups = await backup(env, user, rec, now).catch((e) => (console.log("backup: " + e), rec.backups));
        updated = Math.max(now, updated + 1);
        await env.SAVES.put(key, JSON.stringify({ files, updated, by, backups }));
      }
      return json({ ok: true, files: count, written: changed, updated });
    }
    return new Response(null, { status: 405, headers: { allow: "GET, PUT" } });
}
