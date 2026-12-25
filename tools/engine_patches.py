"""Teach the engine about the three games it doesn't know (School Days, Junior, Puppet Playhouse), without changing it for the others.
The engine has a table of replacement scripts for games with problems (ScummVM's lingo-patcher.cpp): game, movie, script -> new source
text, compiled when the movie loads. This writes the scripts in tools/lingo/<game>.lingo over the entries of games we don't have, keeping
their text where the engine's --help text was. site/scummvm.html applies the edits only when that game is opened.
usage: python3 tools/engine_patches.py <original scummvm.wasm> <folder with data/games>    (rewrites KNOW in site/scummvm.html)
.lingo format:  === <movie path as the engine names it> | movie/parent/score/cast | <member number> | <cast library number>  then the source"""
import struct, sys, re, json, os, hashlib
W = open(sys.argv[1], 'rb').read(); G = sys.argv[2]
def leb(p, sg=False):
    r = n = 0
    while 1:
        c = W[p]; p += 1; r |= (c & 127) << n; n += 7
        if not c & 128: break
    return (r - (1 << n) if sg and c & 64 else r), p
segs, SECS, p = [], [], 8
while p < len(W):
    i = W[p]; l, q = leb(p + 1); SECS.append((p, q, l))
    if i == 11:
        n, r = leb(q)
        for _ in range(n):
            f, r = leb(r); a = None
            if f == 0: a, r = leb(r + 1, True); r += 1
            z, r = leb(r)
            if a is not None: segs.append((a, r, z))
            r += z
    p = q + l
def off(m, n):
    for a, r, z in segs:
        if a <= m and m + n <= a + z: return r + m - a
    raise SystemExit(f'memory {m} is not in the file')
mem = lambda o: next(a + o - r for a, r, z in segs if r <= o < r + z)
def cstr(m): o = off(m, 1); return W[o:W.index(b'\0', o)]
ROOM = [(744828, 4875), (1959920, 4291)]                       # the two --help texts
TABLE, ROWS = 2052092, 36                                       # entries for kyoto ... noir (not the first: its game name is built into the code)
FANTASY = mem(W.index(b'ispyfantasy\0'))
assert cstr(struct.unpack('<I', W[off(TABLE, 4):][:4])[0]) == b'kyoto' and all(len(cstr(a)) == n for a, n in ROOM)
# --- changes to the engine's own code: [offset, bytes there now, new bytes]; the lengths may differ
CODE = next((p, q, q + l) for p, q, l in SECS if W[p] == 10)
def uleb(n, pad=0):
    o = b''
    while 1:
        b = n & 127; n >>= 7; pad -= 1
        o += bytes([b | (128 if n or pad > 0 else 0)])
        if not n and pad <= 0: return o
def code(changes):
    grow, (n, r) = {}, leb(CODE[1]); out = [[o, a.hex(), b.hex()] for o, a, b in changes]
    for o, a, b in changes: assert W[o:o + len(a)] == a, hex(o)
    for _ in range(n):
        z, q = leb(r); d = sum(len(b) - len(a) for o, a, b in changes if q <= o < q + z)
        if d: out.append([r, W[r:q].hex(), uleb(z + d, q - r).hex()]); grow[r] = d + len(uleb(z + d, q - r)) - (q - r)
        r = q + z
    d = sum(grow.values()); o = CODE[0] + 1; q = CODE[1]
    if d: out.append([o, W[o:q].hex(), uleb(q and leb(o)[0] + d, q - o).hex()])
    return sorted(out)
B = bytes.fromhex
COUNT = [(0x257cec, b'', B('2001280200410e46' '2002280200410546' '71' '0440' '2002280204280000' '41' 'e3ded5f306' '46' '0440'
    '20094109360200' '2009' '2001280208280208' '360208' '0b' '0b'))]  # "the count of <property list>" is its length, unless it holds a #count
