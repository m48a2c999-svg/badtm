# -*- coding: utf-8 -*-
"""네 지역 키네틱 6종의 구동 전력량 (식 (4-1)·(4-2), 역삼 257동 5.7절과 같은 규칙·사양) — 2026-11-23
작동 횟수: 표 4-3 규칙 × 서울 TMYx 2011–2025 × 태양 위치(pvlib) × 입면 방위, 10분 간격(tools/drive_counts.py와 같은 함수).
주변 차폐: 층대·입면별 창면 입사 일사의 연간 누적값 비(차폐 포함 ÷ 차폐 제외)를 직달일사에 곱함.
사양(표 4-5): 작동 중 110 W, 대기전력 0.5 W(민감도 0·1 W), 각도 조절 2초·내림/올림 30초, 모터당 창 면적 6 m², 창 면적 = 3.9624 m × 창면적비 0.40 × 입면 길이 × 층수.
usage: python3 drive4.py <red_dir> <r4_out_dir> → out4/drive4.json"""
import os, sys, json, gzip
import numpy as np, pandas as pd, pvlib
OUT = '/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad/u707'; os.makedirs(OUT, exist_ok=True)
REDD, R4O = sys.argv[1:3]
EPW = '/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad/calc5/repo/calc/r3/data/tmyx2011_2025/KOR_SO_Seoul.WS.471080_TMYx.2011-2025.epw'
WWR = 0.40; FH0 = 3.9624; LAT, LON = 37.5665, 126.9780; FAC = ['S', 'E', 'N', 'W']; AZ = {'S': 180, 'E': 90, 'N': 0, 'W': 270}; THR = 300.0
P_OP = 110.0; T_TILT = 2.0; T_LIFT = 30.0; A_MOT = 6.0
KIN = {'S3': 'S3@c', 'LH_C': 'LH_C@c', 'VF_C': 'VF_C@c', 'BT_T300': 'BT_T300c', 'LT_T300': 'LT_T300c', 'PK': 'PKY@c'}
df, meta = pvlib.iotools.read_epw(EPW)
idx = pd.date_range('2023-01-01 00:00', '2023-12-31 23:50', freq='10min', tz='Etc/GMT-9')
h = df[['dni', 'dhi', 'ghi']].copy(); h.index = pd.date_range('2023-01-01 00:30', periods=8760, freq='h', tz='Etc/GMT-9')
w = h.reindex(h.index.union(idx)).interpolate('time').reindex(idx).fillna(0).clip(lower=0)
sp = pvlib.solarposition.get_solarposition(idx, LAT, LON)
alt = sp['apparent_elevation'].values; az = sp['azimuth'].values; up = alt > 0
mon = idx.month.values; dow = idx.dayofweek.values; hr = idx.hour.values + idx.minute.values / 60
cooling = (mon >= 5) & (mon <= 9); weekday = dow < 5
dni, dhi, ghi = w['dni'].values, w['dhi'].values, w['ghi'].values
def facade_irr(azf):
    cosinc = np.cos(np.radians(alt)) * np.cos(np.radians(az - azf))
    return np.where(up & (cosinc > 0), dni * cosinc, 0.0), 0.5 * dhi + 0.5 * 0.2 * ghi
def count(bs, total, tag):
    hasbeam = bs > 1.0
    if tag in ('S3', 'LH_C', 'VF_C'):
        on = hasbeam; return int(on.sum()), 0, int(np.sum(on[1:] & ~on[:-1]) + np.sum(~on[1:] & on[:-1]))
    if tag in ('BT_T300', 'LT_T300'):
        on = cooling & (total > THR); lift = int(np.sum(on[1:] & ~on[:-1]) + np.sum(~on[1:] & on[:-1])); tilt = int(np.sum(on & hasbeam))
        return tilt, lift if tag == 'BT_T300' else 0, (lift if tag == 'LT_T300' else 0)
    if tag == 'PK':
        on = weekday & (hr >= 13) & (hr < 18); return 0, 0, int(np.sum(on[1:] & ~on[:-1]) + np.sum(~on[1:] & on[:-1]))
    return 0, 0, 0
