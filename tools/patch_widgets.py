"""Mystery DATA/CASTS/CODE.cct: SCREENDADDY.mEnable/mDisable do call(#mEnable, pWidgetList) with a PROPERTY list ([#back:..,#HELP:..]).
Lingo sends the message to every value; ScummVM's b_call() only takes linear lists, so back/help/hunt never react on any riddle screen.
Uses the never-called handler mGetScreenType as a loop: on x me, msg / repeat with i=1 to count(pWidgetList) / call(msg, getAt(pWidgetList,i)).
usage: python3 -I patch_widgets.py in out"""
import sys, dirio,struct
F=dirio.load(sys.argv[1]); U=lambda b,f,o:struct.unpack('>'+f,b[o:o+struct.calcsize(f)])[0]
L=max((F.get(i) for i,e in F.e.items() if e[0]==b'Lnam'),key=len); N=[]; p=U(L,'H',16)
for _ in range(U(L,'H',18)): N.append(L[p+1:p+1+L[p]].decode('latin1')); p+=1+L[p]
I=N.index
def op(b,v): return bytes([b,v]) if v<256 else bytes([b+0x40])+v.to_bytes(2,'big')
W=op(0x4a,I('pWidgetList')); SYM=lambda n:op(0x45,I(n)); done=0
for i,e in F.e.items():
    if e[0]!=b'Lscr': continue
    b=bytearray(F.get(i)); hc,ho=U(b,'H',72),U(b,'I',74); sz=46
    if ho+hc*sz>len(b) or any(U(b,'H',ho+k*sz)>=len(N) for k in range(hc)): continue
    H={N[U(b,'H',ho+k*sz)]:(k,ho+k*sz) for k in range(hc)}
    if 'mSetWidgetList' not in H or 'mGetScreenType' not in H: continue
    k,r=H['mGetScreenType']; ln,of=U(b,'I',r+4),U(b,'I',r+8)
    head=bytes([0x41,1,0x52,0]); cond=b'\x4c\0'+W+b'\x43\1'+op(0x57,I('count'))+b'\x0d'
    body=b'\x4b\1'+W+b'\x4c\0\x43\2'+op(0x57,I('getAt'))+b'\x42\2'+op(0x57,I('call'))+b'\x4c\0\x41\1\x05\x52\0'
    new=head+cond+b'\x95'+struct.pack('>H',3+len(body)+2)+body+b'\x54'+bytes([len(cond)+3+len(body)])+b'\1'
    assert len(new)<=ln,(len(new),ln); b[of:of+ln]=new+b'\1'*(ln-len(new))
    for h in('mEnable','mDisable'):
        hk,r=H[h]; ln,of=U(b,'I',r+4),U(b,'I',r+8); old=SYM(h)+W+b'\x42\2'+op(0x57,I('call'))+b'\1'
        assert b[of:of+ln].endswith(old); nw=b'\x4b\0'+SYM(h)+b'\x42\2'+bytes([0x56,k])+b'\1'; q=of+ln-len(old); b[q:of+ln]=nw+b'\1'*(len(old)-len(nw)); print(h,b[of:of+ln].hex())
    print('loop',new.hex()); F.put(i,bytes(b)); done+=1
assert done==1; o=F.save(); open(sys.argv[2],'wb').write(o); print('size',len(open(sys.argv[1],'rb').read()),'->',len(o))
