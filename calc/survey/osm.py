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
GUS = sorted({d['gu'] for d in json.load(open(os.path.join(D, 'seoul_bjd.json'), encoding='utf-8'))})
OD = os.path.join(OUT, 'osm'); os.makedirs(OD, exist_ok=True)
for gu in GUS:
    p = os.path.join(OD, f'{gu}.json.gz')
    if os.path.exists(p): continue
    ql = (f'[out:json][timeout:900][maxsize:2000000000];area["ISO3166-2"="KR-11"]->.s;'
          f'rel(area.s)["boundary"="administrative"]["admin_level"="6"]["name"="{gu}"];map_to_area->.g;'
          f'(way["building"](area.g);relation["building"]["type"="multipolygon"](area.g););out tags geom;')
    j, ep = overpass(ql)
    B = []
    for el in j['elements']:
        ring = None
        if el['type'] == 'way' and el.get('geometry') and len(el['geometry']) > 3: ring = [[round(p['lon'], 7), round(p['lat'], 7)] for p in el['geometry']]
        elif el['type'] == 'relation' and el.get('members'):
            o = next((m for m in el['members'] if m.get('role') == 'outer' and m.get('geometry')), None)
            if o and len(o['geometry']) > 3: ring = [[round(p['lon'], 7), round(p['lat'], 7)] for p in o['geometry']]
        if not ring: continue
        t = el.get('tags') or {}
        B.append([f"{el['type'][0]}{el['id']}", t.get('building', ''), fnum(t.get('building:levels')), fnum(t.get('height')), t.get('name', ''), ring])
    jsave(p, dict(gu=gu, source=ep, fetched=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), fields=['id', 'type', 'levels', 'height', 'name', 'ring'], bld=B))
    print(gu, len(B), ep, flush=True)
    time.sleep(10)
print('osm done', flush=True)
