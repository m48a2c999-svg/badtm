# u707 — 707동 통합 자료 (학위논문 제5장 표 5-2~5-10의 근거)

2026-12-07에 클라우드 작업 공간에서 만든 통합 파일과 스크립트를 그대로 보관한다(2026-12-20).
모든 값은 EnergyPlus 23.2 시뮬레이션 값 또는 그것으로 계산한 값이며 실측값이 아니다.

| 파일 | 내용 |
|---|---|
| `b707.csv` | 707동 × 260열. 역삼 257동(Y) + 네 지역 591동 중 역삼과 겹치지 않는 450동(A4). 겹치는 141동은 역삼 계산값 |
| `unify.py` | b707.csv 생성. 입력: `data/db/research.sqlite`(역삼 257동), 저장소 r4 브랜치 `calc/r4/final_20261123/pred/red_r4*.json.gz`(네 지역), 아래 JSON·CSV |
| `drive4b.py`, `drive_bld_{cbd,gbd,ybd,mpo}.csv`, `drive4b.log`, `drive4_check.json` | 네 지역 키네틱 6종의 작동 횟수·구동 전력량(대기 0/0.5/1 W). 역삼 257동 5.7절과 같은 식 (4-1)·(4-2)·사양 |
| `f0d257.json` | 역삼 257동 야간 걷음(F0D) 결과(EUI·피크·UDI·열쾌적) |
| `cp257_have.json`, `cp257_res8.json`, `fetch8.py` | 역삼 257동 냉방 기간 작동(SC·PKS 등) 결과. res8 브랜치에서 추출 |
| `agg.py`, `a707.json`, `valid707.py`, `v707.json`, `overlap_chk.py` | 707동 집계, 실측 대조, 겹침 141동 점검 |

열 이름 규칙(b707.csv): `dE_` EUI 변화(%), `dP_` 피크 변화(%), `dU_` UDI 변화(%p), `dT_` 열쾌적(PMV 쾌적 시간 비율) 변화(%p),
`_ns` 주변 차폐 제외, `dEc_`·`dPc_`·`dUc_` 냉방 기간(5~9월) 작동, `dEy_`·`dPy_`·`dUy_` 일사량 기준 제어 연중 작동, `dEn_F0` 야간 걷음,
`drv{0.0,0.5,1.0}_` 구동 전력량 kWh/(m²·yr), `dEd{0.0,0.5,1.0}_` 구동 포함 EUI 변화(%), `mvt_`·`mvl_` 각도 조절·내림/올림 횟수, `pE_` 1차 에너지 변화(%).
대안 기호: F0 블라인드 고정, LH_F0 수평 루버 고정, VF_F0 수직 루버 고정, S3 블라인드 컷오프 각도 제어, LH_C 수평 루버 컷오프 각도 제어,
VF_C 수직 루버 컷오프 각도 제어, BT_T300 블라인드 일사량 기준 제어, LT_T300 수평 루버 일사량 기준 제어, PK 피크 시간대 차양 폐쇄.
주소·좌표 원자료와 외부 API 응답은 들어 있지 않다(건물 번호·OSM id·계산값만).

## 2026-12-20 추가 — 기본 DB 통합(1·2단계)과 상세 분리(3·4단계)

| 파일 | 내용 |
|---|---|
| `../../db707_build.py`, `../../db707_verify.py` | 기본 DB(`data/db/research.sqlite`)에 bld707·res707·drive707·drive707_summary·cmp141·gagu4_peak 추가, 원고 표 5-2·5-3·5-9·5-10 204칸 재현 검증 |
| `thesis_tables_5.json`, `verify_db707.json` | 원고 표 5장 원값과 검증 결과(불일치 0칸) |
| `../../detail707_build.py` | 상세 DB(`data/db/research_detail.sqlite.gz`: zone707·band707·monthly707·profile24_707)와 지역별 8,760시간 합산(`data/db/csv/hourly_area_8760.csv.gz`) 생성. 입력: res7-0..19(역삼), r4res-0..19·r4res-local(네 지역) 브랜치의 결과 파일 |
| `verify_detail707.json` | 건물별 시간 전력 최댓값 = 압축 결과 피크(8,480건), 가구 합산 피크 = gagu4_peak(1,540건), 역삼 합산 피크 = block_257_hourly, 월별 전기 합 = 연간 전기 |
| `../../detail707_verify.py`, `thesis_tables_6.json`, `verify_detail707_ch6.json` | 상세 DB만으로 원고 표 6-4·6-5 90칸 재현(차이 0.01 초과 0칸) |

## 2026-12-20 추가 — 운전 시간 시차 참고 계산(5단계)

| 파일 | 내용 |
|---|---|
| calc9 브랜치 `calc/r4/make_jobs_r4d.py`, `shift_offsets_r4d.csv`, `shards_d/`, `run_r4d.sh`, `.github/workflows/r4dsim.yml` | 네 지역 591동 × D1(±1시간)·D2(±2시간) 1,182회 작업 목록과 GitHub Actions 병렬 실행(20개 분담, 약 32분). 결과는 r4dres-0..19 브랜치 |
| `../../shift707_reduce.py` | 결과를 모아 기본 DB에 shift707_offsets·shift707_bld·shift707_area·shift707_gagu를 넣고 8,760시간 CSV에 시차 열을 더함 |
| `verify_shift707.json` | 1,182회 모두 있음, 결과의 시차 = 지정 시차, 기준 가구 피크 = gagu4_peak, 시차 0인 실행(입력이 개선 전과 같음) 341회의 재실행 차이 |
| `../../table513_verify.py`, `thesis_table_5_13.json`, `verify_table5_13.json` | 원고 표 5-13(학위논문 5.8.2항, 12/20 반영) 24칸을 기본 DB(shift707_area)와 8,760시간 CSV로 다시 계산해 대조 — 불일치 0칸 |
