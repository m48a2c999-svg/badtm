# -*- coding: utf-8 -*-
"""③ 카카오 로컬 API로 위치 결합 — 결과는 작업(러너) 안의 임시 폴더(GEO_DIR)에만 두고 저장소에 올리지 않는다
(카카오 로컬 API 운영 정책: 응답 결과의 별도 저장 금지). 저장소에는 shade.py의 파생 결과만 올린다.
 targets: 업무 용도(주용도 또는 기타 용도) 지상 6층 이상 주건축물이 있는 지번 → 지번 주소 검색으로 좌표
 nb: 대상 지번 좌표 400 m 안 OSM 윤곽의 중심(꼭짓점 평균) → 좌표→주소(지번). r4 collect.py의 윤곽 중심 결합과 같은 방법.
     일 쿼터(좌표→주소 10만 건) 안에서 NB_MAX건까지: 지번 좌표 60 m 안 윤곽(대상 후보) → OSM 높이·층수가 모두 없는 윤곽 → 가까운 순.
usage: python3 geo.py targets|nb"""
import os, sys, json, time, urllib.parse, threading
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from common_s import K2, STATS, LimitReached, http, jload, jsave, hide
from load import load_titles, load_osm, is_main, is_office_any, flr, vcentroid, lotkey
T0 = time.time(); MODE = sys.argv[1]
GD = os.environ.get('GEO_DIR', '/tmp/geo'); os.makedirs(GD, exist_ok=True)
NB_MAX = int(os.environ.get('NB_MAX', '95000')); NTH = int(os.environ.get('GEO_THREADS', '16'))
H = {'Authorization': 'KakaoAK ' + K2}
BJD = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'seoul_bjd.json'), encoding='utf-8'))
NAME2CODE = {(d['gu'], d['dong']): d['code'] for d in BJD}
LOCK = threading.Lock(); STOP = threading.Event()

import requests
TL = threading.local()
DEADLINE = T0 + 60 * float(os.environ.get('GEO_MINUTES', '120'))
def kget(url):
    if STOP.is_set() or time.time() > DEADLINE: raise LimitReached('stopped')
    sess = getattr(TL, 's', None)
    if sess is None: sess = TL.s = requests.Session(); sess.headers.update(H)   # 스레드마다 연결 재사용(keep-alive)
    last = None
    for k in range(3):
        try:
            r = sess.get(url, timeout=20)
            with LOCK: STATS['kakao'] += 1
            if r.status_code == 429: raise LimitReached(hide(f'HTTP 429 {r.text[:200]}'))
            if r.status_code in (401, 403): raise RuntimeError(hide(f'HTTP {r.status_code} {r.text[:200]}'))
            if r.status_code == 200: return r.json()
            last = f'HTTP {r.status_code}'
        except (LimitReached, RuntimeError): raise
        except Exception as e: last = repr(e)[:120]
        time.sleep(1 + k)
    with LOCK: STATS['errors'] += 1
    raise RuntimeError(hide(str(last)))

def addr_search(q):
    j = kget('https://dapi.kakao.com/v2/local/search/address.json?' + urllib.parse.urlencode({'query': q, 'analyze_type': 'exact'}))
    for d in j.get('documents') or []:
        a = d.get('address') or {}
        if a: return dict(x=float(d['x']), y=float(d['y']), b_code=a.get('b_code', ''), main=a.get('main_address_no', ''), sub=a.get('sub_address_no', ''), mtn=a.get('mountain_yn', 'N'))
    return None

def rev(lon, lat):
    j = kget('https://dapi.kakao.com/v2/local/geo/coord2address.json?' + urllib.parse.urlencode({'x': f'{lon:.7f}', 'y': f'{lat:.7f}'}))
    d = (j.get('documents') or [None])[0] or {}
    a = d.get('address')
    if not a: return ''
    code = NAME2CODE.get((a.get('region_2depth_name', ''), a.get('region_3depth_name', '')))
    if not code:
        r = kget('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json?' + urllib.parse.urlencode({'x': f'{lon:.7f}', 'y': f'{lat:.7f}'}))
        b = next((x for x in r.get('documents') or [] if x.get('region_type') == 'B'), None)
        code = b.get('code') if b else ''
    if not code: return ''
    return lotkey(code[:5], code[5:], '1' if a.get('mountain_yn') == 'Y' else '0', a.get('main_address_no') or '0', a.get('sub_address_no') or '0')