FIRR = {}
res = {'note': __doc__, 'areas': {}}
for reg in ('cbd', 'gbd', 'ybd', 'mpo'):
    p = os.path.join(REDD, f'red_r4{reg}.json.gz')
    if not os.path.exists(p): p = p[:-3]
    if not os.path.exists(p): continue
    red = json.load(gzip.open(p, 'rt') if p.endswith('.gz') else open(p))['buildings']
    T = pd.read_csv(os.path.join(R4O, f'targets_{reg}.csv'), encoding='utf-8-sig').set_index('id')
    rows = []
    for osm, tags in red.items():
        if osm not in T.index: continue
        a = tags.get('S1c'); b = tags.get('S1@ns')
        if not a or not b or not a.get('meta') or not a.get('win_inc') or not b.get('win_inc'): continue
        m = a['meta']; ang = float(m['ang']); Lx, Ly = float(m['Lx']), float(m['Ly']); counts = m['counts']
        E = {t: [0.0, 0.0] for t in KIN}; MV = {t: [0.0, 0.0] for t in KIN}   # [작동 kWh, 창 면적 m²(대기전력용 모터 수)]
        for f in FAC:
            azf = round((AZ[f] - ang) % 360, 1)
            if azf not in FIRR: FIRR[azf] = facade_irr(azf)
            beam, diff = FIRR[azf]; L = Lx if f in ('S', 'N') else Ly
            for bi, nfl in enumerate(counts):
                key = f'B{bi + 1}_{f}'; wc, wn = a['win_inc'].get(key), b['win_inc'].get(key)
                r = min(1.0, wc / wn) if wc is not None and wn else 1.0
                bs = beam * r; total = bs + diff; area = L * nfl * FH0 * WWR
                for t in KIN:
                    if t == 'VF_C' and f not in ('E', 'W'): continue
                    tilt, lift, trans = count(bs, total, t)
                    n_tilt = tilt + (trans if t in ('S3', 'LH_C', 'VF_C', 'PK', 'LT_T300') else 0)
                    Nm = area / A_MOT
                    E[t][0] += Nm * P_OP * (n_tilt * T_TILT + lift * T_LIFT) / 3.6e6; E[t][1] += area; MV[t][0] += area * n_tilt; MV[t][1] += area * lift
        A = a['area']; EUI0 = a['EUI']
        for t, (eop, warea) in E.items():
            x = tags.get(KIN[t])
            if not x: continue
            dE = (x['EUI'] - EUI0) / EUI0 * 100; Nm = warea / A_MOT
            rec = dict(osm=osm, alt=t, dEUI=dE, op=eop / A, n_tilt=MV[t][0] / warea if warea else 0, n_lift=MV[t][1] / warea if warea else 0)
            for psb in (0.0, 0.5, 1.0):
                ed = (eop + Nm * psb * 8760 / 1000) / A; rec[f'ed_{psb}'] = ed; rec[f'dEUI_{psb}'] = dE + ed / EUI0 * 100
            rows.append(rec)
    if not rows: print(reg, 'no rows'); continue
    D = pd.DataFrame(rows); D.to_csv(os.path.join(OUT, f'drive_bld_{reg}.csv'), index=False); R = {}
    for t, g in D.groupby('alt'):
        R[t] = dict(n=int(len(g)), op_med=float(g.op.median()), ed_med={str(p): float(g[f'ed_{p}'].median()) for p in (0.0, 0.5, 1.0)},
                    dEUI_med=float(g.dEUI.median()), dEUI_drive_med={str(p): float(g[f'dEUI_{p}'].median()) for p in (0.0, 0.5, 1.0)},
                    dec=int((g.dEUI < 0).sum()), dec_drive={str(p): int((g[f'dEUI_{p}'] < 0).sum()) for p in (0.0, 0.5, 1.0)})
    res['areas'][reg] = R
    print(reg, {t: (round(v['ed_med']['0.5'], 3), round(v['dEUI_drive_med']['0.5'], 2), v['dec_drive']['0.5']) for t, v in R.items()}, flush=True)
json.dump(res, open(os.path.join(OUT, 'drive4_check.json'), 'w'), ensure_ascii=False, indent=1)
