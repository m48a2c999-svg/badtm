# -*- coding: utf-8 -*-
"""⑤ 서울 업무시설 전수 조사 집계 — 모집단(대장)·대상 윤곽·평균 차폐각 분포·학위논문 707동과의 비교.
usage: python3 analyze.py b707.csv targets707.csv  → out/analysis.json (표 값), 표준 출력"""
import os, sys, json, csv, gzip, statistics as st, collections
import numpy as np
from common_s import OUT, num
from load import load_titles, is_main, is_office_any, is_office_main, flr
B7 = list(csv.DictReader(open(sys.argv[1], encoding='utf-8-sig'))) if len(sys.argv) > 1 else []
T7 = list(csv.DictReader(open(sys.argv[2], encoding='utf-8-sig'))) if len(sys.argv) > 2 else []
C1, C2 = 14.637, 22.777   # 학위논문 평균 차폐각 구간 경계(역삼 257동 3분위)

lots, meta = load_titles()
n_items = sum(len(v) for v in lots.values())
POP = [it for its in lots.values() for it in its if is_main(it) and is_office_any(it) and flr(it) >= 6]
def offi(it): return '오피스텔' in (it.get('etcPurps') or '')
def yr(it):
    s = str(it.get('useAprDay') or '').strip()
    return int(s[:4]) if len(s) >= 4 and s[:4].isdigit() and 1900 < int(s[:4]) <= 2026 else None
def fband(f): return '6~10층' if f <= 10 else ('11~20층' if f <= 20 else '21층 이상')
def dec(y): return '미상' if not y else ('1979년 이전' if y < 1980 else (f'{y // 10 * 10}년대'))
def aband(a):
    a = num(a) or 0
    return '3천 m² 미만' if a < 3000 else ('3천~1만 m²' if a < 10000 else ('1만~3만 m²' if a < 30000 else '3만 m² 이상'))
def strct(it):
    s = (it.get('strct') or '').strip()
    for k in ('철골철근콘크리트', '철근콘크리트', '철골', '조적', '목'):
        if k in s: return {'철골철근콘크리트': '철골철근콘크리트(SRC)', '철근콘크리트': '철근콘크리트(RC)', '철골': '철골(S)', '조적': '조적', '목': '목'}[k]
    return '기타·미상'
def cnt(rows, f, order=None):
    c = collections.Counter(f(r) for r in rows); ks = order or sorted(c)
    return {k: c.get(k, 0) for k in ks}

S = dict(meta=dict(n_dong=len(meta), n_title_items=n_items, n_lots=len(lots), dong_rows_short=[k for k, v in meta.items() if v[3] < v[2]]))
GU = sorted({it['gu'] for it in POP})
sets = {'A 주용도 업무시설': [it for it in POP if is_office_main(it)],
        'A1 주용도 업무시설·일반건축물': [it for it in POP if is_office_main(it) and (it.get('regstrGb') or '') == '일반'],
        'A2 주용도 업무시설·오피스텔 제외': [it for it in POP if is_office_main(it) and not offi(it)],
        'B 주용도 또는 기타 용도 업무시설(학위논문 대상 규칙)': POP}
S['pop'] = {}
for name, R in sets.items():
    ta = [num(it.get('totArea')) or 0 for it in R]
    S['pop'][name] = dict(n=len(R), tot_area_m2=round(sum(ta)), floors=cnt(R, lambda it: fband(flr(it)), ['6~10층', '11~20층', '21층 이상']),
                         floors_med=st.median([flr(it) for it in R]) if R else None, area=cnt(R, lambda it: aband(it.get('totArea')), ['3천 m² 미만', '3천~1만 m²', '1만~3만 m²', '3만 m² 이상']),
                         decade=cnt(R, lambda it: dec(yr(it)), ['1979년 이전', '1980년대', '1990년대', '2000년대', '2010년대', '2020년대', '미상']),
                         strct=cnt(R, strct), officetel=sum(1 for it in R if offi(it)), regstr=cnt(R, lambda it: it.get('regstrGb') or '미상'),
                         gu={g: sum(1 for it in R if it['gu'] == g) for g in GU})
