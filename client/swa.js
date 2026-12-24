// Repairs game files in the browser as they arrive, because the originals on the server must stay as they are:
//  - Mystery's sound effects (below), pictures the engine can't draw (pictures.js), and corrections to scripts in Mystery's CODE.cct.
// I Spy Mystery keeps its sound effects as Shockwave Audio: a Mac 'snd ' header, four bytes of "samples to skip", then MP3 data.
// The engine reads the MP3 bytes as if they were plain 16-bit samples, which sounds like static. convert() takes a whole
// compressed cast/movie (.cct/.dcr), decodes every such sound and returns the same file with plain samples in it.
import { unzlibSync } from "fflate";
import { PICTURES, repair } from "./pictures.js";
import { MPEGDecoder } from "mpg123-decoder";

const SWA = "7204a889afd011cfa22200a02453444c";
const hex = (u, o, n) => Array.from(u.subarray(o, o + n), (b) => b.toString(16).padStart(2, "0")).join("");
const be32 = (u, o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
const be16 = (u, o) => (u[o] << 8) | u[o + 1];

function parse(u) {
  const le = u[0] === 0x58; // "XFIR"
  const tag = (o) => { const s = String.fromCharCode(...u.subarray(o, o + 4)); return le ? [...s].reverse().join("") : s; };
  if (tag(0) !== "RIFX" || !/^FGD[CM]$/.test(tag(8))) return null;
  let p = 12;
  const vi = (b) => { let v = 0, c; do { c = b.u[b.p++]; v = v * 128 + (c & 127); } while (c & 128); return v; };
  const top = { u, get p() { return p; }, set p(x) { p = x; } };
  const need = (t) => { if (tag(p) !== t) throw new Error("expected " + t); p += 4; };
  need("Fver"); let n = vi(top); p += n;
  need("Fcdr"); n = vi(top); const cd = unzlibSync(u.subarray(p, p + n)); p += n;
  const rd16 = (o) => le ? cd[o] | (cd[o + 1] << 8) : be16(cd, o);
  const guid = (o) => { // fields are in file byte order
    const f = (a, k) => { const s = cd.slice(a, a + k); if (le) s.reverse(); return hex(s, 0, k); };
    return f(o, 4) + f(o + 4, 2) + f(o + 6, 2) + hex(cd, o + 8, 8);
  };
  const types = []; for (let i = 0, c = rd16(0); i < c; i++) types.push(guid(2 + i * 16));
  const abmpAt = p; need("ABMP"); n = vi(top); const end = p + n;
  const ctype = vi(top); vi(top);
  const map = { u: unzlibSync(u.subarray(p, end)), p: 0 }, unk = [vi(map), vi(map)], list = [];
  for (let i = vi(map); i > 0; i--) {
    const r = { id: vi(map), off: vi(map), size: vi(map), raw: vi(map), type: vi(map) };
    r.tag = map.u.slice(map.p, map.p + 4); map.p += 4; list.push(r);
  }
  p = end; const ilsAt = p; need("FGEI"); vi(top);
  return { le, types, abmpAt, ilsAt, body: p, ctype, unk, list };
}

const varint = (v) => { const o = [v % 128]; while (v >= 128) { v = Math.floor(v / 128); o.unshift((v % 128) | 128); } return o; };
function stored(d) { // zlib wrapper around uncompressed blocks
  const out = [0x78, 0x01]; let a = 1, b = 0;
  for (let o = 0; o < d.length; o += 65535) {
    const c = d.slice(o, o + 65535), n = c.length;
    out.push(o + n >= d.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255); for (const x of c) out.push(x);
  }
  for (const x of d) { a = (a + x) % 65521; b = (b + a) % 65521; }
  out.push(b >> 8, b & 255, a >> 8, a & 255); return out;
}

// where the header ends, and how the samples are laid out
function header(s) {
  let o = 2; const f = be16(s, 0);
  if (f === 1) { o = 4 + be16(s, 2) * 6; } else o = 4;
  o += 2 + be16(s, o) * 8;
  const ext = s[o + 20];
  if (ext === 0) return { end: o + 22, ch: 1, bits: 8 };
  if (ext === 0xff || ext === 0xfd) return { end: o + 64, ch: be32(s, o + 4), bits: be16(s, o + 48) };
  return null;
}

// Script corrections inside the first block of a compressed file: [offset, original bytes, corrected bytes] in the unpacked block.
//  1-3, 4-6 and the last: the back, help and hunt buttons of every picture never came alive (call() to a property list does nothing in
//  this engine); the first three: clicking a name in the player list did nothing (no pointToLine(), no colouring of one line).
const SCRIPTS = { "CODE.cct": [
  [429599, "8a01a1430197035f9f03734302a7043352008a01a143019704c04b004c004302561144000e124b004c004302561144010e12", "9f03888a01a1430197035fa1082f0641130741010552004b004c00430256114401100303030303030303030303030303650e"],
  [429832, "8a01ad", "93006f"], [429971, "8a01ad", "93004d"], [567254, "452e8a028d42025708", "4b00452e4202561501"], [567295, "8501928a028d42025708", "4b008501924202561501"],
  [568237, "8a02526400430157d34101640064020d95002464026401430257d452004c00430156054b010f9500094c0042015730410105542765030342015730", "410152004c008a028d430157d30d95001b4b018a028d4c00430257d4420257084c0041010552005423010101010101010101010101010101010101"]] };
function applyEdits(b, edits) {
  const X = edits.map(([o, was, now]) => [o, was, now]);
  if (!X.every(([o, was]) => hex(b, o, was.length / 2) === was)) return false; // a different build: leave it alone
  for (const [o, , now] of X) b.set(now.match(/../g).map((x) => parseInt(x, 16)), o);
  return true;
}
const vint = (b, o) => { let v = 0, c; do { c = b[o++]; v = v * 128 + (c & 127); } while (c & 128); return [v, o]; };

// a plain (uncompressed) cast: changed chunks go to the end, the file's own index points there
function plainFile(u, pics) {
  const le = u[0] === 0x58, dv = new DataView(u.buffer, u.byteOffset, u.length), r32 = (o) => dv.getUint32(o, le), mm = r32(24);
  const hs = dv.getUint16(mm + 8, le), es = dv.getUint16(mm + 10, le), at = (i) => mm + 8 + hs + i * es, get = (i) => u.slice(r32(at(i) + 8) + 8, r32(at(i) + 8) + 8 + r32(at(i) + 4));
  const out = u.slice(), add = []; let end = u.length;
  for (const [c, d] of pics) {
    const r = repair(get(c), get(d)); if (!r) continue;
    out.set(r[0], r32(at(c) + 8) + 8);
    const n = r[1].length, chunk = new Uint8Array(8 + n + (n & 1)); chunk.set(u.subarray(r32(at(d) + 8), r32(at(d) + 8) + 4)); chunk.set(r[1], 8);
    if (end & 1) { add.push(new Uint8Array(1)); end++; }
    new DataView(chunk.buffer).setUint32(4, n, le);
    const o = new DataView(out.buffer); o.setUint32(at(d) + 4, n, le); o.setUint32(at(d) + 8, end, le); add.push(chunk); end += chunk.length;
  }
  const all = new Uint8Array(end); all.set(out); let p = u.length; for (const a of add) { all.set(a, p); p += a.length; }
  new DataView(all.buffer).setUint32(4, end - 8, le); return all.buffer;
}

export { parse };
export async function convert(buf, name) {
  const u = new Uint8Array(buf), pics = PICTURES[name] || [], f = parse(u); if (!f) return pics.length ? plainFile(u, pics) : buf;
  const snd = f.list.filter((r) => f.types[r.type] === SWA && r.size && r.off < 2 ** 31);
  const plan = new Map(), body = u.subarray(f.body); // changed chunk -> its new bytes; sounds are filled in afterwards
  let ils = null; const first = f.list.find((r) => String.fromCharCode(...r.tag) === (f.le ? " SLI" : "ILS "));
  if (pics.length || SCRIPTS[name]) {
    // the first block holds the small chunks (scripts, picture records) one after another
    const b = unzlibSync(body.subarray(first.off, first.off + first.size)), where = new Map(), byId = new Map(f.list.map((r) => [r.id, r]));
    for (let p = 0; p < b.length;) { let id; [id, p] = vint(b, p); where.set(id, p); p += byId.get(id).size; }
    let ch = SCRIPTS[name] ? applyEdits(b, SCRIPTS[name]) : false;
    for (const [c, d] of pics) {
      const e = byId.get(d), p = where.get(c); if (!e || p == null) continue;
      const n = byId.get(c).size, z = body.subarray(e.off, e.off + e.size);
      const r = repair(b.slice(p, p + n), e.size === e.raw ? z.slice() : unzlibSync(z)); if (!r) continue;
      b.set(r[0], p); plan.set(e, { bytes: Uint8Array.from(stored(r[1])), raw: r[1].length }); ch = true;
    }
    if (ch) ils = Uint8Array.from(stored(b)); // has to stay first in the file
  }
  if (!snd.length && !plan.size && !ils) return buf;
  for (const r of snd) plan.set(r, { bytes: null, raw: r.raw });
  const shift = ils ? ils.length - first.size : 0; if (ils && first.off !== 0) return buf;
  let at = body.length + shift; for (const [, c] of plan) { c.at = at; at += c.bytes ? c.bytes.length : c.raw; }
  const m = [...varint(f.unk[0]), ...varint(f.unk[1]), ...varint(f.list.length)];
  for (const r of f.list) {
    const c = plan.get(r), size = c ? (c.bytes ? c.bytes.length : c.raw) : r === first && ils ? ils.length : r.size;
    m.push(...varint(r.id), ...varint(c ? c.at : r === first || r.off >= 2 ** 31 ? r.off : r.off + shift), ...varint(size), ...varint(c ? c.raw : r.raw), ...varint(r.type), ...r.tag);
  }
  const mz = [...varint(f.ctype), ...varint(m.length), ...stored(m)], abmp = [...u.subarray(f.abmpAt, f.abmpAt + 4), ...varint(mz.length), ...mz];
  const ilsAt = f.abmpAt + abmp.length, base = ilsAt + (f.body - f.ilsAt), out = new Uint8Array(base + at);
  out.set(u.subarray(0, f.abmpAt)); out.set(abmp, f.abmpAt); out.set(u.subarray(f.ilsAt, f.body), ilsAt);
  if (ils) { out.set(ils, base); out.set(body.subarray(first.size), base + ils.length); } else out.set(body, base);
  for (const [, c] of plan) if (c.bytes) out.set(c.bytes, base + c.at);
  new DataView(out.buffer).setUint32(4, out.length - 8, f.le);
  if (!snd.length) return out.buffer;
  const dec = new MPEGDecoder(); let ok = true; try { await dec.ready; } catch (e) { ok = false; }
  let bad = 0;
  for (const r of snd) {
    const s = u.subarray(f.body + r.off, f.body + r.off + r.size), h = header(s), d = base + plan.get(r).at;
    if (!h) { bad++; continue; } // left as zeros: the engine rejects it and stays silent
    out.set(s.subarray(0, h.end), d);
    if (h.bits === 8) out.fill(128, d + h.end, d + r.raw);
    if (!ok) { bad++; continue; }
    try {
      const skip = be32(s, h.end), a = dec.decode(s.subarray(h.end + 4)), n = Math.min(a.samplesDecoded - skip, Math.floor((r.raw - h.end) / (h.ch * h.bits / 8)));
      let o = d + h.end;
      for (let i = 0; i < n; i++) for (let c = 0; c < h.ch; c++) {
        const v = a.channelData[Math.min(c, a.channelData.length - 1)][i + skip];
        if (h.bits === 8) out[o++] = Math.max(0, Math.min(255, Math.round(v * 128) + 128));
        else { const w = Math.max(-32768, Math.min(32767, Math.round(v * 32768))); out[o++] = w >> 8; out[o++] = w; }
      }
      await dec.reset();
    } catch (e) { bad++; }
  }
  try { dec.free(); } catch (e) {}
  convert.last = { sounds: snd.length, bad };
  return out.buffer;
}
