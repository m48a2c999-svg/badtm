# -*- coding: utf-8 -*-
"""학위논문 참고문헌의 DOI를 Crossref(없으면 doi.org 내용 협상)로 조회해 연도·제목·학술지·권·호·쪽·제1저자를 out/refchk.json에 저장."""
import json, os, time, urllib.request, urllib.parse
D = os.path.dirname(os.path.abspath(__file__)); R = json.load(open(os.path.join(D, 'refs_thesis.json'), encoding='utf-8'))
UA = {'User-Agent': 'badtm-research/1.0 (doctoral thesis reference check)'}
def get(url, headers):
    last = None
    for k in range(3):
        try: return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=40).read().decode('utf-8'))
        except Exception as e: last = e; time.sleep(3 * (k + 1))
    return {'_error': repr(last)[:150]}
def yr(m):
    for k in ('published-print', 'published-online', 'issued', 'published'):
        v = m.get(k) or {}
        dp = v.get('date-parts') if isinstance(v, dict) else None
        if dp and dp[0] and dp[0][0]: return str(dp[0][0])
    return ''
def first(v):
    if isinstance(v, list): return v[0] if v else ''
    return v or ''
out = []
for r in R:
    if not r['doi']: out.append(dict(ref=r['ref'], doi='', status='no_doi')); continue
    j = get('https://api.crossref.org/works/' + urllib.parse.quote(r['doi'], safe='/'), UA)
    m = j.get('message') if isinstance(j, dict) else None; src = 'crossref'
    if not m:
        j2 = get('https://doi.org/' + urllib.parse.quote(r['doi'], safe='/'), dict(UA, Accept='application/vnd.citationstyles.csl+json'))
        m = j2 if isinstance(j2, dict) and not j2.get('_error') else None; src = 'doi.org csl' if m else 'not_found'
    if not m:
        out.append(dict(ref=r['ref'], doi=r['doi'], status='not_found', err=j.get('_error', '') if isinstance(j, dict) else '')); continue
    au = (m.get('author') or [{}])[0]
    out.append(dict(ref=r['ref'], doi=r['doi'], status='ok', src=src, title=first(m.get('title')), container=first(m.get('container-title')),
                    year=yr(m), volume=m.get('volume', ''), issue=m.get('issue', ''), page=m.get('page', ''),
                    first=au.get('family', '') or au.get('name', '') or au.get('literal', ''), n_auth=len(m.get('author') or [])))
    time.sleep(0.2)
os.makedirs(os.path.join(D, 'out'), exist_ok=True)
json.dump(out, open(os.path.join(D, 'out', 'refchk.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('refs', len(out), 'ok', sum(1 for o in out if o['status'] == 'ok'), 'not_found', sum(1 for o in out if o['status'] == 'not_found'))

# DOI가 없는 학술 문헌: Crossref 서지 검색으로 DOI가 있는지 확인(제목 유사도 표시)
import re, difflib
def tnorm(s): return re.sub(r'[^0-9a-z]', '', (s or '').lower())
S = []
for o in out:
    if o['status'] != 'no_doi': continue
    ref = o['ref']
    m = re.match(r'^(.*?)\((\d{4})[a-z]?\)\.\s*(.+?)\.\s', ref)
    if not m: continue
    title = m.group(3)
    if re.search('[가-힣]', title): q = ref[:250]
    else: q = ref[:300]
    j = get('https://api.crossref.org/works?' + urllib.parse.urlencode({'query.bibliographic': q, 'rows': 3}), UA)
    items = ((j.get('message') or {}).get('items') or []) if isinstance(j, dict) else []
    best = None
    for it in items:
        t = first(it.get('title')); r_ = difflib.SequenceMatcher(None, tnorm(t), tnorm(title)).ratio() if tnorm(title) else 0
        if not best or r_ > best['sim']: best = dict(doi=it.get('DOI'), title=t, year=yr(it), container=first(it.get('container-title')), sim=round(r_, 3))
    S.append(dict(ref=ref, title=title, best=best)); time.sleep(0.3)
json.dump(S, open(os.path.join(D, 'out', 'refsearch.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('searched', len(S), 'sim>=0.9', sum(1 for s in S if s['best'] and s['best']['sim'] >= 0.9))
