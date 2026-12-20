import sys,json,gzip,csv,sqlite3,numpy as np,pandas as pd
S='/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad'
sys.path.insert(0,S+'/uni'); from valid_lib import cv_nmbe, meas12
R4O=S+'/r4/repo/calc/r4/out'
c=sqlite3.connect('/home/claude/badtm/data/db/research.sqlite')
T7=[dict(zip([d[0] for d in c.execute('select * from targets707').description],r)) for r in c.execute('select * from targets707')]
AREA={'도심':'cbd','강남':'gbd','여의도':'ybd','마포':'mpo'}
rows=[]
# 역삼
for sim,split,cv,nb in c.execute('select sim_name,split,cv_rmse_cal,nmbe_cal from buildings'):
    if cv is not None: rows.append(dict(src='Y',split=split,cv=cv,nmbe=nb))
for reg in ('cbd','gbd','ybd','mpo'):
    red=json.load(gzip.open(f'{S}/r4/pred/red_r4{reg}.json.gz'))['buildings']
    T=pd.read_csv(f'{R4O}/targets_{reg}.csv',encoding='utf-8-sig').set_index('id')
    E=json.load(open(f'{R4O}/badtm_energy_{reg}.json',encoding='utf-8'))['data']
    groups={}
    for osm,t in T.iterrows(): groups.setdefault(t.key,[]).append(osm)
    keep={t['osm_id'] for t in T7 if t['dataset'].startswith('네') and AREA[t['area']]==reg}
    for key,ids in groups.items():
        if len(ids)!=1 or ids[0] not in keep: continue
        e=E.get(key)
        if not e: continue
        m=meas12(e['el'])
        if m is None: continue
        s=red.get(ids[0],{}).get('S1c')
        if not s: continue
        ta=float(T.loc[ids[0],'tot_area_m2'] or 0)
        if ta<=0: continue
        cv,nb=cv_nmbe(m/ta,np.array(s['monthly_el_kWh'])/s['area'])
        rows.append(dict(src=reg,split='',cv=cv,nmbe=nb))
D=pd.DataFrame(rows)
ok=(D.cv<=15)&(D.nmbe.abs()<=5)
print('total valid',len(D),'pass',int(ok.sum()),'cv med %.1f'%D.cv.median(),'nmbe med %.1f'%D.nmbe.median())
print(D.groupby('src').apply(lambda g: (len(g), int(((g.cv<=15)&(g.nmbe.abs()<=5)).sum()), round(g.cv.median(),1))))
json.dump(dict(n=len(D),pass_both=int(ok.sum()),cv_med=float(D.cv.median()),nmbe_med=float(D.nmbe.median()),
               cv_q=[float(D.cv.quantile(.25)),float(D.cv.quantile(.75))]),open(S+'/u707/v707.json','w'))
