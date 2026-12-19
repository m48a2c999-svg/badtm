# -*- coding: utf-8 -*-
"""서울 업무시설 전수 조사 공용 도구 — r4(네 지역) common.py의 API·캐시 규칙을 그대로 따름.
인증키는 환경변수(DATA_GO_KR_KEY, KAKAO_REST_KEY)로만 받고 파일·로그에 쓰지 않는다."""
import os, json, gzip, time, math, urllib.parse, urllib.request, urllib.error, xml.etree.ElementTree as ET

D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(D, 'out'); os.makedirs(OUT, exist_ok=True)
K1 = os.environ.get('DATA_GO_KR_KEY', '').strip(); K2 = os.environ.get('KAKAO_REST_KEY', '').strip()
STATS = {'kakao': 0, 'title': 0, 'errors': 0}

class LimitReached(Exception): pass

def hide(s):
    s = str(s)
    for k in (K1, K2):
        if k: s = s.replace(k, '***').replace(urllib.parse.quote(k, safe=''), '***')
    return s

def http(url, headers=None, timeout=60, tries=4):
    last = None
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=timeout).read().decode('utf-8')
        except urllib.error.HTTPError as e:
            last = e
            body = ''
            try: body = e.read().decode('utf-8', 'ignore')[:300]
            except Exception: pass
            if e.code in (401, 403): raise RuntimeError(hide(f'HTTP {e.code} {body}'))
            if e.code == 429 or 'limit' in body.lower(): raise LimitReached(hide(f'HTTP {e.code} {body}'))
            time.sleep(3 * (k + 1))
        except Exception as e:
            last = e; time.sleep(3 * (k + 1))
    STATS['errors'] += 1
    raise RuntimeError(hide(repr(last))[:200])

def skey(): return urllib.parse.unquote(K1) if '%' in K1 else K1

def num(x):
    try:
        v = float(x); return v if math.isfinite(v) else None
    except Exception: return None

def jload(p, default=None):
    if not os.path.exists(p): return default
    op = gzip.open if p.endswith('.gz') else open
    with op(p, 'rt', encoding='utf-8') as f: return json.load(f)

def jsave(p, obj):
    op = gzip.open if p.endswith('.gz') else open
    with op(p + '.tmp', 'wt', encoding='utf-8') as f: json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(p + '.tmp', p)

# 표제부 항목(r4 TITLE_F + platGbCd)
TITLE_F = dict(mgm='mgmBldrgstPk', bldNm='bldNm', dongNm='dongNm', mainPurps='mainPurpsCdNm', etcPurps='etcPurps', grndFlr='grndFlrCnt', ugrndFlr='ugrndFlrCnt', totArea='totArea',
               archArea='archArea', platArea='platArea', heit='heit', useAprDay='useAprDay', mainAtch='mainAtchGbCdNm', regstrKind='regstrKindCdNm', regstrGb='regstrGbCdNm',
               platPlc='platPlc', newPlatPlc='newPlatPlc', vlRatEstmTotArea='vlRatEstmTotArea', bun='bun', ji='ji', platGb='platGbCd', strct='strctCdNm')
FKEYS = list(TITLE_F.keys())
OK_CODES = (None, '', '00', '0', '000', 'NORMAL SERVICE.', '03')

def _result(root):
    code = root.findtext('.//resultCode') or root.findtext('.//returnReasonCode')
    msg = root.findtext('.//resultMsg') or root.findtext('.//returnAuthMsg') or root.findtext('.//errMsg')
    return (code or '').strip(), (msg or '').strip()

def title_page(sgg, bjd, page, nrows):
    q = {'serviceKey': skey(), 'sigunguCd': sgg, 'bjdongCd': bjd, 'numOfRows': nrows, 'pageNo': page}
    x = http('https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?' + urllib.parse.urlencode(q)); STATS['title'] += 1
    try: root = ET.fromstring(x)
    except ET.ParseError:
        if 'LIMITED' in x or 'EXCEEDS' in x: raise LimitReached('title daily limit')
        raise RuntimeError('parse_error ' + hide(x[:120]))
    code, msg = _result(root)
    if code == '22' or 'LIMITED' in msg: raise LimitReached('title daily limit')
    if code not in OK_CODES: raise RuntimeError(f'err{code}:{msg[:60]}')
    its = [[(it.findtext(t) or '').strip() for t in TITLE_F.values()] for it in root.iter('item')]
    tot = int(num(root.findtext('.//totalCount')) or 0)
    return its, tot
