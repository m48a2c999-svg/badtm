# -*- coding: utf-8 -*-
"""707동 통합 자료: 역삼 257동(research.sqlite, calc7, 결과 브랜치) + 네 지역 591동 중 역삼과 겹치지 않는 450동(buildings4.csv, red_r4*.json).
겹치는 141동은 역삼 계산값을 쓴다(역삼 257동의 모든 조건이 같은 계산 체계로 있음). 비교용으로 겹침 141동의 강남 계산값도 따로 남긴다.
출력: b707.csv (건물 1행), meta.json"""
import os, json, gzip, sqlite3, csv, math, statistics as st
S = '/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad'
O = S + '/u707'
DB = '/home/claude/badtm/data/db/research.sqlite'
ALT = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
KIN = ['S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
RED_TAG = {'S1': 'S1c', 'F0': 'F0c', 'LH_F0': 'LH_F0c', 'VF_F0': 'VF_F0c', 'S3': 'S3@c', 'LH_C': 'LH_C@c', 'VF_C': 'VF_C@c',
           'BT_T300': 'BT_T300c', 'LT_T300': 'LT_T300c', 'PK': 'PKY@c'}
RED_NS = {'S1': 'S1@ns', 'F0': 'F0@ns', 'LH_F0': 'LH_F0@ns', 'VF_F0': 'VF_F0@ns', 'S3': 'S3@ns', 'LH_C': 'LH_C@ns', 'VF_C': 'VF_C@ns',
          'BT_T300': 'BT_T300@ns', 'LT_T300': 'LT_T300@ns', 'PK': 'PKY@ns'}
COOLP = {'S3': 'SC@c', 'LH_C': 'LH_CS@c', 'VF_C': 'VF_CS@c', 'PK': 'PKS@c'}   # 냉방 기간(5~9월) 작동
YEAR = {'BT_T300': 'BT_T300__Y@c', 'LT_T300': 'LT_T300__Y@c'}              # 일사량 기준 제어 연중 작동
AREA = {'도심': 'cbd', '강남': 'gbd', '여의도': 'ybd', '마포': 'mpo'}
c = sqlite3.connect(DB)
T = [dict(zip([d[0] for d in c.execute('select * from targets707').description], r)) for r in c.execute('select * from targets707')]
osm2sim = {r[0]: r[1] for r in c.execute('select osm_id, sim_name from buildings')}
B257 = {r[0]: dict(zip(['sim', 'floors', 'fp', 'obstr'], r)) for r in c.execute('select sim_name, floors, footprint_model_m2, obstruction_deg from buildings')}

def pct(x, x0): return (x / x0 - 1) * 100

# ---- 257: 차폐 포함·제외, 연중 작동 ----
R = {}
for sim, cond, tag, EUI, pk, udi, pmv, heat, cool, light in c.execute('select sim_name,cond,tag,EUI,peak_kW,UDI,PMV_ok,heat,cool,light from results_257_cond'):
    R[(sim, cond, tag)] = dict(EUI=EUI, pk=pk, udi=udi, pmv=pmv, heat=heat, cool=cool, light=light)
C7 = {}
for r in csv.DictReader(open(S + '/kr1206/calc7/calc7_buildings.csv')):
    C7[(r['sim_name'], r['alt'])] = {k: float(r[k]) for k in ('EUI', 'el', 'gas', 'cert_e', 'cert_g', 'drive', 'area')}
# 257 구동 전력: drive_257(입면별 창 면적·작동 횟수)로 식 (4-1) 다시 계산
DRV = {}; MV257 = {}
for sim, tag, fac, wa, nt, nl, A in c.execute('select sim_name,tag,facade,win_area_m2,tilt_moves,lift_moves,floor_area_m2 from drive_257'):
    Nm = wa / 6.0
    d = DRV.setdefault((sim, tag), [0.0, 0.0, A])
    d[0] += Nm * 110.0 * (nt * 2.0 + nl * 30.0) / 3.6e6
    d[1] += Nm
    m = MV257.setdefault((sim, tag), [0.0, 0.0, 0.0]); m[0] += wa * nt; m[1] += wa * nl; m[2] += wa
RS = {(r[0], r[1]): r[2:] for r in c.execute('select sim_name,tag,dEUI_pct,dpeak_pct,dUDI_pp,dPMV_pp from results_257')}
CP = json.load(open(O + '/cp257_have.json')); F0D = json.load(open(O + '/f0d257.json'))
if os.path.exists(O + '/cp257_res8.json'):
    CP.update(json.load(open(O + '/cp257_res8.json')))

# ---- 591: buildings4.csv + red ----
RED = {}
for reg in ('cbd', 'gbd', 'ybd', 'mpo'):
    RED[reg] = json.load(gzip.open(f'{S}/r4/pred/red_r4{reg}.json.gz'))['buildings']
DRV4 = {}
for reg in ('cbd', 'gbd', 'ybd', 'mpo'):
    for r in csv.DictReader(open(f'{O}/drive_bld_{reg}.csv')):
        DRV4[(reg, r['osm'], r['alt'])] = {p: float(r[f'ed_{p}']) for p in ('0.0', '0.5', '1.0')} | {'op': float(r['op']), 'mvt': float(r['n_tilt']), 'mvl': float(r['n_lift'])}

def eu_prim(eu):
    el = eu['Electricity:Facility']; g = eu['NaturalGas:Facility']
    ce = eu['Cooling:Electricity'] + eu['InteriorLights:Electricity'] + eu['Fans:Electricity'] + eu['Pumps:Electricity'] + eu['HeatRejection:Electricity']
    cg = eu['Heating:NaturalGas'] + eu['WaterSystems:NaturalGas']
    return el, g, ce, cg

rows = []
for t in T:
    rec = dict(id=t['id'], region=t['area'], obstr=t['obstruction_deg'], oclass=t['obstruction_class'], floors=t['floors'], area=t['model_area_m2'])
    if t['dataset'].startswith('역삼'):
        sim = osm2sim[t['osm_id']]; rec['src'] = 'Y'; rec['key'] = sim; rec['overlap'] = 1 if t['osm_id_area4'] else 0
        rec['fp'] = B257[sim]['fp']; rec['obstr_db'] = B257[sim]['obstr']
        b = R[(sim, '차폐 포함', 'S1')]; bn = R[(sim, '차폐 제외', 'S1')]
        rec.update(EUI0=b['EUI'], pk0=b['pk'], udi0=b['udi'], pmv0=b['pmv'], EUI0_ns=bn['EUI'], udi0_ns=bn['udi'],
                   heat0=b['heat'], cool0=b['cool'], light0=b['light'], area_c7=C7[(sim, 'S1')]['area'])
        for a in ALT:
            x = R[(sim, '차폐 포함', a)]; xn = R[(sim, '차폐 제외', a)]
            for k in ('heat', 'cool', 'light'): rec[f'd{k}_{a}_ns'] = xn[k] - bn[k]
            rec[f'dother_{a}_ns'] = (xn['EUI'] - bn['EUI']) - sum(xn[k] - bn[k] for k in ('heat', 'cool', 'light'))
            rec[f'dE_{a}'], rec[f'dP_{a}'], rec[f'dU_{a}'], rec[f'dT_{a}'] = RS[(sim, a)]   # 원고 표 5-2와 같은 저장값
            rec[f'dE_{a}_ns'] = pct(xn['EUI'], bn['EUI']); rec[f'dP_{a}_ns'] = pct(xn['pk'], bn['pk'])
            for k in ('heat', 'cool', 'light'): rec[f'd{k}_{a}'] = x[k] - b[k]
            rec[f'dother_{a}'] = (x['EUI'] - b['EUI']) - sum(x[k] - b[k] for k in ('heat', 'cool', 'light'))
        for a in ('BT_T300', 'LT_T300'):
            x = R.get((sim, '차폐 포함(연중 작동)', a))
            if x: rec[f'dEy_{a}'] = pct(x['EUI'], b['EUI']); rec[f'dPy_{a}'] = pct(x['pk'], b['pk']); rec[f'dUy_{a}'] = x['udi'] - b['udi']; rec[f'dheaty_{a}'] = x['heat'] - b['heat']; rec[f'dEyabs_{a}'] = x['EUI'] - b['EUI']
        for a, tg in COOLP.items():
            x = CP.get(f'{sim}|{tg}')
            if x: rec[f'dEc_{a}'] = pct(x['EUI'], b['EUI']); rec[f'dPc_{a}'] = pct(x['peak_kW'], b['pk']); rec[f'dUc_{a}'] = x['UDI'] - b['udi']
        rec['dEn_F0'] = pct(F0D[sim]['EUI'], b['EUI'])
        c0 = C7[(sim, 'S1')]
        rec['pe0'] = 2.75 * c0['el'] + 1.1 * c0['gas']; rec['ce0'] = 2.75 * c0['cert_e'] + 1.1 * c0['cert_g']
        for a in ALT:
            x = C7[(sim, a)]
            rec[f'pE_{a}'] = pct(2.75 * x['el'] + 1.1 * x['gas'], rec['pe0'])
            rec[f'cE_{a}'] = pct(2.75 * x['cert_e'] + 1.1 * x['cert_g'], rec['ce0'])
        for a in KIN:
            dv = DRV.get((sim, a))
            if dv:
                op, Nm, A = dv
                for p in (0.0, 0.5, 1.0): rec[f'drv{p}_{a}'] = (op + Nm * p * 8.76) / A
                rec[f'pEd_{a}'] = pct(2.75 * (C7[(sim, a)]['el'] + rec[f'drv0.5_{a}']) + 1.1 * C7[(sim, a)]['gas'], rec['pe0'])
                m = MV257[(sim, a)]; rec[f'mvt_{a}'] = m[0] / m[2]; rec[f'mvl_{a}'] = m[1] / m[2]
    else:
        reg = AREA[t['area']]; osm = t['osm_id']; rec['src'] = 'A4'; rec['key'] = f'{reg}|{osm}'; rec['overlap'] = 0
        v = RED[reg][osm]; b = v['S1c']; bn = v['S1@ns']
        m = b['meta']; rec['fp'] = float(m['Lx']) * float(m['Ly']) if m.get('Lx') else None
        rec.update(EUI0=b['EUI'], pk0=b['peak_kW'], udi0=b['UDI'], pmv0=b['PMV_ok'], EUI0_ns=bn['EUI'], udi0_ns=bn['UDI'])
        e0 = b['eu']; en0 = bn['eu']
        rec.update(heat0=e0['Heating:NaturalGas'], cool0=e0['Cooling:Electricity'], light0=e0['InteriorLights:Electricity'],
                   fpt0=e0['Fans:Electricity'] + e0['Pumps:Electricity'] + e0['HeatRejection:Electricity'], area_red=b['area'])
        for a in ALT:
            x = v[RED_TAG[a]]; xn = v[RED_NS[a]]
            rec[f'dE_{a}'] = pct(x['EUI'], b['EUI']); rec[f'dP_{a}'] = pct(x['peak_kW'], b['peak_kW'])
            rec[f'dU_{a}'] = x['UDI'] - b['UDI']; rec[f'dT_{a}'] = x['PMV_ok'] - b['PMV_ok']
            rec[f'dE_{a}_ns'] = pct(xn['EUI'], bn['EUI']); rec[f'dP_{a}_ns'] = pct(xn['peak_kW'], bn['peak_kW'])
            e = x['eu']
            rec[f'dheat_{a}'] = e['Heating:NaturalGas'] - e0['Heating:NaturalGas']
            rec[f'dcool_{a}'] = e['Cooling:Electricity'] - e0['Cooling:Electricity']
            rec[f'dlight_{a}'] = e['InteriorLights:Electricity'] - e0['InteriorLights:Electricity']
            rec[f'dother_{a}'] = (x['EUI'] - b['EUI']) - rec[f'dheat_{a}'] - rec[f'dcool_{a}'] - rec[f'dlight_{a}']
            en = xn['eu']
            rec[f'dheat_{a}_ns'] = en['Heating:NaturalGas'] - en0['Heating:NaturalGas']
            rec[f'dcool_{a}_ns'] = en['Cooling:Electricity'] - en0['Cooling:Electricity']
            rec[f'dlight_{a}_ns'] = en['InteriorLights:Electricity'] - en0['InteriorLights:Electricity']
            rec[f'dother_{a}_ns'] = (xn['EUI'] - bn['EUI']) - rec[f'dheat_{a}_ns'] - rec[f'dcool_{a}_ns'] - rec[f'dlight_{a}_ns']
        for a, tg in YEAR.items():
            x = v.get(tg)
            if x: rec[f'dEy_{a}'] = pct(x['EUI'], b['EUI']); rec[f'dPy_{a}'] = pct(x['peak_kW'], b['peak_kW']); rec[f'dUy_{a}'] = x['UDI'] - b['UDI']; rec[f'dheaty_{a}'] = x['eu']['Heating:NaturalGas'] - e0['Heating:NaturalGas']; rec[f'dEyabs_{a}'] = x['EUI'] - b['EUI']
        for a, tg in COOLP.items():
            x = v.get(tg)
            if x: rec[f'dEc_{a}'] = pct(x['EUI'], b['EUI']); rec[f'dPc_{a}'] = pct(x['peak_kW'], b['peak_kW']); rec[f'dUc_{a}'] = x['UDI'] - b['UDI']
        if 'F0D@c' in v: rec['dEn_F0'] = pct(v['F0D@c']['EUI'], b['EUI'])
        el0, g0, ce0, cg0 = eu_prim(e0)
        rec['pe0'] = 2.75 * el0 + 1.1 * g0; rec['ce0'] = 2.75 * ce0 + 1.1 * cg0
        for a in ALT:
            el, g, ce, cg = eu_prim(v[RED_TAG[a]]['eu'])
            rec[f'pE_{a}'] = pct(2.75 * el + 1.1 * g, rec['pe0']); rec[f'cE_{a}'] = pct(2.75 * ce + 1.1 * cg, rec['ce0'])
        for a in KIN:
            dv = DRV4.get((reg, osm, a))
            if dv:
                for p in (0.0, 0.5, 1.0): rec[f'drv{p}_{a}'] = dv[str(p)]
                rec[f'mvt_{a}'] = dv['mvt']; rec[f'mvl_{a}'] = dv['mvl']
                el, g, ce, cg = eu_prim(v[RED_TAG[a]]['eu'])
                rec[f'pEd_{a}'] = pct(2.75 * (el + dv['0.5']) + 1.1 * g, rec['pe0'])
    for a in KIN:
        if f'drv0.5_{a}' in rec:
            for p in (0.0, 0.5, 1.0): rec[f'dEd{p}_{a}'] = rec[f'dE_{a}'] + rec[f'drv{p}_{a}'] / rec['EUI0'] * 100
    rows.append(rec)

keys = sorted({k for r in rows for k in r}, key=lambda k: (k not in ('id', 'region', 'src', 'key'), k))
with open(O + '/b707.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=keys); w.writeheader(); w.writerows(rows)
print(len(rows), sum(r['src'] == 'Y' for r in rows), sum(r['src'] == 'A4' for r in rows))
miss = {k: sum(1 for r in rows if k not in r) for k in ('dEc_S3', 'dEc_PK', 'dEc_LH_C', 'dEy_BT_T300', 'drv0.5_S3', 'pEd_S3', 'fp')}
print('missing', miss)
