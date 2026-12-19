# survey: 서울 업무시설(주용도 업무시설·지상 6층 이상) 전수 조사 (2026-12-19)
- scan.py: 서울 법정동 467곳(행정표준코드, 2024-08 기준 현행)의 건축물대장 표제부 전체(건축HUB getBrTitleInfo, 지번 없이 법정동 단위) → out/title/
- osm.py: 서울 25개 구 OpenStreetMap 건물 윤곽 → out/osm/
- 이후 단계(위치 결합·주변 차폐각·분석)는 같은 폴더의 스크립트로 이어서 실행한다.
- 인증키는 GitHub 비밀값(DATA_GO_KR_KEY, KAKAO_REST_KEY)으로만 쓰고 파일·로그에 남기지 않는다.
