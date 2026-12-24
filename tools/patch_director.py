"""Rewrite calls ScummVM's Director engine gets wrong, keeping the file size and meaning:
  count(x,#p) -> count(x.p)      getPropRef(x,#p,i) -> getAt(x.p,i)      getProp(x,#p,i) -> getAt(x.p,i) [only in scripts named in GP]
Works on uncompressed Director files (Lscr/Lnam chunks). usage: patch_director.py in out"""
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
    for _ in range(nc): N.append(bytes(d[p+1:p+1+d[p]]).decode('latin1')); p+=1+d[p]
    if name is None or len(N)>len(name): name=N
ID={n:i for i,n in enumerate(name)}; print(len(name),'names',{k:ID.get(k) for k in('count','getProp','getPropRef','getAt')})
CHUNK={'line','word','char','item','ref'}; edits=0; PUT=0x50
NEW={}
def saveload(hn,s,e,B,num):
    # the engine can't delete a finished round's save (it looks for the wrong file name), so it was then loaded into the
    # next round's different puzzles and crashed. mDeleteFile() with no name now just raises a flag (pFileObj), and the
    # mRestore that follows starts fresh; the next autosave overwrites the old file.
    global edits
    code=bytes(d[s:e]); off=lambda i:B[i][0]-s; K=[x[1] for x in B]; nm=lambda i:name[B[i][3]]
    pid=ID['pFileObj']; op=lambda base,v: bytes([base,v]) if v<256 else bytes([base+0x40])+v.to_bytes(2,'big')
    get,put,JZ,ret=op(0x4a,pid),op(PUT,pid),lambda n:bytes([0x95])+n.to_bytes(2,'big'),b'\x01'
    if hn=='mDeleteFile':
        if len([1 for x in B if x[1]==0x57])<6: return   # FILE_DIALOGUE's own version
        assert K[:3]==[0x4b,0x43,0x57] and nm(2)=='voidp' and K[4]==0x55, [hex(x) for x in K[:6]]
        call=code[off(5):off(9)]; body=b'\x41\x01'+put+ret
        new=code[:off(3)]+JZ(3+len(body))+body+call+b'\x03'+put+ret
    else:
        i=[j for j in range(len(B)) if K[j]==0x57 and nm(j)=='listp'][0]+1   # not
        assert K[i+1]==0x55 and nm(i+3)=='vList_error', nm(i+3)
        r=[j for j in range(i,len(B)) if K[j]==0x01][0]; pre=get+JZ(3+1+len(put)+1)+b'\x03'+put+ret
        new=pre+code[:off(i+1)]+JZ(4)+code[off(r):]
    pad=len(code)-len(new); assert pad==0 or pad>=2,pad; new+=b'\x03'*(pad-1)+(ret if pad else b'')
    assert len(new)==len(code); d[s:e]=new; edits+=1; print('  rewrote',hn,'script',num,len(code),'pad',pad)
def patch(o,L):
    global edits
    if L<92 or U('I',o+8)>L+8: return
    hc,ho=U('H',o+72),U('I',o+74); 
    if ho>=L: return
    rec=None
    for sz in (46,42):
        ok=all(U('I',o+ho+i*sz+8)+U('I',o+ho+i*sz+4)<=L and U('H',o+ho+i*sz)<len(name) for i in range(hc) if o+ho+i*sz+12<len(d))
        if ok: rec=sz; break
    if not rec: return
    for h in range(hc):
        r=o+ho+h*rec; hn=name[U('H',r)]; ln,of=U('I',r+4),U('I',r+8); s=o+of; e=s+ln; p=s; B=[]
        while p<e:
            op=d[p]; k=0x40+op%0x40 if op>=0x40 else op; w=0 if op<0x40 else 1 if op<0x80 else 2 if op<0xc0 else 4
            v=int.from_bytes(d[p+1:p+1+w],'big'); B.append((p,k,w,v)); p+=1+w
        ops=[(k,v) for _,k,_,v in B]; at=lambda i:B[i][0]-s
        if hn in('mRestore','mDeleteFile') and any(x[1]==0x57 and name[x[3]].lower()=='fileexists' for x in B) and 'pFileDir' in [name[x[3]] for x in B if x[1]==0x4a]: saveload(hn,s,e,B,U('H',o+18))
        for i,(p,k,w,v) in enumerate(B):
            if k!=0x67: continue
            m=name[v] if v<len(name) else ''; a=B[i-1]
            if a[1] not in (0x43,): continue
            n=a[3]
            if not((m=='count' and n==2) or (m in('getProp','getPropRef') and n==3)): continue
            # walk back over the later args to reach arg 2
            j=i-2
            for _ in range(n-2):
                need=1
                while need>0:
                    q=B[j]; kk=q[1]
                    if kk==0x43: need+=q[3]-1
                    elif kk in(0x67,0x57,0x56,0x61,0x1e,0x1f,0x09,0x14): pass   # 1 in, 1 out
                    elif 0x04<=kk<=0x13 and kk!=0x09: need+=1
                    else: need-=1
                    j-=1
            q=B[j]
            if q[1]!=0x45: print('  skip (not a plain property)',hn,m); continue
            prop=name[q[3]]
            if prop in CHUNK: print('  left alone: text',hn,m,prop); continue
            if q[2]!=2 and q[2]!=1: raise SystemExit('width')
            d[q[0]]={1:0x61,2:0xa1}[q[2]]
            d[a[0]+1]=n-1
            if m!='count':
                g=ID['getAt']; assert g<256**w; d[p+1:p+1+w]=g.to_bytes(w,'big')
            edits+=1; print('  fixed',hn,m,'.'+prop,'@',p-s)
for o,L in chunks(b'Lscr'): patch(o,L)
assert len(d)==n0; open(sys.argv[2],'wb').write(d); print(edits,'edits')
