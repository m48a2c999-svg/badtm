# -*- coding: utf-8 -*-
"""네 지역 591동 운전 시간 시차 참고 계산(D1: ±1시간, D2: ±2시간) 작업 목록 — 2026-12-20.

역삼 257동 5.8절(표 5-12 참고 행)과 같은 규칙: 건물마다 재실·조명·기기·공조 운전·설정 온도 스케줄(설계일 제외)을
정수 시간만큼 앞당기거나 늦춘다(sim/build.py shift_compact). 시차는 건물마다 독립: D1 ∈ {−1, 0, +1}, D2 ∈ {−2, …, +2}.
역삼과 겹치는 141동(강남)은 역삼 257동에 쓴 값(DB buildings.shift_D1_h·shift_D2_h)을 그대로 쓰고, 나머지는 고정 난수(seed 20261220).
장치 없음, 보정 기준(기기 1.0, 냉동기 COP 배수 2.0), 주변 차폐 포함 — 개선 전 S1c와 같은 조건에 시차만 다르다.
출력: shards_d/shard_XX.json(20개), shift_offsets_r4d.csv"""
import json, os, csv
import numpy as np, pandas as pd
H = os.path.dirname(os.path.abspath(__file__)); D = os.path.join(H, '..', 'r3', 'data', 'r3')
OV = json.load(open(os.path.join(H, 'shift_overlap141.json')))
rng = np.random.default_rng(20261220)
rows = []
for reg in ('cbd', 'gbd', 'ybd', 'mpo'):
    t = pd.read_csv(os.path.join(D, f'targets_sim_r4{reg}.csv'), dtype={'key': str}).sort_values('osm')
    for _, r in t.iterrows():
        d1, d2 = int(rng.integers(-1, 2)), int(rng.integers(-2, 3))
        src = 'random'
        if reg == 'gbd' and r.osm in OV:
            d1, d2 = OV[r.osm]; src = 'yeoksam257'
        rows.append(dict(region='r4' + reg, osm=r.osm, floors=int(r.floors), area=float(r.totArea or 0), D1=d1, D2=d2, src=src))
assert len(rows) == 591
with open(os.path.join(H, 'shift_offsets_r4d.csv'), 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
jobs = []
for r in rows:
    for k in ('D1', 'D2'):
        jobs.append((r['floors'] * max(r['area'], 1) ** 0.5, [0, r['region'], [r['osm'], f'S1c_{k}', {'epd_mult': 1.0, 'cop_mult': 2.0, '_enduse': True, 'shift': r[k]}, True]]))
jobs.sort(key=lambda x: -x[0])
NS = 20; load = [0.0] * NS; sh = [[] for _ in range(NS)]
for cost, j in jobs:
    k = load.index(min(load)); sh[k].append(j); load[k] += cost
os.makedirs(os.path.join(H, 'shards_d'), exist_ok=True)
for k in range(NS):
    json.dump(sh[k], open(os.path.join(H, 'shards_d', f'shard_{k:02d}.json'), 'w'))
print(len(jobs), 'jobs', [len(s) for s in sh])
print('overlap offsets used', sum(r['src'] == 'yeoksam257' for r in rows))
