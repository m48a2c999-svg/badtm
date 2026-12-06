"""계산 대상 707동 목록(원고 부록 표 C-1)을 연구 데이터베이스의 targets707 표와 CSV로 넣는다 (2026-12-06).
입력: tools/derived/scope707/targets707.csv (역삼 257동 + 네 지역 591동 − 두 대상에 함께 속하는 141동; 번호 Y·C·G·D·M)
usage: python3 tools/scope707_db.py"""
import os, sqlite3, pandas as pd
W = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = pd.read_csv(os.path.join(W, 'tools', 'derived', 'scope707', 'targets707.csv'), encoding='utf-8-sig')
con = sqlite3.connect(os.path.join(W, 'data', 'db', 'research.sqlite')); d.to_sql('targets707', con, if_exists='replace', index=False); con.commit(); con.close()
d.to_csv(os.path.join(W, 'data', 'db', 'csv', 'targets707.csv'), index=False, encoding='utf-8-sig')
print('targets707', len(d))
