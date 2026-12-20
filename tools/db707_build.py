# -*- coding: utf-8 -*-
"""707동 통합 테이블을 공개 DB(research.sqlite)에 추가한다 — 2026-12-20.

역삼 257동과 네 지역 591동을 같은 조건·같은 열 구조로 묶는다. 겹치는 141동은 학위논문과 같이 역삼 계산값을 쓰고,
네 지역 계산값은 비교용 cmp141에 둔다. 시뮬레이션은 새로 하지 않고 저장된 결과만 쓴다.

입력
  data/db/research.sqlite          targets707, results_257_cond, results_257_enduse
  tools/derived/u707/b707.csv      12/07 통합 파일(학위논문 표 5-2~5-10의 근거)
  tools/derived/u707/{f0d257,cp257_have,cp257_res8}.json
  <red_dir>/red_r4{cbd,gbd,ybd,mpo}.json.gz   저장소 r4 브랜치 calc/r4/final_20261123/pred/

만드는 테이블
  (대안 이름은 alternatives.tag로 이어 붙임: alt = F0·LH_F0·…·PK)
  bld707            707동 × 건물 속성·개선 전 지표
  res707            707동 × 9개 대안 × 조건(차폐 포함 / 차폐 제외 / 냉방 기간 작동 / 연중 작동 / 야간 걷음) 변화
  drive707          707동 × 키네틱 6종 × 작동 횟수·구동 전력량(대기 0/0.5/1 W)·구동 포함 EUI 변화
  drive707_summary  키네틱 6종 × 대기전력 중앙값 요약과 손익분기 대기전력
  cmp141            겹침 141동 × 9개 대안: 역삼 계산값과 네 지역(강남) 계산값
  gagu4_peak        네 지역 154개 가구 × 조건별 가구 합산 피크전력·동시율·전기 원단위

사용: python3 tools/db707_build.py <red_dir>
"""
import sys, os, csv, json, gzip, sqlite3, statistics as st
from datetime import datetime, timedelta

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(H, 'data/db/research.sqlite')
U = os.path.join(H, 'tools/derived/u707')
RED_DIR = sys.argv[1]

ALT = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
KIN = ['S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK']
NAME = {'F0': '블라인드 고정', 'LH_F0': '수평 루버 고정', 'VF_F0': '수직 루버 고정', 'S3': '블라인드 컷오프 각도 제어',
        'LH_C': '수평 루버 컷오프 각도 제어', 'VF_C': '수직 루버 컷오프 각도 제어', 'BT_T300': '블라인드 일사량 기준 제어',
        'LT_T300': '수평 루버 일사량 기준 제어', 'PK': '피크 시간대 차양 폐쇄'}
RED_TAG = {'S1': 'S1c', 'F0': 'F0c', 'LH_F0': 'LH_F0c', 'VF_F0': 'VF_F0c', 'S3': 'S3@c', 'LH_C': 'LH_C@c', 'VF_C': 'VF_C@c',
           'BT_T300': 'BT_T300c', 'LT_T300': 'LT_T300c', 'PK': 'PKY@c'}
RED_NS = {k: v for k, v in {'S1': 'S1@ns', 'F0': 'F0@ns', 'LH_F0': 'LH_F0@ns', 'VF_F0': 'VF_F0@ns', 'S3': 'S3@ns',
                            'LH_C': 'LH_C@ns', 'VF_C': 'VF_C@ns', 'BT_T300': 'BT_T300@ns', 'LT_T300': 'LT_T300@ns', 'PK': 'PKY@ns'}.items()}
COOLP = {'S3': 'SC@c', 'LH_C': 'LH_CS@c', 'VF_C': 'VF_CS@c', 'PK': 'PKS@c'}   # 냉방 기간(5~9월) 작동
YEAR = {'BT_T300': 'BT_T300__Y@c', 'LT_T300': 'LT_T300__Y@c'}              # 일사량 기준 제어 연중 작동
AREA = {'도심': 'cbd', '강남': 'gbd', '여의도': 'ybd', '마포': 'mpo'}
AREA_KO = {v: k for k, v in AREA.items()}


def fnum(x):
    if x in (None, '', 'nan', 'None'): return None
    v = float(x)
    return None if v != v else v


def pct(x, x0): return (x / x0 - 1) * 100


