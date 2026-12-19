# -*- coding: utf-8 -*-
"""④ 서울 업무시설 전수 조사 — 대상 윤곽 짝짓기·높이·평균 차폐각 (학위논문 r4 select_r4.py와 같은 정의)
 - 모집단(대장): 표제부 주건축물 가운데 주용도 또는 기타 용도에 업무시설이 있고 지상 6층 이상(주용도 업무시설만 따로 표시).
 - 대상 윤곽: 대상 지번의 지번 좌표(카카오 주소 검색)와, 윤곽 중심 좌표→지번(카카오 좌표→주소, r4 캐시 재사용)으로 같은 지번에 결합된
   OpenStreetMap 윤곽을 r4 match_lot(헝가리안 방법, 같은 비용식)으로 주건축물과 짝짓는다. 지번 결합이 없는 윤곽은 지번 좌표를 품은 윤곽(가중 0.5),
   지번 좌표 25 m 안 윤곽(가중 1.0)을 후보로 둔다.
 - 높이: r4 h_rule(대장 높이 > OSM 높이 > 대장 층수×3.6 > OSM 층수×3.6, 층당 2.4~7.0 m). 주변 윤곽은 지번의 연면적 최대 주건축물('nb' 규칙).
 - 평균 차폐각: 대상 윤곽 중심(중간 높이)에서 350 m 안 윤곽 중심의 16방위 최대 앙각 평균(0 미만은 0).
usage: python3 shade.py   → out/survey_targets.csv.gz, out/survey_pop.csv.gz, out/survey_707.csv, out/shade_summary.json"""
import os, sys, json, math, csv, gzip, glob, time, collections
import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree
from common_s import D, OUT, jload, num
from load import load_titles, load_osm, is_main, is_office_any, is_office_main, flr, vcentroid, lotkey
T0 = time.time()
REF = sys.argv[1] if len(sys.argv) > 1 else ''   # targets707.csv 경로(검증용, 선택)
R4C = ''   # (r4 카카오 캐시는 쓰지 않음: 카카오 응답의 별도 저장·재사용 금지)

# ---------- r4 규칙 그대로 ----------
def mains(items): return [i for i in items if (i.get('mainAtch') or '') in ('주건축물', '')] or []
def best_item(items):
    m = mains(items) or items
    return max(m, key=lambda i: num(i.get('totArea')) or 0) if m else None
def h_rule(it, b, part=None):
    ih = num(it.get('heit')) if it else None; ih = ih if ih and ih > 0 else None
    fl = num(it.get('grndFlr')) if it else None; fl = fl if fl and fl > 0 else None
    oh = b.get('height') if b.get('height') and b['height'] > 0 else None; ol = b.get('levels') if b.get('levels') and b['levels'] > 0 else None
    def ok(v, ref): return v and (ref is None or 2.4 <= v / ref <= 7.0)
    if part in (None, 'nb'):
        ref = fl or ol
        for v, s in ((ih if ok(ih, ref) else None, '대장 높이'), (oh if ok(oh, ref) else None, 'OSM 높이'), (fl and fl * 3.6, '대장 층수×3.6'), (ol and ol * 3.6, 'OSM 층수×3.6')):
            if v: return float(v), s
    elif part == 'single':
        for v, s in ((oh if ok(oh, ol) else None, 'OSM 높이(부분 윤곽)'), (ol and ol * 3.6, 'OSM 층수×3.6(부분 윤곽)'), (ih if ok(ih, fl) else None, '대장 높이(부분 윤곽)'), (fl and fl * 3.6, '대장 층수×3.6(부분 윤곽)')):
            if v: return float(v), s
    else:
        for v, s in ((oh if ok(oh, ol) else None, 'OSM 높이'), (ol and ol * 3.6, 'OSM 층수×3.6')):
            if v: return float(v), s
    return None, '없음'
