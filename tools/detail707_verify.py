# -*- coding: utf-8 -*-
"""상세 DB(research_detail.sqlite)만으로 원고 제6장 표 6-4·6-5의 모든 칸을 다시 계산해 원고 값과 대조한다 — 2026-12-20.
표 6-4: 외주부 존 냉방량·외주부 조명 = Σ zone707(층 배수 반영된 층대 합) ÷ 역삼 바닥면적 합, 건물 냉방 전력·건물 조명 = Σ(연간 원단위 × 면적) ÷ 면적 합(기본 DB).
표 6-5: monthly707의 5~9월·10~4월 전기·가스 합 ÷ 면적 합. 연간 합계 = 네 칸의 합.
원고 값: tools/derived/u707/thesis_tables_6.json(원고 표를 그대로 옮긴 것). 결과: tools/derived/u707/verify_detail707_ch6.json"""
import os, json, sqlite3
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
D = sqlite3.connect(os.path.join(REPO, 'data/db/research_detail.sqlite'))
B = sqlite3.connect(os.path.join(REPO, 'data/db/research.sqlite'))
TH = json.load(open(os.path.join(REPO, 'tools/derived/u707/thesis_tables_6.json'), encoding='utf-8'))
ALTS = ['S1', 'F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
CAL = '역삼 257동'
# 면적: 역삼 계산 모델 바닥면적(bld707.model_area_m2, 역삼 257동)
AREA = dict(B.execute("select id, model_area_m2 from bld707 where dataset='역삼 257동'").fetchall())
A = sum(AREA.values())
zone = {}
for alt, cool, light in D.execute("select alt, sum(cool_kWh), sum(light_kWh) from zone707 where calc=? group by alt", (CAL,)):
    zone[alt] = (cool / A, light / A)
# 건물 냉방 전력·조명: 기본 DB bld707(개선 전)과 res707(변화량, 차폐 포함), 면적 가중
base = B.execute("select sum(cool0*model_area_m2)/sum(model_area_m2), sum(light0*model_area_m2)/sum(model_area_m2) from bld707 where dataset='역삼 257동'").fetchone()
bld = {'S1': base}
for alt, dc, dl in B.execute("""select r.alt, sum(r.dcool*b.model_area_m2)/sum(b.model_area_m2), sum(r.dlight*b.model_area_m2)/sum(b.model_area_m2)
                               from res707 r join bld707 b on b.id=r.id where b.dataset='역삼 257동' and r.cond='차폐 포함' group by r.alt"""):
    bld[alt] = (dc, dl)
mon = {}
for alt, item, *m in D.execute("select alt, item, m01,m02,m03,m04,m05,m06,m07,m08,m09,m10,m11,m12 from monthly707 where calc=?", (CAL,)):
    s = mon.setdefault((alt, item), [0.0] * 12)
    for k in range(12): s[k] += m[k]
def season(alt):
    el, gas = mon[(alt, 'el_kWh')], mon[(alt, 'gas_kWh')]
    c_el = sum(el[4:9]) / A; c_gas = sum(gas[4:9]) / A; h_el = (sum(el) - sum(el[4:9])) / A; h_gas = (sum(gas) - sum(gas[4:9])) / A
    return [c_el, c_gas, h_el, h_gas, c_el + c_gas + h_el + h_gas]
def fmt(x, base=False):
    s = f'{x:.2f}'
    if s in ('-0.00',): s = '0.00'
    if base: return s
    return ('+' + s if not s.startswith('-') else '−' + s[1:]) if True else s
rows64, rows65 = [], []
for alt in ALTS:
    if alt == 'S1':
        r64 = [fmt(zone['S1'][0], 1), fmt(bld['S1'][0], 1), fmt(zone['S1'][1], 1), fmt(bld['S1'][1], 1)]
        r65 = [fmt(x, 1) for x in season('S1')]
    else:
        r64 = [fmt(zone[alt][0] - zone['S1'][0]), fmt(bld[alt][0]), fmt(zone[alt][1] - zone['S1'][1]), fmt(bld[alt][1])]
        s0 = season('S1'); s1 = season(alt)
        r65 = [fmt(b - a) for a, b in zip(s0, s1)]
    rows64.append(r64); rows65.append(r65)
def cmp(mine, ref, name):
    bad = []
    for i, (a, b) in enumerate(zip(mine, ref)):
        for j, (x, y) in enumerate(zip(a, b)):
            ny = y.replace('+0.00', '0.00').replace('−0.00', '0.00').replace('+', '').replace('−', '-')
            nx = x.replace('+0.00', '0.00').replace('−0.00', '0.00').replace('+', '').replace('−', '-')
            if abs(float(nx) - float(ny)) > 0.0051: bad.append(dict(row=ALTS[i], col=j, db=x, thesis=y))
    return dict(table=name, cells=sum(len(r) for r in ref), mismatch=len(bad), detail=bad)
R = [cmp(rows64, TH['표 6-4'], '표 6-4'), cmp(rows65, TH['표 6-5'], '표 6-5')]
out = dict(area_sum_m2=round(A, 1), results=R, db_rows={'표 6-4': rows64, '표 6-5': rows65},
           summary=f"표 6-4·6-5 {sum(r['cells'] for r in R)}칸 중 차이 0.01 초과 {sum(r['mismatch'] for r in R)}칸")
json.dump(out, open(os.path.join(REPO, 'tools/derived/u707/verify_detail707_ch6.json'), 'w'), ensure_ascii=False, indent=1)
print(out['summary'], 'area', A)
for r in R:
    for b in r['detail']: print(r['table'], b)
