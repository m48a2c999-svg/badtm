# -*- coding: utf-8 -*-
"""운전 시간 시차 참고 계산(5.8절 참고 행) — 네 지역 591동 결과를 모아 기본 DB에 넣는다 — 2026-12-20.

usage: python3 tools/shift707_reduce.py <calc9_dir>
  <calc9_dir>: calc9 브랜치 작업 트리(calc/r4/shift_offsets_r4d.csv, calc/r3/data/r3/targets_sim_r4*.csv)
입력: r4dres-0..19 브랜치(네 지역 591동 × S1c_D1·S1c_D2 = 1,182회), r4res-0..19·r4res-local 브랜치(개선 전 S1c, 시차 없음).
규칙: 역삼 257동과 같다. 건물마다 재실·조명·기기·공조 운전·설정 온도 스케줄(설계일 제외)을 정수 시간만큼 옮긴다.
      D1 ∈ {−1, 0, +1}시간, D2 ∈ {−2, …, +2}시간. 겹치는 141동은 역삼 257동과 같은 값, 나머지는 고정 난수(seed 20261220).
출력(기본 DB data/db/research.sqlite):
  shift707_offsets — 707동 건물별 시차(역삼 257동: buildings.shift_D1_h·shift_D2_h, 네 지역 591동: 이번 계산)
  shift707_bld     — 네 지역 591동 건물별 D1·D2 결과(EUI·피크와 개선 전 대비 변화)
  shift707_area    — 지역(역삼·도심·강남·여의도·마포·네 지역 합)별 합산 피크·동시율·변화(역삼은 기본 DB block_257 값)
  shift707_gagu    — 네 지역 154개 가구별 합산 피크·동시율·변화
  data/db/csv/hourly_area_8760.csv.gz 에 시차 열(지역 × D1·D2) 추가
검증(tools/derived/u707/verify_shift707.json): 1,182회 모두 있음, 결과 파일의 시차 = 지정 시차, 시차 0인 실행(입력이 S1c와 같음)과 S1c의 차이."""
import sys, os, gzip, json, csv, pickle, sqlite3, subprocess, io
import numpy as np

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
C9 = sys.argv[1]
REG = {'cbd': '도심', 'gbd': '강남', 'ybd': '여의도', 'mpo': '마포'}
dm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365]


def git(*a):
    return subprocess.run(['git', '-C', REPO] + list(a), capture_output=True, check=True).stdout