JOINW = {'centroid': 0.0, 'inner_point': 0.5, 'bun_search': 1.0}
NONBLD = {'roof', 'carport', 'canopy', 'construction', 'ruins', 'bridge', 'grandstand', 'shed', 'hut', 'kiosk', 'toilets', 'garage', 'garages', 'container', 'tent', 'parking', 'parkingbuilding'}
def _norm(x): return ''.join(ch for ch in str(x or '').lower() if ch.isalnum())
def match_lot(outs, items):
    if not items or not outs: return {}
    how = 'single' if len(items) == 1 else 'hungarian'
    Cm = np.full((len(outs), len(items)), 99.0)
    for i, (bid, fp, lv, jn, nm) in enumerate(outs):
        for j, it in enumerate(items):
            aa = num(it.get('archArea')); fl = num(it.get('grndFlr'))
            if not (aa and aa > 0):
                va = num(it.get('vlRatEstmTotArea')); ta = num(it.get('totArea')); ug = num(it.get('ugrndFlr')) or 0
                aa = (va / fl) if va and fl else ((ta / (fl + ug)) if ta and fl else None)
            if not fp: continue
            if aa and aa > 0:
                r = fp / aa
                if not (1 / 3 <= r <= 3): continue
                ca = abs(math.log(r))
            else: ca = 0.5
            c = ca + (abs(math.log(lv / fl)) if lv and fl and lv > 0 and fl > 0 else 0.3) + JOINW.get(jn, 1.0)
            a, b_ = _norm(nm), _norm(f"{it.get('bldNm') or ''}{it.get('dongNm') or ''}")
            if a and b_ and (a in b_ or b_ in a): c -= 0.5
            Cm[i, j] = max(0.0, c)
    ri, ci = linear_sum_assignment(Cm)
    res = {outs[i][0]: (items[j], how, round(float(Cm[i, j]), 3)) for i, j in zip(ri, ci) if Cm[i, j] < 99}
    if not res:
        bj = min(JOINW.get(o[3], 1.0) for o in outs)
        o = max([o for o in outs if JOINW.get(o[3], 1.0) == bj], key=lambda o: o[1]); it = best_item(items); aa = num(it.get('archArea')) or ((num(it.get('vlRatEstmTotArea')) or 0) / (num(it.get('grndFlr')) or 1)) or None
        if not (aa and aa > 0 and o[1] / aa < 0.2): res = {o[0]: (it, 'fallback_best', None)}
    return res

# ---------- 자료 ----------
lots, meta = load_titles()
B = load_osm(); byid = {b['id']: b for b in B}
lat0, lon0 = 37.55, 126.99; kx = 111320 * math.cos(math.radians(lat0)); ky = 110574
def to_m(lon, lat): return ((lon - lon0) * kx, (lat - lat0) * ky)
poly = {}; fpa = {}; cen = {}
for b in B:
    p = np.array([to_m(x, y) for x, y in b['ring']])
    if len(p) >= 4 and np.allclose(p[0], p[-1]): p = p[:-1]
    poly[b['id']] = p
    x, y = p[:, 0], p[:, 1]; a = np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)); fpa[b['id']] = 0.5 * abs(a)
    if abs(a) < 1e-9: cen[b['id']] = p.mean(axis=0)
    else:
        cen[b['id']] = np.array([np.sum((x + np.roll(x, -1)) * (x * np.roll(y, -1) - np.roll(x, -1) * y)) / (3 * a), np.sum((y + np.roll(y, -1)) * (x * np.roll(y, -1) - np.roll(x, -1) * y)) / (3 * a)])
ids = [b['id'] for b in B if len(poly[b['id']]) >= 3]
AC = np.array([cen[i] for i in ids]); tree = cKDTree(AC)
print('titles lots', len(lots), 'osm', len(B), f'{time.time()-T0:.0f}s', flush=True)

# 윤곽 → 지번 (카카오 좌표→주소: geo_nb, r4 캐시)
FL = {}
GD = os.environ.get('GEO_DIR', '/tmp/geo')   # 카카오 결합 결과(작업 안 임시 폴더, 저장소에 올리지 않음)
N = jload(os.path.join(GD, 'geo_nb.json.gz'), {}) or {}
for bid, v in N.items():
    if v: FL[bid] = (v.split('|')[0], 'nb')