# 대상 윤곽·평균 차폐각
tp = os.path.join(OUT, 'survey_targets.csv.gz')
if os.path.exists(tp):
    TG = list(csv.DictReader(gzip.open(tp, 'rt', encoding='utf-8-sig')))
    for r in TG: r['ob'] = float(r['obstr_deg']); r['fl'] = int(r['grndFlr'])
    def cls(v): return '적게(≤14.6°)' if v <= C1 else ('중간' if v <= C2 else '많이(>22.8°)')
    def shd(R):
        if not R: return {}
        v = [r['ob'] for r in R]; q = np.percentile(v, [25, 50, 75])
        return dict(n=len(R), med=round(float(q[1]), 1), q1=round(float(q[0]), 1), q3=round(float(q[2]), 1), cls=cnt(R, lambda r: cls(r['ob']), ['적게(≤14.6°)', '중간', '많이(>22.8°)']),
                    lt5=sum(1 for x in v if x < 5), nb_missing_med=round(float(np.median([int(r['nb_missing_h']) / max(1, int(r['nb_total'])) * 100 for r in R])), 1))
    S['shade'] = {'B 전체': shd(TG), 'A 주용도 업무시설': shd([r for r in TG if r['office_main'] == '1']),
                  'A2 주용도 업무시설·오피스텔 제외': shd([r for r in TG if r['office_main'] == '1' and '오피스텔' not in r['etcPurps']])}
    S['shade_floors'] = {k: shd([r for r in TG if fband(r['fl']) == k]) for k in ['6~10층', '11~20층', '21층 이상']}
    S['shade_gu'] = {g: shd([r for r in TG if r['gu'] == g]) for g in GU}
    S['height_src'] = cnt(TG, lambda r: r['height_src'])
    S['join'] = cnt(TG, lambda r: r['join'])
    # 707동 대조
    if B7:
        o7 = {r['key'] if r['key'].startswith(('w', 'r')) else None: r for r in B7}
        idmap = {r['id']: (r['osm_id_area4'] or r['osm_id']) for r in T7}
        k7 = {}
        for r in T7: k7[r['osm_id']] = r; k7[r.get('osm_id_area4') or r['osm_id']] = r
        in7 = [r for r in TG if r['osm_id'] in k7]
        S['v707'] = dict(n_707=len(T7), found_as_target=len({k7[r['osm_id']]['id'] for r in in7}),
                         thesis=dict(floors=cnt(T7, lambda r: fband(int(r['floors'])), ['6~10층', '11~20층', '21층 이상']),
                                     decade=cnt(T7, lambda r: dec(int(float(r['approval_year']))) if r['approval_year'] else '미상', ['1979년 이전', '1980년대', '1990년대', '2000년대', '2010년대', '2020년대', '미상']),
                                     cls=cnt(T7, lambda r: cls(float(r['obstruction_deg'])), ['적게(≤14.6°)', '중간', '많이(>22.8°)']),
                                     obstr_med=round(float(np.median([float(r['obstruction_deg']) for r in T7])), 1), floors_med=st.median([int(r['floors']) for r in T7])))
        miss = [r for r in T7 if not r['approval_year']]
        fill = {}
        for r in miss:
            m = [x for x in TG if x['osm_id'] in (r['osm_id'], r.get('osm_id_area4'))]
            fill[r['id']] = dict(name=r['name'], useAprDay=m[0]['useAprDay'] if m else '', lot=m[0]['lot'] if m else '', bldNm=m[0]['bldNm'] if m else '')
        S['v707']['approval_fill'] = fill
ssp = os.path.join(OUT, 'shade_summary.json')
if os.path.exists(ssp):
    SS = json.load(open(ssp, encoding='utf-8')); S['v707_check'] = SS.get('v707', {}); S['shade_run'] = {k: v for k, v in SS.items() if k != 'v707'}
gsp = os.path.join(OUT, 'geo_status.json')
if os.path.exists(gsp): S['geo_status'] = json.load(open(gsp, encoding='utf-8'))
json.dump(S, open(os.path.join(OUT, 'analysis.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({k: (v if k != 'shade_gu' else '...') for k, v in S.items()}, ensure_ascii=False, indent=1)[:6000])
