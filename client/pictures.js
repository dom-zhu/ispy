// A few pictures the engine can't draw properly, repaired as the file arrives (nothing from the game is stored here, only which ones):
//  - magnifying glasses: the round mask is an 8-bit picture, but the engine only accepts 1-bit masks, so the enlarged picture
//    covered the whole screen. It is turned into a 1-bit one.
//  - 32-bit pictures with transparency: the engine ignores it and only leaves out white, which showed boxes round buttons and made the
//    glass solid. Fully transparent points become white, and the glass gets a hairline opening so it counts as outside.
// file -> [cast chunk, picture data chunk]
export const PICTURES = {
  "DC.cct": [[6, 287], [13, 291]], "MG.cct": [[6, 157], [12, 159]], "FB.cct": [[6, 207]], "MG.cxt": [[67, 2233], [841, 2234]],
  // Spooky's torn message and Treasure's picture message: grey boxes round the pieces hid the ones next to them
  "SE.cxt": [[10, 504], [14, 503], [28, 505], [29, 506], [30, 507], [31, 508], [32, 509], [33, 510], [34, 511], [35, 512], [36, 513], [37, 514],
    [38, 515], [39, 516], [40, 517]], "THB.cxt": [[266, 960], [312, 961], [474, 958], [475, 959], [476, 962]],
  "ISPYMAIN9.dcr": [[1459, 5258], [2265, 5482], [2602, 5628], [2205, 5630], [1176, 5632], [2631, 5634], [2779, 5870], [98, 5972], [1104, 5974],
    [1098, 5998], [2886, 6000], [109, 6016], [1092, 6018], [2899, 6020], [2893, 6034], [111, 6036], [1090, 6038]]
};

const i16 = (u, o) => ((u[o] << 24) | (u[o + 1] << 16)) >> 16, be32 = (u, o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
export function unpack(b, need) {
  if (b.length >= need) return [b.slice(0, need), true];
  const o = new Uint8Array(need); let i = 0, n = 0;
  while (i < b.length && n < need) {
    const c = b[i++];
    if (c < 128) { o.set(b.subarray(i, Math.min(i + c + 1, i + need - n)), n); i += c + 1; n += c + 1; }
    else if (i < b.length) { o.fill(b[i++], n, n + 257 - c); n += 257 - c; }
  }
  return [n < need ? null : o, false];
}
export function pack(b) {
  const o = [], n = b.length; let i = 0;
  while (i < n) {
    let j = i; while (j + 1 < n && b[j + 1] === b[i] && j - i < 127) j++;
    if (j - i >= 2) { o.push(257 - (j - i + 1), b[i]); i = j + 1; continue; }
    let k = i; while (k < n && k - i < 128 && !(k + 2 < n && b[k] === b[k + 1] && b[k + 1] === b[k + 2])) k++;
    o.push(k - i - 1); for (; i < k; i++) o.push(b[i]);
  }
  return Uint8Array.from(o);
}
// make see-through areas closed in by a rim white, and cut a one point wide way out through the rim at its thinnest place
function openGlass(raw, w, h) {
  const see = (p) => raw[(p / w | 0) * w * 4 + p % w] < 128, N = w * h, lab = new Uint8Array(N), out = new Uint8Array(N), glass = [];
  const edge = (p) => p % w === 0 || p % w === w - 1 || p < w || p >= N - w;
  const near = (p, order) => { const x = p % w, a = []; for (const d of order) if (d === 1 ? x < w - 1 : d === -1 ? x > 0 : p + d >= 0 && p + d < N) a.push(p + d); return a; };
  for (let s = 0; s < N; s++) {
    if (lab[s] || !see(s)) continue;
    const q = [s]; lab[s] = 1; let e = false;
    for (let i = 0; i < q.length; i++) { e = e || edge(q[i]); for (const m of near(q[i], [1, -1, w, -w])) if (!lab[m] && see(m)) { lab[m] = 1; q.push(m); } }
    if (e) for (const p of q) out[p] = 1; else if (q.length > 2000) glass.push(q);
  }
  const was = Uint8Array.from({ length: N }, (_, p) => see(p));
  const white = (p) => { const q = (p / w | 0) * w * 4 + p % w; raw[q] = 0; raw[q + w] = raw[q + 2 * w] = raw[q + 3 * w] = 255; };
  for (const g of glass) {
    g.forEach(white);
    const prev = new Int32Array(N).fill(-2), q = g.slice(); for (const p of q) prev[p] = -1;
    let end = -1;
    for (let i = 0; i < q.length; i++) { const p = q[i]; if (out[p] || edge(p)) { end = p; break; } for (const m of near(p, [-1, 1, -w, w])) if (prev[m] === -2) { prev[m] = p; q.push(m); } }
    for (; end >= 0; end = prev[end]) white(end);
  }
  return was;
}
// cast record + picture data -> corrected [cast, data], or null when it is not what we expect
export function repair(cast, data) {
  if (be32(cast, 0) !== 1) return null;
  const s = 12 + be32(cast, 4), flags = (cast[s] << 8) | cast[s + 1], pitch = flags & 0x3fff, h = i16(cast, s + 6) - i16(cast, s + 2), w = i16(cast, s + 8) - i16(cast, s + 4), bpp = cast[s + 23];
  if (!(flags & 0x8000) || w < 1 || h < 1) return null;
  const [raw, plain] = unpack(data, pitch * h); if (!raw) return null;
  if (bpp === 8) {
    const np = ((w + 15) >> 4) * 2, o = new Uint8Array(np * h), c = cast.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (raw[y * pitch + x] > 127) o[y * np + (x >> 3)] |= 128 >> (x & 7);
    c[s] = np >> 8; c[s + 1] = np & 255;
    const z = pack(o); return [c, z.length >= o.length ? o : z];
  }
  if (bpp !== 32 || pitch !== w * 4 || plain) return null;
  openGlass(raw, w, h);
  for (let y = 0; y < h; y++) for (let q = y * pitch, e = q + w; q < e; q++) if (raw[q] === 0) raw[q + w] = raw[q + 2 * w] = raw[q + 3 * w] = 255;
  return [cast, pack(raw)];
}
