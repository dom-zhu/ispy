"""Director container access (plain RIFX/XFIR files and afterburner cct/dcr): F=load(path); F.e {id:[tag,..]}; F.get(id); F.put(id,bytes); F.save()"""
import struct,zlib
def zc(b,room=1<<40):
    best=None
    for lv,mem,st in ((9,8,0),(9,9,0),(8,9,0),(7,8,0),(6,8,0),(9,7,0),(9,9,1),(9,6,0),(6,9,0),(5,8,0)):
        c=zlib.compressobj(lv,8,15,mem,st); z=c.compress(b)+c.flush()
        if best is None or len(z)<len(best): best=z
        if len(best)<=room: break
    if len(best)>room:
        try:
            import zopfli.zlib as zz; z=zz.compress(b,numiterations=15); best=min(best,z,key=len)
        except ImportError: pass
    return best
def load(path):
    d=bytearray(open(path,'rb').read()); little=d[:4]==b'XFIR'; assert d[:4] in(b'XFIR',b'RIFX'); E_='<' if little else '>'
    Bi=lambda b,o:struct.unpack('>I',b[o:o+4])[0]; R=lambda b,o:struct.unpack(E_+'I',b[o:o+4])[0]
    tg=lambda b:bytes(b[::-1] if little else b)
    def vi(b,o):
        v=0
        while 1:
            c=b[o]; o+=1; v=v<<7|c&127
            if c<128: return v,o
    def ev(v):
        o=[v&127]; v>>=7
        while v: o.insert(0,v&127|128); v>>=7
        return bytes(o)
    class Flat:
        def __init__(s):
            mm=R(d,24); hs,es=struct.unpack(E_+'HH',d[mm+8:mm+12]); used=R(d,mm+16); s.e={}
            for i in range(used):
                p=mm+8+hs+i*es; s.e[i]=[tg(d[p:p+4]),R(d,p+4),R(d,p+8),p]
        def get(s,i): t,l,o,p=s.e[i]; return bytes(d[o+8:o+8+l])
        def put(s,i,b):
            t,l,o,p=s.e[i]; s.free=getattr(s,'free',[])
            if len(b)>l:    # move it into the room another picture gave up
                j=[k for k,(a,n) in enumerate(s.free) if n>=len(b)+8]; assert j,(i,len(b),l)
                a,n=s.free.pop(j[0]); d[a:a+4]=d[o:o+4]; o=a; l=n-8; d[p+8:p+12]=struct.pack(E_+'I',o)
            d[o+8:o+8+len(b)]=b; d[o+4:o+8]=struct.pack(E_+'I',len(b)); d[p+4:p+8]=struct.pack(E_+'I',len(b))
            if len(b)<l:   # keep the hole a legal chunk when there is room
                h=o+8+len(b)+(len(b)&1); room=o+8+l-h
                if room>=8: s.free.append((h,8+room-8)); d[h:h+8]=(b'JUNK' if not little else b'KNUJ')+struct.pack(E_+'I',room-8)
        def save(s): return bytes(d)
    class Burn:
        def __init__(s):
            o=12; assert tg(d[o:o+4])==b'Fver'; l,o=vi(d,o+4); o+=l; assert tg(d[o:o+4])==b'Fcdr'; l,o=vi(d,o+4); o+=l
            s.a0=o; assert tg(d[o:o+4])==b'ABMP'; l,o=vi(d,o+4); end=o+l; s.ct,o=vi(d,o); un,o=vi(d,o); m=zlib.decompress(bytes(d[o:end])); p=0
            s.u1,p=vi(m,p); s.u2,p=vi(m,p); n,p=vi(m,p); s.e={}; s.order=[]
            for _ in range(n):
                i,p=vi(m,p); of,p=vi(m,p); cs,p=vi(m,p); us,p=vi(m,p); cz,p=vi(m,p); t=tg(m[p:p+4]); p+=4; s.e[i]=[t,of,cs,us,cz]; s.order.append(i)
            o=end; assert tg(d[o:o+4])==b'FGEI'; s.f0=o; l,o=vi(d,o+4); s.body=o; s.data=bytearray(d[o:]); s.new={}
            t,of,cs,us,cz=s.e[2]; raw=zlib.decompress(bytes(s.data[of:of+cs])); s.ils={}; p=0; s.ilsraw=bytearray(raw); s.e0={k:list(v) for k,v in s.e.items()}
            while p<len(raw):
                i,p=vi(raw,p); L=s.e[i][2]; s.ils[i]=(p,L); p+=L
        def get(s,i):
            if i in s.ils: p,L=s.ils[i]; return bytes(s.ilsraw[p:p+L])
            t,of,cs,us,cz=s.e[i]; b=bytes(s.data[of:of+cs])
            if of==4294967295: return b''
            return zlib.decompress(b) if us!=cs or cz==0 else b
        def put(s,i,b):
            if i in s.ils: p,L=s.ils[i]; assert len(b)==L; s.ilsraw[p:p+L]=b; s.ilsd=1; return
            e=s.e[i]; z=zc(b,e[2])
            if len(z)<=e[2]: s.data[e[1]:e[1]+len(z)]=z
            else: e[1]=len(s.data); s.data+=z
            e[2],e[3]=max(len(z),e[2]) if e[1]+e[2]<=len(s.data) else len(z),len(b)
        def save(s):
            if getattr(s,'ilsd',0):
                e=s.e[2]; z=zc(bytes(s.ilsraw),e[2])
                if len(z)<=e[2]: s.data[e[1]:e[1]+len(z)]=z
                else: e[1]=len(s.data); s.data+=z
                e[2]=max(len(z),e[2])
            if s.e==s.e0: return bytes(d[:s.body])+bytes(s.data)
            m=ev(s.u1)+ev(s.u2)+ev(len(s.order))
            for i in s.order: t,of,cs,us,cz=s.e[i]; m+=ev(i)+(ev(of) if of<2**31 else ev(of))+ev(cs)+ev(us)+ev(cz)+tg(t)
            z=zc(m,vi(d,s.a0+4)[0]-8); inner=ev(s.ct)+ev(len(m))+z; q=s.a0+4; L0,q=vi(d,q); inner+=b'\0'*max(0,L0-len(inner)); o=bytes(d[:s.a0])+tg(b'ABMP')+ev(len(inner))+inner+bytes(d[s.f0:s.body])+bytes(s.data)
            return o[:4]+struct.pack(E_+'I',len(o)-8)+o[8:]
    
    F=Flat() if tg(d[8:12])in(b'MV93',b'MC95') else Burn(); F.little=little; F.E_=E_; return F
