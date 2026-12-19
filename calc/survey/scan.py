# -*- coding: utf-8 -*-
"""① 서울 법정동 467곳 전체의 건축물대장 표제부(건축HUB getBrTitleInfo, 시군구·법정동 코드만으로 조회)를 받아 out/title/{코드}.json.gz에 저장.
지번을 고르지 않고 법정동의 모든 표제부를 받으므로, 이 자료가 서울 건축물 표제부 전수 목록이 된다.
usage: python3 scan.py [max_minutes]"""
import os, sys, json, time
from common_s import D, OUT, STATS, LimitReached, title_page, jload, jsave, FKEYS, hide
T0 = time.time(); MAXMIN = float(sys.argv[1]) if len(sys.argv) > 1 else 300
BJD = json.load(open(os.path.join(D, 'seoul_bjd.json'), encoding='utf-8'))
TD = os.path.join(OUT, 'title'); os.makedirs(TD, exist_ok=True)
stp = os.path.join(OUT, 'scan_status.json'); st = jload(stp, {}) or {}
nrows = st.get('nrows')
if not nrows:   # 한 쪽 최대 행 수 확인(역삼동)
    its, tot = title_page('11680', '10100', 1, 1000)
    nrows = 1000 if len(its) > 100 else 100
    st['nrows'] = nrows; st['probe'] = dict(dong='역삼동', total=tot, first_page=len(its)); print('probe', st['probe'], 'nrows', nrows, flush=True)
done = 0
try:
    for d in BJD:
        p = os.path.join(TD, f"{d['code']}.json.gz")
        if os.path.exists(p): continue
        if (time.time() - T0) / 60 > MAXMIN: print('time budget reached', flush=True); break
        rows = []; page = 1; tot = 0
        while True:
            its, tot = title_page(d['sgg'], d['bjd'], page, nrows)
            rows += its
            if page * nrows >= tot or not its: break
            page += 1
            time.sleep(0.05)
        jsave(p, dict(code=d['code'], gu=d['gu'], dong=d['dong'], total=tot, fields=FKEYS, rows=rows))
        done += 1
        print(f"{d['gu']} {d['dong']}: {len(rows)}/{tot}", flush=True)
except LimitReached as e:
    print('LIMIT', hide(e), flush=True); st['limit_at'] = time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime())
n_done = sum(1 for d in BJD if os.path.exists(os.path.join(TD, f"{d['code']}.json.gz")))
st.update(done=n_done, total=len(BJD), complete=(n_done == len(BJD)), calls=st.get('calls', 0) + STATS['title'], errors=st.get('errors', 0) + STATS['errors'])
json.dump(st, open(stp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('scan status', st, flush=True)
