# -*- coding: utf-8 -*-
"""표제부(out/title)·OSM(out/osm) 읽기 공용 함수."""
import os, json, glob
from common_s import D, OUT, jload, num

def lotkey(sgg, bjd, plat, bun, ji):
    return f"{sgg}-{bjd}-{'1' if str(plat).strip() in ('1', '산') else '0'}-{str(bun).zfill(4)}-{str(ji).zfill(4)}"

def load_titles():
    """→ lots{key: [item...]}, meta{code: (gu, dong, total, n_rows)}"""
    lots = {}; meta = {}
    for p in sorted(glob.glob(os.path.join(OUT, 'title', '*.json.gz'))):
        J = jload(p); F = J['fields']; code = J['code']; sgg, bjd = code[:5], code[5:]
        meta[code] = (J['gu'], J['dong'], J['total'], len(J['rows']))
        for r in J['rows']:
            it = dict(zip(F, r)); it['gu'] = J['gu']; it['dong_name'] = J['dong']; it['code'] = code
            k = lotkey(sgg, bjd, it.get('platGb') or '0', it.get('bun') or '0', it.get('ji') or '0'); it['lot'] = k
            lots.setdefault(k, []).append(it)
    return lots, meta

def is_main(it): return (it.get('mainAtch') or '') in ('주건축물', '')
def is_office_main(it): return (it.get('mainPurps') or '').strip() == '업무시설'
def is_office_any(it): return '업무' in (it.get('mainPurps') or '') or '업무' in (it.get('etcPurps') or '')
def flr(it): return num(it.get('grndFlr')) or 0

def load_osm():
    """→ list of dict(id, type, levels, height, name, ring). Geofabrik 추출본(out/osmpbf)이 있으면 그것만, 없으면 Overpass 격자(out/osm)를 id로 하나씩."""
    seen = {}
    pbf = os.path.join(OUT, 'osmpbf', 'seoul_buildings.json.gz')
    for p in ([pbf] if os.path.exists(pbf) else sorted(glob.glob(os.path.join(OUT, 'osm', '*.json.gz')))):
        J = jload(p)
        for r in J['bld']:
            if r[0] in seen: continue
            seen[r[0]] = dict(id=r[0], type=r[1], levels=r[2], height=r[3], name=r[4], ring=r[5])
    return list(seen.values())

def vcentroid(ring):   # r4 common.centroid(꼭짓점 평균, 닫는 점 제외) — 카카오 지번 결합에 쓴 점
    n = (len(ring) - 1) or 1
    return [sum(p[0] for p in ring[:n]) / n, sum(p[1] for p in ring[:n]) / n]