c = sqlite3.connect(DB)
T = {r[0]: dict(zip([d[0] for d in c.execute('select * from targets707').description], r)) for r in c.execute('select * from targets707')}
B = {r['id']: r for r in csv.DictReader(open(os.path.join(U, 'b707.csv'), encoding='utf-8-sig'))}
assert len(B) == 707 and set(B) == set(T)
RED = {reg: json.load(gzip.open(os.path.join(RED_DIR, f'red_r4{reg}.json.gz'))) for reg in AREA.values()}
F0D = json.load(open(os.path.join(U, 'f0d257.json')))
CP = json.load(open(os.path.join(U, 'cp257_have.json'))); CP.update(json.load(open(os.path.join(U, 'cp257_res8.json'))))
COND = {}
for sim, cond, tag, EUI, pk, udi, pmv in c.execute('select sim_name,cond,tag,EUI,peak_kW,UDI,PMV_ok from results_257_cond'):
    COND[(sim, cond, tag)] = dict(EUI=EUI, pk=pk, udi=udi, pmv=pmv)
FPT = {sim: fa + pu + hr for sim, fa, pu, hr in
       c.execute("select sim_name, Fans_Electricity, Pumps_Electricity, HeatRejection_Electricity from results_257_enduse where alt='S1'")}

# ---------- bld707 ----------
bld, res, drv, chk = [], [], [], []
for i in sorted(B):
    b, t = B[i], T[i]
    y = b['src'] == 'Y'
    area = fnum(b['area_c7']) if y else fnum(b['area_red'])
    fpt0 = FPT[b['key']] if y else fnum(b['fpt0'])
    bld.append(dict(id=i, dataset=t['dataset'], area=t['area'], zone=t['zone'], name=t['name'],
                    calc=('역삼 계산' if y else '네 지역 계산'), sim_key=b['key'], osm_id=t['osm_id'], osm_id_area4=t['osm_id_area4'],
                    overlap141=int(b['overlap']), floors=fnum(b['floors']), approval_year=t['approval_year'],
                    model_area_m2=area, obstruction_deg=fnum(b['obstr']), obstruction_class=b['oclass'],
                    EUI0=fnum(b['EUI0']), EUI0_nosh=fnum(b['EUI0_ns']), peak0_kW=fnum(b['pk0']), UDI0=fnum(b['udi0']),
                    UDI0_nosh=fnum(b['udi0_ns']), PMV0=fnum(b['pmv0']), heat0=fnum(b['heat0']), cool0=fnum(b['cool0']),
                    light0=fnum(b['light0']), fan_pump_tower0=fpt0, prim0=fnum(b['pe0']), cert0=fnum(b['ce0'])))

    # 추가 조건의 열쾌적(PMV) 변화와 야간 걷음의 피크·UDI: 원 결과에서 계산
    if y:
        s0 = COND[(b['key'], '차폐 포함', 'S1')]
        base = dict(EUI=s0['EUI'], pk=s0['pk'], udi=s0['udi'], pmv=s0['pmv'])
        get_c = lambda a: (lambda x: x and dict(EUI=x['EUI'], pk=x['peak_kW'], udi=x['UDI'], pmv=x['PMV_ok']))(CP.get(f"{b['key']}|{COOLP[a]}"))
        get_y = lambda a: COND.get((b['key'], '차폐 포함(연중 작동)', a))
        x = F0D[b['key']]; fd = dict(EUI=x['EUI'], pk=x['peak_kW'], udi=x['UDI'], pmv=x['PMV_ok'])
    else:
        reg, osm = b['key'].split('|'); v = RED[reg]['buildings'][osm]
        cv = lambda tag: (lambda x: x and dict(EUI=x['EUI'], pk=x['peak_kW'], udi=x['UDI'], pmv=x['PMV_ok']))(v.get(tag))
        base = cv('S1c')
        get_c = lambda a: cv(COOLP[a]); get_y = lambda a: cv(YEAR[a]); fd = cv('F0D@c')

    def row(a, cond, dE, dP=None, dU=None, dT=None, dh=None, dc=None, dl=None, do=None, dp=None, dce=None):
        res.append(dict(id=i, alt=a, cond=cond, dEUI_pct=dE, dpeak_pct=dP, dUDI_pp=dU, dPMV_pp=dT,
                        dheat=dh, dcool=dc, dlight=dl, dother=do, dprim_pct=dp, dcert_pct=dce))
    g = lambda k: fnum(b.get(k))
    for a in ALT:
        row(a, '차폐 포함', g(f'dE_{a}'), g(f'dP_{a}'), g(f'dU_{a}'), g(f'dT_{a}'), g(f'dheat_{a}'), g(f'dcool_{a}'),
            g(f'dlight_{a}'), g(f'dother_{a}'), g(f'pE_{a}'), g(f'cE_{a}'))
        row(a, '차폐 제외', g(f'dE_{a}_ns'), g(f'dP_{a}_ns'), None, None, g(f'dheat_{a}_ns'), g(f'dcool_{a}_ns'),
            g(f'dlight_{a}_ns'), g(f'dother_{a}_ns'))
    for a in COOLP:
        x = get_c(a)
        row(a, '냉방 기간 작동', g(f'dEc_{a}'), g(f'dPc_{a}'), g(f'dUc_{a}'), x['pmv'] - base['pmv'])
        chk.append(abs(pct(x['EUI'], base['EUI']) - g(f'dEc_{a}')))
    for a in YEAR:
        x = get_y(a)
        row(a, '연중 작동', g(f'dEy_{a}'), g(f'dPy_{a}'), g(f'dUy_{a}'), x['pmv'] - base['pmv'], g(f'dheaty_{a}'))
        chk.append(abs(pct(x['EUI'], base['EUI']) - g(f'dEy_{a}')))
    row('F0', '야간 걷음', g('dEn_F0'), pct(fd['pk'], base['pk']), fd['udi'] - base['udi'], fd['pmv'] - base['pmv'])
    chk.append(abs(pct(fd['EUI'], base['EUI']) - g('dEn_F0')))
    for a in KIN:
        drv.append(dict(id=i, alt=a, tilt_moves=g(f'mvt_{a}'), lift_moves=g(f'mvl_{a}'),
                        drive_kWh_m2_sb0=g(f'drv0.0_{a}'), drive_kWh_m2_sb05=g(f'drv0.5_{a}'), drive_kWh_m2_sb1=g(f'drv1.0_{a}'),
                        dEUI_drive_sb0=g(f'dEd0.0_{a}'), dEUI_drive_sb05=g(f'dEd0.5_{a}'), dEUI_drive_sb1=g(f'dEd1.0_{a}'),
                        dprim_drive_sb05=g(f'pEd_{a}')))