PUPPET = [(0x1c94b3, b'', B('200245' '0440' '2000' '4100' '360258' '0b')),  # puppetSprite n, FALSE also ends the automatic puppeting, so the score has the sprite again
    # a puppeted sprite still gets the behaviors of the score's sprite when that one changes (Channel::setClean)
    (0xcd940, b'', B('200028' '02fc06' '200128' '0270' '47' '200028' '028007' '200128' '0274' '47' '72' '0440' '200641d4016a' '200141d4016a' '10ad06'
        '2006' '20012902' '70' '3702' '70' '2000' '20012802' '70' '3602' 'fc06' '2000' '20012802' '74' '3602' '8007' '0b')),
    # "the number of member 28 of castLib 1" is 28 also when that member is empty (the buttons of the other movies are looked up from the first one), and that of member 0 is 0 (Hoops counts from it)
    # ... or filled only in the shared cast, which is looked at next
    (0x2441f3, B('20052102'), B('2005' '4100' '200441c50047' '1b' '2102')),
    (0x2442c6, B('417f'), B('2000280258' '20002f015c' '411074' '4100' '20002f015c' '4101' '4a' '1b' '6a' '417f' '2000280258' '20002f015c' '6a' '4100' '4a' '1b')),
    # pictures in a film loop with cast library -1 are from the loop's own cast (the letters of the Code Breaker)
    (0x17592a, b'', B('20032802e008' '417f' '46' '0440' '2003' '2000' '28026c' '2f010a' '3602e008' '0b')),
    # a film loop of one picture is asked for its second one: start again from the first (the pieces of My I Spy)
    (0x1755fd, b'', B('2002' '2006' '2802bc04' '4f' '0440' '4100' '2102' '0b'))]
GAMES = {'ispyschool': ('DATA/ISPYMAIN4.dxr', 650), 'ispyjunior': ('DATA/ISPYMAIN3.DXR', 650), 'ispypuppet': ('DATA/ISPYMAIN5.DIR', 700)}
TYPE = {'score': 0, 'cast': 1, 'movie': 2, 'parent': 7}
def build(g):
    main, ver = GAMES[g]; b = open(f'{G}/{g}/{main}', 'rb').read(); ed = []
    def put(o, new): ed.append([o, W[o:o + len(new)].hex(), new.hex()])
    # the entry for Fantasy: main file, fingerprint, size, Director version
    put(13532650, main.encode()); put(W.index(b'd:b785ded187db9aa4f5f837e3a006de23') + 2, hashlib.md5(b[:5000]).hexdigest().encode())
    ed += code(COUNT + (PUPPET if g == 'ispyschool' else PUPPET[:1] if g == 'ispyjunior' else []))
    # sounds kept as whole AIFF files: the first letter of their format's name is lost in reading (no length byte), so look for it without
    if g == 'ispypuppet': put(W.index(b'kMoaCfFormat_AIFF\0'), b'MoaCfFormat_AIFF\0\0')
    put(14446721, struct.pack('<I', len(b))); put(14446748, struct.pack('<I', ver))
    f = f'tools/lingo/{g}.lingo'
    if os.path.exists(f):
        room = [[a, n + 1] for a, n in ROOM]; blobs = {a: bytearray(n) for a, n in ROOM}; used = {}
        def text(s):
            s = s.encode('latin1') + b'\0'
            if s in used: return used[s]
            for r in room:
                if r[1] >= len(s): break
            else: raise SystemExit(g + ': no room for more script text')
            base = next(a for a, n in ROOM if a <= r[0] <= a + n); blobs[base][r[0] - base:r[0] - base + len(s)] = s
            used[s] = r[0]; r[0] += len(s); r[1] -= len(s); return used[s]
        parts = re.split(r'^=== (.*)\n', open(f, encoding='latin1').read(), flags=re.M)[1:]; rows = b''
        for h, src in zip(parts[::2], parts[1::2]):
            movie, t, i, lib = [x.strip() for x in h.split('|')]
            src = '\r'.join(l.strip() for l in src.split('\n') if l.strip() and not l.strip().startswith('--')) + '\r'
            at = text(src)
            for r in room: # the table wants the address of a cell holding the text's address
                pad = -r[0] % 4
                if r[1] >= pad + 4: break
            c = r[0] + pad; base = next(a for a, n in ROOM if a <= c <= a + n); blobs[base][c - base:c - base + 4] = struct.pack('<I', at); r[0] = c + 4; r[1] -= pad + 4
            rows += struct.pack('<IIIIIHHI', FANTASY, 0, 20, text(movie), TYPE[t], int(i), int(lib), c)
        k = len(rows) // 28; assert k <= ROWS, 'too many scripts'
        # unused entries keep their own games' names, which never match
        put(off(TABLE, len(rows)), rows)
        for a, b2 in blobs.items():
            e = len(bytes(b2).rstrip(b'\0')) + 1
            if e > 1: put(off(a, e), bytes(b2[:e]))
        print(g, k, 'scripts,', sum(r[1] for r in room), 'characters free')
    return ed
p = 'site/scummvm.html'; s = open(p, encoding='utf8').read()
m = re.search(r'  var KNOW = \{\n.*?\n  \};\n', s, re.S)
s = s[:m.start()] + '  var KNOW = {\n' + ',\n'.join(f'    {g}: {json.dumps(build(g), separators=(",", ":"))}' for g in GAMES) + '\n  };\n' + s[m.end():]
open(p + '.tmp', 'w', encoding='utf8').write(s); os.replace(p + '.tmp', p)
