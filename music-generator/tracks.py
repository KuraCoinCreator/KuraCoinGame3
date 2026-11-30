import sys,time
from synth import *
G16=[0,2,3,4,6,7,8,10,11,12,14,15]
TR={
'Курьер Бразилиа':dict(bpm=130,root=57,scale='phr',prog=[0,1,0,5],kick=[0,3,6,10,12],snare=[4,12],clap=[4,12],hat='x.x.x.xox.x.x.x.',
  perc={2:('conga',1.2),7:('conga',1),10:('conga',1.4),15:('conga',1.2)},bass=[(0,2,0),(3,2,0),(6,3,0),(10,2,0),(12,3,0)],bkind='808',boct=-24,
  lead='cowbell',lead_grid=[0,3,6,8,10,12,14],lead_dens=.7,pool=[0,1,2,4,-1,3],loct=1,pad='pad',duck=.5,arp='pluck',arpseq=[0,2,4,2],arpev=2,rolls=1),
'Funk do Galinheiro':dict(bpm=135,root=55,scale='min',prog=[0,5,2,6],kick=[0,3,6,8,11,14],snare=[4,12],clap=[4,12],hat='x.xxx.xox.xxx.x.',
  perc={2:('tom',1.4),7:('tom',1),10:('tom',1.2),15:('conga',1.6)},bass=[(0,3,0),(3,3,0),(6,2,0),(8,3,0),(11,3,0),(14,2,0)],bkind='808',boct=-24,
  lead='bell',lead_grid=[0,2,4,6,8,10,12,14],lead_dens=.6,pool=[0,2,4,7,5,4,2],loct=1,pad='pad',duck=.45,arp='sq25',arpseq=[0,4,2,7],arpev=1,seventh=1),
'Ночной Курятник':dict(bpm=140,root=53,scale='min',prog=[0,0,5,6],kick=[0,7,10],snare=[4,12],clap=[4,12],hat='x.x.xxx.x.x.xxx.',hatg=.9,
  bass=[(0,6,0),(6,4,0),(10,6,0)],bkind='808',boct=-24,lead='cowbell',lead_grid=[0,2,3,6,8,10,11,14],lead_dens=.65,pool=[0,2,3,4,-1],loct=1,
  pad='pad',duck=.55,rolls=1,longk=1),
'Ярость Коровьего Колокола':dict(bpm=150,root=50,scale='hm',prog=[0,5,4,0],kick=[0,3,6,10,14],snare=[4,12],clap=[4,12],hat='xxxxxxxxxxxxxxxx',hatg=.7,
  bass=[(0,3,0),(3,3,0),(6,4,0),(10,4,0),(14,2,0)],bkind='808',boct=-24,lead='cowbell',lead_grid=[0,1,3,4,6,8,9,11,12,14],lead_dens=.7,pool=[0,1,3,4,2,-1],loct=1,
  pad='pad',duck=.6,rolls=1,snroll=1),
'Pollo Loco Dembow':dict(bpm=96,root=52,scale='min',prog=[0,5,2,6],kick=[0,4,8,12],snare=[3,6,11,14],hat='x.x.x.x.x.x.x.x.',hatg=.8,
  perc={2:('shk',1),10:('shk',1)},bass=[(0,3,0),(4,3,0),(8,3,0),(12,3,0)],bkind='808',boct=-24,lead='pluck',lead_grid=[0,3,6,8,11,14],lead_dens=.8,pool=[0,2,4,2,-1],
  loct=1,pad='pad',duck=.4,arp='bell',arpseq=[0,4,7,4],arpev=2,swing=.05),
'Яичный Хаус':dict(bpm=124,root=57,scale='dor',prog=[0,3,0,4],kick=[0,4,8,12],clap=[4,12],snare=[],hat='..o...o...o...o.',hatg=1,
  bass=[(2,2,0),(6,2,0),(10,2,0),(14,2,0)],bkind='saw',boct=-24,lead='pluck',lead_grid=[0,3,6,10,12],lead_dens=.8,pool=[0,2,4,7,4],loct=1,
  pad='stab',stab=[3,6,11,14],duck=.5,seventh=1,arp='sq25',arpseq=[0,2,4,7],arpev=2),
'Золотое Яйцо (Trap)':dict(bpm=140,root=54,scale='min',prog=[0,6,5,6],kick=[0,7,10],snare=[8],clap=[8],hat='xxxxxxxxxxxxxxxx',hatg=.6,
  bass=[(0,5,0),(7,3,0),(10,6,0)],bkind='808',boct=-24,lead='bell',lead_grid=[0,3,6,8,11,14],lead_dens=.7,pool=[0,2,4,5,7],loct=1,pad='pad',duck=.4,rolls=1,snroll=1),
'Утро на ферме (lo-fi)':dict(bpm=78,root=55,scale='dor',prog=[0,3,1,4],kick=[0,10],snare=[4,12],hat='x.x.x.x.x.x.x.x.',hatg=.6,swing=.18,
  bass=[(0,6,0),(8,4,0),(12,3,0)],bkind='tri',boct=-24,lead='rhodes',lead_grid=[0,3,6,8,11],lead_dens=.6,pool=[0,2,4,2,-1],loct=1,pad='rhodes',seventh=1,duck=.15,lofi=1,bg=.8,arp=None),
'Неоновый Петух':dict(bpm=100,root=57,scale='min',prog=[0,5,2,6],kick=[0,8,10],snare=[4,12],clap=[4,12],hat='x.x.x.x.x.x.x.x.',hatg=.8,
  bass=[(i,2,0) for i in range(0,16,2)],bkind='saw',boct=-24,lead='saw',lead_grid=[0,4,6,8,12],lead_dens=.8,pool=[0,2,4,7,4],loct=1,pad='pad',duck=.3,
  arp='pluck',arpseq=[0,2,4,7,4,2],arpev=1,seventh=1),
'Быстрая Курица (DnB)':dict(bpm=172,root=53,scale='min',prog=[0,5,2,6],kick=[0,10],snare=[4,12],hat='x.x.x.x.x.x.x.x.',hatg=.8,
  bass=[(0,4,0),(6,4,0),(10,2,0),(12,4,0)],bkind='reese',boct=-24,lead='pluck',lead_grid=[0,3,6,8,11,14],lead_dens=.8,pool=[0,2,4,7,4],loct=1,pad='pad',duck=.35,
  arp='bell',arpseq=[0,4,7,4],arpev=2,ghost=1),
'8-бит Ферма':dict(bpm=150,root=60,scale='maj',prog=[0,4,5,3],kick=[0,6,8,14],snare=[4,12],hat='x.x.x.x.x.x.x.x.',hatg=.7,
  bass=[(i,2,0) for i in range(0,16,2)],bkind='tri',boct=-24,lead='sq',lead_grid=[0,2,4,6,8,10,12,14],lead_dens=.75,pool=[0,2,4,5,7,4,2],loct=1,pad=None,duck=0,
  arp='sq25',arpseq=[0,2,4,2],arpev=1),
'Фанки Хен (Disco)':dict(bpm=112,root=55,scale='dor',prog=[0,3,0,4],kick=[0,4,8,12],clap=[4,12],snare=[],hat='x.xox.xox.xox.xo',hatg=.9,
  bass=[(0,2,0),(2,2,12),(4,2,0),(6,2,12),(8,2,0),(10,2,12),(12,2,0),(14,2,12)],bkind='saw',boct=-24,lead='pluck',lead_grid=[0,3,6,8,10,13],lead_dens=.8,
  pool=[0,2,4,7,5,4],loct=1,pad='stab',stab=[2,5,10,13],duck=.25,seventh=1,swing=.04),
'Король Курятника':dict(bpm=128,root=52,scale='phr',prog=[0,1,0,6],kick=[0,3,6,10,12],snare=[4,12],clap=[4,12],hat='x.x.x.xox.x.xxx.',
  perc={2:('conga',1.3),7:('tom',1.1),15:('conga',1.5)},bass=[(0,2,0),(3,2,0),(6,3,0),(10,2,0),(12,3,0)],bkind='808',boct=-24,lead='cowbell',
  lead_grid=[0,3,6,7,10,12,14],lead_dens=.7,pool=[0,1,3,4,-1],loct=1,pad='pad',duck=.5,arp='bell',arpseq=[0,2,4,2],arpev=2),
}
if __name__=='__main__':
    names=list(TR);out=sys.argv[1];os.makedirs(out,exist_ok=True)
    sel=names[int(sys.argv[2])::int(sys.argv[3])]
    for n in sel:
        t=time.time();X=render(TR[n],n);i=names.index(n)+1
        export(X,f'{out}/{i}.m4a');print(i,n,len(X)/SR,round(time.time()-t,1),flush=True)
