import csv,json,gzip,statistics as st,sqlite3
S='/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad'
R=list(csv.DictReader(open(S+'/u707/b707.csv')))
c=sqlite3.connect('/home/claude/badtm/data/db/research.sqlite')
ov={r[0]:r[1] for r in c.execute("select id,osm_id_area4 from targets707 where osm_id_area4 is not null and osm_id_area4!=''")}
g=json.load(gzip.open(S+'/r4/pred/red_r4gbd.json.gz'))['buildings']
TAG={'F0':'F0c','LH_F0':'LH_F0c','VF_F0':'VF_F0c','S3':'S3@c','LH_C':'LH_C@c','VF_C':'VF_C@c','BT_T300':'BT_T300c','LT_T300':'LT_T300c','PK':'PKY@c'}
for a,t in TAG.items():
    v1=[float(r[f'dE_{a}']) for r in R]
    v2=[]
    for r in R:
        if r['id'] in ov and ov[r['id']] in g:
            x=g[ov[r['id']]]; v2.append((x[t]['EUI']/x['S1c']['EUI']-1)*100)
        else: v2.append(float(r[f'dE_{a}']))
    print(a, round(st.median(v1),3), round(st.median(v2),3), round(st.median(v2)-st.median(v1),3))
print(len(ov), sum(1 for k in ov.values() if k in g))
