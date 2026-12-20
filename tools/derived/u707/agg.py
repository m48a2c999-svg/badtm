# -*- coding: utf-8 -*-
"""707동 집계 → a707.json"""
import csv, json, statistics as st, math
from scipy import stats
O = '/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad/u707'
R = list(csv.DictReader(open(O + '/b707.csv')))
ALT = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
KIN = ['S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
REG = ['역삼', '도심', '강남', '여의도', '마포']
def f(r, k):
    v = r.get(k); return None if v in (None, '') else float(v)
def vals(rows, k): return [f(r, k) for r in rows if f(r, k) is not None]
def med(rows, k): v = vals(rows, k); return st.median(v) if v else None
def q(rows, k): v = sorted(vals(rows, k)); qs = st.quantiles(v, n=4, method='inclusive'); return qs[0], qs[2]
def dec(rows, k): return sum(1 for x in vals(rows, k) if x < 0)
def area(r): return f(r, 'area_c7') if r['src'] == 'Y' else f(r, 'area_red')
out = {'n': len(R), 'by_src': {s: sum(r['src'] == s for r in R) for s in ('Y', 'A4')}, 'by_region': {g: sum(r['region'] == g for r in R) for g in REG}}
# ---- T2 대안별 ----
T2 = {}
for a in ALT:
    q1, q3 = q(R, f'dE_{a}')
    T2[a] = dict(dE=med(R, f'dE_{a}'), q1=q1, q3=q3, decE=dec(R, f'dE_{a}'), dP=med(R, f'dP_{a}'), decP=dec(R, f'dP_{a}'),
                 both=sum(1 for r in R if f(r, f'dE_{a}') < 0 and f(r, f'dP_{a}') < 0), dU=med(R, f'dU_{a}'), dT=med(R, f'dT_{a}'),
                 within03=sum(1 for r in R if abs(f(r, f'dE_{a}')) <= 0.3), mn=min(vals(R, f'dE_{a}')), mx=max(vals(R, f'dE_{a}')))
out['T2'] = T2
out['base'] = dict(EUI0=med(R, 'EUI0'), EUI0_q=q(R, 'EUI0'), UDI0=med(R, 'udi0'), UDI0_q=q(R, 'udi0'), PMV0=med(R, 'pmv0'), PMV0_q=q(R, 'pmv0'))
out['night'] = dict(dE=med(R, 'dEn_F0'), dec=dec(R, 'dEn_F0'), n=len(vals(R, 'dEn_F0')))
# 지역별(707 안의 소속 기준) EUI 중앙값
out['T2_region'] = {g: {a: med([r for r in R if r['region'] == g], f'dE_{a}') for a in ALT} for g in REG}
# ---- T3 용도별 합산 ----
A = sum(area(r) for r in R); AY = sum(area(r) for r in R if r['src'] == 'Y')
base = {k: sum(f(r, k) * area(r) for r in R) / A for k in ('heat0', 'cool0', 'light0', 'EUI0')}
fpt257 = 16.25   # 역삼 257동 합산 팬·펌프·냉각탑(표 5-3 기준값; 건물별 값이 없어 합산값을 씀)
base['fpt0'] = (fpt257 * AY + sum(f(r, 'fpt0') * area(r) for r in R if r['src'] == 'A4')) / A
T3 = {'base': base}
for a in ALT:
    d = {k: sum(f(r, f'd{k}_{a}') * area(r) for r in R) / A for k in ('heat', 'cool', 'light', 'other')}
    d['EUI'] = sum((f(r, f'dE_{a}') / 100 * f(r, 'EUI0')) * area(r) for r in R) / A
    d['pct'] = d['EUI'] / base['EUI0'] * 100
    dn = {k: sum(f(r, f'd{k}_{a}_ns') * area(r) for r in R) / A for k in ('heat', 'cool', 'light', 'other')}
    T3[a] = d; T3[a + '_ns'] = dn
out['T3'] = T3; out['area_total'] = A
# ---- T4 가려진 정도 ----
B1, B2 = 14.6, 22.8
def oc(r): return '적게' if r['oclass'] == '적게' else ('중간' if r['oclass'] == '중간' else '많이')
T4 = {'n': {c: sum(oc(r) == c for r in R) for c in ('적게', '중간', '많이')}}
for a in ALT:
    row = {}
    for c in ('적게', '중간', '많이'):
        g = [r for r in R if oc(r) == c]
        row[c] = dict(dE=med(g, f'dE_{a}'), dP=med(g, f'dP_{a}'), dec=dec(g, f'dE_{a}'), dU=med(g, f'dU_{a}'), dT=med(g, f'dT_{a}'), pE=med(g, f'pE_{a}'))
    x = [f(r, 'obstr') for r in R]; y = [f(r, f'dE_{a}') for r in R]
    rho, p = stats.spearmanr(x, y); row['rho'] = rho; row['p'] = p
    flips = (row['적게']['dE'] > 0) != (row['많이']['dE'] > 0); row['flip'] = flips
    T4[a] = row
out['T4'] = T4
# 지역별 ρ
out['rho_region'] = {g: {a: stats.spearmanr([f(r, 'obstr') for r in R if r['region'] == g], [f(r, f'dE_{a}') for r in R if r['region'] == g])[0] for a in ALT} for g in REG}
# ---- T5 평면·층수 ----
fp = sorted(vals(R, 'fp')); t1, t2 = st.quantiles(fp, n=3)
def pc(r): x = f(r, 'fp'); return '소' if x <= t1 else ('중' if x <= t2 else '대')
def fc(r): x = int(float(r['floors'])); return '6~10층' if x <= 10 else ('11~20층' if x <= 20 else '21층 이상')
T5 = {'fp_cut': [t1, t2], 'n_fp': {c: sum(pc(r) == c for r in R) for c in '소중대'}, 'n_fl': {c: sum(fc(r) == c for r in R) for c in ('6~10층', '11~20층', '21층 이상')}}
for a in ALT:
    row = {c: dict(dE=med([r for r in R if pc(r) == c], f'dE_{a}'), dec=dec([r for r in R if pc(r) == c], f'dE_{a}')) for c in '소중대'}
    row.update({c: dict(dE=med([r for r in R if fc(r) == c], f'dE_{a}'), dec=dec([r for r in R if fc(r) == c], f'dE_{a}')) for c in ('6~10층', '11~20층', '21층 이상')})
    r1 = stats.spearmanr(vals(R, 'fp'), [f(r, f'dE_{a}') for r in R]); r2 = stats.spearmanr([float(r['floors']) for r in R], [f(r, f'dE_{a}') for r in R])
    row['rho_fp'] = r1[0]; row['p_fp'] = r1[1]; row['rho_fl'] = r2[0]; row['p_fl'] = r2[1]
    T5[a] = row
T5['rho_fp_obstr'] = stats.spearmanr(vals(R, 'fp'), [f(r, 'obstr') for r in R])[0]
T5['rho_fl_obstr'] = stats.spearmanr([float(r['floors']) for r in R], [f(r, 'obstr') for r in R])[0]
out['T5'] = T5
# ---- T6 차폐 포함·제외 ----
T6 = {'base_shade': med([dict(x=(f(r, 'EUI0') / f(r, 'EUI0_ns') - 1) * 100) for r in R], 'x'),
      'base_shade_udi': med([dict(x=f(r, 'udi0') - f(r, 'udi0_ns')) for r in R], 'x')}
for a in ALT:
    T6[a] = dict(w=med(R, f'dE_{a}'), ns=med(R, f'dE_{a}_ns'), decw=dec(R, f'dE_{a}'), decns=dec(R, f'dE_{a}_ns'),
                 flip=sum(1 for r in R if (f(r, f'dE_{a}') < 0) != (f(r, f'dE_{a}_ns') < 0)))
out['T6'] = T6
# ---- T7 일사량 기준 제어 연중 ----
T7 = {}
for a in ('BT_T300', 'LT_T300'):
    T7[a] = dict(c=dict(dE=med(R, f'dE_{a}'), agg=T3[a]['pct'], dP=med(R, f'dP_{a}'), dU=med(R, f'dU_{a}'), heat=T3[a]['heat']),
                 y=dict(dE=med(R, f'dEy_{a}'), agg=sum(f(r, f'dEyabs_{a}') * area(r) for r in R) / A / base['EUI0'] * 100,
                        dP=med(R, f'dPy_{a}'), dU=med(R, f'dUy_{a}'), heat=sum(f(r, f'dheaty_{a}') * area(r) for r in R) / A, dec=dec(R, f'dEy_{a}')))
out['T7'] = T7
# ---- T8 같은 작동 기간 ----
T8 = {}
for a in KIN:
    yr = dict(dE=med(R, f'dEy_{a}') if a in ('BT_T300', 'LT_T300') else med(R, f'dE_{a}'),
              dec=dec(R, f'dEy_{a}') if a in ('BT_T300', 'LT_T300') else dec(R, f'dE_{a}'),
              dP=med(R, f'dPy_{a}') if a in ('BT_T300', 'LT_T300') else med(R, f'dP_{a}'),
              dU=med(R, f'dUy_{a}') if a in ('BT_T300', 'LT_T300') else med(R, f'dU_{a}'))
    if a in ('BT_T300', 'LT_T300'):
        cp = dict(dE=med(R, f'dE_{a}'), dec=dec(R, f'dE_{a}'), dP=med(R, f'dP_{a}'), dU=med(R, f'dU_{a}'), n=len(vals(R, f'dE_{a}')))
    else:
        cp = dict(dE=med(R, f'dEc_{a}'), dec=dec(R, f'dEc_{a}'), dP=med(R, f'dPc_{a}'), dU=med(R, f'dUc_{a}'), n=len(vals(R, f'dEc_{a}')))
    T8[a] = dict(y=yr, c=cp)
for a in ('F0', 'LH_F0', 'VF_F0'):
    T8[a] = dict(y=dict(dE=med(R, f'dE_{a}'), dec=dec(R, f'dE_{a}'), dP=med(R, f'dP_{a}'), dU=med(R, f'dU_{a}')))
out['T8'] = T8
# ---- T9·T10 구동 전력 ----
T9 = {}
for a in KIN:
    T9[a] = dict(drv={p: med(R, f'drv{p}_{a}') for p in ('0.0', '0.5', '1.0')}, dE=med(R, f'dE_{a}'), decE=dec(R, f'dE_{a}'),
                 dEd={p: med(R, f'dEd{p}_{a}') for p in ('0.0', '0.5', '1.0')}, decd={p: dec(R, f'dEd{p}_{a}') for p in ('0.0', '0.5', '1.0')},
                 drv_pct=med([dict(x=f(r, f'drv0.5_{a}') / f(r, 'EUI0') * 100) for r in R], 'x'))
out['T9'] = T9
# ---- 1차 에너지 ----
P = {}
for a in ALT:
    P[a] = dict(site=med(R, f'dE_{a}'), prim=med(R, f'pE_{a}'), primd=med(R, f'pEd_{a}') if a in KIN else med(R, f'pE_{a}'), cert=med(R, f'cE_{a}'),
                decprim=dec(R, f'pE_{a}'))
P['base'] = dict(pe0=med(R, 'pe0'), ce0=med(R, 'ce0'))
out['P'] = P
# 적용 우선순위용: 구간별 1차·UDI 포함됨(T4)
# 겹침 141동: 강남 계산값으로 바꿔도 결과가 같은지 (b707에는 역삼 값) — 별도 파일에서
json.dump(out, open(O + '/a707.json', 'w'), ensure_ascii=False, indent=1, default=float)
print('ok', out['n'], out['by_region'])
for a in ALT: print(a, {k: (round(v, 2) if isinstance(v, float) else v) for k, v in T2[a].items()})
