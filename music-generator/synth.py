import numpy as np, scipy.signal as sg, subprocess, sys, os, zlib
from scipy.io import wavfile
SR=44100
R=np.random.default_rng(1)
def T(d): return np.arange(int(d*SR))/SR
def mf(m): return 440*2**((m-69)/12)
def _f(x,fc,kind,order=2):
    b,a=sg.butter(order,min(fc,SR/2-100)/(SR/2),kind); return sg.lfilter(b,a,x)
def lp(x,fc): return _f(x,fc,'low')
def hp(x,fc): return _f(x,fc,'high')
def bp(x,lo,hi):
    b,a=sg.butter(2,[lo/(SR/2),min(hi,SR/2-100)/(SR/2)],'band'); return sg.lfilter(b,a,x)
def saw(f,t,ph=0): return 2*((f*t+ph)%1)-1
def rel(x,d,r=.06):
    n=len(x); e=np.ones(n); i=int(d*SR); k=int(r*SR)
    if i<n: e[i:]=np.exp(-np.arange(n-i)/(k/4))
    return x*e
# ---- instruments
def kick(long=False):
    t=T(.5); f=42+120*np.exp(-t*30); ph=2*np.pi*np.cumsum(f)/SR
    x=np.sin(ph)*np.exp(-t*(4.5 if long else 8))+.35*np.sin(2*np.pi*1900*t)*np.exp(-t*500)
    return np.tanh(x*1.8)
def snare():
    t=T(.3); n=R.standard_normal(len(t)); return hp(n,1400)*np.exp(-t*16)*.7+np.sin(2*np.pi*185*t)*np.exp(-t*30)*.5
def clap():
    t=T(.3); n=hp(R.standard_normal(len(t)),1100)
    e=sum((t>=o)*np.exp(-np.clip(t-o,0,None)*k) for o,k in((0,60),(.011,60),(.022,60),(.03,16)))
    return bp(n*e,900,6000)*.9
def hat(op=False):
    t=T(.3 if op else .07); return hp(R.standard_normal(len(t)),7000)*np.exp(-t*(14 if op else 90))*.55
def cowbell(f):
    t=T(.4); x=np.sign(np.sin(2*np.pi*f*t))+np.sign(np.sin(2*np.pi*f*1.485*t))
    return bp(x,f*.8,f*2.4)*np.exp(-t*9)*.5
def conga(f):
    t=T(.25); ph=2*np.pi*np.cumsum(f*(1+.35*np.exp(-t*70)))/SR; return np.sin(ph)*np.exp(-t*22)*.8
def tom(f):
    t=T(.3); ph=2*np.pi*np.cumsum(f*(1+.6*np.exp(-t*30)))/SR; return np.sin(ph)*np.exp(-t*10)
def bass808(f,d):
    t=T(d+.08); ph=2*np.pi*np.cumsum(f*(1+.6*np.exp(-t*45)))/SR
    x=np.sin(ph)*np.minimum(1,t/.004)*np.exp(-t*1.4)
    return rel(np.tanh(x*2.6)*.8,d,.05)
def sawsyn(f,d,det=(-9,0,9),cut=3000,a=.01,r=.1,dec=0,sub=0):
    t=T(d+r+.02); x=sum(saw(f*2**(c/1200),t,R.random()) for c in det)/len(det)
    if sub: x=x+sub*np.sin(2*np.pi*f/2*t)
    x=lp(x,cut)*np.minimum(1,t/a)*np.exp(-t*dec); return rel(x,d,r)
def sqsyn(f,d,duty=.5,dec=3,a=.003):
    t=T(d+.05); x=np.where(((f*t)%1)<duty,1.,-1.)*.6; x=x*np.minimum(1,t/a)*np.exp(-t*dec); return rel(x,d,.03)
def trisyn(f,d):
    t=T(d+.05); return rel(sg.sawtooth(2*np.pi*f*t,.5)*np.minimum(1,t/.005),d,.03)
def rhodes(f,d):
    t=T(d+.4); x=np.sin(2*np.pi*f*t)+.4*np.sin(2*np.pi*2*f*t)*np.exp(-t*7)+.15*np.sin(2*np.pi*3*f*t)*np.exp(-t*12)
    x=x*(1+.15*np.sin(2*np.pi*5*t))*np.minimum(1,t/.004)*np.exp(-t*1.6); return rel(x,d,.25)*.6
def bell(f,d):
    t=T(d+.5); m=np.sin(2*np.pi*f*3.5*t)*3*np.exp(-t*6); x=np.sin(2*np.pi*f*t+m)*np.exp(-t*4); return rel(x,d,.3)*.7
