# -*- coding: utf-8 -*-
"""공개 DB(research.sqlite)의 707동 통합 테이블만으로 학위논문 표 5-2·5-3·5-9·5-10의 모든 칸을 다시 만들어 원고 값과 대조한다.

사용: python3 tools/db707_verify.py [원고 표 JSON]   (기본: tools/derived/u707/thesis_tables_5.json)
원고 표 JSON은 원고 조판 소스(c5_results.txt)의 표 행을 그대로 옮긴 것이다.
"""
import sys, os, json, sqlite3, statistics as st

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
c = sqlite3.connect(os.path.join(H, 'data/db/research.sqlite'))
EXP = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(H, 'tools/derived/u707/thesis_tables_5.json'), encoding='utf-8'))
ALT = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
KIN = ['S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
NAME = dict(c.execute('select tag, name from alternatives'))
N = c.execute('select count(*) from bld707').fetchone()[0]


def sg(x, d):   # 원고 표기: 부호와 유니코드 마이너스
    s = f'{abs(x):.{d}f}'
    if float(s) == 0: return s if d else '0'
    return ('+' if x > 0 else '−') + s


def q13(v):
    q = st.quantiles(sorted(v), n=4, method='inclusive'); return q[0], q[2]


def col(alt, cond, k):
    return [r[0] for r in c.execute(f'select {k} from res707 where alt=? and cond=? order by id', (alt, cond))]


out = {}
# ---- 표 5-2 ----
T = []
for a in ALT:
    dE, dP, dU, dT = (col(a, '차폐 포함', k) for k in ('dEUI_pct', 'dpeak_pct', 'dUDI_pp', 'dPMV_pp'))
    q1, q3 = q13(dE); nE = sum(x < 0 for x in dE); nP = sum(x < 0 for x in dP)
    both = sum(1 for e, p in zip(dE, dP) if e < 0 and p < 0)
    T.append([NAME[a], f'{sg(st.median(dE), 2)}% ({sg(q1, 2)}~{sg(q3, 2)})', f'{nE} ({round(nE / N * 100)}%)', f'{sg(st.median(dP), 2)}%',
              f'{nP} ({round(nP / N * 100)}%)', f'{both}', f'{sg(st.median(dU), 1)}%p', f'{sg(st.median(dT), 1)}%p'])
out['5-2'] = T
# ---- 표 5-3 (707동 합산: 모델 바닥면적 가중) ----
B = {r[0]: r[1:] for r in c.execute('select id, model_area_m2, heat0, cool0, light0, fan_pump_tower0, EUI0 from bld707')}
A = sum(v[0] for v in B.values())
base = [sum(v[0] * v[k] for v in B.values()) / A for k in (1, 2, 3, 4, 5)]
T = [['개선 전(기준값)'] + [f'{x:.2f}' for x in base]]
for a in ALT:
    rows = {r[0]: r[1:] for r in c.execute("select id, dheat, dcool, dlight, dother, dEUI_pct from res707 where alt=? and cond='차폐 포함'", (a,))}
    d = [sum(B[i][0] * rows[i][k] for i in B) / A for k in range(4)]
    tot = sum(B[i][0] * rows[i][4] / 100 * B[i][5] for i in B) / A
    T.append([NAME[a]] + [sg(x, 2) for x in d] + [f'{sg(tot, 2)} ({sg(tot / base[4] * 100, 2)}%)'])
out['5-3'] = T
# ---- 표 5-9 (대기 0.5 W) ----
T = []
for a in KIN:
    D = c.execute('select tilt_moves, lift_moves, drive_kWh_m2_sb05, dEUI_drive_sb05 from drive707 where alt=? order by id', (a,)).fetchall()
    dE = col(a, '차폐 포함', 'dEUI_pct')
    T.append([NAME[a], f'{st.median(r[0] for r in D):,.0f}', f'{st.median(r[1] for r in D):,.0f}', f'{st.median(r[2] for r in D):.3f}',
              f'{sg(st.median(dE), 2)}%', f'{sg(st.median(r[3] for r in D), 2)}%', f'{sum(r[3] < 0 for r in D)}'])
out['5-9'] = T
# ---- 표 5-10 ----
T = []
for a in KIN:
    dE = col(a, '차폐 포함', 'dEUI_pct'); row = [NAME[a], f'{sg(st.median(dE), 2)}% ({sum(x < 0 for x in dE)})']
    for k in ('sb0', 'sb05', 'sb1'):
        D = c.execute(f'select drive_kWh_m2_{k}, dEUI_drive_{k} from drive707 where alt=?', (a,)).fetchall()
        row.append(f'{st.median(r[0] for r in D):.3f} / {sg(st.median(r[1] for r in D), 2)}% ({sum(r[1] < 0 for r in D)})')
    T.append(row)
out['5-10'] = T

# ---- 대조 ----
bad = 0; total = 0; lines = []
for t in ('5-2', '5-3', '5-9', '5-10'):
    exp = EXP[t]
    assert len(exp) == len(out[t]), (t, len(exp), len(out[t]))
    for re_, rd in zip(exp, out[t]):
        for j, (e, d) in enumerate(zip(re_, rd)):
            total += 1
            e2 = e.replace('\\n', ' ').replace(',', '') ; d2 = d.replace(',', '')
            if e2.replace(' ', '') != d2.replace(' ', ''):
                bad += 1; lines.append(f'표 {t} | {re_[0]} | {j}열 | 원고 {e} | DB {d}')
summary = f'표 5-2·5-3·5-9·5-10 {total}칸 중 불일치 {bad}칸'
print(summary)
for l in lines: print(l)
json.dump(dict(summary=summary, mismatches=lines, db_tables=out), open(os.path.join(H, 'tools/derived/u707/verify_db707.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
sys.exit(1 if bad else 0)
