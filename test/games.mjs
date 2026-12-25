// Plays each game a little, the way a player would, and checks that everything still works. Run it on the published site before a
// change and on the new version after it; both must pass.
//   SITE_URL=<address> node test/games.mjs [game ...]        env: JOBS (browsers at once, 2), SPEED (3), OUT (folder for pictures), KEEP (folder for the saves)
// For every game: open it, sign in as a new player, walk to one picture, solve its whole riddle, check the riddle is saved on the server,
// open the game again in a fresh browser and check the save is back, listen for sound (and that it isn't static), leave with STOP.
// The site's saves are never touched: /api/ is answered by this test. Clicks are places on the games' own 640x480 screen.
import { createRequire } from "node:module"; import { execSync } from "node:child_process"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { GAMES } from "./games.steps.mjs";
const { chromium } = createRequire(execSync("npm root -g").toString().trim() + "/x.js")("playwright");
const SITE = (process.env.SITE_URL || "http://127.0.0.1:8080").replace(/\/$/, ""), SPEED = +(process.env.SPEED || 3), OUT = process.env.OUT, KEEP = process.env.KEEP;
const only = process.argv.slice(2), todo = Object.keys(GAMES).filter((g) => !only.length || only.includes(g)), NAME = "TESTER", sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
for (const d of [OUT, KEEP]) if (d) mkdirSync(d, { recursive: true });

