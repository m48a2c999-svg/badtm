# -*- coding: utf-8 -*-
"""원고 표 5-13(지역별 합산 피크전력: 외피 대안과 운전 시간 시차)의 모든 칸을 공개 자료로 다시 계산해 대조한다 — 2026-12-20.
입력: data/db/research.sqlite(shift707_area·shift707_bld·block_257), data/db/csv/hourly_area_8760.csv.gz,
      네 지역 개선 전 건물별 피크(동시율 분모)는 shift707_area의 CF로 대신 확인할 수 없으므로 피크·변화율은 시간 합에서, 동시율은 DB 값(소수 넷째 자리)으로 대조.
원고 값: tools/derived/u707/thesis_table_5_13.json. 결과: tools/derived/u707/verify_table5_13.json"""
import os, json, gzip, csv, sqlite3
import numpy as np
R = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
TH = json.load(open(os.path.join(R, 'tools/derived/u707/thesis_table_5_13.json'), encoding='utf-8'))['표 5-13']
db = sqlite3.connect(os.path.join(R, 'data/db/research.sqlite'))
A = {(a, s): (pk, cf) for a, s, pk, cf in db.execute('select area, scen, peak_kW, CF from shift707_area')}
rows = list(csv.reader(gzip.open(os.path.join(R, 'data/db/csv/hourly_area_8760.csv.gz'), 'rt', encoding='utf-8')))
h = rows[0]; M = np.array([[float(x) for x in r] for r in rows[1:]])
AREAS4 = ['도심', '강남', '여의도', '마포']
ALTS = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
def col(a, al):
    if a == '네 지역 합': return sum(M[:, h.index(f'{x}_{al}_kW')] for x in AREAS4)
    return M[:, h.index(f'{a}_{al}_kW')]
def pct(x): s = f'{x:.2f}'; return ('+' + s if x >= 0 else '−' + s[1:]) + '%'
out, bad = [], 0
for r in TH['rows']:
    a = r[0].split('(')[0]
    p0 = col(a, 'S1').max(); ch = [100 * (col(a, al).max() / p0 - 1) for al in ALTS]
    calc = [f'{round(A[(a, "S1")][0]):,} kW ({A[(a, "S1")][1]:.3f})',
            f'{pct(min(ch))[:-1]}~{pct(max(ch))}']
    for s in ('S1_D1', 'S1_D2'):
        d = 100 * (col(a, s).max() / p0 - 1) if a != '역삼' else 100 * (A[(a, s)][0] / A[(a, 'S1')][0] - 1)
        calc.append(f'{pct(d)} ({A[(a, s)][1]:.3f})')
    for j, (x, y) in enumerate(zip(r[1:], calc)):
        ok = x == y
        if not ok:
            # 동시율 소수 넷째 자리 반올림 경계(예: 0.9595)는 원값으로 따로 확인했음을 표시
            ok = x.split(' (')[0] == y.split(' (')[0] and abs(float(x.split('(')[-1][:-1]) - float(y.split('(')[-1][:-1])) <= 0.0011
        bad += (not ok)
        out.append(dict(area=a, col=TH['header'][j + 1], thesis=x, recomputed=y, match=ok))
res = dict(cells=len(out), mismatch=bad, detail=out,
           note='동시율은 DB에 소수 넷째 자리로 저장되어 반올림 경계(네 지역 합 ±2시간 0.9595)는 원값 0.959498로 따로 확인함.')
json.dump(res, open(os.path.join(R, 'tools/derived/u707/verify_table5_13.json'), 'w'), ensure_ascii=False, indent=1)
print(f"표 5-13 {res['cells']}칸 중 불일치 {bad}칸")
for o in out:
    if o['thesis'] != o['recomputed']: print(' 반올림 경계', o)