class Cat:
    def __init__(self):
        self.p = subprocess.Popen(['git', '-C', REPO, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def get(self, spec):
        self.p.stdin.write((spec + '\n').encode()); self.p.stdin.flush()
        hdr = self.p.stdout.readline().split(); n = int(hdr[2]); b = self.p.stdout.read(n); self.p.stdout.read(1)
        return b


cat = Cat()
db = sqlite3.connect(os.path.join(REPO, 'data/db/research.sqlite'))
B707 = db.execute("select id, dataset, sim_key, osm_id_area4 from bld707").fetchall()
ID591 = {k: i for i, ds, k, _ in B707 if ds != '역삼 257동'}
ID591.update({f'gbd|{o4}': i for i, ds, k, o4 in B707 if ds == '역삼 257동' and o4})
OFF = {(r['region'][2:], r['osm']): r for r in csv.DictReader(open(os.path.join(C9, 'calc/r4/shift_offsets_r4d.csv')))}
T = {}
for g in REG:
    for r in csv.DictReader(open(os.path.join(C9, f'calc/r3/data/r3/targets_sim_r4{g}.csv'), encoding='utf-8-sig')):
        T[(g, r['osm'])] = r['block']


def listing(branches, want):
    out = {}
    for br in branches:
        try: ls = git('ls-tree', '-r', f'origin/{br}', 'res/').decode().splitlines()
        except subprocess.CalledProcessError: continue
        for line in ls:
            meta, path = line.split('\t')
            if not path.endswith('.pkl.gz'): continue
            g, fn = path.split('/')[1:3]
            osm, tag = fn[:-7].split('_', 1)
            if tag in want: out[(g[2:], osm, tag)] = meta.split()[2]
    return out


base = listing([f'r4res-{k}' for k in range(20)] + ['r4res-local'], {'S1c'})
shf = listing([f'r4dres-{k}' for k in range(20)], {'S1c_D1', 'S1c_D2'})
CHK = dict(n_base=len(base), n_shift=len(shf))
assert len(base) == 591, len(base)
H = {}; BLK = {}; BLD = []; det = []; off_bad = 0; missing = []
for (g, osm), o in sorted(OFF.items()):
    d0 = pickle.loads(gzip.decompress(cat.get(base[(g, osm, 'S1c')])))
    h0 = np.asarray(d0['hourly_kW'], float)
    for sc, k in (('S1', None), ('S1_D1', 'D1'), ('S1_D2', 'D2')):
        if k is None:
            d, h = d0, h0
        else:
            key = (g, osm, f'S1c_{k}')
            if key not in shf: missing.append(key); continue
            d = pickle.loads(gzip.decompress(cat.get(shf[key]))); h = np.asarray(d['hourly_kW'], float)
            want = int(o[k]); got = (d.get('scen_over') or {}).get('shift')
            if got is not None and int(got) != want: off_bad += 1
            if want == 0: det.append((bool(np.array_equal(h, h0) and d['EUI'] == d0['EUI']), abs(d['EUI'] / d0['EUI'] - 1), abs(h.max() / h0.max() - 1), float(np.abs(h - h0).max())))
            BLD.append((ID591[f'{g}|{osm}'], REG[g], k, want, float(d['EUI']), float(100 * (d['EUI'] / d0['EUI'] - 1)), float(h.max()), float(100 * (h.max() / h0.max() - 1))))
        H.setdefault((REG[g], sc), np.zeros(8760))[:] += h
        H.setdefault(('네 지역 합', sc), np.zeros(8760))[:] += h
        s = BLK.setdefault((REG[g], T[(g, osm)], sc), [np.zeros(8760), 0.0, 0]); s[0] += h; s[1] += h.max(); s[2] += 1
        s = BLK.setdefault(('*', REG[g], sc), [np.zeros(8760), 0.0, 0]); s[1] += h.max(); s[2] += 1
        s = BLK.setdefault(('*', '네 지역 합', sc), [np.zeros(8760), 0.0, 0]); s[1] += h.max(); s[2] += 1
CHK.update(missing=len(missing), offset_mismatch=off_bad, zero_shift_runs=len(det), zero_shift_identical=sum(x[0] for x in det),
           zero_shift_max_rel_EUI=max(x[1] for x in det), zero_shift_max_rel_bldg_peak=max(x[2] for x in det),
           zero_shift_median_rel_bldg_peak=float(np.median([x[2] for x in det])), zero_shift_max_abs_hourly_kW=max(x[3] for x in det),
           zero_shift_note='시차 0인 실행은 개선 전 S1c와 입력 파일이 같다(build.py는 shift=0이면 스케줄을 바꾸지 않음). 다시 실행한 결과가 비트 단위로 같지 않은 경우의 차이는 계산 환경의 부동소수점 차이로 보이나 원인은 따로 확인하지 않음.')
if missing:
    print('MISSING', len(missing), missing[:5]); json.dump(CHK, open('/tmp/shift_partial.json', 'w')); sys.exit(1)
# 기준(S1) 가구 피크가 기본 DB gagu4_peak와 같은지
gp = {(a, gg): pk for a, gg, pk in db.execute("select area, gagu, peak_kW from gagu4_peak where alt='S1' and cond='차폐 포함'")}
CHK['gagu_S1_vs_gagu4_peak_max_abs_kW'] = float(max(abs(v[0].max() - gp[(a, gg)]) for (a, gg, sc), v in BLK.items() if a != '*' and sc == 'S1'))
lab = lambda i: f'{np.searchsorted(dm, i // 24, side="right"):02d}-{i // 24 - dm[np.searchsorted(dm, i // 24, side="right") - 1] + 1:02d} {i % 24}시'
area_rows = []
for a in ['도심', '강남', '여의도', '마포', '네 지역 합']:
    p0 = H[(a, 'S1')].max()
    for sc in ('S1', 'S1_D1', 'S1_D2'):
        h = H[(a, sc)]; sp = BLK[('*', a, sc)][1]; n = BLK[('*', a, sc)][2]
        area_rows.append((a, sc, n, round(float(h.max()), 1), None if sc == 'S1' else round(float(100 * (h.max() / p0 - 1)), 3), round(float(h.max() / sp), 4),
                          round(float(h.mean() / h.max()), 4), lab(int(h.argmax()))))
for sc, pk, dp, cf, lf, hr in db.execute("select scenario, peak_kW, dpeak_pct, CF, LF, peak_hour from block_257 where scenario in ('S1','S1_D1','S1_D2')"):
    area_rows.insert(0, ('역삼', sc, 257, pk, None if sc == 'S1' else dp, cf, lf, lab(int(hr))))
area_rows.sort(key=lambda r: (['역삼', '도심', '강남', '여의도', '마포', '네 지역 합'].index(r[0]), ['S1', 'S1_D1', 'S1_D2'].index(r[1])))
gagu_rows = []
for (a, gg, sc), (s, sp, n) in sorted(BLK.items()):
    if a == '*': continue
    p0 = BLK[(a, gg, 'S1')][0].max()
    gagu_rows.append((a, gg, sc, n, round(float(s.max()), 2), None if sc == 'S1' else round(float(100 * (s.max() / p0 - 1)), 3), round(float(s.max() / sp), 4), lab(int(s.argmax()))))
# 기본 DB 반영
for t in ('shift707_offsets', 'shift707_bld', 'shift707_area', 'shift707_gagu'):
    db.execute(f'drop table if exists {t}')
db.execute('create table shift707_offsets(id text, calc text, area text, D1_h integer, D2_h integer, source text)')
rows = []
for i, ds, k, o4 in B707:
    if ds == '역삼 257동':
        r = db.execute('select shift_D1_h, shift_D2_h from buildings where osm_id=(select osm_id from targets707 where id=?)', (i,)).fetchone()
        rows.append((i, '역삼 257동', '역삼', r[0], r[1], '역삼 257동 계산(5.8절)'))
for (g, osm), o in sorted(OFF.items()):
    rows.append((ID591[f'{g}|{osm}'], '네 지역 591동', REG[g], int(o['D1']), int(o['D2']), '역삼 257동과 같은 값' if o['src'] == 'yeoksam257' else '고정 난수(seed 20261220)'))
db.executemany('insert into shift707_offsets values (?,?,?,?,?,?)', rows)
CHK['offsets_rows'] = len(rows); CHK['offsets_257_null'] = sum(1 for r in rows if r[3] is None)
db.execute('create table shift707_bld(id text, area text, scen text, shift_h integer, EUI real, dEUI_pct real, peak_kW real, dpeak_pct real)')
db.executemany('insert into shift707_bld values (?,?,?,?,?,?,?,?)', BLD)
db.execute('create table shift707_area(area text, scen text, n integer, peak_kW real, dpeak_pct real, CF real, LF real, peak_time text)')
db.executemany('insert into shift707_area values (?,?,?,?,?,?,?,?)', area_rows)
db.execute('create table shift707_gagu(area text, gagu text, scen text, n integer, peak_kW real, dpeak_pct real, CF real, peak_time text)')
db.executemany('insert into shift707_gagu values (?,?,?,?,?,?,?,?)', gagu_rows)
db.execute("delete from meta where key='shift707_20261220'")
db.execute("insert into meta values ('shift707_20261220', ?)", ('운전 시간 시차 참고 계산: 네 지역 591동 × D1(±1시간)·D2(±2시간) 1,182회(GitHub Actions, EnergyPlus 23.2, 보정 기준·주변 차폐 포함, 장치 없음). '
                                                              '역삼 257동(5.8절 참고 행)과 같은 규칙. 시뮬레이션 값이며 실측이 아니다.',))
db.commit()
gs = {}
for a, gg, sc, n, pk, dp, cf, _ in gagu_rows:
    if sc != 'S1' and n >= 2: gs.setdefault((a, sc), []).append(dp)
CHK['gagu_dpeak_median_n2plus'] = {f'{a}|{sc}': round(float(np.median(v)), 3) for (a, sc), v in sorted(gs.items())}
CHK['area'] = [dict(zip(['area', 'scen', 'n', 'peak_kW', 'dpeak_pct', 'CF', 'LF', 'peak_time'], r)) for r in area_rows]
CHK['bld_dEUI_median'] = {k: round(float(np.median([r[5] for r in BLD if r[2] == k])), 3) for k in ('D1', 'D2')}
# 8,760시간 CSV에 시차 열 추가
hcsv = os.path.join(REPO, 'data/db/csv/hourly_area_8760.csv.gz')
R = list(csv.reader(gzip.open(hcsv, 'rt', encoding='utf-8')))
hdr = [c for c in R[0] if '_S1_D' not in c]; keep = [R[0].index(c) for c in hdr]
bh = {}
for sc, h, kw in db.execute("select scenario, hour, kW from block_257_hourly where scenario in ('S1_D1','S1_D2')"):
    bh.setdefault(sc, np.zeros(8760))[h] = kw
add = [('역삼', sc, bh[sc]) for sc in ('S1_D1', 'S1_D2')] + [(a, sc, H[(a, sc)]) for a in ('도심', '강남', '여의도', '마포') for sc in ('S1_D1', 'S1_D2')]
with gzip.GzipFile(hcsv, 'wb', mtime=0) as gf:
    f = io.TextIOWrapper(gf, encoding='utf-8', newline=''); w = csv.writer(f)
    w.writerow(hdr + [f'{a}_{sc}_kW' for a, sc, _ in add])
    for k, row in enumerate(R[1:]):
        w.writerow([row[j] for j in keep] + [f'{v[k]:.1f}' for _, _, v in add])
    f.flush(); f.detach()
CHK['hourly_csv_cols'] = len(hdr) + len(add)
json.dump(CHK, open(os.path.join(REPO, 'tools/derived/u707/verify_shift707.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in CHK.items() if k != 'area'}, ensure_ascii=False, indent=1))
for r in area_rows: print(r)