def reese(f,d):
    t=T(d+.05); x=saw(f*1.006,t)+saw(f*.994,t,.3)+.5*np.sin(2*np.pi*f/2*t); x=lp(x,700)/2.5*np.minimum(1,t/.01); return rel(np.tanh(x*2),d,.04)*.8
def pad(fs,d):
    return sum(sawsyn(f,d,det=(-14,-5,5,14),cut=1400,a=.5,r=.6) for f in fs)/len(fs)*1.0
# ---- music theory
SC={'min':[0,2,3,5,7,8,10],'phr':[0,1,3,5,7,8,10],'dor':[0,2,3,5,7,9,10],'maj':[0,2,4,5,7,9,11],'hm':[0,2,3,5,7,8,11]}
def sm(root,sc,deg):
    o,d=divmod(deg,7); return root+SC[sc][d]+12*o
def motif(r,grid,dens,pool):
    ev=[s for s in grid if r.random()<dens or s==grid[0]]
    out=[]
    for i,s in enumerate(ev):
        nx=ev[i+1] if i+1<len(ev) else 16
        ln=min(int(r.choice([1,2,2,3,4])),nx-s); out.append((s,ln,int(r.choice(pool)) if i else 0))
    return out
SECT=[('intro',.08),('A',.17),('B',.17),('brk',.08),('A',.17),('B',.25),('outro',.08)]
LAY={'intro':{'hat','pad','perc'},'A':{'kick','snare','hat','bass','pad','perc','arp'},
     'B':{'kick','snare','hat','bass','pad','perc','arp','lead'},'brk':{'pad','lead','bass'},'outro':{'kick','hat','pad','perc'}}
