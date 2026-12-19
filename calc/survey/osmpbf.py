# -*- coding: utf-8 -*-
"""② OpenStreetMap 건물 윤곽 — Geofabrik 대한민국 추출본(PBF)에서 서울 범위(37.41~37.72N, 126.73~127.27E)의 건물만 꺼냄.
Overpass 격자 질의(osm.py)보다 빠르고 공용 서버에 부담을 주지 않는다. 항목은 osm.py와 같다(id, 유형, 층수, 높이, 이름, 바깥 고리).
usage: python3 osmpbf.py building.pbf  → out/osmpbf/seoul_buildings.json.gz"""
import os, sys, time
import osmium
from common_s import OUT, jsave
def fnum(v):
    try: return float(str(v).replace('m', '').strip())
    except Exception: return None
class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__(); self.B = []
    def area(self, a):
        t = a.tags
        if 'building' not in t: return
        try:
            ring = next(iter(a.outer_rings()))
            pts = [[round(n.lon, 7), round(n.lat, 7)] for n in ring]
        except Exception: return
        if len(pts) < 4: return
        oid = ('w' if a.from_way() else 'r') + str(a.orig_id())
        self.B.append([oid, t.get('building', ''), fnum(t.get('building:levels')), fnum(t.get('height')), t.get('name', ''), pts])
h = H(); h.apply_file(sys.argv[1], locations=True)
od = os.path.join(OUT, 'osmpbf'); os.makedirs(od, exist_ok=True)
src = os.environ.get('PBF_SRC', 'https://download.geofabrik.de/asia/south-korea-latest.osm.pbf'); ts = os.environ.get('PBF_TS', '')
jsave(os.path.join(od, 'seoul_buildings.json.gz'), dict(source=src, osm_timestamp=ts, fetched=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()),
                                                       bbox=[37.41, 126.73, 37.72, 127.27], fields=['id', 'type', 'levels', 'height', 'name', 'ring'], bld=h.B))
print('buildings', len(h.B), 'levels', sum(1 for b in h.B if b[2]), 'height', sum(1 for b in h.B if b[3]), flush=True)
