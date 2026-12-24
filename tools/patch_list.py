"""ScummVM's Director engine has no sprite.pointToLine() (and `the mouseLine` answers -1 for these text members), so clicking a
name in the player list selects nothing in Fantasy, Spooky and Mystery. Same-size edit of LISTFIELD_ARROWS.mouseDown:
  daNewLine = sprite(pSprite).pointToLine(the mouseLoc); if rollover(pSprite) and text<>"" and text<>" " then
->daNewLine = (the mouseV - sprite(pSprite).top) / line height + 1; if mGetLineText(me, daNewLine) > " " then
usage: python3 patch_list.py in out [line height as the engine draws it]"""
import sys,struct,re
import dirio
raw=open(sys.argv[1],'rb').read(); F=dirio.load(sys.argv[1]); u=lambda b,o:int.from_bytes(b[o:o+2],'big'); k=0
def names(L):
    N=[]; p=u(L,16)
    for _ in range(u(L,18)): N.append(L[p+1:p+1+L[p]].decode('latin1')); p+=1+L[p]
    return N
Ns=[]
for i,e in F.e.items():
    if e[0]==b'Lnam':
        try: N=names(F.get(i))
        except Exception: continue
        if 'pointToLine' in N: Ns.append(N)
for N in Ns:
    low=[n.lower() for n in N]
    op=lambda b,n:(lambda v:bytes([b,v]) if v<256 else bytes([b+0x40])+v.to_bytes(2,'big'))(low.index(n.lower()))
    old=op(0x4a,'pSprite')+b'\x43\x01'+op(0x57,'sprite')+op(0x5f,'mouseLoc')+b'\x43\x02'+op(0x67,'pointToLine')+b'\x52\x00'
    for i,e in list(F.e.items()):
        if e[0]!=b'Lscr': continue
        b=bytearray(F.get(i)); a=b.find(old)
        if a<0: continue
        s=a-6; code=bytes(b[s:s+67]); test=code[44:54]; assert test[:6]==b'\x4b\x00\x4c\x00\x43\x02' and code[54:56]==b'\x0e\x12' and code[56]==0x95,code.hex()
        new=op(0x5f,'mouseV')+op(0x4a,'pSprite')+b'\x43\x01'+op(0x57,'sprite')+op(0x61,'top')+b'\x06'+(bytes([0x41,int(sys.argv[3])]) if len(sys.argv)>3 else op(0x4a,'pLineH'))+b'\x07\x41\x01\x05\x52\x00'+test+b'\x10'
        f=50-len(new); new+=b'\x03'*(f-2)+bytes([0x65,f-2]); assert len(new)==50 and f>2
        b[a:a+50]=new
        # mHiliteLine / mUnHiliteLine: colouring one line is an error (text member) or a crash (field member) -> jump over it
        q=op(0x4a,'pMember')+b'\x43\x01'+op(0x57,'member')+op(0x61,'type')+op(0x45,'field')+b'\x0f\x95'; n=0
        for m in re.finditer(re.escape(q),bytes(b)):
            j=m.end()-1+u(b,m.end())-3   # the jmp that ends the then-branch; go where it goes
            if u(b,m.end()) not in (65,34): continue
            if j+3>len(b) or b[j]!=0x93 and b[j]!=0x53: continue
            t=j+(u(b,j+1) if b[j]==0x93 else b[j+1])-m.start()
            b[m.start():m.start()+3]=b'\x93'+t.to_bytes(2,'big'); n+=1; print('  jump',t)
        assert n==2; F.put(i,bytes(b)); k+=1; print('  script chunk',i,code[6:56].hex(),'->',new.hex())
o=F.save(); assert k==1 and len(o)==len(raw),(k,len(o),len(raw)); open(sys.argv[2],'wb').write(o); print(k,'edit')