// runs in the page: a faster clock, and a pretend sound card that measures what the game plays
function pageSetup([K, user]) {
  localStorage.setItem("ispyUser", user);
  const pn = performance.now.bind(performance), dn = Date.now.bind(Date), p0 = pn(), d0 = dn(), st = setTimeout.bind(window), si = setInterval.bind(window);
  performance.now = () => p0 + (pn() - p0) * K; Date.now = () => Math.floor(d0 + (dn() - d0) * K);
  window.setTimeout = (f, t, ...a) => st(f, (t || 0) / K, ...a); window.setInterval = (f, t, ...a) => si(f, (t || 0) / K, ...a);
  // How evenly a sound is spread over all pitches: static is above .2, a bell (jumpy too, but fine) about .02, an "s" mostly under .1.
  const flat = (b) => {
    const N = 512, p = new Float64Array(N / 2);
    for (let o = 0; o + N <= b.length; o += N) for (let k = 1; k < N / 2; k++) {
      let re = 0, im = 0; for (let j = 0; j < N; j++) { const v = b[o + j] * wave[j], a = (j * k) % N; re += v * cos[a]; im += v * cos[(a + 3 * N / 4) % N]; }
      p[k] += re * re + im * im;
    }
    let l = 0, m = 0; for (let k = 1; k < N / 2; k++) { l += Math.log(p[k] + 1e-12); m += p[k]; } return Math.exp(l / (N / 2 - 1)) / (m / (N / 2 - 1));
  };
  const cos = Float64Array.from({ length: 512 }, (_, i) => Math.cos(i * Math.PI / 256)), wave = cos.map((c) => (1 - c) / 2);
  const heard = window.__heard = { loud: 0, static: 0, blocks: 0 };
  class Sound {
    constructor() { this.sampleRate = 44100; this.state = "running"; this.destination = {}; this.t0 = performance.now(); }
    get currentTime() { return (performance.now() - this.t0) / 1000; }
    resume() { return Promise.resolve(); } close() { return Promise.resolve(); } suspend() { return Promise.resolve(); }
    createScriptProcessor(n, i, o) {
      const bufs = Array.from({ length: Math.max(1, o) }, () => new Float32Array(n)), start = performance.now(); let done = 0;
      const node = { onaudioprocess: null, connect() {}, disconnect() { clearInterval(node.h); } };
      const e = { outputBuffer: { numberOfChannels: bufs.length, length: n, sampleRate: 44100, duration: n / 44100, getChannelData: (c) => bufs[c], copyToChannel(a, c) { bufs[c].set(a); } } };
      node.h = si(() => {
        for (let k = 0; done < (performance.now() - start) / 1000 * 44100 / n && k < 40; k++) {
          done++; if (!node.onaudioprocess) continue; node.onaudioprocess(e);
          const b = bufs[0]; let s = 0, d = 0; for (let j = 1; j < n; j++) { s += b[j] * b[j]; d += (b[j] - b[j - 1]) ** 2; }
          heard.blocks++; if (s / n > 1e-4) { heard.loud++; if (d / s > .8 && s / n > 4e-3 && flat(b) > .15) heard.static++; } // loud, jumpy and hissing at every pitch = static
        }
      }, 5);
      return node;
    }
    createGain() { return { gain: {}, connect() {}, disconnect() {} }; } createMediaStreamSource() { return { connect() {} }; }
    createBufferSource() { return { connect() {}, start() {}, stop() {} }; } createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  window.AudioContext = window.webkitAudioContext = Sound;
}

async function open(browser, id, server) { // a fresh browser profile with the game open
  const c = await browser.newContext({ viewport: { width: 640, height: 480 }, serviceWorkers: "block" }), p = await c.newPage(), log = [];
  await c.addInitScript(pageSetup, [SPEED, NAME]);
  await c.route(/\/api\//, async (r) => {
    const q = r.request(); server.calls++;
    if (q.method() === "PUT" || q.method() === "POST") { const b = JSON.parse(q.postData() || "{}"); Object.assign(server.files, b.files || {}); server.puts++; server.updated = new Date().toISOString(); }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ files: server.files, updated: server.updated, ok: true }) });
  });
  p.on("console", (m) => log.push(m.text().slice(0, 300))); p.on("pageerror", (e) => log.push("PAGEERROR " + e.message)); p.on("crash", () => log.push("CRASH"));
  await p.goto(`${SITE}/scummvm#${id}`, { waitUntil: "commit" });
  const X = (x) => 10.3 + x * .96875; // the game is drawn 620 wide in this window
  const at = async (x, y, f = 0) => { await p.mouse.move(X(x) - 3, y - 2); await sleep(.05); await p.mouse.move(X(x), y); await sleep((GAMES[id].rest || .25) / SPEED + .05); await p.mouse.down(); await sleep(.15 / SPEED + .03 + f); await p.mouse.up(); };
  const carry = async (x, y, x2, y2) => { await p.mouse.move(X(x), y); await sleep(.3); await p.mouse.down(); await sleep(.3); await p.mouse.move(X(x2), y2, { steps: 12 }); await sleep(.4); await p.mouse.up(); };
  const shot = async (n) => { if (OUT) await p.screenshot({ path: `${OUT}/${id}-${n}.png` }); };
  const until = async (re, s) => { for (const t = Date.now(); Date.now() - t < s * 1000; await sleep(.2)) if (log.some((l) => re.test(l))) return true; return false; };
  const still = async (max, quiet = .8) => { // wait until the picture stops changing
    let last = "", since = Date.now(); for (const t = Date.now(); Date.now() - t < max * 1000 / SPEED && Date.now() - since < quiet * 1000 / SPEED;) { const b = (await p.screenshot()).toString("base64"); if (b !== last) { last = b; since = Date.now(); } await sleep(.08); } };
  const see = async () => look(await p.screenshot());
  const reach = async (name, sig, x, y, max = 120) => { // click until that screen is there (a click may come too early, e.g. during an opening)
    for (const t = Date.now(); Date.now() - t < max * 1000;) { for (let i = 0; i < 6; i++) { if (differ(await see(), sig) < 1) { await sleep(1 / SPEED); return true; } await sleep(1.5 / SPEED); } if (x != null) await at(x, y); }
    await shot("lost"); throw Error("never got to: " + name);
  };
  return { see, reach, c, p, log, at, carry, shot, until, still, gs: (s) => sleep(s / SPEED) };
}
// what a screen looks like: 16x12 grey levels as hex; strip = the bottom part, where the riddle is written
let eye; const look = async (png) => eye.evaluate(async (b64) => {
  const im = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob()), W = 16, H = 12, k = new OffscreenCanvas(620, 480), x = k.getContext("2d"); x.drawImage(im, 10, 0, 620, 480, 0, 0, 620, 480);
  const d = x.getImageData(0, 0, 620, 480).data, sum = new Float64Array(W * H), n = new Float64Array(W * H);
  for (let j = 0; j < 480; j += 2) for (let i = 0; i < 620; i += 2) { const c = Math.floor(j / 40) * W + Math.floor(i * W / 620), o = (j * 620 + i) * 4; sum[c] += (d[o] * 2 + d[o + 1] * 5 + d[o + 2]) / 8; n[c]++; }
  return [...sum].map((v, c) => Math.floor(v / n[c] / 16).toString(16)).join("");
}, png.toString("base64"));
const differ = (a, b, from = 0) => { let s = 0; for (let i = from; i < a.length; i++) s += Math.abs(parseInt(a[i], 16) - parseInt(b[i], 16)); return s / (a.length - from); };
if (process.argv[2] === "--look") { const b = await chromium.launch(); eye = await b.newPage(); for (const f of process.argv.slice(3)) console.log(f.split("/").pop(), await look(readFileSync(f))); await b.close(); process.exit(0); } // record a screen for games.steps.mjs
export const decode = (b64) => Buffer.from(b64, "base64").toString("latin1");