print('consistency (recomputed vs b707) max abs diff', max(chk))

# ---------- drive707_summary ----------
summ = []
for a in KIN:
    D = [d for d in drv if d['alt'] == a]
    dE = [r['dEUI_pct'] for r in res if r['alt'] == a and r['cond'] == '차폐 포함']
    def med_at(sb): return st.median(d['dEUI_drive_sb0'] + (d['dEUI_drive_sb1'] - d['dEUI_drive_sb0']) * sb for d in D)
    be = None
    if med_at(0) < 0:
        lo, hi = 0.0, 20.0
        for _ in range(60):
            m = (lo + hi) / 2
            lo, hi = (m, hi) if med_at(m) < 0 else (lo, m)
        be = round(lo, 3)
    for sb, k in ((None, None), (0.0, 'sb0'), (0.5, 'sb05'), (1.0, 'sb1')):
        if k is None:
            summ.append(dict(alt=a, alt_name=NAME[a], standby_W=None, n=len(dE), tilt_moves_med=st.median(d['tilt_moves'] for d in D),
                             lift_moves_med=st.median(d['lift_moves'] for d in D), drive_kWh_m2_med=None,
                             dEUI_med=st.median(dE), n_dec=sum(1 for x in dE if x < 0), breakeven_standby_W=be))
        else:
            v = [d[f'dEUI_drive_{k}'] for d in D]
            summ.append(dict(alt=a, alt_name=NAME[a], standby_W=sb, n=len(D), tilt_moves_med=st.median(d['tilt_moves'] for d in D),
                             lift_moves_med=st.median(d['lift_moves'] for d in D), drive_kWh_m2_med=st.median(d[f'drive_kWh_m2_{k}'] for d in D),
                             dEUI_med=st.median(v), n_dec=sum(1 for x in v if x < 0), breakeven_standby_W=be))

