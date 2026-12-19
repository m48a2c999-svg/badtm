# -*- coding: utf-8 -*-
"""③ 카카오 로컬 API로 위치 결합.
 targets: 업무 용도(주용도 또는 기타 용도) 지상 6층 이상 주건축물이 있는 지번 → 지번 주소 검색으로 좌표(out/geo_tgt.json.gz)
 nb: 대상 지번 좌표에서 400 m 안 OSM 윤곽의 중심(꼭짓점 평균) → 좌표→주소(지번)로 표제부 지번과 결합(out/geo_nb.json.gz). r4 collect.py의 윤곽 중심 결합과 같은 방법.
usage: python3 geo.py targets|nb [max_minutes]"""
import os, sys, json, time, urllib.parse
import numpy as np
from common_s import OUT, K2, STATS, LimitReached, http, jload, jsave, hide, num
from load import load_titles, load_osm, is_main, is_office_any, flr, vcentroid, lotkey
T0 = time.time(); MODE = sys.argv[1]; MAXMIN = float(sys.argv[2]) if len(sys.argv) > 2 else 300
H = {'Authorization': 'KakaoAK ' + K2}
BJD = json.load(open(os.path.join(os.path.dirname(__file__), 'seoul_bjd.json'), encoding='utf-8'))
NAME2CODE = {(d['gu'], d['dong']): d['code'] for d in BJD}

def kget(url):
    x = http(url, H); STATS['kakao'] += 1; time.sleep(0.02)
    return json.loads(x)

def addr_search(q):
    j = kget('https://dapi.kakao.com/v2/local/search/address.json?' + urllib.parse.urlencode({'query': q, 'analyze_type': 'exact'}))
    for d in j.get('documents') or []:
        a = d.get('address') or {}
        if a: return dict(x=float(d['x']), y=float(d['y']), b_code=a.get('b_code', ''), main=a.get('main_address_no', ''), sub=a.get('sub_address_no', ''), mtn=a.get('mountain_yn', 'N'), name=a.get('address_name', ''))
    return None

def rev(lon, lat):
    j = kget('https://dapi.kakao.com/v2/local/geo/coord2address.json?' + urllib.parse.urlencode({'x': f'{lon:.7f}', 'y': f'{lat:.7f}'}))
    d = (j.get('documents') or [None])[0] or {}
    a = d.get('address'); rd = d.get('road_address') or {}
    if not a: return ''
    code = NAME2CODE.get((a.get('region_2depth_name', ''), a.get('region_3depth_name', '')))
    if not code:   # 이름이 표와 다르면 법정동 코드 조회
        r = kget('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json?' + urllib.parse.urlencode({'x': f'{lon:.7f}', 'y': f'{lat:.7f}'}))
        b = next((x for x in r.get('documents') or [] if x.get('region_type') == 'B'), None)
        code = b.get('code') if b else ''
    if not code: return ''
    return lotkey(code[:5], code[5:], '1' if a.get('mountain_yn') == 'Y' else '0', a.get('main_address_no') or '0', a.get('sub_address_no') or '0') + '|' + (rd.get('building_name') or '')

lots, meta = load_titles()
tgt_lots = sorted(k for k, its in lots.items() if any(is_main(i) and is_office_any(i) and flr(i) >= 6 for i in its))
gp = os.path.join(OUT, 'geo_tgt.json.gz'); G = jload(gp, {}) or {}
status = dict(mode=MODE)
try:
    if MODE == 'targets':
        n = 0
        for k in tgt_lots:
            if k in G: continue
            if (time.time() - T0) / 60 > MAXMIN: break
            sgg, bjd, plat, bun, ji = k.split('-'); it0 = lots[k][0]
            q = f"서울특별시 {it0['gu']} {it0['dong_name']} {'산 ' if plat == '1' else ''}{int(bun)}" + (f"-{int(ji)}" if int(ji) else '')
            v = addr_search(q)
            if v is None and it0.get('platPlc'): v = addr_search(it0['platPlc'].replace('번지', '').strip())
            G[k] = v; n += 1
            if n % 500 == 0: jsave(gp, G); print('targets', n, len(G), '/', len(tgt_lots), flush=True)
        jsave(gp, G)
        status.update(n_target_lots=len(tgt_lots), geocoded=sum(1 for k in tgt_lots if G.get(k)), failed=sum(1 for k in tgt_lots if k in G and not G[k]))
    else:
        from scipy.spatial import cKDTree
        lat0, lon0 = 37.55, 126.99; kx = 111320 * np.cos(np.radians(lat0)); ky = 110574
        P = np.array([[ (G[k]['x'] - lon0) * kx, (G[k]['y'] - lat0) * ky] for k in tgt_lots if G.get(k)])
        B = load_osm(); C = np.array([vcentroid(b['ring']) for b in B]); CM = np.c_[(C[:, 0] - lon0) * kx, (C[:, 1] - lat0) * ky]
        tree = cKDTree(P); dd, _ = tree.query(CM, k=1)
        need = [i for i in np.where(dd <= 400)[0]]
        np_ = os.path.join(OUT, 'geo_nb.json.gz'); N = jload(np_, {}) or {}
        print('osm', len(B), 'within 400 m', len(need), 'cached', sum(1 for i in need if B[i]['id'] in N), flush=True)
        n = 0
        for i in need:
            bid = B[i]['id']
            if bid in N: continue
            if (time.time() - T0) / 60 > MAXMIN: break
            N[bid] = rev(C[i][0], C[i][1]); n += 1
            if n % 2000 == 0: jsave(np_, N); print('nb', n, len(N), '/', len(need), flush=True)
        jsave(np_, N)
        status.update(n_osm=len(B), n_need=len(need), done=sum(1 for i in need if B[i]['id'] in N), complete=all(B[i]['id'] in N for i in need))
except LimitReached as e:
    print('LIMIT', hide(e), flush=True); status['limit'] = time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime())
    jsave(gp, G) if MODE == 'targets' else None
    if MODE != 'targets': jsave(os.path.join(OUT, 'geo_nb.json.gz'), N)
status['kakao_calls'] = STATS['kakao']; status['errors'] = STATS['errors']
sp = os.path.join(OUT, 'geo_status.json'); S = jload(sp, {}) or {}; S[MODE] = status; json.dump(S, open(sp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('geo status', status, flush=True)