if R4C and os.path.exists(R4C):
    C4 = json.load(open(R4C, encoding='utf-8')); pts = []; keys = []
    for k, v in C4.items():
        if k.startswith('k:') and isinstance(v, dict) and v.get('ok') and v.get('sgg'):
            lo, la = map(float, k[2:].split(',')); pts.append(to_m(lo, la)); keys.append(lotkey(v['sgg'], v['bjd'], v.get('plat', '0'), v['bun'], v['ji']))
    if pts:
        t4 = cKDTree(np.array(pts)); n4 = 0
        for b in B:
            if b['id'] in FL: continue
            vc = vcentroid(b['ring']); d, j = t4.query(to_m(*vc))
            if d <= 1.0: FL[b['id']] = (keys[j], 'r4cache'); n4 += 1
        print('r4 cache reused', n4, flush=True)
G = jload(os.path.join(GD, 'geo_tgt.json.gz'), {}) or {}
# 앞선 작업에서 짝지어진 대상(파생 결과: 지번 ↔ OSM id)은 같은 지번 결합으로 이어 씀
TP0 = os.path.join(OUT, 'survey_targets.csv.gz'); nprev = 0; PREV_LOT = {}
if os.path.exists(TP0):
    for r in csv.DictReader(gzip.open(TP0, 'rt', encoding='utf-8-sig')):
        if r['osm_id'] not in FL and r['osm_id'] in byid: FL[r['osm_id']] = (r['lot'], 'prev'); nprev += 1; PREV_LOT.setdefault(r['lot'], []).append(r)
    print('previous target matches reused', nprev, flush=True)

# ---------- 모집단(대장) ----------
POP = []
for k, its in lots.items():
    for it in its:
        if is_main(it) and is_office_any(it) and flr(it) >= 6: POP.append(it)
tgt_lots = sorted({it['lot'] for it in POP}); TSET = set(tgt_lots)
print('pop items', len(POP), 'lots', len(tgt_lots), 'geocoded', sum(1 for k in tgt_lots if G.get(k)), flush=True)

