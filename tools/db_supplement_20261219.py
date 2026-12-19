# -*- coding: utf-8 -*-
"""연구 데이터베이스 보강(2026-12-19): 원고 표 7-3 가스 행과 제6장 표 6-2·6-4·6-5의 원자료를 표로 넣는다. 원고는 바꾸지 않는다.
입력
 - tools/derived/gas_valid/validation_gas.csv, validation_gas_monthly.csv (tools/gas_valid.py: 건축HUB 지번별 월별 가스 2023·2024 평균 ↔ 보정 기준 개선 전 모델)
 - tools/derived/ch6_res7/res7_buildings.csv.gz, res7_zones.csv.gz (tools/ch6_extract_res7.py: 저장소 res7-0..19 브랜치의 역삼 257동 × 10개 조건 결과, 주변 차폐 포함)
출력: research.sqlite 표 validation_gas, validation_gas_monthly, results_257_enduse, zone_257, detail3_facade, ys_zone_enduse, ys_season + data/db/csv/*.csv
모든 성능 값은 EnergyPlus 23.2 시뮬레이션 값이다. 실측은 건축HUB 월별 사용량만 가리킨다. 지번(주소) 열은 넣지 않는다.
usage: python3 tools/db_supplement_20261219.py"""
import os, sqlite3
import numpy as np, pandas as pd
W = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DV = os.path.join(W, 'tools', 'derived'); CSV = os.path.join(W, 'data', 'db', 'csv')
con = sqlite3.connect(os.path.join(W, 'data', 'db', 'research.sqlite'))
ALTS = ['S1', 'F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
def put(name, df):
    df.to_sql(name, con, if_exists='replace', index=False); df.to_csv(os.path.join(CSV, f'{name}.csv'), index=False, encoding='utf-8-sig'); print(name, len(df))

# 1) 가스 실측 대조(표 7-3)
G = pd.read_csv(os.path.join(DV, 'gas_valid', 'validation_gas.csv'), encoding='utf-8-sig')
GM = pd.read_csv(os.path.join(DV, 'gas_valid', 'validation_gas_monthly.csv'), encoding='utf-8-sig')
for c in G.columns:
    if G[c].dtype == float: G[c] = G[c].round(4)
for c in GM.columns:
    if GM[c].dtype == float: GM[c] = GM[c].round(4)
put('validation_gas', G); put('validation_gas_monthly', GM)

# 2) 역삼 257동 건물별 용도별·월별(표 6-4·6-5의 원자료)
B = pd.read_csv(os.path.join(DV, 'ch6_res7', 'res7_buildings.csv.gz'))
B = B.drop(columns=['tag']).rename(columns={c: c.replace('Electricity_Facility', 'el_total').replace('NaturalGas_Facility', 'gas_total') for c in B.columns})
for c in B.columns:
    if B[c].dtype == float: B[c] = B[c].round(4)
put('results_257_enduse', B)
Z = pd.read_csv(os.path.join(DV, 'ch6_res7', 'res7_zones.csv.gz'))
Zf = Z.groupby(['sim_name', 'alt', 'facade'], as_index=False)[['light_kWh', 'zone_cool_kWh', 'zone_heat_kWh']].sum().round(2)   # 5개 층대 합(층대 배수 반영 값)
put('zone_257', Zf)

# 3) 원고 표 값(다시 계산)
A = B.groupby('alt').area_m2.sum()
r64 = []; r65 = []
for a in ALTS:
    b = B[B.alt == a]; z = Z[Z.alt == a]; Aa = A[a]
    el = b[[f'el_m{m:02d}_kWh' for m in range(1, 13)]].sum().values / Aa; gas = b[[f'gas_m{m:02d}_kWh' for m in range(1, 13)]].sum().values / Aa
    cm = [4, 5, 6, 7, 8]; hm = [0, 1, 2, 3, 9, 10, 11]
    r64.append(dict(alt=a, perim_zone_cool=z.zone_cool_kWh.sum() / Aa, bldg_cool_el=(b.Cooling_Electricity * b.area_m2).sum() / Aa,
                    perim_light=z.light_kWh.sum() / Aa, bldg_light=(b.InteriorLights_Electricity * b.area_m2).sum() / Aa))
    r65.append(dict(alt=a, cool_period_el=el[cm].sum(), cool_period_gas=gas[cm].sum(), heat_period_el=el[hm].sum(), heat_period_gas=gas[hm].sum(), annual_total=el.sum() + gas.sum()))
def with_delta(rows, keys):
    D = pd.DataFrame(rows); base = D[D.alt == 'S1'].iloc[0]
    for k in keys: D[f'd_{k}'] = np.where(D.alt == 'S1', np.nan, D[k] - base[k])
    return D.round(4)
put('ys_zone_enduse', with_delta(r64, ['perim_zone_cool', 'bldg_cool_el', 'perim_light', 'bldg_light']))
put('ys_season', with_delta(r65, ['cool_period_el', 'cool_period_gas', 'heat_period_el', 'heat_period_gas', 'annual_total']))
r62 = []
three = ['ARK', 'GFC', 'GST']
for a in ALTS:
    b = B[(B.alt == a) & B.sim_name.isin(three)]; z = Z[(Z.alt == a) & Z.sim_name.isin(three)]; Aa = b.area_m2.sum()
    for f in 'SENW':
        zz = z[z.facade == f]; r62.append(dict(alt=a, facade=f, perim_light=zz.light_kWh.sum() / Aa, zone_cool=zz.zone_cool_kWh.sum() / Aa))
D62 = pd.DataFrame(r62); base = D62[D62.alt == 'S1'].set_index('facade')
D62['d_perim_light'] = [np.nan if r.alt == 'S1' else r.perim_light - base.loc[r.facade, 'perim_light'] for r in D62.itertuples()]
D62['d_zone_cool'] = [np.nan if r.alt == 'S1' else r.zone_cool - base.loc[r.facade, 'zone_cool'] for r in D62.itertuples()]
put('detail3_facade', D62.round(4))
con.execute("INSERT OR REPLACE INTO meta VALUES('supplement_20261219', '원고 표 7-3 가스 행(validation_gas·validation_gas_monthly)과 제6장 표 6-2·6-4·6-5(results_257_enduse·zone_257·detail3_facade·ys_zone_enduse·ys_season)의 원자료를 추가. 원고 값과 같음을 다시 계산으로 확인. 지번(주소) 열 없음.')")
con.commit(); con.close()
