// I Spy Mystery keeps its sound effects as Shockwave Audio: a Mac 'snd ' header, four bytes of "samples to skip", then MP3 data.
// The engine reads the MP3 bytes as if they were plain 16-bit samples, which sounds like static. convert() takes a whole
// compressed cast/movie (.cct/.dcr), decodes every such sound and returns the same file with plain samples in it.
import { unzlibSync } from "fflate";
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

export { parse };
export async function convert(buf) {
  const u = new Uint8Array(buf), f = parse(u); if (!f) return buf;
  const snd = f.list.filter((r) => f.types[r.type] === SWA && r.size && r.off < 2 ** 31);
  if (!snd.length) return buf;
  const add = snd.reduce((t, r) => t + r.raw, 0), bodyLen = u.length - f.body, plan = new Map();
  let at = bodyLen; for (const r of snd) { plan.set(r, at); at += r.raw; }
  const m = [...varint(f.unk[0]), ...varint(f.unk[1]), ...varint(f.list.length)];
  for (const r of f.list) m.push(...varint(r.id), ...varint(plan.has(r) ? plan.get(r) : r.off), ...varint(plan.has(r) ? r.raw : r.size), ...varint(r.raw), ...varint(r.type), ...r.tag);
  const mz = [...varint(f.ctype), ...varint(m.length), ...stored(m)], abmp = [...u.subarray(f.abmpAt, f.abmpAt + 4), ...varint(mz.length), ...mz];
  const out = new Uint8Array(f.abmpAt + abmp.length + (u.length - f.ilsAt) + add);
  out.set(u.subarray(0, f.abmpAt)); out.set(abmp, f.abmpAt);
  const ils = f.abmpAt + abmp.length, base = ils + (f.body - f.ilsAt); out.set(u.subarray(f.ilsAt), ils);
  new DataView(out.buffer).setUint32(4, out.length - 8, f.le);
  const dec = new MPEGDecoder(); let ok = true; try { await dec.ready; } catch (e) { ok = false; }
  let bad = 0;
  for (const r of snd) {
    const s = u.subarray(f.body + r.off, f.body + r.off + r.size), h = header(s), d = base + plan.get(r);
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