def render(c,name,target=100):
    r=np.random.default_rng(zlib.crc32(name.encode()))
    bpm=c['bpm'];step=60/bpm/4;bar=16*step
    nb=max(32,int(round(target/bar/4))*4)
    cum=0;secs=[]
    for i,(s,fr) in enumerate(SECT):
        k=nb-len(secs) if False else None
    bars=[];acc=0
    for s,fr in SECT:
        n=max(2,int(round(fr*nb)));bars+=[s]*n
    bars=(bars+['B']*nb)[:nb]; bars[-4:]=['outro']*4
    N=int((nb*bar+3)*SR)
    drums,bass,lead,arp,padb=[np.zeros(N) for _ in range(5)]
    kt=[]
    def put(b,x,t,g=1.):
        i=int(t*SR)
        if i>=N:return
        x=x[:N-i]; b[i:i+len(x)]+=x*g
    cache={}
    def C(key,fn):
        if key not in cache:cache[key]=fn()
        return cache[key]
    mA=motif(r,c['lead_grid'],c['lead_dens'],c['pool']);mB=motif(r,c['lead_grid'],c['lead_dens']+.1,c['pool'])
    inst=c['lead']
    def note(kind,m,d):
        f=mf(m)
        if kind=='cowbell':return C(('cb',m),lambda:cowbell(f))
        if kind=='bell':return C(('bl',m,d),lambda:bell(f,d))
        if kind=='rhodes':return C(('rh',m,d),lambda:rhodes(f,d))
        if kind=='pluck':return C(('pl',m,d),lambda:sawsyn(f,d,cut=2800,a=.003,r=.06,dec=7))
        if kind=='saw':return C(('sw',m,d),lambda:sawsyn(f,d,det=(-12,0,12),cut=3500,a=.01,r=.1,dec=1.2))
        if kind=='sq':return C(('sq',m,d),lambda:sqsyn(f,d,.5,2.5))
        if kind=='sq25':return C(('s25',m,d),lambda:sqsyn(f,d,.25,6))
    for b in range(nb):
        s=bars[b];L=LAY[s];t0=b*bar
        deg=c['prog'][b%len(c['prog'])]
        root=sm(c['root'],c['scale'],deg)
        tri=[sm(c['root'],c['scale'],deg+k) for k in(0,2,4)]
        if c.get('seventh'):tri.append(sm(c['root'],c['scale'],deg+6))
        fill=(b%4==3)
        for st in range(16):
            tt=t0+st*step+(c.get('swing',0)*step if st%2 else 0)
            v=r.uniform(.85,1)
            if 'kick' in L and (st in c['kick'] or (fill and st==14 and c.get('ghost'))):
                put(drums,C('k',lambda:kick(c.get('longk'))),tt,1.0);kt.append(tt)
            if 'snare' in L:
                if st in c.get('snare',[]):put(drums,C('s',snare),tt,.8*v)
                if st in c.get('clap',[]):put(drums,C('c',clap),tt,.8*v)
                if fill and st>=12 and c.get('snroll'):put(drums,C('s',snare),tt,.35+.04*(st-12))
            if 'hat' in L:
                ch=c['hat'][st]
                if ch=='x':put(drums,C('h',hat),tt,(.8 if st%4==0 else .5)*v*c.get('hatg',1))
                elif ch=='o':put(drums,C('ho',lambda:hat(True)),tt,.6*c.get('hatg',1))
                if c.get('rolls') and fill and st>=12:put(drums,C('h',hat),tt+step/2,.4)
            if 'perc' in L and st in c.get('perc',{}):
                k,fm=c['perc'][st]
                if k=='conga':put(drums,C(('cg',fm),lambda:conga(200*fm)),tt,.7*v)
                if k=='tom':put(drums,C(('tm',fm),lambda:tom(110*fm)),tt,.7*v)
                if k=='cb':put(drums,C(('pcb',fm),lambda:cowbell(540*fm)),tt,.35*v)
                if k=='shk':put(drums,C('h',hat),tt,.35*v)
        if 'bass' in L:
            for st,ln,oc in c['bass']:
                d=ln*step*.95;tt=t0+st*step;m=root+c['boct']+oc
                kind=c['bkind'];f=mf(m)
                if kind=='808':x=C(('b8',m,d),lambda:bass808(f,d))
                elif kind=='reese':x=C(('rs',m,d),lambda:reese(f,d))
                elif kind=='saw':x=C(('bs',m,d),lambda:sawsyn(f,d,det=(-6,6),cut=900,a=.004,r=.05,dec=1.5,sub=.7))
                elif kind=='tri':x=C(('bt',m,d),lambda:trisyn(f,d))
                put(bass,x,tt,.85)
        if 'pad' in L:
            pt=c['pad']
            if pt=='pad':put(padb,C(('pd',tuple(tri),round(bar,2)),lambda:pad([mf(x) for x in tri],bar*.98)),t0,.5)
            elif pt=='rhodes':
                for i,x in enumerate(tri):put(padb,C(('rc',x,round(bar,2)),lambda:rhodes(mf(x),bar*.95)),t0+i*.012,.5)
            elif pt=='stab' and s!='intro':
                for st in c['stab']:
                    for x in tri:put(padb,C(('st',x),lambda:sawsyn(mf(x+12),step*1.5,det=(-8,8),cut=2500,a=.003,r=.05,dec=9)),t0+st*step,.3)
        if 'arp' in L and c.get('arp'):
            seq=c['arpseq']
            for st in range(16):
                if st%c.get('arpev',1):continue
                dg=seq[(st//c.get('arpev',1))%len(seq)];m=sm(c['root'],c['scale'],deg+dg)+12
                put(arp,note(c['arp'],m,step*1.5),t0+st*step,.55)
        if 'lead' in L and inst:
            mo=mB if fill else mA
            for st,ln,dg in mo:
                m=sm(c['root'],c['scale'],deg+dg)+12*c.get('loct',1)
                put(lead,note(inst,m,ln*step*.9),t0+st*step,.7)
    # sidechain
    duck=np.ones(N)
    if c.get('duck',0)>0:
        te=T(.35);env=1-c['duck']*np.exp(-te*9)
        for tt in kt:
            i=int(tt*SR);seg=min(len(te),N-i)
            if seg>0:duck[i:i+seg]=np.minimum(duck[i:i+seg],env[:seg])
    bass*=duck**1.0;padb*=duck;arp*=duck
    def dl(x,s):return np.concatenate([np.zeros(int(s*SR)),x])[:N]
    ed=dl(lead,step*3)*.3+dl(lead,step*6)*.15
    Lc=drums+bass*c.get('bg',.9)+lead*.6+ed+arp*.5+padb*.7
    Rc=drums+bass*c.get('bg',.9)+dl(lead,.006)*.6+dl(ed,.011)+dl(arp,.008)*.5+dl(padb,.017)*.7
    X=np.stack([Lc,Rc],1)
    if c.get('lofi'):
        n=lp(R.standard_normal(N),4000)*.006;X=lp(X.T,5500).T+n[:,None]
    X=np.tanh(X*1.25)
    X/=np.max(np.abs(X))/.9
    fo=int(3*SR);X[-fo:]*=np.linspace(1,0,fo)[:,None]
    return (X*32767).astype(np.int16)
def export(X,path):
    w='/tmp/_t%d.wav'%os.getpid();wavfile.write(w,SR,X)
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',w,'-af','volume=-3dB','-c:a','aac','-b:a','96k','-movflags','+faststart',path],check=True)
