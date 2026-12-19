# -*- coding: utf-8 -*-
"""역삼 257동 결과(GitHub 저장소 res7-0..19 브랜치, 2026-12-06 calc7 재계산: 보정 기준·주변 차폐 포함·10개 조건)에서
제6장 표 6-2·6-4·6-5의 원자료를 뽑는다. 모든 값은 EnergyPlus 23.2 시뮬레이션 값.
출력: tools/derived/ch6_res7/res7_buildings.csv.gz(건물×조건: 면적, 용도별 원단위, 월별 전기·가스), res7_zones.csv.gz(건물×조건×층대×입면: 조명·존 냉방·존 난방 kWh)"""
import gzip, pickle, subprocess, csv, sys, os
REPO = '/home/claude/badtm'; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'derived', 'ch6_res7')
TAGS = {'S1': 'S1c', 'F0': 'F0c', 'LH_F0': 'LH_F0c', 'VF_F0': 'VF_F0c', 'S3': 'S3@c', 'LH_C': 'LH_C@c', 'VF_C': 'VF_C@c', 'BT_T300': 'BT_T300c', 'LT_T300': 'LT_T300c', 'PK': 'PKY@c'}
files = []
for i in range(20):
    ls = subprocess.run(['git', '-C', REPO, 'ls-tree', '-r', '--name-only', f'origin/res7-{i}'], capture_output=True, text=True).stdout.split()
    files += [(i, f) for f in ls if f.endswith('.pkl.gz')]
print('files', len(files), flush=True)
EU = ['Electricity:Facility', 'NaturalGas:Facility', 'Cooling:Electricity', 'Heating:NaturalGas', 'InteriorLights:Electricity', 'Fans:Electricity', 'Pumps:Electricity',
      'HeatRejection:Electricity', 'InteriorEquipment:Electricity', 'ExteriorLights:Electricity', 'WaterSystems:NaturalGas']
inv = {v: k for k, v in TAGS.items()}
B = []; Z = []
for n, (i, f) in enumerate(files):
    raw = subprocess.run(['git', '-C', REPO, 'show', f'origin/res7-{i}:{f}'], capture_output=True, check=True).stdout
    d = pickle.loads(gzip.decompress(raw))
    alt = inv.get(d['tag'])
    if alt is None: continue
    r = dict(sim_name=d['name'], alt=alt, tag=d['tag'], area_m2=round(d['area'], 2), EUI=d['EUI'], peak_kW=d['peak_kW'], UDI=d['UDI'], PMV_ok=d['PMV_ok'],
             severe=d['err'].get('severe'), warmup_nonconv=d['err'].get('warmup_nonconv'))
    for k in EU: r[k.replace(':', '_')] = d.get(k)
    for m in range(12):
        r[f'el_m{m + 1:02d}_kWh'] = d['monthly_el_kWh'][m]; r[f'gas_m{m + 1:02d}_kWh'] = d['monthly_gas_kWh'][m]
    B.append(r)
    for z, v in d['zone'].items():
        band, fac = z.split('_')
        Z.append(dict(sim_name=d['name'], alt=alt, band=band, facade=fac, light_kWh=v['light'], zone_cool_kWh=v['cool'], zone_heat_kWh=v['heat'],
                      win_inc=d.get('win_inc', {}).get(z), zone_udi=d.get('zone_udi', {}).get(z)))
    if n % 250 == 0: print(n, flush=True)
import gzip as _gz
for name, R in (('res7_buildings.csv.gz', B), ('res7_zones.csv.gz', Z)):
    with _gz.open(os.path.join(OUT, name), 'wt', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(R[0].keys())); w.writeheader(); w.writerows(R)
print('buildings', len(B), 'zones', len(Z))
