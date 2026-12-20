# -*- coding: utf-8 -*-
"""707동 상세 자료(제6장 존·월·24시간 분해, 네 지역 8,760시간 합산)를 기본 DB와 분리해 만든다 — 2026-12-20.

usage: python3 tools/detail707_build.py <red_dir>
  <red_dir>: 네 지역 압축 결과 red_r4{cbd,gbd,ybd,mpo}.json.gz (r4 브랜치 calc/r4/final_20261123/pred)
입력: 이 저장소의 res7-0..19 브랜치(역삼 257동 calc7, 시간별 전력), r4res-0..19·r4res-local 브랜치(네 지역 591동, 시간별 전력),
      tools/derived/ch6_res7/res7_{buildings,zones}.csv.gz(역삼 257동 존·월별), data/db/research.sqlite(bld707 건물 번호).
출력:
  data/db/research_detail.sqlite(.gz) — zone707(건물×조건×층대×입면), band707(층대별 층 배수), monthly707(건물×조건×항목, 1~12월), profile24_707(건물×조건×곡선, 0~23시)
  data/db/csv/hourly_area_8760.csv.gz — 지역별(역삼·도심·강남·여의도·마포) 조건별 계산 대상 전체의 시간별 전력 합(kW), 8,760시간
조건은 본문 10개(장치 없음 S1과 9개 대안), 보정 기준·주변 차폐 포함. 모든 값은 EnergyPlus 23.2 시뮬레이션 값이며 원고 수치는 바꾸지 않는다.
검증(tools/derived/u707/verify_detail707.json): 건물별 시간 전력 최댓값 = 압축 결과의 피크, 가구별 합산 피크 = 기본 DB gagu4_peak,
역삼 합산 = 기본 DB block_257_hourly, 월별 전기 합 = 연간 전기. 원고 표 6-4·6-5 재현은 tools/detail707_verify.py."""
import sys, os, gzip, json, csv, pickle, sqlite3, subprocess, io
import numpy as np

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
RED = sys.argv[1]
TAGS = {'S1': 'S1c', 'F0': 'F0c', 'LH_F0': 'LH_F0c', 'VF_F0': 'VF_F0c', 'S3': 'S3@c', 'LH_C': 'LH_C@c', 'VF_C': 'VF_C@c',
        'BT_T300': 'BT_T300c', 'LT_T300': 'LT_T300c', 'PK': 'PKY@c'}
INV = {v: k for k, v in TAGS.items()}
ALTS = list(TAGS)
REG = {'cbd': '도심', 'gbd': '강남', 'ybd': '여의도', 'mpo': '마포'}
dm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365]
db = sqlite3.connect(os.path.join(REPO, 'data/db/research.sqlite'))
B707 = db.execute("select id, dataset, area, sim_key, osm_id_area4 from bld707").fetchall()
ID257 = {k: i for i, ds, a, k, _ in B707 if ds == '역삼 257동'}
ID591 = {k: i for i, ds, a, k, _ in B707 if ds != '역삼 257동'}       # 'cbd|w…' (네 지역에만 있는 450동)
ID591.update({f'gbd|{o4}': i for i, ds, a, k, o4 in B707 if ds == '역삼 257동' and o4})   # 역삼과 겹치는 141동은 역삼 번호로
assert len(ID257) == 257 and len(ID591) == 591


def git(*a):
    return subprocess.run(['git', '-C', REPO] + list(a), capture_output=True, check=True).stdout


