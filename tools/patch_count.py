"""The site's engine returns VOID for `propertyList.count` (dot syntax; Lingo::getObjectProp has no "count" for PARRAY).
Same-size edits of the scripts that depend on it. usage: python3 -I patch_count.py in out
  SCREEN_MM.mFillBin        repeat with i = 1 to pGameList.count   -> repeat while daTempButtonList.count > 0 (2 buttons are taken out per pair)
  SCREEN_CC.mReset          pGameList.count (twice)                -> 15 (number of categories, same in versions A, B, C)
  THB_MASTERMIND (Treasure) pTHBHotspots.count (new, mUnLoad)      -> 6  (number of clue places)"""
import sys,struct,re
d=bytearray(open(sys.argv[1],'rb').read()); n0=len(d); little=d[:4]==b'XFIR'
def chunks(tag):
    t=tag[::-1] if little else tag
    for m in re.finditer(re.escape(t),bytes(d)):
        L=struct.unpack('<I' if little else '>I',d[m.start()+4:m.start()+8])[0]
        if 0<L<len(d)-m.start(): yield m.start()+8,L
U=lambda f,o:struct.unpack('>'+f,d[o:o+struct.calcsize('>'+f)])[0]
name=None
for o,L in chunks(b'Lnam'):
    no,nc=U('H',o+16),U('H',o+18); p=o+no; N=[]
    try:
        for _ in range(nc): N.append(bytes(d[p+1:p+1+d[p]]).decode('latin1')); p+=1+d[p]
    except IndexError: continue
    if 'count' not in N: continue
    if name is None or len(N)>len(name): name=N
edits=[]
def fill(n):   # harmless filler: push zeros, drop them
    assert n==0 or n>=3; return b'' if n==0 else b'\x03'*(n-2)+bytes([0x65,n-2])
def const(k,n): return b'\x41'+bytes([k])+fill(n-2) if n!=4 else None
def patch(o,L):
    if L<92 or U('I',o+8)>L+8: return
    hc,ho=U('H',o+72),U('I',o+74)
    if ho>=L: return
    rec=next((sz for sz in (46,42) if all(o+ho+i*sz+12<len(d) and U('I',o+ho+i*sz+8)+U('I',o+ho+i*sz+4)<=L and U('H',o+ho+i*sz)<len(name) for i in range(hc))),None)
    if not rec: return
    H=[(name[U('H',o+ho+h*rec)],U('I',o+ho+h*rec+4),U('I',o+ho+h*rec+8)) for h in range(hc)]; hs={h[0] for h in H}
    for hn,ln,of in H:
        s=o+of; e=s+ln; p=s; B=[]
        while p<e:
            op=d[p]; k=0x40+op%0x40 if op>=0x40 else op; w=0 if op<0x40 else 1 if op<0x80 else 2 if op<0xc0 else 4
            B.append((p,k,w,int.from_bytes(d[p+1:p+1+w],'big'))); p+=1+w
        for i in range(1,len(B)):
            (p0,k0,w0,v0),(p1,k1,w1,v1)=B[i-1],B[i]
            if k1!=0x61 or k0!=0x4a or name[v1]!='count' : continue
            pr=name[v0]; end=p1+1+w1
            if pr=='pGameList' and hn=='mReset': new=const(15,end-p0); a=p0
            elif pr=='pTHBHotspots': new=const(6,end-p0); a=p0
            elif pr=='pGameList' and hn=='mFillBin':
                a=B[i-2][0]; assert B[i-2][1]==0x4c and B[i-2][3]==B[i-3][3] and B[i+1][1]==0x0d,[(hex(x[1]),x[3]) for x in B[i-4:i+3]]; end=B[i+1][0]+1
                g=bytes([d[B[i-2][0]]])+b'\0'*B[i-2][2]+bytes(d[p1:p1+1+w1]); new=g+fill(end-a-len(g))
            else: continue
            assert len(new)==end-a; print('  ',hn,pr,'@',a-s,bytes(d[a:end]).hex(),'->',new.hex()); d[a:end]=new; edits.append(hn)
for o,L in chunks(b'Lscr'): patch(o,L)
assert len(d)==n0 and edits; open(sys.argv[2],'wb').write(d); print(len(edits),'edits')
