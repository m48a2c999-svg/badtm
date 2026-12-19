# -*- coding: utf-8 -*-
"""② 서울 25개 구의 OpenStreetMap 건물 윤곽(r4 fetch_osm.py와 같은 항목: 윤곽, 유형, 층수, 높이, 이름)을 구별로 받아 out/osm/{구}.json.gz에 저장."""
import os, sys, json, time, urllib.request, urllib.parse
from common_s import D, OUT, jsave
EPS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
def overpass(ql, timeout=900):
    last = None
    for k in range(4):
        for ep in EPS:
            try:
                req = urllib.request.Request(ep, data=urllib.parse.urlencode({'data': ql}).encode(), headers={'User-Agent': 'badtm-research/1.0 (doctoral thesis data; github.com/m48a2c999-svg/badtm)'})
                return json.load(urllib.request.urlopen(req, timeout=timeout)), ep
            except Exception as e:
                last = e; print('overpass retry', ep, k, repr(e)[:120], flush=True); time.sleep(20)
    raise SystemExit(f'Overpass 실패: {last!r}')
def fnum(v):
    try: return float(str(v).replace('m', '').strip())
    except Exception: return None
# 서울 범위(37.41~37.72N, 126.73~127.27E)를 0.04° 격자로 나누어 받음(구 영역 질의는 Overpass 시간 초과)
S0, N0, W0, E0, STEP = 37.41, 37.72, 126.73, 127.27, 0.04
TILES = []
la = S0
while la < N0 - 1e-9:
    lo = W0
    while lo < E0 - 1e-9:
        TILES.append((round(la, 3), round(lo, 3), round(min(la + STEP, N0), 3), round(min(lo + STEP, E0), 3))); lo += STEP
    la += STEP
OD = os.path.join(OUT, 'osm'); os.makedirs(OD, exist_ok=True)
NMAX = int(sys.argv[1]) if len(sys.argv) > 1 else 999; nd = 0
for (s, w, n, e) in TILES:
    p = os.path.join(OD, f'tile_{s:.3f}_{w:.3f}.json.gz')
    if os.path.exists(p): continue
    j, ep = overpass(f'[out:json][timeout:600][maxsize:1000000000];(way["building"]({s},{w},{n},{e});relation["building"]["type"="multipolygon"]({s},{w},{n},{e}););out tags geom;')
    B = []
    for el in j['elements']:
        ring = None
        if el['type'] == 'way' and el.get('geometry') and len(el['geometry']) > 3: ring = [[round(q['lon'], 7), round(q['lat'], 7)] for q in el['geometry']]
        elif el['type'] == 'relation' and el.get('members'):
            o = next((m for m in el['members'] if m.get('role') == 'outer' and m.get('geometry')), None)
            if o and len(o['geometry']) > 3: ring = [[round(q['lon'], 7), round(q['lat'], 7)] for q in o['geometry']]
        if not ring: continue
        t = el.get('tags') or {}
        B.append([f"{el['type'][0]}{el['id']}", t.get('building', ''), fnum(t.get('building:levels')), fnum(t.get('height')), t.get('name', ''), ring])
    jsave(p, dict(tile=[s, w, n, e], source=ep, fetched=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), fields=['id', 'type', 'levels', 'height', 'name', 'ring'], bld=B))
    print('tile', s, w, len(B), ep, flush=True); nd += 1
    if nd >= NMAX: break
    time.sleep(3)
left = sum(1 for (s, w, n, e) in TILES if not os.path.exists(os.path.join(OD, f'tile_{s:.3f}_{w:.3f}.json.gz')))
json.dump(dict(n_tiles=len(TILES), left=left), open(os.path.join(OUT, 'osm_status.json'), 'w'))
print('osm tiles left', left, 'of', len(TILES), flush=True)