class Cat:
    """git cat-file --batch 로 블롭을 빠르게 읽는다."""
    def __init__(self):
        self.p = subprocess.Popen(['git', '-C', REPO, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def get(self, spec):
        self.p.stdin.write((spec + '\n').encode()); self.p.stdin.flush()
        hdr = self.p.stdout.readline().split()
        n = int(hdr[2]); b = self.p.stdout.read(n); self.p.stdout.read(1)
        return b


cat = Cat()
CHK = {}

# ---------- 네 지역 591동: 시간별 전력(r4res) ----------
# reduce_all.sh와 같은 우선순위: 0..19 다음 local, 뒤 브랜치가 앞을 덮어씀
src = {}
for br in [f'r4res-{k}' for k in range(20)] + ['r4res-local']:
    for line in git('ls-tree', '-r', f'origin/{br}', 'res/').decode().splitlines():
        meta, path = line.split('\t')
        if not path.endswith('.pkl.gz'): continue
        g, fn = path.split('/')[1:3]
        osm, tag = fn[:-7].split('_', 1)
        if tag in INV:
            src[(g[2:], osm, tag)] = meta.split()[2]
print('r4 main pickles', len(src), flush=True)
red = {g: json.load(gzip.open(os.path.join(RED, f'red_r4{g}.json.gz'))) for g in REG}
T = {}
for g in REG:
    for r in csv.DictReader(open(os.path.join(RED, f'../../../r3/data/r3/targets_sim_r4{g}.csv'), encoding='utf-8-sig')):
        T[(g, r['osm'])] = r['block']
H = {}            # (지역, alt) -> 8760
BLK = {}          # (지역, 가구, alt) -> [합, 피크합, n]
pk_diff = []
for (g, osm, tag), sha in sorted(src.items()):
    d = pickle.loads(gzip.decompress(cat.get(sha)))
    hk = np.asarray(d['hourly_kW'], dtype=float)
    alt = INV[tag]
    H.setdefault((REG[g], alt), np.zeros(8760))[:] += hk
    s = BLK.setdefault((REG[g], T[(g, osm)], alt), [np.zeros(8760), 0.0, 0]); s[0] += hk; s[1] += hk.max(); s[2] += 1
    pk_diff.append(abs(hk.max() - red[g]['buildings'][osm][tag]['peak_kW']))
CHK['591_building_peak_vs_red'] = dict(n=len(pk_diff), max_abs_kW=float(max(pk_diff)))
gp = {(a, gg, al): (pk, n) for a, gg, al, pk, n in db.execute("select area, gagu, alt, peak_kW, n from gagu4_peak where cond='차폐 포함'")}
dd = []
for (a, gg, al), (s, sp, n) in BLK.items():
    ref = gp.get((a, gg, al))
    if ref: dd.append((abs(s.max() - ref[0]), n == ref[1]))
CHK['gagu_peak_vs_gagu4_peak'] = dict(n=len(dd), max_abs_kW=float(max(x for x, _ in dd)), n_count_match=sum(y for _, y in dd))

# ---------- 역삼 257동: 시간별 전력(res7) ----------
r7 = {}
for k in range(20):
    for line in git('ls-tree', '-r', f'origin/res7-{k}').decode().splitlines():
        meta, path = line.split('\t')
        if path.endswith('.pkl.gz'):
            nm, tag = os.path.basename(path)[:-7].split('_', 1)
            if tag in INV: r7[(nm, tag)] = meta.split()[2]
print('res7 main pickles', len(r7), flush=True)
JUL257 = {}
BAND257 = {}
pk7 = {}
import pandas as pd
RB = pd.read_csv(os.path.join(REPO, 'tools/derived/ch6_res7/res7_buildings.csv.gz'))
RZ = pd.read_csv(os.path.join(REPO, 'tools/derived/ch6_res7/res7_zones.csv.gz'))
for _, r in RB.iterrows(): pk7[(r.sim_name, r.alt)] = r.peak_kW
d7 = []
for (nm, tag), sha in sorted(r7.items()):
    d = pickle.loads(gzip.decompress(cat.get(sha)))
    hk = np.asarray(d['hourly_kW'], dtype=float); alt = INV[tag]
    H.setdefault(('역삼', alt), np.zeros(8760))[:] += hk
    JUL257[(nm, alt)] = hk[dm[6] * 24:dm[7] * 24].reshape(-1, 24).mean(0)
    if alt == 'S1': BAND257[nm] = (d['meta']['bands'], d['meta']['counts'])
    d7.append(abs(hk.max() - pk7[(nm, alt)]))
CHK['257_building_peak_vs_res7'] = dict(n=len(d7), max_abs_kW=float(max(d7)))
bh = {}
for sc, h, kw in db.execute("select scenario, hour, kW from block_257_hourly"):
    bh.setdefault(sc, np.zeros(8760))[h] = kw
CHK['yeoksam_sum_vs_block_257_hourly'] = {a: float(np.abs(np.round(H[('역삼', a)]) - bh[a]).max()) for a in ALTS if a in bh}

# ---------- 상세 DB ----------
out = os.path.join(REPO, 'data/db/research_detail.sqlite')
if os.path.exists(out): os.remove(out)
c = sqlite3.connect(out)
c.executescript("""
create table meta(key text primary key, value text);
create table zone707(id text, calc text, alt text, band text, facade text, light_kWh real, cool_kWh real, heat_kWh real, win_inc real, zone_udi real);
create table monthly707(id text, calc text, alt text, item text, m01 real, m02 real, m03 real, m04 real, m05 real, m06 real, m07 real, m08 real, m09 real, m10 real, m11 real, m12 real);
create table band707(id text, calc text, band text, floor_from integer, floor_to integer, mult integer);
create table profile24_707(id text, calc text, alt text, curve text, h00 real, h01 real, h02 real, h03 real, h04 real, h05 real, h06 real, h07 real, h08 real, h09 real, h10 real, h11 real,
  h12 real, h13 real, h14 real, h15 real, h16 real, h17 real, h18 real, h19 real, h20 real, h21 real, h22 real, h23 real);
""")
Z, M, P, BD = [], [], [], []
for nm, (bands, counts) in BAND257.items():
    for k, ((a, b), n) in enumerate(zip(bands, counts)):
        BD.append((ID257[nm], '역삼 257동', f'B{k + 1}', int(a), int(b), int(n)))
# 역삼 257동
for _, r in RZ.iterrows():
    Z.append((ID257[r.sim_name], '역삼 257동', r.alt, r.band, r.facade, r.light_kWh, r.zone_cool_kWh, r.zone_heat_kWh, r.win_inc, r.zone_udi))
mon_chk = []
for _, r in RB.iterrows():
    i = ID257[r.sim_name]
    el = [r[f'el_m{m:02d}_kWh'] for m in range(1, 13)]; gas = [r[f'gas_m{m:02d}_kWh'] for m in range(1, 13)]
    M.append((i, '역삼 257동', r.alt, 'el_kWh', *el)); M.append((i, '역삼 257동', r.alt, 'gas_kWh', *gas))
    mon_chk.append(abs(sum(el) / r.area_m2 - r.Electricity_Facility) / r.Electricity_Facility)
    P.append((i, '역삼 257동', r.alt, 'jul_el_kW', *[float(x) for x in JUL257[(r.sim_name, r.alt)]]))
# 네 지역 591동
for g in REG:
    for osm, recs in red[g]['buildings'].items():
        i = ID591[f'{g}|{osm}']
        mt = recs['S1c']['meta']
        for k, ((a, b), n) in enumerate(zip(mt['bands'], mt['counts'])):
            BD.append((i, '네 지역 591동', f'B{k + 1}', int(a), int(b), int(n)))
        for alt, tag in TAGS.items():
            d = recs[tag]
            for z, v in d['zone'].items():
                band, fac = z.split('_')
                Z.append((i, '네 지역 591동', alt, band, fac, v['light'], v['cool'], v['heat'], d['win_inc'].get(z), d['zone_udi'].get(z)))
            for item, key in (('el_kWh', 'monthly_el_kWh'), ('gas_kWh', 'monthly_gas_kWh'), ('cool_el_kWh', 'monthly_cool_el_kWh'), ('heat_gas_kWh', 'monthly_heat_gas_kWh')):
                M.append((i, '네 지역 591동', alt, item, *d[key]))
            mon_chk.append(abs(sum(d['monthly_el_kWh']) / d['area'] - d['eu']['Electricity:Facility']) / d['eu']['Electricity:Facility'])
            P.append((i, '네 지역 591동', alt, 'jul_el_kW', *d['jul_el'])); P.append((i, '네 지역 591동', alt, 'jan_heat_gas_kW', *d['jan_heat']))
CHK['monthly_el_sum_vs_annual'] = dict(n=len(mon_chk), max_rel=float(max(mon_chk)))
c.executemany('insert into zone707 values (?,?,?,?,?,?,?,?,?,?)', Z)
c.executemany('insert into monthly707 values (' + ','.join('?' * 16) + ')', M)
c.executemany('insert into band707 values (?,?,?,?,?,?)', BD)
c.executemany('insert into profile24_707 values (' + ','.join('?' * 28) + ')', P)
note = ('707동(역삼 257동 + 네 지역 591동, 건물 번호는 기본 DB bld707.id) 제6장 상세. calc는 계산 출처(역삼 257동·네 지역 591동)로, 두 대상에 함께 속하는 141동은 두 계산이 모두 들어 있다(같은 역삼 번호). 조건: 본문 10개(S1·9개 대안), 보정 기준·주변 차폐 포함. '
        'zone707: 층대(B1~B5)×입면(S·E·N·W) 외주부 존의 조명·존 냉방·존 난방(kWh/년, 대표 층에 층 배수를 곱한 층대 합), 창면 일사(win_inc), 존 UDI(0~1). 건물 외주부 합은 그대로 더한다. '
        'band707: 층대별 층 범위와 층 배수(대표 층 1개 층 값 = zone707 값 ÷ mult). '
        'monthly707: 월별 전기·가스(kWh), 네 지역은 냉방 전기·난방 가스도 있음(역삼 257동 원계산은 월별 냉방·난방을 따로 저장하지 않음). '
        'profile24_707: 7월 평균 일 전력 곡선(kW, 707동), 1월 평균 일 난방 가스 곡선(kW, 네 지역 591동). EnergyPlus 23.2 시뮬레이션 값.')
c.executemany('insert into meta values (?,?)', [('detail707_20261220', note), ('rows', json.dumps(dict(zone707=len(Z), band707=len(BD), monthly707=len(M), profile24_707=len(P))))])
c.commit(); c.execute('vacuum'); c.close()
CHK['rows'] = dict(zone707=len(Z), band707=len(BD), monthly707=len(M), profile24_707=len(P))
CHK['detail_db_bytes'] = os.path.getsize(out)
import shutil
with open(out, 'rb') as fi, gzip.GzipFile(out + '.gz', 'wb', mtime=0, compresslevel=9) as fo: shutil.copyfileobj(fi, fo)
CHK['detail_db_gz_bytes'] = os.path.getsize(out + '.gz')

# ---------- 8,760시간 합산 CSV ----------
hcsv = os.path.join(REPO, 'data/db/csv/hourly_area_8760.csv.gz')
cols = [(a, al) for a in ('역삼', '도심', '강남', '여의도', '마포') for al in ALTS]
mon = np.repeat(np.arange(1, 13), np.diff(dm) * 24); day = np.concatenate([np.repeat(np.arange(1, n + 1), 24) for n in np.diff(dm)])
with gzip.GzipFile(hcsv, 'wb', mtime=0) as gf:
    f = io.TextIOWrapper(gf, encoding='utf-8', newline='')
    w = csv.writer(f)
    w.writerow(['hour', 'month', 'day', 'hod'] + [f'{a}_{al}_kW' for a, al in cols])
    for h in range(8760):
        w.writerow([h, mon[h], day[h], h % 24] + [f'{H[k][h]:.1f}' for k in cols])
    f.flush(); f.detach()
CHK['hourly_csv_bytes'] = os.path.getsize(hcsv)
CHK['area_peaks_kW'] = {f'{a}_{al}': round(float(H[(a, al)].max()), 1) for a, al in cols if al in ('S1', 'PK')}
json.dump(CHK, open(os.path.join(REPO, 'tools/derived/u707/verify_detail707.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps(CHK, ensure_ascii=False, indent=1))
