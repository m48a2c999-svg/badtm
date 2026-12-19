# -*- coding: utf-8 -*-
"""표 7-3 가스 행의 원자료: 네 지역 계산 대상 중 지번에 대상 1동이고 2023·2024년 24개월 가스 자료가 있는 425개 지번.
실측 = 건축HUB 건물에너지 지번별 월별 가스(kWh, 2023·2024 같은 달 평균), 모델 = 보정 기준 개선 전(차폐 포함) 월별 가스.
원단위: 실측은 대장 연면적, 모델은 모델 바닥면적으로 나눔. 지번(주소) 열은 넣지 않음(OSM id·건물명만)."""
import json, gzip, os, sys
import numpy as np, pandas as pd
S = '/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad'
R4O = S + '/r4/repo/calc/r4/out'; RED = S + '/r4/pred'; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'derived', 'gas_valid')
AREAS = {'CBD': ('cbd', '도심'), 'GBD': ('gbd', '강남'), 'YBD': ('ybd', '여의도'), 'MPO': ('mpo', '마포')}
WI = [11, 0, 1]
def m12(d):
    if not d or any(d.get(f'{y}{m:02d}') is None for y in (2023, 2024) for m in range(1, 13)): return None
    return np.array([(d[f'2023{m:02d}'] + d[f'2024{m:02d}']) / 2 for m in range(1, 13)], float)
rows = []; mon = []
for A, (reg, ko) in AREAS.items():
    E = json.load(open(f'{R4O}/badtm_energy_{reg}.json', encoding='utf-8'))['data']
    T = pd.read_csv(f'{R4O}/targets_{reg}.csv', dtype={'key': str, 'mgm': str}, encoding='utf-8-sig').set_index('id')
    R = json.load(gzip.open(f'{RED}/red_r4{reg}.json.gz', 'rt'))['buildings']
    groups = {}
    for osm, t in T.iterrows(): groups.setdefault(t.key, []).append(osm)
    for key, ids in groups.items():
        if len(ids) != 1: continue
        osm = ids[0]; e = E.get(key); r = (R.get(osm) or {}).get('S1c')
        if not e or not r: continue
        t = T.loc[osm]; ta = float(t.tot_area_m2 or 0)
        if ta <= 0: continue
        gas = m12(e.get('gas'))
        if gas is None or gas.sum() <= 0: continue
        sg = np.array(r['monthly_gas_kWh'], float); ma = float(r['area'])
        m = gas / ta; s = sg / ma; n = 12
        cv = float(np.sqrt(np.sum((m - s) ** 2) / (n - 1)) / m.mean() * 100); nmbe = float(np.sum(m - s) / ((n - 1) * m.mean()) * 100)
        rows.append(dict(area=A, area_ko=ko, osm=osm, name=t.reg_name if isinstance(t.reg_name, str) else t.osm_name, regstr_gb=t.regstr_gb, main_purps=t.main_purps,
                         floors=int(t.grnd_flr), gross_area_reg_m2=round(ta, 2), model_area_m2=round(ma, 2), obstr_deg=t.obstr_mean_deg,
                         gas_eui_measured=gas.sum() / ta, gas_eui_model=sg.sum() / ma, gas_kwh_ratio_model_measured=sg.sum() / gas.sum(),
                         winter_share_measured=gas[WI].sum() / gas.sum(), winter_share_model=sg[WI].sum() / sg.sum(), jun_sep_share_measured=gas[[5, 6, 7, 8]].sum() / gas.sum(),
                         cv_rmse_pct=cv, nmbe_pct=nmbe, pass_g14_monthly=int(cv <= 15 and abs(nmbe) <= 5), low_gas=int(gas.sum() / ta < 5), summer_gas=int(gas[[5, 6, 7, 8]].sum() / gas.sum() > 0.25)))
        for k in range(12): mon.append(dict(osm=osm, month=k + 1, gas_measured_kWh=gas[k], gas_model_kWh=sg[k], gas_measured_kWh_m2=m[k], gas_model_kWh_m2=s[k]))
D = pd.DataFrame(rows); M = pd.DataFrame(mon)
D.to_csv(os.path.join(OUT, 'validation_gas.csv'), index=False, encoding='utf-8-sig'); M.to_csv(os.path.join(OUT, 'validation_gas_monthly.csv'), index=False, encoding='utf-8-sig')
print('n', len(D), D.groupby('area').size().to_dict())
for A, g in D.groupby('area'):
    print(A, 'EUI meas/model med', round(g.gas_eui_measured.median(), 1), round(g.gas_eui_model.median(), 1), 'CV med', round(g.cv_rmse_pct.median(), 1),
          'winter med', round(g.winter_share_measured.median() * 100), round(g.winter_share_model.median() * 100), 'summer>25%', int(g.summer_gas.sum()), 'pass', int(g.pass_g14_monthly.sum()), 'low', int(g.low_gas.sum()))
print('all CV med', round(D.cv_rmse_pct.median(), 1))