# ---------- cmp141 ----------
cmp = []
for i in sorted(B):
    b, t = B[i], T[i]
    if b['src'] != 'Y' or not t['osm_id_area4']: continue
    v = RED['gbd']['buildings'][t['osm_id_area4']]
    b0, bn0 = v['S1c'], v['S1@ns']
    for a in ALT:
        x, xn = v[RED_TAG[a]], v[RED_NS[a]]
        cmp.append(dict(id=i, osm_id=t['osm_id'], osm_id_gbd=t['osm_id_area4'], same_outline=int(t['osm_id'] == t['osm_id_area4']),
                        alt=a, dEUI_yeoksam=fnum(b[f'dE_{a}']), dEUI_gbd=pct(x['EUI'], b0['EUI']),
                        dpeak_yeoksam=fnum(b[f'dP_{a}']), dpeak_gbd=pct(x['peak_kW'], b0['peak_kW']),
                        dEUI_nosh_yeoksam=fnum(b[f'dE_{a}_ns']), dEUI_nosh_gbd=pct(xn['EUI'], bn0['EUI']),
                        obstr_yeoksam=fnum(b['obstr']), EUI0_yeoksam=fnum(b['EUI0']), EUI0_gbd=b0['EUI']))

# ---------- gagu4_peak ----------
GTAG = {'S1c': ('S1', '개선 전', '차폐 포함')}
for a in ALT:
    GTAG[RED_TAG[a]] = (a, NAME[a], '차폐 포함'); GTAG[RED_NS[a]] = (a, NAME[a], '차폐 제외')
GTAG['S1@ns'] = ('S1', '개선 전', '차폐 제외')
for a, tg in COOLP.items(): GTAG[tg] = (a, NAME[a], '냉방 기간 작동')
for a, tg in YEAR.items(): GTAG[tg] = (a, NAME[a], '연중 작동')
GTAG['F0D@c'] = ('F0', NAME['F0'], '야간 걷음')
t0 = datetime(2023, 1, 1)
gagu = []
for reg in ('cbd', 'gbd', 'ybd', 'mpo'):
    for gid, conds in RED[reg]['blocks'].items():
        base = conds['S1c'] if 'S1c' in conds else None
        basen = conds.get('S1@ns')
        for tg, (a, nm, cond) in GTAG.items():
            x = conds.get(tg)
            if not x: continue
            b0 = base if cond != '차폐 제외' else basen
            gagu.append(dict(area=AREA_KO[reg], gagu=gid, alt=a, cond=cond, n=x['n'], area_m2=x['area'],
                             peak_kW=x['peak_kW'], peak_time=(t0 + timedelta(hours=int(x['peak_idx']))).strftime('%m-%d %H시'),
                             sum_peaks_kW=x['sum_peaks'], CF=x['CF'], EUI_el=x['EUI_el'],
                             dpeak_pct=(pct(x['peak_kW'], b0['peak_kW']) if b0 else None),
                             dEUI_el_pct=(pct(x['EUI_el'], b0['EUI_el']) if b0 else None)))


def put(name, rows):
    cols = list(rows[0].keys())
    c.execute(f'drop table if exists {name}')
    c.execute(f'create table {name} (' + ', '.join(f'"{k}"' for k in cols) + ')')
    c.executemany(f'insert into {name} values (' + ','.join('?' * len(cols)) + ')', [tuple(r[k] for k in cols) for r in rows])
    print(name, len(rows))


for name, rows in (('bld707', bld), ('res707', res), ('drive707', drv), ('drive707_summary', summ), ('cmp141', cmp), ('gagu4_peak', gagu)):
    put(name, rows)
c.execute("delete from meta where key='db707_20261220'")
c.execute("insert into meta(key, value) values ('db707_20261220', ?)",
          ('707동 통합 테이블(bld707·res707·drive707·drive707_summary·cmp141·gagu4_peak) 추가. 겹침 141동은 역삼 계산값, '
           '네 지역 값은 cmp141. 원고 표 5-2·5-3·5-9·5-10 재현 확인(tools/db707_verify.py).',))
c.commit(); c.execute('vacuum'); c.close()
print('size', os.path.getsize(DB))