# ---------- 대상 지번의 윤곽 짝짓기 ----------
by_lot = {}
for bid, (lk, src) in FL.items(): by_lot.setdefault(lk, []).append(bid)
def inside(pt, p):
    x, y = pt; c = False; n = len(p)
    for i in range(n):
        x1, y1 = p[i]; x2, y2 = p[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1: c = not c
    return c
M = {}; LOTMETHOD = {}
for k in tgt_lots:
    its = mains(lots[k]); outs = {}
    if k in PREV_LOT:   # 앞선 작업에서 짝지어진 지번: 같은 윤곽–표제부(관리번호) 짝을 그대로
        bym = {str(it.get('mgm') or it.get('mgmBldrgstPk') or ''): it for it in lots[k]}
        for r in PREV_LOT[k]:
            it = bym.get(r['mgm'])
            if it: M[r['osm_id']] = (k, it, r['match'], num(r['match_cost']), r['join'])
        LOTMETHOD[k] = ['prev']; continue
    for bid in by_lot.get(k, []):
        if (byid[bid].get('type') or '') not in NONBLD: outs[bid] = 'centroid'
    g = G.get(k)
    if g:
        P = np.array(to_m(g['x'], g['y']))
        for j in tree.query_ball_point(P, 120):
            bid = ids[j]
            if bid in outs or (byid[bid].get('type') or '') in NONBLD: continue
            if bid in FL and FL[bid][0] != k: continue   # 다른 지번에 결합된 윤곽은 쓰지 않음
            if inside(P, poly[bid]): outs[bid] = 'inner_point'
            elif np.min(np.linalg.norm(poly[bid] - P, axis=1)) <= 25 or np.linalg.norm(cen[bid] - P) <= 25: outs[bid] = 'bun_search'
    LOTMETHOD[k] = sorted(set(outs.values()))
    res = match_lot([(b, fpa[b], byid[b].get('levels'), jn, byid[b].get('name')) for b, jn in outs.items()], its)
    for bid, (it, how, cost) in res.items():
        if bid in M and (M[bid][3] is None or (cost is not None and M[bid][3] <= cost)): continue
        M[bid] = (k, it, how, cost, outs[bid])
print('matched footprints', len(M), f'{time.time()-T0:.0f}s', flush=True)

# ---------- 높이 ----------
NBP = os.path.join(OUT, 'survey_nbh.csv.gz')   # 앞선 작업의 파생 결과(OSM id → 대장 기준 높이). 카카오 응답은 들어 있지 않음
NBH0 = {r['osm_id']: (num(r['height_m']), r['height_src']) for r in csv.DictReader(gzip.open(NBP, 'rt', encoding='utf-8-sig'))} if os.path.exists(NBP) else {}
H = {}; HS = {}
for b in B:
    i = b['id']
    if i in M: h, s = h_rule(M[i][1], b)
    elif i in FL and FL[i][0] in lots:
        lk = FL[i][0]; its = mains(lots[lk])
        if lk in TSET:   # 대상 지번의 짝 없는 부분 윤곽
            h, s = h_rule(its[0] if len(its) == 1 else None, b, 'single' if len(its) == 1 else 'multi')
        else: h, s = h_rule(best_item(lots[lk]), b, 'nb')
    elif i not in FL and i in NBH0:   # 이번에 묻지 않은 윤곽: 앞선 작업에서 정한 높이
        h, s = NBH0[i]
        if not h: h, s = h_rule(None, b, 'nb')
    else: h, s = h_rule(None, b, 'nb')
    H[i] = h; HS[i] = s
AH = np.array([H[i] if H[i] else np.nan for i in ids])

def obstr(c, Hh):
    js = tree.query_ball_point(c, 350); sect = np.zeros(16); miss = 0; tot = 0
    if js:
        J = np.array(js); d = np.linalg.norm(AC[J] - c, axis=1); m = d > 1; J = J[m]; d = d[m]; tot = len(J)
        h = AH[J]; ok = ~np.isnan(h); miss = int((~ok).sum()); J = J[ok]; d = d[ok]; h = h[ok]
        if len(J):
            el = np.degrees(np.arctan2(h - Hh / 2, d)); az = (np.degrees(np.arctan2(AC[J][:, 1] - c[1], AC[J][:, 0] - c[0])) + 360) % 360
            q = (az // 22.5).astype(int) % 16
            for s in range(16):
                mm = q == s
                if mm.any(): sect[s] = max(0.0, el[mm].max())
    return float(np.mean(np.clip(sect, 0, None))), miss, tot

# ---------- 대상 건물 ----------
rows = []
for bid, (k, it, how, cost, jn) in M.items():
    if not (is_office_any(it) and flr(it) >= 6): continue
    Hh = H[bid]
    if not Hh: continue
    ob, miss, tot = obstr(cen[bid], Hh)
    lo, la = cen[bid][0] / kx + lon0, cen[bid][1] / ky + lat0
    rows.append(dict(lot=k, gu=it['gu'], dong=it['dong_name'], bldNm=it.get('bldNm', ''), dongNm=it.get('dongNm', ''), mgm=it.get('mgmBldrgstPk', it.get('mgm', '')),
                     mainPurps=it.get('mainPurps', ''), etcPurps=(it.get('etcPurps') or '')[:60], office_main=int(is_office_main(it)), regstrKind=it.get('regstrKindCdNm', it.get('regstrKind', '')), regstrGb=it.get('regstrGb', ''),
                     grndFlr=int(flr(it)), ugrndFlr=it.get('ugrndFlr', ''), totArea=it.get('totArea', ''), vlRatEstmTotArea=it.get('vlRatEstmTotArea', ''), archArea=it.get('archArea', ''),
                     heit=it.get('heit', ''), useAprDay=it.get('useAprDay', ''), strct=it.get('strct', ''), osm_id=bid, fp_area=round(fpa[bid], 1), height_m=round(Hh, 1), height_src=HS[bid],
                     obstr_deg=round(ob, 2), nb_total=tot, nb_missing_h=miss, join=jn, match=how, match_cost=cost if cost is not None else '', lat=round(la, 6), lon=round(lo, 6)))
print('targets with footprint', len(rows), f'{time.time()-T0:.0f}s', flush=True)
def wcsv(path, R, gz=True):
    if not R: return
    f = gzip.open(path, 'wt', encoding='utf-8-sig', newline='') if gz else open(path, 'w', encoding='utf-8-sig', newline='')
    ks = list(dict.fromkeys(k for r in R for k in r)); w = csv.DictWriter(f, fieldnames=ks); w.writeheader(); w.writerows(R); f.close()
wcsv(os.path.join(OUT, 'survey_targets.csv.gz'), rows)
matched_items = {id(M[b][1]) for b in M}
PR = [dict(lot=it['lot'], gu=it['gu'], dong=it['dong_name'], bldNm=it.get('bldNm', ''), dongNm=it.get('dongNm', ''), mainPurps=it.get('mainPurps', ''), etcPurps=(it.get('etcPurps') or '')[:60],
           office_main=int(is_office_main(it)), regstrKind=it.get('regstrKindCdNm', it.get('regstrKind', '')), regstrGb=it.get('regstrGb', ''), grndFlr=int(flr(it)), ugrndFlr=it.get('ugrndFlr', ''), totArea=it.get('totArea', ''),
           vlRatEstmTotArea=it.get('vlRatEstmTotArea', ''), heit=it.get('heit', ''), useAprDay=it.get('useAprDay', ''), strct=it.get('strct', ''), geocoded=int(bool(G.get(it['lot']))),
           footprint=int(id(it) in matched_items)) for it in POP]
wcsv(os.path.join(OUT, 'survey_pop.csv.gz'), PR)

NBH = dict(NBH0)
for i in FL:
    if FL[i][1] != 'prev' or i not in NBH: NBH[i] = (H.get(i), HS.get(i, ''))
NR = [dict(osm_id=k, height_m=round(v[0], 1) if v[0] else '', height_src=v[1]) for k, v in sorted(NBH.items())]
wcsv(NBP, NR)
# ---------- 학위논문 707동 대조 ----------
S = dict(n_pop_items=len(POP), n_pop_lots=len(tgt_lots), n_geocoded=sum(1 for k in tgt_lots if G.get(k)), n_targets=len(rows), n_osm=len(B),
         fp_lot_sources={s: sum(1 for v in FL.values() if v[1] == s) for s in ('nb', 'r4cache', 'prev')}, nbh_prev=len(NBH0), nbh_now=len(NBH),
         height_src_all=dict(collections.Counter(HS.values())))
if REF and os.path.exists(REF):
    T7 = list(csv.DictReader(open(REF, encoding='utf-8-sig')))
    tg = {r['osm_id']: r for r in rows}; out7 = []
    for r in T7:
        oid = r['osm_id'] if r['osm_id'][:1] in 'wr' else ('w' + r['osm_id'])
        e = dict(id=r['id'], osm_id=oid, thesis_obstr=num(r['obstruction_deg']), thesis_h=num(r['height_m']), floors=r['floors'], in_osm=int(oid in byid), survey_target=int(oid in tg))
        if oid in byid:
            ob_t, _, _ = obstr(cen[oid], num(r['height_m']) or H.get(oid) or 0)   # 논문의 대상 높이 + 이번 주변 높이
            e.update(new_obstr_thesis_h=round(ob_t, 2), new_h=round(H[oid], 1) if H.get(oid) else '', new_h_src=HS.get(oid, ''))
            if H.get(oid): e['new_obstr'] = round(obstr(cen[oid], H[oid])[0], 2)
        if oid in tg: e.update(survey_obstr=tg[oid]['obstr_deg'], survey_lot=tg[oid]['lot'], survey_mainPurps=tg[oid]['mainPurps'])
        out7.append(e)
    wcsv(os.path.join(OUT, 'survey_707.csv'), out7, gz=False)
    from scipy.stats import spearmanr
    P = [(e['thesis_obstr'], e['new_obstr_thesis_h']) for e in out7 if e.get('new_obstr_thesis_h') is not None and e['thesis_obstr'] is not None]
    if P:
        a, b_ = np.array(P).T; dif = b_ - a
        def cls(v): return 0 if v <= 14.637 else (1 if v <= 22.777 else 2)
        S['v707'] = dict(n=len(P), in_osm=sum(e['in_osm'] for e in out7), survey_target=sum(e['survey_target'] for e in out7), spearman=round(float(spearmanr(a, b_)[0]), 4),
                         diff_median=round(float(np.median(dif)), 3), diff_abs_p50=round(float(np.median(np.abs(dif))), 3), diff_abs_p90=round(float(np.percentile(np.abs(dif), 90)), 3),
                         same_tertile=round(float(np.mean([cls(x) == cls(y) for x, y in P])), 4))
json.dump(S, open(os.path.join(OUT, 'shade_summary.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(S, ensure_ascii=False), f'{time.time()-T0:.0f}s', flush=True)