async function play(browser, id) {
  const g = GAMES[id], server = { files: {}, calls: 0, puts: 0, updated: null }, out = [], ok = (what, v, more = "") => { out.push([!!v, what, more]); return v; }, t0 = Date.now();
  const mine = () => Object.keys(server.files).filter((f) => f.startsWith(id)), text = () => mine().sort().map((f) => f + "\n" + decode(server.files[f])).join("\n");
  const signIn = async (s) => { const r = g.name ? await s.reach("the player screen", g.name, ...(g.nameField || [])) : await s.until(g.ready, 100); await s.gs(3); if (g.nameField) await s.at(...g.nameField); await s.p.keyboard.type(NAME, { delay: 60 }); await s.gs(1); await s.shot("name"); await s.at(...g.go); await s.gs(3); return r; };
  let s = await open(browser, id, server);
  try {
    ok("opens and asks for a player", await signIn(s)); 
    await s.reach("the first screen", g.first, ...(g.skip || [])); await s.shot("first");
    for (const [x, y, sig] of g.walk) await s.reach("the screen behind " + x + "," + y, sig, x, y); await s.gs(4); await s.still(30, 3); await s.shot("picture");
    const before = text(), start = await s.see(), strip = 160; let passes = 0; // the last two rows of the grid = where the riddle is written; it goes away when all is found
    while (passes++ < (g.rounds || 4) && (g.rounds || differ(await s.see(), start, strip) < .7)) for (const f of passes % 2 ? g.find : [...g.find.slice(0, -1).reverse(), g.find.at(-1)]) { await (f.length > 2 ? s.carry(...f) : s.at(...f)); await s.gs(1.5); await s.still(6, .8); } // again if needed, the other way round: a click during the last one's animation or speech may not count
    await s.gs(4); await s.still(20, 4); await s.shot("solved"); if (!g.rounds) ok("everything in the riddle can be found", differ(await s.see(), start, strip) >= .7, passes - 1 + " round(s)");
    await s.reach("the screen after leaving", g.after, ...g.leave); await s.gs(3); await s.shot("left"); const t1 = Date.now(); // the page sends changed saves every few seconds
    while (!g.solved(text()) && Date.now() - t1 < 30000) await sleep(.25);
    const saved = text(); ok("the solved riddle is saved", saved !== before && g.solved(saved) && !g.solved(before), `${mine().length} file(s), ${server.puts} upload(s), ${((Date.now() - t1) / 1000).toFixed(1)} s after leaving`);
    if (KEEP) { writeFileSync(`${KEEP}/${id}.txt`, saved); writeFileSync(`${KEEP}/${id}-before.txt`, before); }
    const h = await s.p.evaluate(() => window.__heard); ok("plays sound", h.loud > 20, `${h.loud} of ${h.blocks} blocks`); ok("no static", h.static < h.loud * .03, `${h.static} noisy blocks`);
    const bad = (l) => l.filter((x) => /Uncaught|undefined handler|PAGEERROR(?!.*MIDI)|CRASH|Aborted|Assertion/i.test(x) && !g.known?.test(x)); let errs = bad(s.log);
    for (const [x, y] of g.home || []) await s.reach("the first screen again", g.first, x, y);
    for (let k = 0; k < 4 && /scummvm/.test(s.p.url()); k++) { for (const [x, y] of g.quit) { await s.at(x, y); await s.gs(4); } for (let i = 0; i < 16 && /scummvm/.test(s.p.url()); i++) await sleep(.5); } if (/scummvm/.test(s.p.url())) await s.shot("stuck");
    ok("STOP goes back to the home page", new URL(s.p.url()).pathname === "/", s.p.url().replace(SITE, "")); await s.c.close();
    s = await open(browser, id, server); await signIn(s); await s.reach("the first screen, second time", g.first, ...(g.skip || [])); await s.shot("again"); await sleep(3);
    ok("a fresh browser gets the save back", g.solved(text()) && s.log.some((l) => /sync: [1-9]\d* save file/.test(l))); errs = errs.concat(bad(s.log)); ok("no errors", !errs.length, errs.slice(0, 2).join(" | "));
  } catch (e) { ok("ran to the end", false, e.message.slice(0, 200)); await s.shot("broken").catch(() => {}); }
  await s.c.close().catch(() => {});
  console.log(`\n${id}  (${Math.round((Date.now() - t0) / 1000)} s)\n` + out.map(([v, w, m]) => `  ${v ? "ok  " : "FAIL"} ${w}${m ? "  [" + m + "]" : ""}`).join("\n")); return out.every((x) => x[0]);
}
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] }); let good = 0, next = 0; eye = await browser.newPage();
await Promise.all(Array.from({ length: Math.min(+(process.env.JOBS || 2), todo.length) }, async () => { while (next < todo.length) if (await play(browser, todo[next++])) good++; }));
await browser.close(); console.log(`\n${good} of ${todo.length} games fully work on ${/127|localhost/.test(SITE) ? SITE : "the site"}`); process.exit(good === todo.length ? 0 : 1);