def run_pool(fn, jobs, store, label, every=5000):
    n = 0
    def one(j):
        for t in range(4):
            try: return j[0], fn(*j[1:])
            except LimitReached as e:
                if t < 3 and not STOP.is_set() and time.time() < DEADLINE: time.sleep(15 * 2 ** t); continue   # 초당 제한일 수 있으므로 기다렸다 다시
                STOP.set(); return j[0], LimitReached(hide(e))
            except Exception as e: return j[0], RuntimeError(hide(e)[:120])
    with ThreadPoolExecutor(NTH) as ex:
        for k, v in ex.map(one, jobs):
            if isinstance(v, LimitReached): continue
            if isinstance(v, Exception): continue
            store[k] = v; n += 1
            if n % every == 0: print(label, n, f'{time.time()-T0:.0f}s', flush=True)
    return n

lots, meta = load_titles()
tgt_lots = sorted(k for k, its in lots.items() if any(is_main(i) and is_office_any(i) and flr(i) >= 6 for i in its))
gp = os.path.join(GD, 'geo_tgt.json.gz'); G = jload(gp, {}) or {}
status = dict(mode=MODE)
if MODE == 'targets':
    def q_of(k):
        sgg, bjd, plat, bun, ji = k.split('-'); it0 = lots[k][0]
        return f"서울특별시 {it0['gu']} {it0['dong_name']} {'산 ' if plat == '1' else ''}{int(bun)}" + (f"-{int(ji)}" if int(ji) else ''), (it0.get('platPlc') or '').replace('번지', '').strip()
    def tg(q1, q2):
        v = addr_search(q1)
        if v is None and q2: v = addr_search(q2)
        return v
    jobs = [(k,) + q_of(k) for k in tgt_lots if k not in G]
    run_pool(tg, jobs, G, 'targets'); jsave(gp, G)
    status.update(n_target_lots=len(tgt_lots), geocoded=sum(1 for k in tgt_lots if G.get(k)), failed=sum(1 for k in tgt_lots if k in G and not G[k]),
                  complete=all(k in G for k in tgt_lots))
else:
    from scipy.spatial import cKDTree
    lat0, lon0 = 37.55, 126.99; kx = 111320 * np.cos(np.radians(lat0)); ky = 110574
    P = np.array([[(G[k]['x'] - lon0) * kx, (G[k]['y'] - lat0) * ky] for k in tgt_lots if G.get(k)])
    B = load_osm(); C = np.array([vcentroid(b['ring']) for b in B]); CM = np.c_[(C[:, 0] - lon0) * kx, (C[:, 1] - lat0) * ky]
    dd, _ = cKDTree(P).query(CM, k=1)
    need = [i for i in np.where(dd <= 400)[0]]
    import csv, gzip   # 앞선 작업에서 이미 높이를 정한 주변 윤곽(파생 결과: OSM id → 대장 높이)은 다시 묻지 않음
    nbp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'survey_nbh.csv.gz')
    KNOWN = {r['osm_id'] for r in csv.DictReader(gzip.open(nbp, 'rt', encoding='utf-8-sig'))} if os.path.exists(nbp) else set()
    noh = lambda i: not (B[i].get('height') or B[i].get('levels'))
    need.sort(key=lambda i: (0 if dd[i] <= 60 else ((1 if noh(i) else 2) if dd[i] <= 360 else 3), dd[i]))   # 대상 후보(60 m 안) → 360 m 안 OSM 높이 없음 → 360 m 안 나머지 → 400 m 안
    npth = os.path.join(GD, 'geo_nb.json.gz'); N = jload(npth, {}) or {}
    todo = [i for i in need if B[i]['id'] not in N and B[i]['id'] not in KNOWN][:max(0, NB_MAX - len(N))]   # 대상 짝은 shade.py가 앞선 survey_targets에서 이어 씀
    print('osm', len(B), 'within 400 m', len(need), 'no osm height', sum(1 for i in need if noh(i)), 'known', len(KNOWN), 'todo', len(todo), flush=True)
    run_pool(rev, [(B[i]['id'], C[i][0], C[i][1]) for i in todo], N, 'nb', every=10000); jsave(npth, N)
    status.update(n_known_before=len(KNOWN), n_osm=len(B), n_need=len(need), n_need_no_osm_h=sum(1 for i in need if noh(i)), done=sum(1 for i in need if B[i]['id'] in N or B[i]['id'] in KNOWN),
                  done_no_osm_h=sum(1 for i in need if noh(i) and (B[i]['id'] in N or B[i]['id'] in KNOWN)), complete=all(B[i]['id'] in N or B[i]['id'] in KNOWN for i in need))
if STOP.is_set() or time.time() > DEADLINE: status['limit'] = time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime())
status['kakao_calls'] = STATS['kakao']; status['errors'] = STATS['errors']; status['minutes'] = round((time.time() - T0) / 60, 1)
sp = os.path.join(GD, 'geo_status.json'); S = jload(sp, {}) or {}; S[MODE] = status; json.dump(S, open(sp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('geo status', json.dumps(status, ensure_ascii=False), flush=True)
