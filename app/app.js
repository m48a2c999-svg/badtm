/* Facade Retrofit Lab — 연구 데이터베이스(SQLite, sql.js) 기반 사이트
   모든 성능 수치는 data/db/research.sqlite에서 질의한다. 수치는 EnergyPlus 시뮬레이션 값이다. */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let DB = null, DDB = null, SQLJS = null;
const META = {};
const q = (sql, p = []) => { const st = DB.prepare(sql); st.bind(p); const o = []; while (st.step()) o.push(st.getAsObject()); st.free(); return o; };
const q1 = (sql, p = []) => q(sql, p)[0] || {};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sgn = (x, d = 2, u = '') => (x == null || Number.isNaN(+x)) ? '—' : (+(+x).toFixed(d) === 0 ? (0).toFixed(d) + u : (+x > 0 ? '+' : '−') + Math.abs(+x).toFixed(d) + u);
const pct = (x, d = 2) => sgn(x, d, '%');
const pp = (x, d = 2) => sgn(x, d, '%p');
const pr = (a, b, d = 2) => `${sgn(a, d)}~${pct(b, d)}`;   // 범위 표기: +0.88~+1.32%(원고와 같은 형식)
const num = (x, d = 0) => (x == null || Number.isNaN(+x)) ? '—' : (+x).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
const bad = x => (x == null ? '' : +x > 0 ? 'pos' : +x < 0 ? 'neg' : '');      // EUI·피크전력: 증가 = 나쁨
const good = x => (x == null ? '' : +x < 0 ? 'pos' : +x > 0 ? 'neg' : '');     // UDI·열쾌적: 감소 = 나쁨
const median = a => { const s = a.filter(v => v != null && !Number.isNaN(v)).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quant = (a, p) => { const s = a.filter(v => v != null).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
function ranks(a) { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length); let i = 0; while (i < idx.length) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k][1]] = avg; i = j + 1; } return r; }
function spearman(x, y) { const ok = x.map((v, i) => v != null && y[i] != null); const xs = x.filter((_, i) => ok[i]), ys = y.filter((_, i) => ok[i]); const rx = ranks(xs), ry = ranks(ys); const n = rx.length, mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2; } return { rho: sxy / Math.sqrt(sxx * syy), n }; }

// 본문 범위의 대안과 표시 순서
const ORDER = ['F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK'];
const ORDER257 = ORDER;   // 2026-10-27: 9개 대안 모두 257동에서 같은 계산 기간(연중)으로 계산, 일사량 기준 제어는 냉방 기간 작동
let ALT = {};
const altName = t => (ALT[t] ? ALT[t].name : t);
const COL = { ink: '#1E2A38', sun: '#E8541E', kin: '#F2B33D', ok: '#2F7D6B', red: '#B0391A', mut: '#8C949E', line: '#CDD1D6' };
const CLASS_DEF = {
  obstruction_class: { label: '주변 건물에 가려진 정도', levels: ['적게 가려짐', '중간', '많이 가려짐'] },
  footprint_class: { label: '평면 면적(모델)', levels: ['소', '중', '대'] },
  floors_class: { label: '지상 층수', levels: ['6~10층', '11~20층', '21층 이상'] },
  block: { label: '대블록', levels: ['NE', 'NW', 'SE', 'SW'] },
  era_class: { label: '사용승인 연도', levels: ['1995년 이전', '1996~2005년', '2006년 이후', '미상'] },
};
const METRIC = { dEUI_pct: { label: 'EUI 변화', f: pct, cls: bad }, dpeak_pct: { label: '건물 피크전력 변화', f: pct, cls: bad }, dUDI_pp: { label: 'UDI 변화', f: pp, cls: good }, dPMV_pp: { label: '열쾌적 비율 변화', f: pp, cls: good } };
const CONT = { obstruction_deg: '평균 차폐각(°)', footprint_model_m2: '모델 평면 면적(m²)', floors: '지상 층수', approval_year: '사용승인 연도' };

/* ---------------- SVG charts ---------------- */
function svgEl(w, h, inner) { return `<svg class="svgc" viewBox="0 0 ${w} ${h}" role="img">${inner}</svg>`; }
function niceTicks(lo, hi, n = 5) { const span = hi - lo || 1; const step0 = span / n; const mag = 10 ** Math.floor(Math.log10(step0)); const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0; const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10)); return out; }
// 대안별 가로 막대(두 지표)
function barsChart(rows, keys, opt = {}) {
  const W = 760, rowH = 34, L = 190, R = 30, T = 30, B = 30, H = T + B + rows.length * rowH;
  const vals = rows.flatMap(r => keys.map(k => r[k.key])).filter(v => v != null);
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); const pad = (hi - lo) * 0.08 || 0.5; lo -= pad; hi += pad;
  const x = v => L + (v - lo) / (hi - lo) * (W - L - R);
  let s = '';
  for (const t of niceTicks(lo, hi, 6)) s += `<line class="ax" x1="${x(t)}" x2="${x(t)}" y1="${T - 6}" y2="${H - B}"/><text x="${x(t)}" y="${H - B + 16}" text-anchor="middle">${sgn(t, Math.abs(t) < 1 && t !== 0 ? 1 : 0)}${opt.unit || '%'}</text>`;
  s += `<line class="zero" x1="${x(0)}" x2="${x(0)}" y1="${T - 6}" y2="${H - B}"/>`;
  const bh = (rowH - 10) / keys.length;
  rows.forEach((r, i) => {
    const y0 = T + i * rowH + 4;
    s += `<text x="${L - 8}" y="${y0 + rowH / 2}" text-anchor="end" dominant-baseline="middle">${esc(r.label)}</text>`;
    keys.forEach((k, j) => { const v = r[k.key]; if (v == null) return; const a = x(Math.min(0, v)), b = x(Math.max(0, v)); s += `<rect x="${a}" y="${y0 + j * bh}" width="${Math.max(1, b - a)}" height="${bh - 2}" fill="${k.color}"><title>${esc(r.label)} · ${k.label} ${sgn(v)}%</title></rect>`; });
  });
  s += keys.map((k, j) => `<rect x="${L + j * 150}" y="6" width="11" height="11" fill="${k.color}"/><text x="${L + 16 + j * 150}" y="15">${esc(k.label)}</text>`).join('');
  return svgEl(W, H, s);
}
// 대안별 분포(점 + 사분위 상자 + 중앙값)
function stripChart(groups, opt = {}) {
  const W = 760, rowH = 40, L = 150, R = 20, T = 14, B = 30, H = T + B + groups.length * rowH;
  const all = groups.flatMap(g => g.v);
  let lo = Math.min(0, quant(all, 0.005)), hi = Math.max(0, quant(all, 0.995)); const pad = (hi - lo) * 0.05; lo -= pad; hi += pad;
  const x = v => L + (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (W - L - R);
  let s = '';
  for (const t of niceTicks(lo, hi, 7)) s += `<line class="ax" x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}"/><text x="${x(t)}" y="${H - B + 16}" text-anchor="middle">${sgn(t, Math.abs(t) < 1 && t !== 0 ? 1 : 0)}${opt.unit || '%'}</text>`;
  s += `<line class="zero" x1="${x(0)}" x2="${x(0)}" y1="${T}" y2="${H - B}"/>`;
  groups.forEach((g, i) => {
    const yc = T + i * rowH + rowH / 2;
    s += `<text x="${L - 8}" y="${yc}" text-anchor="end" dominant-baseline="middle">${esc(g.label)}</text>`;
    let seed = 7 + i * 13; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    g.v.forEach(v => { s += `<circle cx="${x(v)}" cy="${yc + (rnd() - 0.5) * (rowH - 14)}" r="2.1" fill="${opt.color || COL.ink}" fill-opacity=".35"/>`; });
    const q1v = quant(g.v, .25), q3v = quant(g.v, .75), md = median(g.v);
    s += `<rect x="${x(q1v)}" y="${yc - 9}" width="${Math.max(1, x(q3v) - x(q1v))}" height="18" fill="none" stroke="${COL.ink}" stroke-width="1.2"/><line x1="${x(md)}" x2="${x(md)}" y1="${yc - 12}" y2="${yc + 12}" stroke="${COL.sun}" stroke-width="3"><title>중앙값 ${sgn(md)}${opt.unit || '%'}</title></line>`;
  });
  return svgEl(W, H, s);
}
function scatterChart(pts, xl, yl, opt = {}) {
  const W = 760, H = 380, L = 64, R = 20, T = 16, B = 46;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  let xlo = Math.min(...xs), xhi = Math.max(...xs), ylo = Math.min(0, quant(ys, 0.005)), yhi = Math.max(0, quant(ys, 0.995));
  const px = (xhi - xlo) * 0.04 || 1, py = (yhi - ylo) * 0.06 || 0.5; xlo -= px; xhi += px; ylo -= py; yhi += py;
  const sx = v => L + (v - xlo) / (xhi - xlo) * (W - L - R), sy = v => T + (yhi - Math.max(ylo, Math.min(yhi, v))) / (yhi - ylo) * (H - T - B);
  let s = '';
  for (const t of niceTicks(ylo, yhi, 6)) s += `<line class="ax" x1="${L}" x2="${W - R}" y1="${sy(t)}" y2="${sy(t)}"/><text x="${L - 6}" y="${sy(t)}" text-anchor="end" dominant-baseline="middle">${sgn(t, Math.abs(t) < 1 && t !== 0 ? 1 : 0)}</text>`;
  for (const t of niceTicks(xlo, xhi, 7)) s += `<line class="ax" x1="${sx(t)}" x2="${sx(t)}" y1="${T}" y2="${H - B}"/><text x="${sx(t)}" y="${H - B + 16}" text-anchor="middle">${num(t, t % 1 ? 1 : 0).replace(/,/g, opt.noComma ? '' : ',')}</text>`;
  s += `<line class="zero" x1="${L}" x2="${W - R}" y1="${sy(0)}" y2="${sy(0)}"/>`;
  pts.forEach(p => { s += `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="3.2" fill="${p.c || COL.sun}" fill-opacity=".6"><title>${esc(p.t || '')}</title></circle>`; });
  s += `<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle">${esc(xl)}</text><text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(yl)}</text>`;
  return svgEl(W, H, s);
}
function lineChart(series, n, opt = {}) {
  const W = 760, H = opt.h || 300, L = 70, R = 20, T = 30, B = 40;
  const all = series.flatMap(s => s.v).filter(v => v != null);
  let lo = opt.lo ?? Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const sx = i => L + i / (n - 1) * (W - L - R), sy = v => T + (hi - v) / (hi - lo) * (H - T - B);
  let s = '';
  for (const t of niceTicks(lo, hi, 5)) s += `<line class="ax" x1="${L}" x2="${W - R}" y1="${sy(t)}" y2="${sy(t)}"/><text x="${L - 6}" y="${sy(t)}" text-anchor="end" dominant-baseline="middle">${num(t, opt.yd || 0)}</text>`;
  (opt.xt || []).forEach(([i, lab]) => { s += `<text x="${sx(i)}" y="${H - B + 16}" text-anchor="middle">${esc(lab)}</text>`; });
  series.forEach((se, k) => {
    const d = se.v.map((v, i) => v == null ? '' : `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('');
    s += `<path d="${d}" fill="none" stroke="${se.c}" stroke-width="${se.w || 2}" ${se.dash ? `stroke-dasharray="${se.dash}"` : ''}/>`;
    s += `<rect x="${L + k * 190}" y="8" width="14" height="3" fill="${se.c}"/><text x="${L + 20 + k * 190}" y="13">${esc(se.label)}</text>`;
  });
  if (opt.yl) s += `<text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(opt.yl)}</text>`;
  return svgEl(W, H, s);
}

/* ---------------- 공통 표 ---------------- */
function table(cols, rows, opt = {}) {
  const th = cols.map(c => `<th${c.num ? ' style="text-align:right"' : ''}${c.sort ? ` data-k="${c.k}" style="cursor:pointer${c.num ? ';text-align:right' : ''}"` : ''}>${esc(c.h)}</th>`).join('');
  const tr = rows.map(r => `<tr${opt.rowAttr ? opt.rowAttr(r) : ''}>${cols.map(c => { const v = c.f ? c.f(r[c.k], r) : esc(r[c.k]); const cl = [c.num ? 'num' : '', c.cls ? c.cls(r[c.k], r) : ''].filter(Boolean).join(' '); return `<td${cl ? ` class="${cl}"` : ''}>${v}</td>`; }).join('')}</tr>`).join('');
  return `<div class="tblwrap"${opt.maxh ? ` style="max-height:${opt.maxh}px"` : ''}><table class="tbl${opt.nw ? ' nw' : ''}"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}
const note = t => `<div class="note">${t}</div>`;
const SIMNOTE = 'EnergyPlus 23.2 시뮬레이션 값이며 실측값이 아니다(9개 대안 연중 계산, 일사량 기준 제어는 냉방 기간 5~9월 작동).';

/* ---------------- 페이지: 개요 ---------------- */
function pageHome() {
  const nB = q1('SELECT COUNT(*) n FROM buildings').n;
  const nR4 = q1('SELECT COUNT(*) n FROM area4_buildings').n;   // 네 지역 591동
  const N_SHARED = 141;   // 강남 371동 중 역삼 257동에도 속하는 건물(같은 윤곽 135동 + 윤곽이 다른 같은 건물 6동; 원고 7.8.2항)
  const nAlt = ORDER.length;
  const r = {}; for (const t of ORDER257) { const v = q('SELECT dEUI_pct e, dpeak_pct p FROM results_257 WHERE tag=?', [t]); r[t] = { e: median(v.map(x => x.e)), p: median(v.map(x => x.p)), both: v.filter(x => x.e < 0 && x.p < 0).length, n: v.length }; }
  const eMeds = Object.values(r).map(x => x.e);
  const obs = cls => q("SELECT dEUI_pct e, dpeak_pct p FROM v_results WHERE tag=? AND obstruction_class=?", [cls[0], cls[1]]);
  const f0hi = obs(['F0', '많이 가려짐']), lhlo = obs(['LH_F0', '적게 가려짐']), lhhi = obs(['LH_F0', '많이 가려짐']);
  const cb = JSON.parse(META.class_bounds);
  $('#page-home').innerHTML = `
  <div class="hx-scroll" id="hxScroll"><div class="hx-sticky" id="hxSticky">
  <section class="hx" aria-label="역삼 257동 형상 위의 차양 시뮬레이션">
    <div class="hx-stage">
      <canvas id="hxc" role="img" aria-label="역삼 257동 건물 형상과 하루 동안의 태양·그림자·차양 움직임(설명용 계산). 건물을 누르면 그 건물로 바뀝니다."></canvas>
      <div class="hx-tag"><span id="hxAltCat">키네틱 파사드</span><b id="hxAltName">블라인드 일사량 기준 제어</b></div>
      <button id="hxPrev" class="hx-arrow l" aria-label="이전 성능 개선안">&#8249;</button>
      <button id="hxNext" class="hx-arrow r" aria-label="다음 성능 개선안">&#8250;</button>
      <div class="hx-badge"><b id="hxTime">10:00</b><span>7월 21일 · 맑은 날</span><button id="hxPlay" aria-label="시간 흐름 멈춤">❚❚</button></div>
    </div>
    <div class="hx-floor" aria-hidden="true"></div>
    <div class="hx-story" aria-live="polite"><span id="hxSk"></span><b id="hxSt"></b><p id="hxSx"></p><div class="hx-dots" id="hxDots"><i title="처음"></i><i title="01 자료 결합"></i><i title="02 자동 모델"></i><i title="03 태양과 차양"></i><i title="04 대안 비교"></i><i title="05 밀집 조건"></i></div><div class="hx-prog"><u id="hxBar"></u></div></div>
    <div class="hx-live"><span id="hxBld">아크플레이스 · 24층</span><i></i><span id="hxFace"></span><i></i><b id="hxCtl"></b></div>
    <div class="hx-nums">
      <div><span>에너지원단위 EUI</span><b id="hxE">—</b><em id="hxEu"></em></div>
      <div><span>피크전력</span><b id="hxP">—</b><em id="hxPu"></em></div>
      <div><span>유용조도 UDI</span><b id="hxU">—</b><em id="hxUu"></em></div>
      <div><span>열쾌적 허용시간</span><b id="hxM">—</b><em id="hxMu"></em></div>
    </div>

  </section>
  </div></div>
  <p class="hx-cap">건물 형상은 역삼 257동(OpenStreetMap 윤곽·높이)이고, 건물 색은 장식입니다(05 단계의 초록·주황만 건물별 EUI 변화 값). 태양·그림자·차양 움직임은 2023년 7월 21일 맑은 날을 가정한 설명용 계산이고, 위 연간 수치는 그 건물·대안의 저장된 EnergyPlus 시뮬레이션 결과(주변 차폐 포함)입니다. 좌우 화살표로 성능 개선안을, 건물을 눌러 대상 건물을 바꿉니다. <a href="lab/">3D 시뮬레이션 랩에서 자세히 보기</a></p>
  <div class="titleblock hx-title">
    <div class="kicker">박사학위논문 연구 홈페이지</div>
    <h1>${esc(META.title_ko.split(' — ')[0])}</h1>
    <div class="sub">— ${esc(META.title_ko.split(' — ').slice(1).join(' — ').replace(/ —\s*$/, ''))} —</div>
    <p class="en">${esc(META.title_en)}</p>
    <div class="small">${esc(META.author)}</div>
  </div>
  <div class="hx-cols">
    <div class="hx-col"><h2><small>연구</small>질문</h2><ol class="qlist">
      <li>외피 성능을 개선하면 기존 업무시설의 연간 에너지 사용량, 피크전력, 자연채광, 열쾌적은 개선 전보다 얼마나 달라지는가?</li>
      <li>고정형 차양과 키네틱 파사드는 어떤 지표에서 서로 다르며, 그 차이의 원인은 무엇인가?</li>
      <li>밀집지역의 건물 조건(주변 건물에 가려진 정도, 평면 규모, 층수)에 따라 효과는 어떻게 달라지며, 각 대안을 적용할 만한 조건은 무엇인가?</li></ol></div>
    <div class="hx-col mid"><h2><small>외피</small>성능 개선안<em>고정형 차양 3 · 키네틱 파사드 6</em></h2>
    <div class="hx-dev">
      <figure><svg viewBox="0 0 64 64" aria-hidden="true"><rect x="12" y="8" width="40" height="48" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 16h40M12 22h40M12 28h40M12 34h40M12 40h40M12 46h40" stroke="currentColor" stroke-width="1.2"/></svg><figcaption>외부 블라인드</figcaption></figure>
      <figure><svg viewBox="0 0 64 64" aria-hidden="true"><rect x="10" y="8" width="34" height="48" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M44 14l10 4M44 24l10 4M44 34l10 4M44 44l10 4M10 14h34M10 24h34M10 34h34M10 44h34" stroke="currentColor" stroke-width="2"/></svg><figcaption>수평 루버</figcaption></figure>
      <figure><svg viewBox="0 0 64 64" aria-hidden="true"><rect x="12" y="8" width="40" height="48" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18 6v52M26 6v52M34 6v52M42 6v52M50 6v52" stroke="currentColor" stroke-width="2.4"/></svg><figcaption>수직 루버</figcaption></figure>
      <figure><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="20" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M32 12v-6M32 58v-6M12 32h-6M58 32h-6" stroke="currentColor" stroke-width="1.6"/><path d="M24 40l8-16 8 16" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><figcaption>제어 규칙</figcaption></figure>
    </div>
      <a class="hx-more" href="#/alts">성능 개선안 보기</a></div>
    <div class="hx-col" id="paperdl"><h2><small>논문</small>내려받기</h2>
      <ul class="hx-dl"><li><b>박사학위논문</b><span>230쪽, A4, PDF 17.1 MB</span><a href="https://drive.google.com/file/d/12tVsd-apHlYMt38otoo-jVXo-CxRqnSX/view" target="_blank" rel="noopener">보기</a><a href="https://drive.google.com/uc?export=download&amp;id=12tVsd-apHlYMt38otoo-jVXo-CxRqnSX" target="_blank" rel="noopener">내려받기</a></li><li><b>연구요약</b><span>4쪽, PDF 0.4 MB</span><a href="https://drive.google.com/file/d/1xTUTjZY6c3vy180MgcdByuwq_xIcUU4G/view" target="_blank" rel="noopener">보기</a><a href="https://drive.google.com/uc?export=download&amp;id=1xTUTjZY6c3vy180MgcdByuwq_xIcUU4G" target="_blank" rel="noopener">내려받기</a></li><li><b>발표 슬라이드 — 대상지 선정과 연구 방법</b><span>15장, PDF 1.4 MB</span><a href="https://drive.google.com/file/d/17bCTxReYyv7n6ME2O6ipKWTmEA5zJ5jY/view" target="_blank" rel="noopener">보기</a><a href="https://drive.google.com/uc?export=download&amp;id=17bCTxReYyv7n6ME2O6ipKWTmEA5zJ5jY" target="_blank" rel="noopener">내려받기</a></li></ul>
      <p class="hx-note">계산 대상 707동(역삼 257동과 네 지역 591동, 겹치는 141동은 한 번만 셈)의 결과를 담았으며, 모든 수치는 EnergyPlus 시뮬레이션 값이다. 파일은 Google Drive에서 열리며, 공유가 제한되어 있어 작성자 계정으로 로그인해야 받을 수 있다.</p></div>
  </div>
  <div class="hx-cols">
    <div class="hx-col"><h2><small>핵심</small>수치</h2><div class="hx-stats">
      <div class="stat"><b>${nB + nR4 - N_SHARED}동</b><span>계산 대상 업무 용도 건물(총계)</span><em>역삼 ${nB}동 + 서울 오피스 네 지역 ${nR4}동, ${N_SHARED}동은 두 대상에 함께 속함</em></div>
      <div class="stat"><b>${nAlt}개</b><span>외피 성능 개선안</span><em>고정형 차양 3 · 키네틱 파사드 6</em></div>
      <div class="stat"><b>${pr(Math.min(...eMeds), Math.max(...eMeds))}</b><span>역삼 257동 건물별 EUI 변화 중앙값의 범위</span><em>9개 대안, 주변 차폐 포함</em></div>
      <div class="stat"><b>28/30</b><span>네 지역 591동에서 역삼 257동과 EUI 증감 방향이 같은 지역·대안 조합</span><em>판정 유보 범위(±0.1%) 밖 30개 조합 기준, 전체 36개 중 34개</em></div></div></div>
    <div class="hx-col mid"><h2><small>직접</small>보기</h2><ul class="hx-go">
      <li><a href="lab/">3D 시뮬레이션 랩</a><span>건물·날짜·입면을 골라 차양 작동과 연간 결과를 함께 본다</span></li>
      <li><a href="#/story">논문 영상·과정</a><span>3분 논문 영상과 계산 과정</span></li>
      <li><a href="#/live">실시간 시뮬레이션</a><span>지도 위에서 시각별 입면 일사와 차양 상태</span></li>
      <li><a href="#/gen">자료 생성기</a><span>다른 지역의 건물 자료를 같은 절차로 만든다</span></li>
      <li><a href="#/db">데이터베이스</a><span>연구 데이터베이스를 직접 조회한다</span></li></ul></div>
    <div class="hx-col"><h2><small>연구</small>목적</h2><p>${esc(META.purpose)}</p></div>
  </div>
  <div class="grid g2 hx-pair">
    <div class="card"><h3>독창성</h3><p>${esc(META.originality)}</p></div>
    <div class="card"><h3>범위</h3><p>${esc(META.scope)}</p></div>
  </div>
  <h2>연구 흐름</h2>
  <div class="flow"><div><b>01 자료 결합</b>OpenStreetMap 건물 윤곽·높이 + 건축물대장 용도·층수·연면적</div><div><b>02 자동 모델</b>건물마다 EnergyPlus 모델(DOE 대형 사무소 기준 모델, 주변 건물 차폐)</div><div><b>03 실측 비교</b>건축HUB 월별 전기와 비교(ASHRAE Guideline 14)</div><div><b>04 성능 개선안</b>고정형 차양 · 키네틱 파사드 적용, 개선 전후 비교</div><div><b>05 건물 조건별 지표</b>가려진 정도·평면 규모·층수별 효과, 주변 차폐 포함·제외 비교, 블록 피크전력(보조)</div><div><b>06 네 지역 비교</b>서울 오피스 네 지역 591동에 같은 모델·계산 조건을 적용해 같은 지표로 비교</div></div>
  <h2>논문 지도</h2>
  <p class="small">논문 원고(제1~9장, 부록 A·B)의 장·절과 표가 이 사이트의 어느 페이지에 있는지. 원고 제5장의 중심 수치는 707동 전체의 건물별 값이고, 이 사이트의 결과·건물 특성별·성능 개선안 페이지는 시간별 결과를 저장한 역삼 지역 257동 자료로 계산한다(네 지역은 네 지역 페이지). 역삼 지역과 네 지역의 값은 아래 페이지와 <a href="#/db">데이터베이스</a>에서 다시 확인할 수 있다.</p>
  <table class="tmap"><tr><th>원고</th><th>내용</th><th>사이트</th></tr>
  <tr><td>국문요약 · 제1장</td><td>연구 배경·필요성, 목적과 연구 질문 3개, 범위와 방법</td><td><a href="#/">개요</a></td></tr>
  <tr><td>제2장 · 제3장</td><td>이론적 고찰(지표·분석 방법의 근거, 표 2-1·2-2)과 선행연구 고찰(표 3-1~3-3) — 원고에만</td><td><a href="#/refs">참고문헌</a></td></tr>
  <tr><td>4.1 · 4.5 · 부록 B</td><td>대상지와 계산 대상 707동(지역별 표 4-1), 지표·용어·건물 조건(표 4-6; 가려진 정도·평면 면적 3분위, 층수 6~10·11~20·21층 이상), 707동 건물별 결과(표 B-1)</td><td><a href="#/site">대상지·건물</a></td></tr>
  <tr><td>4.2 · 4.3 · 4.4</td><td>모델과 계산 조건(표 4-2), 성능 개선안 9개와 작동 규칙(표 4-3·4-4), 창과 장치의 배치·계산 과정 사례(그림 4-6·4-8), 장치 적용 범위(4.3.3항), 구동 전력량 산정(표 4-5, 식 (4-1))</td><td><a href="#/story">시뮬레이션 과정</a> · <a href="#/alts">성능 개선안</a></td></tr>
  <tr><td>4.6</td><td>모델의 실측 대조와 해석 범위: 실측 비교(표 4-7), 워밍업·모델 가정 민감도(표 4-8), 그림자 갱신 간격(표 4-9), 공조 용량·주변 높이·창 사양(표 4-10), 창면적비(표 4-11)</td><td><a href="#/valid">실측 비교</a></td></tr>
  <tr><td>5.1~5.3 · 5.5 · 5.6 · 5.8</td><td>상세 3개 동(표 5-1), 707동(표 5-2), 용도별 원인(표 5-3), 차폐 포함·제외(표 5-6), 작동 기간과 같은 작동 기간 비교(표 5-7·5-8), 역삼 지역 블록 합산(표 5-12), 다섯 지역의 지역 합산과 운전 시간 시차(표 5-13, 데이터베이스 <code>shift707_area</code>), 대블록별(표 5-14, 데이터베이스)</td><td><a href="#/results">결과</a></td></tr>
  <tr><td>5.4 · 8.6</td><td>밀집 조건에 따른 효과(707동, 표 5-4·5-5), 건물 조건별 검토 우선순위(표 8-4)</td><td><a href="#/traits">건물 특성별</a></td></tr>
  <tr><td>5.7</td><td>키네틱 장치의 구동 전력량(표 5-9·5-10), 대기전력을 피크전력에 더한 결과(표 5-11) — 제품 사양을 바꿔 다시 계산</td><td><a href="#/alts">성능 개선안</a></td></tr>
  <tr><td>제6장</td><td>상세 3개 동과 역삼 지역의 층대·입면·월별·시간별 상세 분석(표 6-1~6-5; 707동 존·월·24시간 값은 상세 DB)</td><td><a href="#/db">데이터베이스</a></td></tr>
  <tr><td>5.9 · 제7장</td><td>가구 단위 수치(표 5-15, 테헤란로제2지구 140동), 지역별 결과(제7장: 역삼·도심·강남·여의도·마포)</td><td><a href="#/plan">네 지역</a></td></tr>
  <tr><td>제8장 · 제9장</td><td>논의(불확실성과 해석 범위), 결론(연구 질문에 대한 답, 기여, 한계와 후속 연구)</td><td><a href="#/plan">네 지역·한계</a></td></tr>
  <tr><td>부록 A</td><td>연구 시스템(표 A-1), 자료 생성기 시험(표 A-2), 지도 위 실시간 시뮬레이션</td><td><a href="#/db">데이터베이스</a> · <a href="#/gen">자료 생성기</a> · <a href="#/live">실시간 시뮬레이션</a></td></tr>
  </table>
  <h2>결과 요약</h2>
  <div class="grid g3">
    <div class="card"><h3>① 연중 작동하는 키네틱은 EUI를 높였다</h3><p>EUI를 줄인 것은 고정형 3종(블라인드 고정 ${pct(r.F0.e)})과 냉방 기간에만 작동하는 일사량 기준 제어 2종(블라인드 ${pct(r.BT_T300.e)}, 수평 루버 ${pct(r.LT_T300.e)}). 연중 작동하는 키네틱 4종(컷오프 각도 제어 3종, 피크 시간대 차양 폐쇄)은 모두 늘었다(${pr(Math.min(...['S3', 'LH_C', 'VF_C', 'PK'].map(t => r[t].e)), Math.max(...['S3', 'LH_C', 'VF_C', 'PK'].map(t => r[t].e)))}). 컷오프 각도 제어는 겨울 일사를 막아 난방이, 피크 시간대 차양 폐쇄는 자연채광을 막아 조명이 늘었다. 블라인드 일사량 기준 제어의 감소(${pct(r.BT_T300.e)})는 ±0.1% 판정 유보 범위 안이다. 고정형의 감소는 기준 창 사양과 외부 블라인드의 야간 단열 효과를 전제로 한 결과로, 블라인드를 밤에 걷어 올리면(257동 블라인드 고정 −1.18% → +0.94%) 또는 창 사양을 바꾸면 사라졌다(원고 4.6.2항).</p><a href="#/results">결과 →</a></div>
    <div class="card"><h3>② 피크전력 중앙값이 줄어든 것은 하나</h3><p>블라인드 일사량 기준 제어(냉방 기간)만 건물별 피크전력 변화의 중앙값이 음의 값이었고(판정 유보 범위 안), EUI와 피크전력을 함께 줄인 건물도 가장 많았다(${r.BT_T300.both}동). 크기는 매우 작다(EUI ${pct(r.BT_T300.e)}, 피크전력 ${pct(r.BT_T300.p)}, 257동 합산 −0.34%·약 205 kW; 구동 전력 제외). 모터 대기전력 0.5 W를 더하면 EUI +0.04%, 건물별 피크전력 +0.05%로 모두 증가로 바뀌고 257동 합산 피크전력만 −0.28%로 감소가 남는다(원고 표 5-11). 연중 작동시키면 겨울 난방이 늘어 EUI +2.98%. 피크 시간대 차양 폐쇄는 피크전력을 가장 크게 높였다(${pct(r.PK.p)}).</p><a href="#/alts">성능 개선안 →</a></div>
    <div class="card"><h3>③ 밀집 조건이 방향을 바꾼다</h3><p>8개 대안은 주변 건물에 많이 가려진 건물일수록 EUI 변화가 감소 쪽으로 움직였고(ρ = −0.74~−0.59), 6개 대안은 구간에 따라 방향이 뒤집혔다(수평 루버 고정: 많이 가려짐 ${pct(median(lhhi.map(x => x.e)))}, 적게 가려짐(${cb.obstruction_deg[0]}° 이하) ${pct(median(lhlo.map(x => x.e)))}). 많이 가려진 건물(평균 차폐각 ${cb.obstruction_deg[1]}° 초과)에서는 블라인드 고정의 감소(${pct(median(f0hi.map(x => x.e)))})가 가장 컸고, 연중 작동 키네틱 일부도 줄었다(블라인드 컷오프 각도 제어 −1.07%, 수평 루버 컷오프 각도 제어 −0.75%). 블라인드 일사량 기준 제어만 덜 가려진 건물에서 감소가 컸다(ρ = +0.57). 같은 건물에서 주변 차폐를 빼면 블라인드 일사량 기준 제어를 제외한 8개 대안의 EUI 변화가 모두 높아졌다(블라인드 고정 −1.18% → +0.02%, 연중 작동 키네틱 4종 +3.51~+7.28%). 블라인드 일사량 기준 제어만 감소를 유지하였다(−0.13%).</p><a href="#/traits">건물 특성별 →</a></div>
  </div>
  ${note('결론의 성격: "키네틱 파사드가 좋다"를 보이는 것이 아니라, 서울 업무시설 밀집지역의 기존 건물에서 어떤 성능 개선이 어떤 건물 조건에서 얼마만큼 효과가 있고 없는지를 수치로 밝히는 평가 연구이다. ' + SIMNOTE)}`;
}

/* ---------------- 페이지: 대상지·건물 ---------------- */
let MAP = null, LAYER = null, SEL = null, SORT = { k: 'floors', d: -1 };
const blockColor = { NE: '#1E2A38', NW: '#E8541E', SE: '#2F7D6B', SW: '#B9790C' };
const seq3 = ['#F6D3BF', '#EE8A55', '#B0391A'];
function divColor(v, lim) { if (v == null) return '#ccc'; const t = Math.max(-1, Math.min(1, v / lim)); const mix = (a, b, u) => a.map((x, i) => Math.round(x + (b[i] - x) * u)); const mid = [238, 236, 230], neg = [47, 125, 107], pos = [176, 57, 26]; const c = t < 0 ? mix(mid, neg, -t) : mix(mid, pos, t); return `rgb(${c.join(',')})`; }
function pageSite() {
  const alts = ORDER257.map(t => `<option value="${t}">${esc(altName(t))}</option>`).join('');
  $('#page-site').innerHTML = `
  <div class="kicker">대상지 · 건물 데이터베이스</div>
  <h1>계산 대상 707동 — 역삼 257동과 서울 오피스 네 지역 591동</h1>
  <p>지도에는 네 지역(도심, 강남, 여의도, 마포)의 대상 구역과 가구 경계가 나온다. 윤곽으로 칠한 건물은 강남 테헤란로의 역삼역사거리를 중심으로 간선도로(봉은사로·역삼로·강남대로·언주로, 내부의 테헤란로·논현로)로 나뉜 4개 대블록 안의 257동(제4~6장의 방법 사례; 업무시설 245동, 업무 용도가 섞인 제2종 근린생활시설 12동)이고, 점은 네 지역에서 같은 절차로 만든 계산 대상 591동(제7장)이다(강남의 141동은 두 대상에 함께 속하므로 총계는 707동). 지도 색을 "대안별 EUI 변화"로 두면 두 집단 모두 고른 대안의 건물별 EUI 변화로 칠해진다. 257동의 건물이나 표의 행을 누르면 건물별 개선 전후 결과와 실측 비교를 볼 수 있다.</p>
  <p class="small">네 지역은 국가승인통계가 정한 서울 오피스 권역(도심, 강남, 여의도·마포) 안의 연구자 정의 구역이다(강남 테헤란로제2지구 가구 82개, 여의도 금융중심 21개, 도심 27개 구역 가구 87개, 마포대로 30 m 이내 상업지역 가구 16개). 이 페이지 아래 표와 결과 페이지의 수치는 역삼 257동의 결과이다(그중 140동이 테헤란로제2지구 가구 40개 안). 네 지역 591동(도심 99·강남 371·여의도 88·마포 33동)의 결과는 <a href="#/plan">네 지역</a> 페이지에 있다.</p>
  <div class="ctrl">
    <label>지역<select id="mregion"><option value="">네 지역 전체</option><option value="강남(GBD)">강남 — 371동</option><option value="도심(CBD)">도심 — 99동</option><option value="여의도(YBD)">여의도 — 88동</option><option value="마포(MPO)">마포 — 33동</option><option value="yeoksam">역삼 4개 대블록(확대)</option></select></label>
    <label>지도 색 기준<select id="mcolor"><option value="block">대블록</option><option value="obstruction_class">주변 건물에 가려진 정도</option><option value="footprint_class">평면 면적(모델)</option><option value="floors_class">지상 층수</option><option value="dEUI_pct">대안별 EUI 변화</option><option value="dpeak_pct">대안별 피크전력 변화</option></select></label>
    <label>대안<select id="malt">${alts}</select></label>
    <label>주변 차폐<select id="mcond"><option value="차폐 포함">포함(본 결과)</option><option value="차폐 제외">제외(비교)</option></select></label>
    <label>검색<input type="search" id="msearch" placeholder="건물 이름"></label>
    <label>대블록<select id="mblock"><option value="">전체</option><option>NE</option><option>NW</option><option>SE</option><option>SW</option></select></label>
  </div>
  <div class="grid g2" style="grid-template-columns:minmax(0,1.35fr) minmax(0,1fr)">
    <div><div id="map"></div><div id="mleg" class="maplegend" style="margin-top:6px"></div></div>
    <div class="card detail" id="bdetail"><h3>건물을 선택하세요</h3><p class="small">지도에서 건물을 누르거나 아래 표에서 행을 누르면 여기에 나타난다.</p></div>
  </div>
  <h2>건물 목록</h2><div id="btable"></div>
  <h2>연구의 범위(원고 표 1-1)</h2>
  ${table([{ h: '구분', k: 'a' }, { h: '역삼(제4~6장)', k: 'b' }, { h: '서울 오피스 네 지역(제7장)', k: 'c' }], [
    { a: '위치', b: '서울 강남구 역삼동 일대, 역삼역사거리(테헤란로 × 논현로) 중심', c: '도심(종로구·중구), 강남(테헤란로), 여의도(영등포구), 마포(마포대로)' },
    { a: '경계·면적', b: '간선도로로 나뉜 4개 대블록, 174.2 ha', c: '도심 27개 구역 143.0 ha, 테헤란로제2지구 95.9 ha, 여의도 금융중심 111.3 ha, 마포대로 30 m 이내 상업지역 16.6 ha' },
    { a: '기후·기상', b: '쾨펜 Dwa, 에너지절약설계기준 중부2지역; 서울 TMYx 2011–2025, 10분 간격', c: '같음' },
    { a: '대상 건물', b: '업무 용도·지상 6층 이상 257동(상세 모델 3동)', c: '같은 기준 591동(도심 99·강남 371·여의도 88·마포 33)' },
    { a: '지상층수 중앙값', b: '10층(사분위 7~14층)', c: '도심 12·강남 13·여의도 16·마포 18층' },
    { a: '평균 차폐각 중앙값', b: '19°(사분위 13~25°)', c: '도심 18°·강남 22°·여의도 19°·마포 16°' },
    { a: '모델과 외피', b: 'DOE 대형 사무소 기준 모델, 창면적비 40% 띠창, U 3.24 W/(m²·K)·SHGC 0.39(모든 건물 같음)', c: '같음' },
    { a: '개선안과 장치 범위', b: '고정형 3·키네틱 6, 모든 층의 창 전체(장치 대상 창 423,174 m²)', c: '같음(약 156.3만 m²)' },
    { a: '실측 대조', b: '건축HUB 월별 전기(보정용 31동·시험용 215동)', c: '월별 전기와 가스' },
    { a: '범위 밖', b: '비용, 내구성·유지관리, 풍하중, 눈부심, 주변 건물 반사·장파 복사, 도시 열섬, 미래 기후, 재실자 반응', c: '같음' }])}
  <p class="small">계산 대상 707동(257동 + 591동 − 두 대상에 함께 속하는 141동)의 건물별 목록은 데이터베이스의 <code>targets707</code> 표(<a href="data/db/csv/targets707.csv" download>CSV</a>, 원고 부록 C)에 있다.</p>
  ${note('평면 면적은 등가 직사각형 모델의 평면 면적, 가려진 정도는 창에서 본 주변 건물의 평균 차폐각이다. ' + SIMNOTE)}`;
  ['mcolor', 'malt', 'mblock', 'mcond'].forEach(id => $('#' + id).addEventListener('change', () => { drawMap(); drawBTable(); }));
  $('#mregion').addEventListener('change', () => zoomRegion($('#mregion').value));
  $('#msearch').addEventListener('input', drawBTable);
}
const mcond = () => ($('#mcond') || {}).value || '차폐 포함';
function siteRows() {
  const t = $('#malt').value, blk = $('#mblock').value, s = ($('#msearch').value || '').trim();
  const cd = mcond();
  let sql = `SELECT b.*, r.dEUI_pct, r.dpeak_pct, r.dUDI_pp FROM buildings b LEFT JOIN results_257_cond r ON r.sim_name=b.sim_name AND r.tag=? AND r.cond=? WHERE 1=1`; const p = [t, cd];
  if (blk) { sql += ' AND b.block=?'; p.push(blk); }
  if (s) { sql += ' AND b.name LIKE ?'; p.push('%' + s + '%'); }
  return q(sql, p);
}
function colorOf(b, mode) {
  if (mode === 'block') return blockColor[b.block];
  if (CLASS_DEF[mode]) return seq3[CLASS_DEF[mode].levels.indexOf(b[mode])] || '#ccc';
  return divColor(b[mode], mode === 'dEUI_pct' ? 2 : 3);
}
function drawMap() {
  if (!MAP) {
    const c = JSON.parse(q1("SELECT value v FROM block_meta WHERE key='center'").v);
    MAP = L.map('map', { scrollWheelZoom: false }).setView(c, 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(MAP);
    for (const b of q('SELECT * FROM blocks')) L.polygon(JSON.parse(b.polygon), { color: COL.ink, weight: 2, dashArray: '6 4', fill: false }).bindTooltip(`${b.block} 대블록 · ${b.n_buildings}동`).addTo(MAP);
    drawRegions();
  }
  if (LAYER) LAYER.remove();
  LAYER = L.layerGroup().addTo(MAP);
  const mode = $('#mcolor').value; const rows = siteRows();
  for (const b of rows) {
    if (!b.polygon) continue;
    const pg = L.polygon(JSON.parse(b.polygon), { color: SEL === b.sim_name ? COL.sun : '#333', weight: SEL === b.sim_name ? 3 : 0.6, fillColor: colorOf(b, mode), fillOpacity: 0.85 });
    pg.bindTooltip(`${esc(b.name)} · ${b.floors}층`); pg.on('click', () => selectBuilding(b.sim_name, false)); pg.addTo(LAYER);
  }
  r4DrawMarkers($('#malt').value, mcond(), mode);
  let leg = '';
  if (mode === 'block') leg = Object.entries(blockColor).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join(' ');
  else if (CLASS_DEF[mode]) leg = `${CLASS_DEF[mode].label}: ` + CLASS_DEF[mode].levels.slice(0, 3).map((l, i) => `<span><i style="background:${seq3[i]}"></i>${l}</span>`).join(' ');
  else { const lim = mode === 'dEUI_pct' ? 2 : 3; leg = `${altName($('#malt').value)}(주변 차폐 ${mcond() === '차폐 제외' ? '제외' : '포함'}) · ${METRIC[mode].label}: ` + [-lim, -lim / 2, 0, lim / 2, lim].map(v => `<span><i style="background:${divColor(v, lim)}"></i>${pct(v, 1)}</span>`).join(' ') + ' (초록 = 감소, 빨강 = 증가)'; }
  $('#mleg').innerHTML = leg;
}
/* 네 지역(도심·강남·여의도·마포)의 대상 구역·가구 경계를 대상지 지도에 겹친다. 자료: data/upis(서울 UPIS 2026-09, 자료 생성기와 같은 파일), 마포는 data/r4/area_mpo.geojson(용도지역 기준 구역).
   네 지역 계산 대상 591동은 r4DrawMarkers(app/r4.js)가 점으로 그린다(상태는 districts 표). */
const REG = { layers: {}, bounds: {}, done: false };
const REG_COL = { '도심(CBD)': '#7a4f9d', '강남(GBD)': '#1f6f8b', '여의도(YBD)': '#b06a2a', '마포(MPO)': '#2f7d6b' };
async function drawRegions() {
  if (REG.done || typeof PRESET === 'undefined') return; REG.done = true;
  const D = Object.fromEntries(q('SELECT code, name, status FROM districts').map(r => [r.code, r]));
  const CODE = { '도심(CBD)': 'CBD', '강남(GBD)': 'GBD', '여의도(YBD)': 'YBD', '마포(MPO)': 'MPO' };
  const NB4 = Object.fromEntries(q('SELECT area, COUNT(*) n FROM area4_buildings GROUP BY area').map(r => [r.area, r.n]));
  const gbdDone = new Set(q('SELECT DISTINCT plan_id || "-" || gagu k FROM gbd_assign').map(r => r.k));
  const nDone = Object.fromEntries(q('SELECT plan_id || "-" || gagu k, COUNT(*) n FROM gbd_assign GROUP BY 1').map(r => [r.k, r.n]));
  try {
    const [plans, pj] = await Promise.all([fetch('data/upis/plans.geojson').then(r => r.json()), fetch('data/upis/plans.json').then(r => r.json())]);
    const info = Object.fromEntries(pj.plans.map(p => [p.id, p]));
    const gus = new Set(Object.values(PRESET).flat().map(id => info[id] && info[id].gu).filter(Boolean));
    const blocks = {};
    await Promise.all([...gus].map(async g => { try { const j = await (await fetch(`data/upis/blocks_${g}.geojson`)).json(); for (const f of j.features) (blocks[f.properties.plan_id] = blocks[f.properties.plan_id] || []).push(f); } catch (e) { } }));
    for (const [reg, ids] of Object.entries(PRESET)) {
      const col = REG_COL[reg], st = '계산 대상 ' + (NB4[CODE[reg]] || 0) + '동';
      const g = L.featureGroup();
      const sel = new Set(ids); let nb = 0;
      for (const f of plans.features) {
        if (!sel.has(f.properties.id)) continue;
        const p = info[f.properties.id] || {};
        L.geoJSON(f, { style: { color: col, weight: 2.2, dashArray: '8 5', fill: false } }).bindTooltip(`${esc(p.name || f.properties.id)} · ${reg} · ${esc(st)}`).addTo(g);
        for (const b of blocks[f.properties.id] || []) {
          const k = `${b.properties.plan_id}-${b.properties.block}`; const nd = nDone[k];
          L.geoJSON(b, { style: { color: col, weight: 0.8, fillColor: col, fillOpacity: nd ? 0.22 : 0.06 } })
            .bindTooltip(`${esc(p.name || '')} 가구 ${b.properties.block} · ${num(b.properties.area_m2)} m²` + (nd ? ` · 257동 중 ${nd}동(가구별 수치)` : ` · 가구 경계(네 지역 결과는 네 지역 페이지)`)).addTo(g); nb++;
        }
      }
      g.addTo(MAP); REG.layers[reg] = g;
      if (g.getLayers().length) {
        REG.bounds[reg] = g.getBounds();
        L.marker(g.getBounds().getCenter(), { icon: L.divIcon({ className: 'reglabel', html: `<span style="border-color:${col};color:${col}">${esc(reg)}<br><small>가구 ${nb}개 · ${esc(st)}</small></span>`, iconSize: [160, 40], iconAnchor: [80, 20] }), interactive: false }).addTo(MAP);
      }
    }
    try {   // 마포: 마포대로 30 m 이내 상업지역(용도지역) 구역과 가구(원고 7.1.2항)
      const mj = await (await fetch('data/r4/area_mpo.geojson')).json(); const col = REG_COL['마포(MPO)'], st = '계산 대상 ' + (NB4.MPO || 0) + '동'; const g = L.featureGroup(); let nb = 0;
      for (const f of mj.features) {
        if (f.properties.kind === 'zone') L.geoJSON(f, { style: { color: col, weight: 2.2, dashArray: '8 5', fill: false } }).bindTooltip(`마포대로변 상업지역(${f.properties.area_ha} ha) · 마포(MPO) · ${esc(st)}`).addTo(g);
        else if (f.properties.kind === 'axis') L.geoJSON(f, { style: { color: col, weight: 1, opacity: 0.5 } }).bindTooltip(`도로명 마포대로(OpenStreetMap) — 구역 선정 기준선`).addTo(g);
        else { L.geoJSON(f, { style: { color: col, weight: 0.8, fillColor: col, fillOpacity: 0.06 } }).bindTooltip(`마포 가구 ${esc(f.properties.block || '')} · ${num(f.properties.area_m2)} m²`).addTo(g); nb++; }
      }
      g.addTo(MAP); REG.layers['마포(MPO)'] = g; REG.bounds['마포(MPO)'] = g.getBounds();
      L.marker(g.getBounds().getCenter(), { icon: L.divIcon({ className: 'reglabel', html: `<span style="border-color:${col};color:${col}">마포(MPO)<br><small>가구 ${nb}개 · ${esc(st)}</small></span>`, iconSize: [160, 40], iconAnchor: [80, 20] }), interactive: false }).addTo(MAP);
    } catch (e) { console.warn('마포 구역 표시 실패', e); }
    const all = L.featureGroup(Object.values(REG.layers)); REG.bounds[''] = all.getBounds();
    if (!$('#mregion').value) MAP.fitBounds(all.getBounds().pad(0.05));
    MAP.on('zoomend', () => { const z = MAP.getZoom(); Object.values(REG.layers).forEach(g => g.eachLayer(l => { if (l.setStyle && l.options.style && !l.options.style.dashArray) l.setStyle({ weight: z >= 14 ? 0.8 : 0.3 }); })); });
  } catch (e) { console.warn('권역 경계 표시 실패', e); }
}
function zoomRegion(v) {
  if (!MAP) return;
  if (v === 'yeoksam') { const c = JSON.parse(q1("SELECT value v FROM block_meta WHERE key='center'").v); MAP.setView(c, 16); return; }
  const b = REG.bounds[v]; if (b) MAP.fitBounds(b.pad(0.05));
}
function drawBTable() {
  const rows = siteRows().sort((a, b) => { const x = a[SORT.k], y = b[SORT.k]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * SORT.d; });
  const t = altName($('#malt').value) + (mcond() === '차폐 제외' ? '(차폐 제외)' : '');
  $('#btable').innerHTML = `<p class="small">${rows.length}동 · 열 제목을 누르면 정렬된다.</p>` + table([
    { h: '건물', k: 'name', sort: 1 }, { h: '블록', k: 'block', sort: 1 }, { h: '층수', k: 'floors', num: 1, sort: 1 }, { h: '평면(m²)', k: 'footprint_model_m2', num: 1, sort: 1, f: v => num(v) },
    { h: '가려진 정도(°)', k: 'obstruction_deg', num: 1, sort: 1, f: v => num(v, 1) }, { h: '사용승인', k: 'approval_year', num: 1, sort: 1, f: v => v ?? '—' },
    { h: mcond() === '차폐 제외' ? '개선 전 EUI(차폐 포함)' : '개선 전 EUI', k: 'base_EUI', num: 1, sort: 1, f: v => num(v, 1) }, { h: `${t} EUI`, k: 'dEUI_pct', num: 1, sort: 1, f: v => pct(v), cls: bad },
    { h: `${t} 피크전력`, k: 'dpeak_pct', num: 1, sort: 1, f: v => pct(v), cls: bad }], rows, { maxh: 460, nw: 1, rowAttr: r => ` data-s="${esc(r.sim_name)}" style="cursor:pointer"${SEL === r.sim_name ? ' class="sel"' : ''}` });
  $$('#btable tbody tr').forEach(tr => tr.addEventListener('click', () => selectBuilding(tr.dataset.s, true)));
  $$('#btable th[data-k]').forEach(th => th.addEventListener('click', () => { const k = th.dataset.k; SORT = { k, d: SORT.k === k ? -SORT.d : -1 }; drawBTable(); }));
}
function selectBuilding(s, pan) {
  SEL = s; const b = q1('SELECT * FROM buildings WHERE sim_name=?', [s]);
  const rs = q('SELECT r.*, a.name FROM results_257 r JOIN alternatives a ON a.tag=r.tag WHERE r.sim_name=?', [s]).filter(r => ORDER257.includes(r.tag)).sort((x, y) => ORDER257.indexOf(x.tag) - ORDER257.indexOf(y.tag));
  const ns = Object.fromEntries(q("SELECT tag, dEUI_pct, dpeak_pct FROM results_257_cond WHERE cond='차폐 제외' AND sim_name=?", [s]).map(r => [r.tag, r])); rs.forEach(r => { r.nsE = ns[r.tag] ? ns[r.tag].dEUI_pct : null; r.nsP = ns[r.tag] ? ns[r.tag].dpeak_pct : null; });
  const m = q('SELECT * FROM monthly WHERE sim_name=? ORDER BY idx', [s]);
  $('#bdetail').innerHTML = `<h3>${esc(b.name)}</h3>
  <dl class="kv"><dt>대블록</dt><dd>${b.block}</dd><dt>층수 · 높이</dt><dd>${b.floors}층 · ${num(b.height_m, 0)} m</dd><dt>연면적(대장)</dt><dd>${b.gross_area_m2 ? num(b.gross_area_m2) + ' m²' : '—'}</dd><dt>평면 면적(모델)</dt><dd>${num(b.footprint_model_m2)} m² (${b.footprint_class})</dd><dt>가려진 정도</dt><dd>${num(b.obstruction_deg, 1)}° (${b.obstruction_class})</dd><dt>사용승인</dt><dd>${b.approval_year ?? '—'}</dd><dt>모델</dt><dd>${b.role}</dd><dt>개선 전</dt><dd>EUI ${num(b.base_EUI, 1)} kWh/m²·yr · 최대 ${num(b.base_peak_kW, 0)} kW</dd></dl>
  ${table([{ h: '대안', k: 'name' }, { h: 'EUI', k: 'dEUI_pct', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력', k: 'dpeak_pct', num: 1, f: v => pct(v), cls: bad }, { h: 'UDI', k: 'dUDI_pp', num: 1, f: v => pp(v, 1), cls: good }, { h: '열쾌적', k: 'dPMV_pp', num: 1, f: v => pp(v, 1), cls: good }, { h: 'EUI(차폐 제외)', k: 'nsE', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력(차폐 제외)', k: 'nsP', num: 1, f: v => pct(v), cls: bad }], rs, { nw: 1 })}
  <p class="small">앞의 네 열은 주변 차폐 포함(본 결과), 뒤의 두 열은 같은 건물에서 주변 건물 차폐를 뺀 계산(비교)으로, 각각 같은 조건의 개선 전 대비이다.</p>
  ${m.length ? `<h3 style="margin-top:12px">월별 전력: 실측과 모델(보정 후)</h3>${lineChart([{ label: '실측(건축HUB)', v: m.map(x => x.measured), c: COL.ink }, { label: '모델(보정 후)', v: m.map(x => x.simulated), c: COL.sun, dash: '5 3' }], 12, { h: 230, yd: 1, yl: 'kWh/m²', xt: [[0, '1월'], [3, '4월'], [6, '7월'], [9, '10월'], [11, '12월']] })}<p class="small">CV(RMSE) ${num(b.cv_rmse_cal, 1)}%(보정 전 ${num(b.cv_rmse_uncal, 1)}%) · NMBE ${sgn(b.nmbe_cal, 1)}% · ${b.split || ''}</p>` : '<p class="small">실측 비교 자료 없음</p>'}`;
  drawMap(); drawBTable();
  if (pan && b.lat) MAP.setView([b.lat, b.lon], 17);
}

/* ---------------- 페이지: 성능 개선안 ---------------- */
function pageAlts() {
  const rows = q('SELECT * FROM alternatives');
  const main = ORDER.map(t => rows.find(r => r.tag === t));
  const cols = [{ h: '구분', k: 'category' }, { h: '대안', k: 'name', f: (v, r) => `<b>${esc(v)}</b>` }, { h: '장치', k: 'device' }, { h: '작동', k: 'operation' }, { h: '기간', k: 'period' }, { h: '작동하지 않을 때', k: 'idle_state' }, { h: '자연채광', k: 'daylight' }, { h: '계산 범위', k: 'in_257', f: (v, r) => [r.in_3bldg ? '3개 동' : '', v ? '257동' : ''].filter(Boolean).join(' · ') }];
  $('#page-alts').innerHTML = `
  <div class="kicker">외피 성능 개선안</div><h1>고정형 차양 3종 · 키네틱 파사드 6종</h1>
  <p>개선 전은 장치 없이 주변 건물 차폐만 반영한 모델이다. 키네틱 파사드는 외피 요소가 물리적으로 움직이는 가동형 외부 차양(블라인드·루버)으로 한정한다(고정형·가동형 구분: 「건축물의 에너지절약설계기준」 제5조).</p>
  ${table(cols, main)}
  ${note('9개 대안은 같은 257동·보정 모델·기상·계산 간격(10분)·계산 기간(연중 1~12월)으로 계산하였다. 일사량 기준 제어 2종은 냉방 기간(5~9월)에만 작동하고 난방 기간에는 블라인드는 걷어 올리고 수평 루버는 수평으로 둔다. 모든 장치는 설계일 계산에서 작동하지 않아 같은 건물의 대안들이 같은 공조 용량을 쓴다.')}
  <h2>장치를 건물에 둔 방식 — 사례 건물 아크플레이스</h2>
  <p>9개 대안 모두 장치를 <b>모든 층</b>의 창에 두었다. 한쪽 입면만 가린 대안은 없다. 아래 그림은 상세 3개 동 가운데 아크플레이스(역삼, 24층)의 모델을 계산에 쓴 EnergyPlus 입력 파일에서 그대로 읽어 그린 것이다(원고 4.3.3항, 그림 4-6).</p>
  <div class="grid g2">
  <div class="card"><h3>어느 입면에</h3><p>외부 블라인드와 수평 루버는 <b>4개 입면 모두</b>(북측 포함), 수직 루버는 평면(등가 직사각형)의 <b>단변 두 입면</b>(모델의 동·서)에 둔다. 방위마다 장치를 고르지 않고 같은 장치를 둔 것은 장치끼리 같은 조건에서 비교하기 위해서다.</p></div>
  <div class="card"><h3>무엇을 덮나</h3><p>모델의 창은 층마다 <b>입면 전체 길이로 이어진 띠창</b>(바닥 위 0.92~2.50 m, 높이 1.59 m, 모델 층고 3.96 m의 40%)이고, 장치는 이 창 전체를 덮는다. 창 위아래 벽은 덮지 않는다. 층은 5개 층대의 대표 층에 층 배수를 곱해 계산하므로 모든 층에 장치가 있는 것으로 계산된다.</p></div>
  <div class="card"><h3>계산 속 장치의 모습</h3><p>EnergyPlus의 WindowMaterial:Blind로 창 바깥 150 mm(블라인드)·200 mm(루버)에 둔 <b>슬랫 차양층</b>이다. 슬랫의 폭·간격·각도·반사율로 창을 지나는 일사와 빛을 계산한다. 루버가 벽에서 튀어나와 벽이나 아래층 창에 드리우는 입체 그림자는 계산하지 않으며, 슬랫 개수도 입력하지 않는다(그림의 개수는 근사값).</p></div>
  <div class="card"><h3>제어 단위</h3><p>5개 층대 × 4개 입면 = <b>20개 외주부 존</b>의 창마다 따로 움직인다. 컷오프 각도 제어는 10분마다 그 입면에서 본 태양 위치로 직달 일사를 막는 최소 각도를 정한다. 아크플레이스의 창(=장치) 면적은 층당 283.7 m², 24개 층 6,808 m²이고, 수직 루버는 단변의 2,091 m²(31%)를 덮는다.</p></div>
  </div>
  <h3>장치가 덮는 면적 — 대상 건물 전체</h3>
  <p>같은 규칙을 모든 대상 건물에 적용했으므로, 장치가 덮는 창 면적은 건물마다 입면 길이와 층수로 정해진다. 아래 값은 계산에 쓴 모델에서 센 창 면적이다(원고 4.3.3항·7.1.3항).</p>
  ${table([{ h: '대상', k: 'g' }, { h: '건물 수', k: 'n', num: 1, f: v => v + '동' }, { h: '블라인드·수평 루버가 덮는 창(4개 입면)', k: 'a', num: 1 }, { h: '건물당 중앙값', k: 'm', num: 1 }, { h: '수직 루버가 덮는 창(단변 2개 입면)', k: 'v', num: 1 }],
    [{ g: '역삼 257동', n: 257, a: '423,174 m²', m: '1,070 m²', v: '175,638 m² (41.5%)' }, { g: '도심', n: 99, a: '206,805 m²', m: '1,646 m²', v: '82,025 m² (39.7%)' },
     { g: '강남', n: 371, a: '764,778 m²', m: '1,449 m²', v: '310,841 m² (40.6%)' }, { g: '여의도', n: 88, a: '451,896 m²', m: '3,555 m²', v: '177,719 m² (39.3%)' },
     { g: '마포', n: 33, a: '139,966 m²', m: '3,984 m²', v: '56,071 m² (40.1%)' }, { g: '네 지역 합계', n: 591, a: '1,563,445 m²', m: '1,883 m²', v: '626,655 m² (40.1%)' }])}
  ${note('창은 층마다 입면 전체 길이의 띠창(바닥 위 0.92~2.50 m, 모델 층고 3.96 m의 40%)이고 장치는 그 창 전체를 덮는다. 창 면적 = 입면 길이 × 층수 × 1.585 m. 강남과 역삼 257동은 141동이 겹치므로 두 합계를 더하지 않는다. 창틀·멀리언·스팬드럴, 실제 건물의 창 비율과 커튼월 여부는 모델에 없다.')}
  <figure style="max-width:820px;margin:14px auto"><a href="media/fig_device_layout.png" target="_blank" rel="noopener"><img src="media/fig_device_layout.png" alt="아크플레이스 모델의 장치 배치: 블라인드·수평 루버는 4개 입면 모든 층, 수직 루버는 단변 2개 입면, 평면 방위와 창 단면 치수" loading="lazy"></a><figcaption>그림 4-6. 사례 건물(아크플레이스)의 창과 장치 배치. (a)·(b) 짙은 띠는 장치가 덮는 창, 옅은 띠는 장치가 없는 창. 왼쪽 괄호는 층대와 층 배수, 짧은 눈금은 대표 층 높이. (c) 굵은 선은 블라인드·수평 루버, 점선은 수직 루버를 둔 입면, 각도는 입면이 향하는 방위. (d)~(f) 치수는 모델 입력값, 슬랫 개수는 근사값.</figcaption></figure>
  <h3>어떻게 가려서 수치가 나오는가</h3>
  <p>EnergyPlus는 10분마다 ① 태양 위치와 주변 건물 그림자로 각 창에 닿는 일사를 구하고, ② 장치 층에서 슬랫 각도에 따라 막히는 직달 일사와 지나가는 확산·반사 일사를 계산해 창을 통과한 일사와 실내 자연광을 구한 뒤, ③ 이를 외주부 존의 냉방·난방 부하와 조명 조광(창에서 3 m 기준점)에 반영하고, ④ 공조·조명 에너지를 1년 합산해 EUI를 낸다. 장치가 창 앞에 있는 밤에는 차양층과 공기층이 창의 열손실을 줄인다.</p>
  <p>아크플레이스 중층대 남측 창의 맑은 겨울날(1월 24일) 11~12시에는 창에 942 W/m²가 닿아 장치 없음 267, 블라인드 고정 198, 블라인드 컷오프 각도 제어 90 W/m²가 통과하였다. 1년 동안 블라인드 고정은 낮의 겨울 일사를 막았는데도 밤의 단열 효과로 난방이 2.65 줄고 조명이 1.59 늘어 EUI −0.97%, 컷오프 각도 제어는 겨울 낮 일사를 절반 이하로 막아 난방 +1.19, 조명 +1.86으로 EUI +1.69%였다(kWh/(m²·yr)). 냉방 감소는 −0.12·−0.15로 작았다. 이 값은 257동 결과와 같은 설정으로 다시 계산해 같은 EUI가 나오는 것을 확인하였다(원고 4.3.5항, 그림 4-7).</p>
  <figure style="max-width:820px;margin:14px auto"><a href="media/fig_device_effect.png" target="_blank" rel="noopener"><img src="media/fig_device_effect.png" alt="아크플레이스에서 외부 블라인드가 일사를 막는 방식: 겨울·여름 하루의 창면 일사와 통과 일사, 입면별 연간 통과 일사, 용도별 에너지 변화" loading="lazy"></a><figcaption>그림 4-8. 사례 건물(아크플레이스)에서 외부 블라인드가 일사를 막는 방식과 용도별 에너지 변화. (a)·(b) 중층대 대표 층 남측(158°) 창, 회색 면은 창에 닿은 일사, 선은 창을 통과한 일사(창 1 m²당). (c) 층 배수로 가중한 입면별 연간 평균, 아래는 난방 기간(10~4월)·위는 냉방 기간(5~9월). (d) 개선 전 대비, 모델 바닥면적 1 m²당.</figcaption></figure>
  ${note('한계: 장치는 창과 같은 크기의 차양층으로 계산되어 루버의 입체 그림자가 빠져 있고, 방위와 관계없이 같은 장치를 두었으며, 창은 모든 건물에서 입면 전체 길이의 띠창(창면적비 40%)이다. 수직 루버(깊이 300 mm, 간격 250 mm)는 건축용 세로 핀보다 촘촘한 세로 루버에 해당한다(원고 4.3.3항, 8.4절).')}
  <h2>자연채광을 유지하는가</h2>
  <div class="grid g2"><div class="card"><h3>자연채광 손실형</h3><p>작동하지 않을 때도 장치가 창 앞에 남는다. 고정형 3종, 컷오프 각도 제어 3종, 수평 루버 일사량 기준 제어, 피크 시간대 차양 폐쇄가 여기에 속한다. 일사를 막아 냉방을 줄이지만, 자연채광을 잃어 조명 전력이 늘어난다.</p></div>
  <div class="card"><h3>자연채광 유지형</h3><p>작동 기준을 넘을 때만 창을 가리고 그 밖에는 창에서 빠진다. 블라인드 일사량 기준 제어(걷어 올림)가 유일하다. 냉방 기간(5~9월)에만 작동시켜 EUI와 피크전력을 함께 줄였으나(−0.07%, −0.01%; 구동 전력 제외) 크기는 매우 작고, 모터 대기전력 0.5 W를 더하면 둘 다 증가로 바뀐다(+0.04%, +0.05%). 연중 작동시키면 겨울 일사 취득을 막아 난방이 늘었다(EUI +2.98%).</p></div></div>

  <h2>구동 전력량 — 키네틱 장치를 움직이는 데 드는 전력</h2>
  <p>EnergyPlus 결과에는 장치를 움직이는 모터의 전력이 들어 있지 않다. 아래는 원고 표 4-3의 작동 규칙을 기상 파일·태양 위치·입면 방위에 적용해 10분 간격으로 센 <b>연간 작동 횟수</b>(건물·입면별, 주변 차폐는 창면 입사 일사의 차폐 포함÷제외 비율로 반영)에 제품 사양을 곱한 추정값이다. 제품 사양을 바꾸면 표가 다시 계산된다.</p>
  <div class="ctrl" id="drvctl">
    <label>작동 중 소비전력(W) <input type="number" id="dP" value="110" step="1" min="0" style="width:70px"></label>
    <label>각도 조절 1회 시간(초) <input type="number" id="dTt" value="2" step="0.5" min="0" style="width:60px"></label>
    <label>내림·올림 1회 시간(초) <input type="number" id="dTl" value="30" step="1" min="0" style="width:60px"></label>
    <label>대기전력(W) <input type="number" id="dSb" value="0.5" step="0.1" min="0" style="width:60px"></label>
    <label>모터 1대가 맡는 창 면적(m²) <input type="number" id="dA" value="6" step="0.5" min="0.5" style="width:60px"></label>
    <button class="btn ghost" id="dReset">기본값</button>
  </div>
  <div id="drvtab"></div>
  ${note('기본값: 외부 베네시안 블라인드용 모터 Somfy J4 WT 10/24(10 Nm, 24 rpm, 230 V)의 제조사 사양 "작동 중 소비전력 110 W, 정격전류 0.5 A"(somfypro.com.au 제품 페이지). 대기전력은 같은 제조사 자료(Somfy, 2017)의 상한값 "0.5 W 미만"을 써서 0.5 W로 두었고, 회당 작동 시간·모터당 창 면적은 제조사 자료에 없어 가정값이며, 장치(300 mm 루버 등)에 따라 달라지므로 실제 제품값으로 바꿔 볼 수 있다. 작동 횟수는 EnergyPlus의 슬랫 각도 시계열이 저장되지 않아 규칙으로 다시 센 추정값이다. 고정형 3종은 움직이지 않아 0이다.')}
`;
  $$('#drvctl input').forEach(x => x.addEventListener('input', drawDrive));
  $('#dReset').addEventListener('click', () => { $('#dP').value = 110; $('#dTt').value = 2; $('#dTl').value = 30; $('#dSb').value = 0.5; $('#dA').value = 6; drawDrive(); });
  drawDrive();
}

/* ---------------- 페이지: 결과 ---------------- */
function pageResults() {
  const base = JSON.parse(META.base_3bldg);
  const r3 = q('SELECT r.*, a.name, a.category FROM results_3bldg r JOIN alternatives a ON a.tag=r.tag').filter(r => ORDER.includes(r.tag)).sort((a, b) => ORDER.indexOf(a.tag) - ORDER.indexOf(b.tag));
  const rng = (r, k) => { const v = ['ARK', 'GFC', 'GST'].map(n => r[`${k}_${n}`]); const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? sgn(lo, 1) : `${sgn(lo, 1)}~${sgn(hi, 1)}`; };
  const g = ORDER257.map(t => { const v = q('SELECT * FROM results_257 WHERE tag=?', [t]); const f = k => v.map(x => x[k]); return { tag: t, label: altName(t), e: f('dEUI_pct'), p: f('dpeak_pct'), u: f('dUDI_pp'), c: f('dPMV_pp'), n: v.length, both: v.filter(x => x.dEUI_pct < 0 && x.dpeak_pct < 0).length }; });
  const iqr = v => `${pr(quant(v, .25), quant(v, .75))}`;
  const eu = q('SELECT * FROM enduse_257'); const eu0 = eu.find(r => r.tag === 'S1'); const euR = ORDER.map(t => ({ ...eu.find(r => r.tag === t), name: altName(t) }));
  // 주변 차폐 포함·제외(같은 건물끼리 짝지어 비교)
  const sh = ORDER.map(t => { const w = q("SELECT sim_name, dEUI_pct e, dpeak_pct p, dUDI_pp u FROM results_257_cond WHERE cond='차폐 포함' AND tag=?", [t]); const o = Object.fromEntries(q("SELECT sim_name, dEUI_pct e, dpeak_pct p, dUDI_pp u FROM results_257_cond WHERE cond='차폐 제외' AND tag=?", [t]).map(r => [r.sim_name, r]));
    const pr = w.filter(r => o[r.sim_name]); return { tag: t, name: altName(t), n: pr.length, ew: median(pr.map(r => r.e)), eo: median(pr.map(r => o[r.sim_name].e)), pw: median(pr.map(r => r.p)), po: median(pr.map(r => o[r.sim_name].p)), uw: median(pr.map(r => r.u)), uo: median(pr.map(r => o[r.sim_name].u)), flip: pr.filter(r => Math.sign(r.e) !== Math.sign(o[r.sim_name].e)).length }; });
  const ctx = (() => { const w = Object.fromEntries(q("SELECT sim_name, EUI, peak_kW, UDI FROM results_257_cond WHERE cond='차폐 포함' AND tag='S1'").map(r => [r.sim_name, r])); const o = q("SELECT sim_name, EUI, peak_kW, UDI FROM results_257_cond WHERE cond='차폐 제외' AND tag='S1'"); return { n: o.length, e: median(o.map(r => 100 * (w[r.sim_name].EUI / r.EUI - 1))), p: median(o.map(r => 100 * (w[r.sim_name].peak_kW / r.peak_kW - 1))), u: median(o.map(r => w[r.sim_name].UDI - r.UDI)) }; })();
  // 작동 기간(냉방 기간 본 대안 대 연중 비교)
  const per = ['BT_T300', 'LT_T300'].map(t => [['차폐 포함', '냉방 기간(5~9월, 본 대안)', '차폐 포함'], ['차폐 포함(연중 작동)', '연중(1~12월, 비교)', '차폐 포함'], ['차폐 제외', '냉방 기간(5~9월)', '차폐 제외'], ['차폐 제외(연중 작동)', '연중(1~12월, 비교)', '차폐 제외']].map(([cd, per, sh]) => { const y = q("SELECT dEUI_pct e, dpeak_pct p, dUDI_pp u FROM results_257_cond WHERE cond=? AND tag=?", [cd, t]); return y.length ? { name: altName(t), per, sh, e: median(y.map(r => r.e)), p: median(y.map(r => r.p)), u: median(y.map(r => r.u)), d: y.filter(r => r.e < 0).length, n: y.length } : null; }).filter(Boolean)).flat();
  const blk = q("SELECT * FROM block_257 ORDER BY rowid");
  const pk = q1("SELECT peak_hour h FROM block_257 WHERE scenario='S1'").h; const d0 = Math.floor(pk / 24) * 24;
  const hr = sc => q('SELECT kW FROM block_257_hourly WHERE scenario=? AND hour>=? AND hour<? ORDER BY hour', [sc, d0, d0 + 24]).map(x => x.kW);
  const day = new Date(Date.UTC(2023, 0, 1) + d0 / 24 * 864e5); const dl = `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일`;
  const nsDone = Math.min(...sh.map(x => x.n));
  $('#page-results').innerHTML = `
  <div class="kicker">결과 · 9개 대안</div><h1>개선 전후 비교</h1>
  ${note('이 페이지의 EUI 변화는 키네틱 장치의 구동(모터) 전력을 포함하지 않는다. 제품 사양에 따른 구동 전력량과 "구동 포함 EUI 변화"는 <a href="#/alts">성능 개선안</a> 페이지의 구동 전력량 표에서 확인한다(기본 사양으로 블라인드 일사량 기준 제어는 −0.07% → +0.04%, 수평 루버 일사량 기준 제어는 −0.20% → −0.09%).')}
  <p>9개 대안은 같은 257동, 같은 보정 모델, 같은 기상(서울 TMYx 2011–2025), 같은 계산 간격(10분), 같은 계산 기간(연중 1~12월)으로 계산하였다. 일사량 기준 제어 2종만 냉방 기간(5~9월)에 작동하고 난방 기간에는 블라인드를 걷어 올리고 수평 루버를 수평으로 둔다. 설계일에는 모든 장치가 작동하지 않아 같은 건물의 대안들이 같은 공조 용량을 쓴다.</p>
  <h2>1. 상세 3개 동</h2>
  <p>아크플레이스·강남파이낸스센터·GS타워의 상세 모델(257동 계산과 별도로 실행한 것으로, 전역 보정 배율을 적용하기 전의 모델(냉동기 COP 배수 1.0)이다; 원고 5.1절·6.1절). 개선 전 블록 EUI ${num(base.EUI, 2)} kWh/m²·yr, 블록 피크전력 ${num(base.peak_kW)} kW 대비 변화이다. 오른쪽 두 열은 주변 건물 차폐를 뺀 같은 계산(차폐 제외 개선 전 대비)이다.</p>
  ${table([{ h: '구분', k: 'category' }, { h: '대안', k: 'name' }, { h: '블록 EUI', k: 'dEUI_pct', num: 1, f: v => pct(v), cls: bad }, { h: '블록 피크전력', k: 'dpeak_pct', num: 1, f: v => pct(v), cls: bad }, { h: 'UDI(3개 동, %p)', k: 'dUDI_ARK', num: 1, f: (v, r) => rng(r, 'dUDI') }, { h: '열쾌적(3개 동, %p)', k: 'dPMV_ARK', num: 1, f: (v, r) => rng(r, 'dPMV') }, { h: 'EUI(차폐 제외)', k: 'dEUI_nosh_pct', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력(차폐 제외)', k: 'dpeak_nosh_pct', num: 1, f: v => pct(v), cls: bad }], r3, { nw: 1 })}
  ${barsChart(r3.map(r => ({ label: r.name, e: r.dEUI_pct, p: r.dpeak_pct })), [{ key: 'e', label: '블록 EUI 변화', color: COL.ink }, { key: 'p', label: '블록 피크전력 변화', color: COL.sun }])}
  <p>EUI를 줄인 대안은 고정형 3종과 냉방 기간에만 작동하는 일사량 기준 제어 2종이었고, 연중 작동하는 키네틱 4종은 모두 EUI가 늘었다. 다만 고정형의 감소는 주로 창 바깥 블라인드가 밤사이 창의 열손실을 줄인 모델상의 효과이며, 개선 전 창 사양에 따라 사라질 수 있다(실측 비교 페이지의 추가 민감도, 원고 표 4-10). 컷오프 각도 제어는 세 장치 모두 같은 장치의 고정보다 EUI와 피크전력이 컸다(수직 루버 피크전력은 예외). 이는 같은 장치 형식에서 최적 키네틱 운전이 최적 고정각보다 추가 절감을 보인 Lee(2019)와 다른 결과이다. Lee(2019)는 주변 건물이 없는 단일 건물에서 운전을 최적화한 경우이고, 본 연구의 컷오프 각도 제어는 정해진 규칙으로 연중 작동하여 겨울 일사도 막았다는 차이가 있다(원고 5.1절·8.2절). 3개 동 합산 피크전력을 줄인 것은 블라인드 일사량 기준 제어뿐이었고(−0.48%), 피크 시간대 차양 폐쇄는 가장 크게 높였다. 3개 동의 피크 시각(7월 31일 16시)에 부하를 나누어 보면, 피크 시간대 차양 폐쇄는 냉방 부하가 565 kW 줄었으나 그에 따른 공조 전력 감소는 142 kW에 그쳤고, 조명 전력이 487 kW 늘어 피크전력이 345 kW 늘었다.</p>
  <h2>2. 257동(건물별)</h2>
  ${table([{ h: '대안', k: 'label' }, { h: 'EUI 중앙값', k: 'e', num: 1, f: v => pct(median(v)), cls: v => bad(median(v)) }, { h: '사분위 범위', k: 'e', num: 1, f: v => iqr(v) }, { h: 'EUI 감소 동수', k: 'e', num: 1, f: (v, r) => `${v.filter(x => x < 0).length} (${Math.round(100 * v.filter(x => x < 0).length / r.n)}%)` }, { h: '피크전력 중앙값', k: 'p', num: 1, f: v => pct(median(v)), cls: v => bad(median(v)) }, { h: '피크전력 감소 동수', k: 'p', num: 1, f: (v, r) => `${v.filter(x => x < 0).length} (${Math.round(100 * v.filter(x => x < 0).length / r.n)}%)` }, { h: '둘 다 감소', k: 'both', num: 1, f: (v, r) => `${v} (${Math.round(100 * v / r.n)}%)` }, { h: 'UDI 중앙값', k: 'u', num: 1, f: v => pp(median(v), 1), cls: v => good(median(v)) }, { h: '열쾌적 중앙값', k: 'c', num: 1, f: v => pp(median(v), 1), cls: v => good(median(v)) }], g, { nw: 1 })}
  <div><div><h3>EUI 변화 분포</h3>${stripChart(g.map(x => ({ label: x.label, v: x.e })), { color: COL.ink })}</div><div><h3>건물 피크전력 변화 분포</h3>${stripChart(g.map(x => ({ label: x.label, v: x.p })), { color: COL.sun })}</div></div>
  <p class="small">점 = 건물, 상자 = 사분위 범위, 주황 선 = 중앙값. 보정 기준(기기 전력밀도 1.0, 냉동기 COP 배수 2.0) 대비.</p>
  <h2>3. EUI 변화의 용도별 원인(257동 합산)</h2>
  ${table([{ h: '대안', k: 'name' }, { h: '난방(가스)', k: 'heat', num: 1, f: v => sgn(v, 2) }, { h: '냉방', k: 'cool', num: 1, f: v => sgn(v, 2) }, { h: '조명', k: 'light', num: 1, f: v => sgn(v, 2) }, { h: '팬·펌프·냉각탑', k: 'fan_pump_tower', num: 1, f: v => sgn(v, 2) }, { h: '합계(EUI)', k: 'EUI', num: 1, f: (v, r) => `${sgn(v, 2)} (${pct(r.dEUI_pct)})`, cls: bad }], euR, { nw: 1 })}
  <p>단위: 개선 전 대비 kWh/m²·yr. 개선 전 기준값은 난방 ${num(eu0.heat, 2)}, 냉방 ${num(eu0.cool, 2)}, 조명 ${num(eu0.light, 2)}, 팬·펌프·냉각탑 ${num(eu0.fan_pump_tower, 2)} kWh/m²·yr이며, EUI(기기·외부 조명·급탕 포함)는 ${num(eu0.EUI, 2)} kWh/m²·yr이다. 냉방 감소는 모든 대안에서 작았고(−0.28~−0.06), 자연채광을 막는 대안은 조명이 늘었다. 고정형과 컷오프 각도 제어에서는 난방이 EUI의 방향에 크게 기여하였다(블라인드 일사량 기준 제어는 냉방 기간 전력 감소, 피크 시간대 차양 폐쇄는 조명 증가가 주된 요인). 고정형과 수평 루버 일사량 기준 제어(난방 기간 수평)는 난방이 줄어 EUI가 줄었다. 블라인드 고정의 난방 감소는 야간(−3.4 GWh)이 주간(−2.5 GWh)보다 커, 창 외측의 차양층이 창의 열손실을 줄인 효과로 해석된다. 컷오프 각도 제어는 겨울 낮에 일사 취득을 막아 난방이 늘었다. 블라인드 일사량 기준 제어(냉방 기간)는 난방 증가가 작고(+0.18) 냉방·팬·펌프·냉각탑 감소가 더 커 EUI가 조금 줄었다. 피크 시간대 차양 폐쇄는 조명 증가로 EUI가 늘었다.</p>
  <h2>4. 주변 차폐 포함·제외 비교(같은 건물끼리)</h2>
  
  <p>같은 건물·같은 대안을 주변 건물 차폐를 넣고 뺀 두 경우로 계산하여, 설정된 모델에서 주변 건물의 단파 차폐 유무가 개선 효과를 얼마나 바꾸는지 비교한다. 주변 차폐 자체(개선 전)는 EUI를 ${pct(ctx.e)}, 피크전력을 ${pct(ctx.p)}, UDI를 ${pp(ctx.u, 1)} 바꾸었다(${ctx.n}동 건물별 중앙값).</p>
  ${table([{ h: '대안', k: 'name' }, { h: 'n', k: 'n', num: 1 }, { h: 'EUI(차폐 포함)', k: 'ew', num: 1, f: v => pct(v), cls: bad }, { h: 'EUI(차폐 제외)', k: 'eo', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력(포함)', k: 'pw', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력(제외)', k: 'po', num: 1, f: v => pct(v), cls: bad }, { h: 'UDI(포함)', k: 'uw', num: 1, f: v => pp(v, 1) }, { h: 'UDI(제외)', k: 'uo', num: 1, f: v => pp(v, 1) }, { h: 'EUI 방향이 바뀐 건물', k: 'flip', num: 1, f: (v, r) => r.n ? `${v} (${Math.round(100 * v / r.n)}%)` : '—' }], sh.filter(r => r.n >= 257), { nw: 1 })}
  <p>차폐를 빼면 블라인드 일사량 기준 제어를 제외한 8개 대안의 EUI 변화가 모두 높아졌다. 고정형의 절감은 건물별 중앙값 기준으로 사라지거나 증가로 바뀌었고, 연중 작동하는 키네틱 4종은 EUI 증가가 4~6배로 커져 EUI를 줄인 건물이 한 동도 없었다. 주변 건물이 없으면 차양이 막는 겨울 일사와 잃게 하는 자연채광이 많아지기 때문으로 해석된다(블라인드 컷오프 각도 제어의 난방 증가 +1.04 → +6.69 kWh/m²·yr, 257동 합산). 난방 기간에 걷어 올리는 블라인드 일사량 기준 제어만 차폐를 빼도 EUI 감소를 유지하였다. 주변 건물을 넣지 않은 단일 건물 계산은 주변 건물보다 낮은 건물이 많은 밀집지역의 효과를 다르게 평가할 수 있다.</p>
  <h2>5. 작동 기간에 따른 차이(일사량 기준 제어)</h2>
  ${table([{ h: '대안', k: 'name' }, { h: '주변 차폐', k: 'sh' }, { h: '작동 기간', k: 'per' }, { h: 'EUI 중앙값', k: 'e', num: 1, f: v => pct(v), cls: bad }, { h: 'EUI 감소 동수', k: 'd', num: 1, f: (v, r) => `${v}/${r.n}` }, { h: '피크전력 중앙값', k: 'p', num: 1, f: v => pct(v), cls: bad }, { h: 'UDI 중앙값', k: 'u', num: 1, f: v => pp(v, 1) }], per, { nw: 1 })}
  <p>피크전력 중앙값은 두 기간에서 같았다(피크가 7월 31일에 생김). 연중 작동하면 겨울에도 창면 일사량이 300 W/m²를 넘는 시간마다 차양이 내려와 난방이 늘었다. 그래서 일사량 기준 제어는 냉방 기간(5~9월)에만 작동시키는 것을 본 대안으로 하였다(연중 결과를 본 뒤 정한 것이다). 주변 차폐를 뺀 조건에서도 같은 방향이었다. 연중 작동시키면 EUI가 블라인드 일사량 기준 제어는 −0.13%에서 +8.92%로, 수평 루버 일사량 기준 제어는 +2.09%에서 +5.17%로 늘고, EUI를 줄인 건물이 한 동도 없었다(차폐 제외·연중 작동 행은 원고에 싣지 않은 비교 계산). 각 행은 같은 주변 차폐 조건의 개선 전 대비이다. 피크 시간대 차양 폐쇄의 연중 대 7~8월 비교는 상세 3개 동에서만 하였다(257동 냉방 기간 결과는 원고 표 5-8. 연중 평일 13~18시 EUI +0.56%·피크전력 +3.49%, 7~8월 평일 13~18시 EUI −1.31%·피크전력 +3.49%).</p>
  ${samePeriodSection()}
  <h2>6. 블록 합산 피크전력(보조 지표)</h2>
  ${table([{ h: '대안', k: 'label' }, { h: '블록 피크전력(kW)', k: 'peak_kW', num: 1, f: v => num(v) }, { h: '변화', k: 'dpeak_pct', num: 1, f: (v, r) => r.scenario === 'S1' ? '—' : pct(v), cls: (v, r) => r.scenario === 'S1' ? '' : bad(v) }, { h: '동시율', k: 'CF', num: 1, f: v => num(v, 3) }, { h: '부하율', k: 'LF', num: 1, f: v => num(v, 3) }, { h: '블록 EUI 변화', k: 'dEUI_pct', num: 1, f: (v, r) => r.scenario === 'S1' || v == null ? '—' : pct(v) }], blk, { nw: 1 })}
  ${lineChart([{ label: '개선 전', v: hr('S1'), c: COL.ink }, { label: '블라인드 고정', v: hr('F0'), c: COL.sun }, { label: '블라인드 일사량 기준 제어', v: hr('BT_T300'), c: COL.ok, dash: '5 3' }, { label: '피크 시간대 차양 폐쇄', v: hr('PK'), c: COL.red, dash: '2 2' }], 24, { yl: '257동 합산 전력(kW)', xt: [[0, '0시'], [6, '6시'], [12, '12시'], [16, '16시'], [23, '23시']] })}
  <p class="small">${dl}(개선 전 블록 피크전력이 생긴 날)의 시간별 합산 전력. 부하율은 연평균 전력 ÷ 블록 피크전력이다.</p>
  <p>9개 대안의 동시율 0.993~1.000은 257동이 거의 같은 시각에 피크 부하를 낸다는 뜻이며, 블록 피크전력은 건물별 효과의 합과 같은 방향으로 움직였다. 설정한 운전 시간 시차 조건(±1시간 −2.18%, ±2시간 −3.31%)에서는 검토한 외피 대안보다 블록 피크전력 감소 폭이 컸다. 비용이나 서비스 수준을 맞춘 비교는 아니다.</p>
  <h2>7. 1차 에너지로 본 결과(원고 표 8-1)</h2>
  <p>국내 인증과 같은 1차 에너지(전기 × 2.75 + 가스 × 1.1)로 환산하면, 조명 증가의 가중이 커져 고정형 차양의 감소는 블라인드 고정만 작게 남고 수평·수직 루버 고정과 수평 루버 일사량 기준 제어는 0 가까이 또는 증가로 옮겨 간다. 연중 작동 키네틱과 피크 시간대 차양 폐쇄의 증가, 많이 가려질수록 감소 쪽으로 이동하는 경향은 그대로다.</p>
  ${table([{ h: '대안', k: 'a' }, { h: '257동 현장', k: 'b' }, { h: '257동 1차', k: 'c' }, { h: '257동 1차+구동', k: 'd' }, { h: '257동 인증 범위', k: 'i' }, { h: '591동 현장', k: 'e' }, { h: '591동 1차', k: 'f' }, { h: '591동 1차+구동', k: 'g' }, { h: '591동 인증 범위', k: 'h' }], [
    ['블라인드 고정', '−1.18%', '−0.30%', '−0.30%', '−0.52%', '−1.49%', '−0.55%', '−0.55%', '−0.97%'], ['수평 루버 고정', '−0.21%', '+0.26%', '+0.26%', '+0.46%', '−0.71%', '−0.11%', '−0.11%', '−0.21%'],
    ['수직 루버 고정', '−0.25%', '+0.06%', '+0.06%', '+0.10%', '−0.45%', '−0.10%', '−0.10%', '−0.17%'], ['블라인드 컷오프 각도 제어', '+1.32%', '+1.03%', '+1.17%', '+1.80%', '+0.14%', '+0.32%', '+0.44%', '+0.56%'],
    ['수평 루버 컷오프 각도 제어', '+1.28%', '+1.06%', '+1.24%', '+1.83%', '+0.24%', '+0.34%', '+0.50%', '+0.62%'], ['수직 루버 컷오프 각도 제어', '+0.88%', '+0.68%', '+0.74%', '+1.20%', '+0.56%', '+0.40%', '+0.47%', '+0.73%'],
    ['블라인드 일사량 기준 제어', '−0.07%', '−0.21%', '−0.07%', '−0.37%', '−0.09%', '−0.19%', '−0.06%', '−0.34%'], ['수평 루버 일사량 기준 제어', '−0.20%', '+0.31%', '+0.44%', '+0.54%', '−0.71%', '−0.07%', '+0.04%', '−0.14%'],
    ['피크 시간대 차양 폐쇄', '+1.24%', '+1.44%', '+1.60%', '+2.70%', '+0.50%', '+0.91%', '+1.02%', '+1.62%']].map(r => ({ a: r[0], b: r[1], c: r[2], d: r[3], i: r[4], e: r[5], f: r[6], g: r[7], h: r[8] })), { nw: 1 })}
  <p class="small">건물별 중앙값, 주변 차폐 포함. 두 대상 모두 건물별 전기·가스 사용량으로 계산(257동은 같은 모델·조건으로 다시 계산한 2,570건, 현장 EUI는 본문 결과와 같음). 인증 범위는 제로에너지건축물 인증과 같은 난방·냉방·급탕·조명·환기(기기 제외)이며, 개선 전 중앙값은 257동 270.4, 591동 241.8 kWh/(m²·yr)이다. 전기 환산계수를 2.0으로 낮추면 고정형 감소가 조금 커지고(블라인드 고정 257동 −0.55%, 591동 −0.81%) 0 가까운 대안의 부호만 바뀐다. 에너지절약설계기준의 에너지성능지표는 평균 태양열취득이 작을수록 높게 평가하므로, 설계 단계 지표와 운영 단계의 1차 에너지 결과가 어긋날 수 있다.</p>
  ${note(SIMNOTE)}`;
}

/* ---------------- 검토 반영 계산(원고 표 4-8·표 5-8) ---------------- */
function samePeriodSection() {
  let S; try { S = q('SELECT * FROM review_same_period'); } catch (e) { return ''; }
  if (!S.length) return '';
  const Y = Object.fromEntries(S.filter(r => r.period === '연중').map(r => [r.tag, r])), C = Object.fromEntries(S.filter(r => r.period === '냉방 기간').map(r => [r.tag, r]));
  const rows = [['블라인드 고정', 'F0c', null], ['수평 루버 고정', 'LH_F0c', null], ['수직 루버 고정', 'VF_F0c', null], ['블라인드 컷오프 각도 제어', 'S3@c', 'SC@c'], ['수평 루버 컷오프 각도 제어', 'LH_C@c', 'LH_CS@c'], ['수직 루버 컷오프 각도 제어', 'VF_C@c', 'VF_CS@c'], ['블라인드 일사량 기준 제어', 'BT_T300@y', 'BT_T300c'], ['수평 루버 일사량 기준 제어', 'LT_T300@y', 'LT_T300c'], ['피크 시간대 차양 폐쇄', 'PKY@c', 'PKS@c']]
    .map(([n, y, c]) => { const a = Y[y] || {}, b = c ? (C[c] || {}) : {}; return { n, ye: a.dEUI_med, yd: `${a.eui_dec}/${a.n}`, yp: a.dpeak_med, yu: a.dUDI_med, ce: c ? b.dEUI_med : null, cd: c ? `${b.eui_dec}/${b.n}` : '고정형', cp: c ? b.dpeak_med : null, cu: c ? b.dUDI_med : null }; });
  const f = v => v == null ? '—' : pct(v), fu = v => v == null ? '—' : sgn(v, 1) + '%p';
  return `<h2>5-1. 같은 작동 기간 비교(원고 표 5-8)</h2>
  <p>대안마다 작동 기간이 달라 장치와 작동 기간의 효과가 섞이지 않도록, 9개 대안을 모두 연중 작동시킨 비교와 키네틱 6종을 모두 냉방 기간(5~9월)에만 작동시킨 비교를 같은 257동에서 계산하였다. 냉방 기간 작동판은 난방 기간에 블라인드를 걷어 올리고, 수평 루버는 수평, 수직 루버는 고정 위치에 둔다.</p>
  ${table([{ h: '대안', k: 'n' }, { h: '연중: EUI', k: 'ye', num: 1, f, cls: bad }, { h: '감소 동수', k: 'yd', num: 1 }, { h: '피크전력', k: 'yp', num: 1, f, cls: bad }, { h: 'UDI', k: 'yu', num: 1, f: fu }, { h: '냉방 기간: EUI', k: 'ce', num: 1, f, cls: v => v == null ? '' : bad(v) }, { h: '감소 동수', k: 'cd', num: 1 }, { h: '피크전력', k: 'cp', num: 1, f, cls: v => v == null ? '' : bad(v) }, { h: 'UDI', k: 'cu', num: 1, f: fu }], rows)}
  <p class="small">257동 건물별 중앙값, 주변 차폐 포함, 개선 전(보정 기준) 대비. 본 결과(위 2절)는 컷오프 각도 제어·피크 시간대 차양 폐쇄가 연중, 일사량 기준 제어가 냉방 기간 작동이다.</p>`;
}
function sensSection() {
  let W, S; try { W = q('SELECT * FROM review_warmup'); S = q('SELECT * FROM review_sensitivity'); } catch (e) { return ''; }
  if (!W.length) return '';
  const alts = W.map(r => r.alt);
  const rows = alts.map(a => { const w = W.find(r => r.alt === a), g = m => S.find(r => r.alt === a && r.model === m) || {}; const b = g('보정 기준'), k = g('냉동기 COP 배수 1.0'), e = g('기기 전력밀도 1.3');
    return { a, wd: `${w.dEUI_absdiff_med < 0.005 ? '0.01%p 미만' : num(w.dEUI_absdiff_med, 2) + '%p'} (${num(w.dEUI_absdiff_max, 2)}%p)`, ws: `${w.sign_same}/${w.n}`, b: b.dEUI_med, k: k.dEUI_med, e: e.dEUI_med, ss: `${k.sign_same}/${k.n_pairs} · ${e.sign_same}/${e.n_pairs}`, rho: `${num(k.rho, 2)} · ${num(e.rho, 2)}` }; });
  return `<h2>워밍업 기간과 모델 가정에 따른 민감도(원고 표 4-8)</h2>
  <p>모델이 실측 기준을 거의 충족하지 못하므로, 결과를 어디까지 해석할 수 있는지 두 가지 계산으로 확인하였다. ① 워밍업 최대 기간을 25일에서 100일로 늘린 계산(무작위 20동, 개선 전과 9개 대안), ② 냉동기 COP 배수를 2.0에서 1.0으로, 기기 전력밀도를 1.0에서 1.3으로 바꾼 모델(가려진 정도 3분위에서 고르게 고른 40동, 9개 대안).</p>
  ${table([{ h: '대안', k: 'a' }, { h: '워밍업 25→100일: EUI 변화 차이 중앙값(최대)', k: 'wd', num: 1 }, { h: '부호 유지', k: 'ws', num: 1 }, { h: '보정 기준 EUI', k: 'b', num: 1, f: v => pct(v), cls: bad }, { h: 'COP 배수 1.0', k: 'k', num: 1, f: v => pct(v), cls: bad }, { h: '기기 전력밀도 1.3', k: 'e', num: 1, f: v => pct(v), cls: bad }, { h: '부호 유지(COP · 기기)', k: 'ss', num: 1 }, { h: '순위 상관 ρ(COP · 기기)', k: 'rho', num: 1 }], rows)}
  <p class="small">EUI는 개선 전 대비 변화의 건물별 중앙값. 부호 유지 = EUI 변화의 증감 방향이 기본 계산과 같은 건물 수. 결과는 효과의 크기보다 대안 간 방향과 건물 간 순위로 해석한다.</p>
  <h3>그림자 갱신 간격(원고 표 4-9)</h3>
  <p>본 계산은 그림자를 20일마다 갱신하였다. 가려진 정도가 다른 4동(평균 차폐각 9.6°·19.4°·27.1°·30.3°)에서 블라인드 고정·블라인드 컷오프 각도 제어·블라인드 일사량 기준 제어·피크 시간대 차양 폐쇄를 매 계산 간격 갱신으로 다시 계산하면, 대안별 EUI 변화는 −0.11~+0.27%p 달라졌고 증감 방향은 16건 중 15건이 같았다(바뀐 1건은 0에 가까운 피크 시간대 차양 폐쇄, −0.12% → +0.07%). 건물 피크전력 변화는 최대 1.8%p 달랐다. 가스 실측은 건물별로 재현되지 않아 난방 가스와 총 EUI의 실측 타당성은 검증하지 못하였다.</p>${sensB()}`;
}
function sensB() {
  let R; try { R = q('SELECT * FROM review_sensitivity_b'); } catch (e) { return ''; }
  if (!R.length) return '';
  const M = ['기본 모델', '공조 용량 −10%', '공조 용량 +10%', '주변 높이 보완 10.8 m', '주변 높이 보완 18 m', '투명 복층 수준 창', '저방사 복층 수준 창'];
  const alts = [...new Set(R.filter(r => r.model === '기본 모델').map(r => r.alt))];
  const cell = (a, m) => { const r = R.find(x => x.alt === a && x.model === m); return r ? `${pct(r.dEUI_med)} (${r.eui_dec})` : '—'; };
  const FN = { '블라인드 컷오프': '블라인드 컷오프 각도 제어', '수평 루버 컷오프': '수평 루버 컷오프 각도 제어', '수직 루버 컷오프': '수직 루버 컷오프 각도 제어', '블라인드 일사량 기준': '블라인드 일사량 기준 제어', '수평 루버 일사량 기준': '수평 루버 일사량 기준 제어', '피크 시간대 폐쇄': '피크 시간대 차양 폐쇄' };
  const rows = alts.map(a => Object.fromEntries([['a', FN[a] || a], ...M.map((m, i) => ['m' + i, cell(a, m)])]));
  const n = R.find(r => r.model === '야간 걷음(257동)') || {}, sm = R.filter(r => r.model === '운영 −2시간'), sp = R.filter(r => r.model === '운영 +2시간');
  return `<h3>공조 용량·주변 건물 높이·창 사양·야간 운영(원고 표 4-10)</h3>
  <p>같은 40동에서 결론을 바꿀 수 있는 가정을 추가로 바꾸어 개선 전 모델과 9개 대안을 다시 계산하였다(연간 계산 2,520회). 공조 용량은 자동 산정 크기 계수를 0.9·1.1배로, 높이 자료가 없는 주변 건물에는 10.8 m·18 m(5개 층, 상한)를 넣었고, 창은 기준 창(U 3.24, SHGC 0.39) 대신 투명 복층 수준(U 2.70, SHGC 0.70)과 저방사 복층 수준(U 1.80, SHGC 0.30)의 가정값을 넣었다.</p>
  ${table([{ h: '대안', k: 'a' }, ...M.map((m, i) => ({ h: m, k: 'm' + i, num: 1 }))], rows)}
  <p class="small">각 조건의 개선 전 대비 EUI 변화의 건물별 중앙값, 괄호는 EUI가 줄어든 건물 수(40동 중). 운영 스케줄을 2시간 앞당기거나 늦추면 증감 방향 유지 ${sm.reduce((a, r) => a + r.sign_same, 0)}·${sp.reduce((a, r) => a + r.sign_same, 0)}/360건. 블라인드 고정을 밤에 걷어 올린 비교안(257동 전체): ${pct(n.dEUI_med)} (${n.eui_dec}동 감소; 기본 −1.18%, 227동), 많이 가려진 86동은 −2.08% → +0.05%.</p>
  <p>공조 용량·운영 스케줄·주변 건물 높이는 결과를 거의 바꾸지 않았고, 많이 가려질수록 효과가 감소 쪽으로 이동하는 경향은 모든 조건에서 8개 대안 모두 같은 방향이었다. 반면 고정형 차양의 EUI 감소는 기준 창 사양과 외부 블라인드의 야간 단열 효과를 전제로 한 결과로, 창 사양을 바꾸면 사라졌고 블라인드 고정은 밤에 걷어 올리면 사라졌다(루버의 야간 운영은 계산하지 않음). 블라인드 일사량 기준 제어는 공조 용량 +10%에서 중앙값의 부호가 바뀌었고(−0.08% → +0.02%, 판정 유보 범위 안), 건물별 증감 방향이 40동 중 15동에서만 유지되어 이 대안의 건물별 감소 동수는 공조 용량 가정에 민감하다. 이 표에서 중앙값은 최대 약 0.2% 크기로 부호가 바뀌었으므로(수직 루버 고정, 높이 보완 18 m), 257동에서 중앙값 −0.2% 안팎인 감소(수평·수직 루버 고정, 수평 루버 일사량 기준 제어)도 방향의 강건성이 낮다(원고 4.6.3항).</p>
  <h3>창면적비(원고 표 4-11)</h3>
  <p>모든 건물에 둔 창면적비 40%의 띠창은 실제 건물의 창과 다를 수 있으므로, 같은 40동에서 창 머리 높이(2.5 m)를 그대로 두고 창 밑 높이만 바꾸어 창면적비 30%와 60%로 개선 전 모델과 9개 대안을 다시 계산하였다(연간 계산 800회). 두 수준은 같은 테헤란로의 평균 모델 연구에서 비교한 값이다(고예은·오준걸, 2024).</p>
  <div class="tblwrap"><table class="tbl"><thead><tr><th>대안</th><th style="text-align:right">창면적비 30%</th><th style="text-align:right">기본 모델(40%)</th><th style="text-align:right">창면적비 60%</th></tr></thead><tbody><tr><td>블라인드 고정</td><td class="num">−0.66% (31)</td><td class="num">−0.95% (33)</td><td class="num">−1.41% (35)</td></tr><tr><td>수평 루버 고정</td><td class="num">+0.12% (16)</td><td class="num">+0.05% (19)</td><td class="num">0.00% (20)</td></tr><tr><td>수직 루버 고정</td><td class="num">0.00% (20)</td><td class="num">+0.04% (19)</td><td class="num">+0.06% (19)</td></tr><tr><td>블라인드 컷오프 각도 제어</td><td class="num">+1.31% (10)</td><td class="num">+1.63% (9)</td><td class="num">+2.00% (11)</td></tr><tr><td>수평 루버 컷오프 각도 제어</td><td class="num">+1.28% (10)</td><td class="num">+1.52% (10)</td><td class="num">+2.29% (10)</td></tr><tr><td>수직 루버 컷오프 각도 제어</td><td class="num">+1.32% (3)</td><td class="num">+1.65% (3)</td><td class="num">+2.15% (3)</td></tr><tr><td>블라인드 일사량 기준 제어</td><td class="num">−0.10% (38)</td><td class="num">−0.08% (37)</td><td class="num">+0.03% (9)</td></tr><tr><td>수평 루버 일사량 기준 제어</td><td class="num">+0.11% (17)</td><td class="num">+0.06% (17)</td><td class="num">+0.01% (20)</td></tr><tr><td>피크 시간대 차양 폐쇄</td><td class="num">+1.48% (7)</td><td class="num">+1.82% (7)</td><td class="num">+2.58% (6)</td></tr><tr><td>개선 전 EUI 변화(40% 대비)</td><td class="num">−5.97%</td><td class="num">—</td><td class="num">+11.78%</td></tr><tr><td>증감 방향 유지(360건 중)</td><td class="num">348</td><td class="num">—</td><td class="num">319</td></tr><tr><td>건물 순위 상관 ρ</td><td class="num">0.91~1.00</td><td class="num">—</td><td class="num">0.58~1.00</td></tr><tr><td>평균 차폐각과의 ρ(8개 대안)</td><td class="num">−0.67~−0.44</td><td class="num">−0.64~−0.41</td><td class="num">−0.62~−0.37</td></tr></tbody></table></div>
  <p class="small">40동 건물별 중앙값, 각 창면적비의 개선 전 대비, 괄호는 EUI가 줄어든 건물 수. 주변 차폐 포함, 보정 기준(기기 전력밀도 1.0, 냉동기 COP 배수 2.0). 창 사양과 장치는 같다.</p>
  <p>창이 클수록 효과의 크기가 커졌으나(연중 작동 키네틱 4종 +1.28~+1.48% → +2.00~+2.58%, 블라인드 고정 −0.66% → −1.41%), 증감 방향과 건물 순위, 많이 가려질수록 감소 쪽으로 이동하는 경향은 유지되었다. 창면적비는 효과의 크기를 바꾸지만 대안 간의 순서와 가려진 정도에 따른 경향은 바꾸지 않았다(원고 4.6.2항).</p>`;
}

/* ---------------- 페이지: 건물 특성별 ---------------- */
function pageTraits() {
  $('#page-traits').innerHTML = `
  <div class="kicker">밀집 조건에 따른 효과</div><h1>같은 성능 개선, 다른 건물 — 효과의 방향이 바뀐다</h1>
  <p>257동을 건물 조건의 3개 구간으로 나누어 대안별 효과를 비교한다. 아래 표는 데이터베이스에 SQL로 질의해 브라우저에서 바로 계산한 값이다.</p>
  <div class="ctrl"><label>건물 조건<select id="tcls">${Object.entries(CLASS_DEF).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
  <label>지표<select id="tmet">${Object.entries(METRIC).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label></div>
  <div id="ttab"></div><div class="sql" id="tsql"></div>
  <h2>연속 변수와의 관계</h2>
  <div class="ctrl"><label>대안<select id="salt">${ORDER257.map(t => `<option value="${t}">${esc(altName(t))}</option>`).join('')}</select></label>
  <label>x축<select id="sx">${Object.entries(CONT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
  <label>y축<select id="sy">${Object.entries(METRIC).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label></div>
  <div id="scat"></div>
  <h2>적용 조건</h2><div id="tcond"></div>
  ${note('구간 경계: 가려진 정도와 평면 면적은 257동의 3분위, 층수는 6~10·11~20·21층 이상(21층 이상은 10동뿐이므로 경향으로만 본다). 네 지역 계산에도 257동의 구간 경계를 그대로 적용하였다(원고 7.1.4항). ' + SIMNOTE)}`;
  ['tcls', 'tmet'].forEach(id => $('#' + id).addEventListener('change', drawTraitTable));
  ['salt', 'sx', 'sy'].forEach(id => $('#' + id).addEventListener('change', drawScatter));
  drawTraitTable(); drawScatter(); drawConditions();
}
function drawTraitTable() {
  const c = $('#tcls').value, m = $('#tmet').value, M = METRIC[m];
  const sql = `SELECT ${c} AS grp, tag, ${m} AS v, (dEUI_pct < 0 AND dpeak_pct < 0) AS both\nFROM v_results\nWHERE tag IN (${ORDER257.map(t => `'${t}'`).join(', ')})`;
  const rows = q(sql); const lv = CLASS_DEF[c].levels.filter(l => rows.some(r => r.grp === l));
  const cell = (l, t) => { const s = rows.filter(r => r.grp === l && r.tag === t); const md = median(s.map(r => r.v)); const b = s.filter(r => r.both).length; return { md, n: s.length, b }; };
  let h = `<div class="tblwrap"><table class="tbl nw"><thead><tr><th>${CLASS_DEF[c].label}</th><th style="text-align:right">동수</th>${ORDER257.map(t => `<th style="text-align:right">${esc(altName(t))}</th>`).join('')}</tr></thead><tbody>`;
  for (const l of lv) { const n = rows.filter(r => r.grp === l && r.tag === ORDER257[0]).length; h += `<tr><td><b>${esc(l)}</b></td><td class="num">${n}</td>${ORDER257.map(t => { const x = cell(l, t); return `<td class="num ${M.cls(x.md)}">${M.f(x.md)}<br><span class="small">둘 다 감소 ${Math.round(100 * x.b / x.n)}%</span></td>`; }).join('')}</tr>`; }
  h += '</tbody></table></div>';
  $('#ttab').innerHTML = `<p class="small">셀 = ${M.label}의 건물별 중앙값 · "둘 다 감소" = EUI와 피크전력을 함께 줄인 건물의 비율</p>` + h;
  $('#tsql').textContent = '-- 이 표를 만든 질의(중앙값은 브라우저에서 계산)\n' + sql + ';';
}
function drawScatter() {
  const t = $('#salt').value, x = $('#sx').value, y = $('#sy').value;
  const rows = q(`SELECT b.name, b.${x} AS x, r.${y} AS y, b.obstruction_class AS oc FROM results_257 r JOIN buildings b ON b.sim_name=r.sim_name WHERE r.tag=? AND b.${x} IS NOT NULL`, [t]);
  const sp = spearman(rows.map(r => r.x), rows.map(r => r.y));
  const oc = { '적게 가려짐': seq3[0], '중간': seq3[1], '많이 가려짐': seq3[2] };
  $('#scat').innerHTML = scatterChart(rows.map(r => ({ x: r.x, y: r.y, c: oc[r.oc], t: `${r.name}: ${num(r.x, 1)}, ${sgn(r.y)}` })), CONT[x], `${METRIC[y].label} (${y.endsWith('pp') ? '%p' : '%'})`, { noComma: x === 'approval_year' }) +
    `<p class="small">${esc(altName(t))} · 순위 상관 Spearman ρ = <b>${sgn(sp.rho, 2)}</b> (n = ${sp.n}) · 점 색: 가려진 정도(연한 = 적게, 진한 = 많이)</p>`;
}
function drawConditions() {
  const cb = JSON.parse(META.class_bounds);
  const med = (t, c, l, k) => median(q(`SELECT ${k} v FROM v_results WHERE tag=? AND ${c}=?`, [t, l]).map(r => r.v));
  const cnt = (t, c, l) => q(`SELECT COUNT(*) n FROM v_results WHERE tag=? AND ${c}=? AND dEUI_pct < 0`, [t, l])[0].n;
  const kin = ['S3', 'LH_C', 'VF_C', 'PK'];   // 연중 작동하는 키네틱 4종
  const lo = kin.map(t => med(t, 'obstruction_class', '적게 가려짐', 'dEUI_pct'));
  const all = t => q('SELECT dEUI_pct e, dpeak_pct p FROM results_257 WHERE tag=?', [t]);
  const bt = all('BT_T300'), btY = q("SELECT dEUI_pct e FROM results_257_cond WHERE cond='차폐 포함(연중 작동)' AND tag='BT_T300'"), pk = all('PK');
  const lp = q("SELECT tag, peak_kW FROM block_257 WHERE tag IN ('S1','BT_T300','PK')"), bk = Object.fromEntries(lp.map(r => [r.tag, r.peak_kW]));
  const ns = t => q("SELECT dEUI_pct e FROM results_257_cond WHERE cond='차폐 제외' AND tag=?", [t]).map(r => r.e);
  const nsm = t => median(ns(t)), rng = ts => { const v = ts.map(nsm); return `${pr(Math.min(...v), Math.max(...v))}`; };
  const allU = t => median(q('SELECT dUDI_pp u FROM results_257 WHERE tag=?', [t]).map(r => r.u));
  const rows = [
    { c: `주변 건물에 많이 가려진 건물(평균 차폐각 ${cb.obstruction_deg[1]}° 초과)`, a: '조건부 우선 검토: 블라인드 고정 · 수직 루버 고정(개선 전 창이 기준 창과 비슷하고 야간 단열 효과를 기대할 수 있을 때)', e: `EUI ${pct(med('F0', 'obstruction_class', '많이 가려짐', 'dEUI_pct'))}·${pct(med('VF_F0', 'obstruction_class', '많이 가려짐', 'dEUI_pct'))}(86동 중 ${cnt('F0', 'obstruction_class', '많이 가려짐')}·${cnt('VF_F0', 'obstruction_class', '많이 가려짐')}동 감소), 피크전력 ${pct(med('F0', 'obstruction_class', '많이 가려짐', 'dpeak_pct'))}·${pct(med('VF_F0', 'obstruction_class', '많이 가려짐', 'dpeak_pct'))}(세 구간 중 가장 작음)`, w: `UDI 감소, 피크전력은 여전히 증가. 감소분은 주로 창의 열손실 감소(야간 난방)에서 오며, 밤에 걷으면 이 86동의 블라인드 고정 중앙값은 +0.05%(감소 38동)이고 창 사양이 다르면 사라질 수 있음(원고 4.6.2항). 수평 루버 고정(EUI ${pct(med('LH_F0', 'obstruction_class', '많이 가려짐', 'dEUI_pct'))})은 블라인드 고정보다 EUI 감소가 작으면서 UDI 감소는 더 커(이 86동의 중앙값 ${pp(med('LH_F0', 'obstruction_class', '많이 가려짐', 'dUDI_pp'), 1)} 대 ${pp(med('F0', 'obstruction_class', '많이 가려짐', 'dUDI_pp'), 1)}, 수직 루버 고정 ${pp(med('VF_F0', 'obstruction_class', '많이 가려짐', 'dUDI_pp'), 1)}) 후순위` },
    { c: `주변 건물에 적게 가려진 건물(${cb.obstruction_deg[0]}° 이하)`, a: '후순위: 연중 작동 키네틱 4종, 수평 루버(고정·일사량 기준 제어)', e: `키네틱 4종 EUI ${pr(Math.min(...lo), Math.max(...lo))}, 수평 루버 ${pct(med('LH_F0', 'obstruction_class', '적게 가려짐', 'dEUI_pct'))}·${pct(med('LT_T300', 'obstruction_class', '적게 가려짐', 'dEUI_pct'))}; 블라인드 고정 ${pct(med('F0', 'obstruction_class', '적게 가려짐', 'dEUI_pct'))}(${cnt('F0', 'obstruction_class', '적게 가려짐')}동 감소)`, w: '컷오프 각도 제어는 겨울 난방 증가가 큼' },
    { c: '피크전력을 함께 보는 건물·블록', a: '조건부 검토: 블라인드 일사량 기준 제어(냉방 기간 5~9월)', e: `피크전력 ${pct(median(bt.map(r => r.p)))}(${bt.filter(r => r.p < 0).length}동 감소), 블록 ${pct(100 * (bk.BT_T300 / bk.S1 - 1))}(약 ${num(bk.S1 - bk.BT_T300)} kW), EUI ${pct(median(bt.map(r => r.e)))}, 둘 다 감소 ${bt.filter(r => r.p < 0 && r.e < 0).length}동(${Math.round(100 * bt.filter(r => r.p < 0 && r.e < 0).length / bt.length)}%)`, w: `감소 폭이 ±0.1% 이내로 매우 작아 방향도 모델 가정에 따라 바뀔 수 있음(원고 4.6.3항). 다만 모델 가정을 바꾼 계산에서 중앙값의 부호는 유지됨(원고 표 4-8). 구동 전력량(대기 0.5 W)을 더하면 EUI +0.04%, EUI 감소 82동(원고 5.7절)으로, 대기전력을 피크전력에 더하면 건물별 +0.05%(105동 감소), 블록 −0.28%(원고 표 5-11). 본 연구 조건에서는 대기전력이 0.5 W보다 충분히 작아야 EUI와 건물별 피크전력의 감소가 남음. 평면이 큰 건물에서 EUI 감소가 상대적으로 큼(대 ${pct(med('BT_T300', 'footprint_class', '대', 'dEUI_pct'))}, 소 ${pct(med('BT_T300', 'footprint_class', '소', 'dEUI_pct'))}). 연중 작동하면 EUI ${pct(median(btY.map(r => r.e)))}` },
    { c: '주변 건물이 거의 없는 건물(차폐 제외 조건에 가까움)', a: '검토(효과 작음): 블라인드 일사량 기준 제어(냉방 기간) / 효과 불분명: 고정형 3종 / 후순위: 연중 작동 키네틱 4종, 수평 루버 일사량 기준 제어', e: `차폐 제외 시 블라인드 일사량 기준 제어만 EUI 감소(${pct(nsm('BT_T300'))}, ${ns('BT_T300').filter(v => v < 0).length}동); 고정형 3종 ${rng(['F0', 'LH_F0', 'VF_F0'])}, 연중 작동 키네틱 4종 ${rng(kin)}, 수평 루버 일사량 기준 제어 ${pct(nsm('LT_T300'))}`, w: '블라인드 일사량 기준 제어만 감소가 남지만 구동 전력량을 더하면 상쇄될 수 있음. 블라인드 고정은 257동 합산으로는 감소가 일부 남음(−0.57%). 피크전력은 블라인드 일사량 기준 제어를 제외한 8개 대안에서 차폐 포함보다 더 증가' },
    { c: '가려진 정도 세 구간 모두(257동)', a: '후순위: 피크 시간대 차양 폐쇄(연중)', e: `피크전력 ${pct(median(pk.map(r => r.p)))}(블록 ${pct(100 * (bk.PK / bk.S1 - 1))}), UDI ${pp(allU('PK'), 1)}`, w: '오후에 닫으면 조명 증가가 냉방 감소보다 큼. 냉방 기간(5~9월)에만 닫아도 피크전력 +4.31%, UDI −22.8%p(EUI는 −0.71%; 원고 표 5-8)' }];
  $('#tcond').innerHTML = table([{ h: '건물 조건', k: 'c' }, { h: '우선 검토·후순위(257동 중앙값 기준)', k: 'a', f: v => `<b>${esc(v)}</b>` }, { h: '근거(257동 중앙값)', k: 'e' }, { h: '주의할 점', k: 'w' }], rows);
}

/* ---------------- 페이지: 실측 비교 ---------------- */
function pageValid() {
  const v = q('SELECT * FROM validation');
  const cv = q("SELECT cv_rmse_cal c, cv_rmse_uncal u FROM buildings WHERE cv_rmse_cal IS NOT NULL AND split='시험용'");
  const bins = [0, 15, 30, 45, 60, 75, 90, 1e9], lab = ['15 미만', '15~30', '30~45', '45~60', '60~75', '75~90', '90 이상'];
  const hist = k => lab.map((_, i) => cv.filter(r => r[k] >= bins[i] && r[k] < bins[i + 1]).length);
  const hc = hist('c'), hu = hist('u'); const mx = Math.max(...hc, ...hu);
  const W = 760, H = 260, L = 50, B = 40, T = 30, bw = (W - L - 20) / lab.length;
  let s = '';
  lab.forEach((l, i) => { const x0 = L + i * bw; [[hu[i], COL.mut], [hc[i], COL.sun]].forEach(([n, c], j) => { const h = n / mx * (H - T - B); s += `<rect x="${x0 + 6 + j * (bw / 2 - 6)}" y="${H - B - h}" width="${bw / 2 - 8}" height="${h}" fill="${c}"><title>${n}동</title></rect><text x="${x0 + 6 + j * (bw / 2 - 6) + (bw / 2 - 8) / 2}" y="${H - B - h - 4}" text-anchor="middle">${n}</text>`; }); s += `<text x="${x0 + bw / 2}" y="${H - B + 16}" text-anchor="middle">${l}%</text>`; });
  s += `<line class="zero" x1="${L}" x2="${W - 20}" y1="${H - B}" y2="${H - B}"/><rect x="${L}" y="8" width="11" height="11" fill="${COL.mut}"/><text x="${L + 16}" y="17">보정 전</text><rect x="${L + 90}" y="8" width="11" height="11" fill="${COL.sun}"/><text x="${L + 106}" y="17">보정 후</text><line x1="${L + bw}" x2="${L + bw}" y1="${T}" y2="${H - B}" stroke="${COL.ok}" stroke-dasharray="4 3"/><text x="${L + bw + 4}" y="${T + 10}" fill="${COL.ok}">ASHRAE G14 기준 15%</text>`;
  $('#page-valid').innerHTML = `
  <div class="kicker">실측 비교</div><h1>모델은 개별 건물을 예측하지 못한다 — 그래서 상대 비교로만 쓴다</h1>
  <p>개선 전 모델의 월 전력을 건축HUB 건물에너지정보(2023–2024년 월별 전기)와 비교하여 ASHRAE Guideline 14의 월 기준(CV(RMSE) 15% 이하, NMBE ±5% 이내)에 대조하였다. 보정은 모든 건물에 공통인 전역 배율(${esc(META.calibration)})로 제한하였다.</p>
  ${table([{ h: '집합', k: 'subset' }, { h: '단계', k: 'stage' }, { h: '동수', k: 'n', num: 1 }, { h: 'CV(RMSE) 중앙값', k: 'cv_rmse_median', num: 1, f: v => num(v, 1) + '%' }, { h: '사분위', k: 'cv_rmse_q1', num: 1, f: (x, r) => `${num(r.cv_rmse_q1, 1)}~${num(r.cv_rmse_q3, 1)}%` }, { h: 'NMBE 중앙값', k: 'nmbe_median', num: 1, f: v => sgn(v, 1) + '%' }, { h: 'G14 충족', k: 'n_pass_g14', num: 1, f: (x, r) => `${x}/${r.n}동` }], v, { nw: 1 })}
  <h3>시험용 건물의 CV(RMSE) 분포</h3>${svgEl(W, H, s)}
  <p>보정 후 시험용 215동의 월 CV(RMSE) 중앙값은 ${num(v.find(r => r.subset.startsWith('시험') && r.stage === '보정 전').cv_rmse_median, 1)}%에서 ${num(v.find(r => r.subset.startsWith('시험') && r.stage === '보정 후').cv_rmse_median, 1)}%로 줄었으나, 기준을 충족한 건물은 보정용 ${v.find(r => r.subset.startsWith('보정') && r.stage === '보정 후').n_pass_g14}/31동, 시험용 ${v.find(r => r.subset.startsWith('시험') && r.stage === '보정 후').n_pass_g14}/215동이었다. 따라서 결과는 개별 건물의 에너지 사용 예측이 아니라 같은 모델 위에서 개선 전후를 비교한 상대값으로만 해석한다. 건물별 월별 비교는 <a href="#/site">대상지·건물</a>에서 건물을 선택하면 볼 수 있다.</p>
  <h3>가스 사용량 대조(네 지역, 원고 7.2.2항)</h3>
  ${table([{ h: '지역', k: 'a' }, { h: '지번', k: 'b', num: 1 }, { h: '가스 원단위 실측 / 모델', k: 'c' }, { h: '월 CV(RMSE) 중앙값', k: 'd' }, { h: '겨울(12~2월) 비중 실측 / 모델', k: 'e' }, { h: '6~9월 가스 25% 초과 지번', k: 'f', num: 1 }], [
    { a: '도심', b: 43, c: '70.2 / 70.2', d: '91.4%', e: '41% / 66%', f: 27 }, { a: '강남', b: 279, c: '55.6 / 78.7', d: '149.0%', e: '41% / 65%', f: 136 },
    { a: '여의도', b: 74, c: '25.0 / 49.9', d: '284.0%', e: '30% / 67%', f: 51 }, { a: '마포', b: 29, c: '54.4 / 53.3', d: '75.7%', e: '46% / 66%', f: 15 }], { nw: 1 })}
  <p class="small">건축HUB 월별 가스(지번 합계, 단위 kWh)와 모델 월별 가스(난방·급탕). 원단위 kWh/(m²·yr). 지역별 중앙값은 같은 자릿수이지만 건물별로는 재현되지 않으며(ASHRAE 기준 충족 0), 실측 가스에는 흡수식 냉동기·급탕·취사 등 난방 이외의 사용이 섞여 있다.</p>
  <h3>실측 자료로 본 주변 차폐의 경향(원고 표 8-2)</h3>
  ${table([{ h: '자료', k: 'a' }, { h: '지표', k: 'b' }, { h: '실측: 적게 / 중간 / 많이', k: 'c' }, { h: '실측 보정 순위상관(p)', k: 'd' }, { h: '모델: 같은 구간', k: 'e' }, { h: '모델 보정 순위상관', k: 'f' }, { h: '방향', k: 'g' }], [
    { a: '역삼 243동', b: '연간 전기 원단위', c: '104.7 / 111.2 / 115.4', d: '0.20 (0.002)', e: '119.2 / 126.3 / 129.6', f: '0.28', g: '같음' },
    { a: '네 지역 일반건축물 370동', b: '연간 전기 원단위', c: '111.7 / 113.8 / 117.5', d: '0.14 (0.009)', e: '117.5 / 121.6 / 128.9', f: '0.31', g: '같음' },
    { a: '역삼 243동', b: '여름 증가분', c: '5.9 / 6.6 / 6.4', d: '0.11 (0.08)', e: '6.2 / 7.4 / 7.7', f: '−0.14', g: '확인 안 됨' },
    { a: '네 지역 일반건축물 370동', b: '여름 증가분', c: '8.6 / 7.6 / 6.9', d: '0.03 (0.53)', e: '5.2 / 6.2 / 7.4', f: '−0.08', g: '확인 안 됨' },
    { a: '네 지역 235개 지번', b: '겨울 가스 원단위', c: '27.6 / 18.2 / 20.1', d: '−0.13 (0.05)', e: '30.6 / 46.1 / 65.1', f: '0.24', g: '반대 경향' }], { nw: 1 })}
  <p>많이 가려진 건물일수록 실측 전기 원단위가 크다는 관계는 규모·연도를 보정해도 남고 모델과 같은 방향이다(조명 증가 경로). 반면 냉방·난방 경로는 실측에서 확인되지 않는다. 테헤란로 전면 건물의 남향·북향 차이도 −4.9~+6.9%로 기준에 따라 부호가 바뀌고 유의하지 않았다.</p>
  ${sensSection()}
  ${note('실측 원자료는 지번 단위 월별 사용량이며, 지역난방·가스 흡수식 냉방 등 모델(전기 냉동기)과 다른 설비의 영향이 섞여 있을 수 있다.')}`;
}

/* ---------------- 페이지: 네 지역·한계 ---------------- */
function pagePlan() {
  const D = q('SELECT * FROM districts');
  $('#page-plan').innerHTML = `
  <div class="kicker">네 지역 결과와 한계</div><h1>계산 범위와 서울 오피스 네 지역</h1>
  <div class="card"><p><b>계산 대상 총 707동.</b> 역삼역 일대 4개 대블록 257동(원고 제4~6장)과 국가승인통계의 서울 오피스 권역을 근거로 정한 네 지역(도심 99·강남 371·여의도 88·마포 33동) 591동(원고 제7장). 강남 371동 가운데 141동(같은 윤곽 135동, 윤곽이 다른 같은 건물 6동)은 257동에도 속하므로 총계에서 한 번만 세었다. 결과 수치는 어느 대상의 값인지 함께 적었다.</p></div>
  <h2>계산 범위</h2><ol>
  <li><b>같은 조건.</b> 9개 대안을 같은 257동·보정 모델·기상·계산 간격·계산 기간(연중 1~12월)으로 계산. 일사량 기준 제어 2종은 냉방 기간(5~9월)에만 작동, 피크 시간대 차양 폐쇄는 연중 평일 13~18시.</li>
    <li><b>차폐 포함·제외 비교.</b> 9개 대안 × 257동 × 차폐 포함·제외(결과 4절).</li>
  <li><b>같은 작동 기간 비교.</b> 9개 대안을 모두 연중 작동시킨 비교와 키네틱 6종을 모두 냉방 기간(5~9월)에만 작동시킨 비교(원고 표 5-8, <a href="#/results">결과 5-1절</a>).</li>
  <li><b>워밍업·모델 가정 민감도.</b> 워밍업 25일 → 100일(20동, 9개 대안), 냉동기 COP 배수 1.0·기기 전력밀도 1.3(40동, 9개 대안)(원고 표 4-8, <a href="#/valid">실측 비교</a>).</li>
  <li><b>서울 오피스 네 지역.</b> 같은 수집·결합·선별 절차로 만든 도심 99동·강남 371동·여의도 88동·마포 33동에 20개 조건 + 추가 9개 조건(작동 기간·야간 걷음·장치 배치) + 지역별 표본 민감도(원고 제7장, <a href="#/plan" onclick="setTimeout(()=>document.getElementById('r4').scrollIntoView(),0)">아래 표</a>).</li>
</ol>
  <h3>남은 과제(원고 9.3절)</h3><ul>
  <li>개선 전 기준을 대상 건물의 기존 외피 상태(창면적비·유리 사양)에 가깝게 맞추는 일.</li>
  <li>평균 차폐각 외의 밀집 지표(천공차폐율; 장윤배·이성룡, 2001) 보완.</li>
  <li>공간 주광 자율성(sDA)·과다 일사 노출(ASE)과 눈부심을 상세 3개 동 등 대표 건물에서 따로 계산하는 일.</li><li>실제 건물의 시간별 계측 자료로 보정한 모델에서 같은 비교를 반복하는 일.</li></ul>
  <h2>서울 오피스 네 지역의 가구</h2>
  <div class="card"><p><b>지역의 근거.</b> ${esc(META.basis)}</p><p><b>가구(분석 단위).</b> 대상 구역(도심·강남·여의도는 업무 기능 지구단위계획구역, 마포는 마포대로 30 m 이내 상업지역)을 도시계획도로로 나눈 가구(2,000 m² 이상). 350 m 안 주변 건물을 모두 주변 차폐에 쓰고, 계산 대상은 업무시설이 포함된 6층 이상 건물로 하며, 가구 합산은 가구 안 계산 대상 건물만 더한다(원고 7.7절; <a href="#/gen">자료 생성기</a>).</p></div>
  ${table([{ h: '지역', k: 'code', f: (v, r) => `<b>${v}</b> ${esc(r.name)}` }, { h: '범위', k: 'extent' }, { h: '내용', k: 'note' }], D)}
  ${gbdSection()}
  ${r4Section()}
  <div class="flow"><div><b>경계</b>대상 구역 − 도시계획도로 = 가구(서울 UPIS 2026-09)</div><div><b>건물</b>OpenStreetMap 윤곽 + 건축물대장 표제부(지번 결합·윤곽–표제부 짝짓기)</div><div><b>모델</b>역삼 257동과 같은 자동 모델·20개 + 9개 조건(업무 용도 6층 이상)</div><div><b>지표</b>건물 조건별·가구별 개선 효과</div></div>
  <h2>한계</h2><ol><li>모든 결과는 시뮬레이션 값이며, 실측 기준을 충족한 건물이 적어 상대 비교로만 해석한다. 가스 실측은 지역별 중앙값은 같은 자릿수였으나 건물별로 재현되지 않아(425개 지번, 월 CV(RMSE) 중앙값 142.9%) 난방 가스와 총 EUI 변화의 실측 타당성은 검증하지 못하였고, 실측에서 모델과 같은 방향으로 확인된 것은 주변 차폐에 따른 전기 원단위의 경향이다(원고 7.2.2항·8.4절).</li><li>외피와 설비는 기준 모델 값이며, 실제 건물의 외피·설비·운전 시간은 반영하지 못하였다. 다수 건물의 효과 크기는 냉동기 효율 가정(COP 배수 2.0)에 따라 달라진다.</li><li>성능 개선 비용, 장기 성능, 실제 작동, 재실자 만족도는 다루지 않는다.</li><li>작동 기간은 연중과 냉방 기간(5~9월) 두 가지만 비교하였다. 블라인드 고정의 EUI 감소는 EnergyPlus 외부 블라인드 모델에서 창 바깥 차양층이 밤사이 열손실을 줄인 결과에 크게 의존하며(밤에 걷어 올리면 257동 중앙값 −1.18% → +0.94%), 실제 건물에서는 바람·틈새 대류로 작아질 수 있다. 고정형 차양의 효과 방향은 개선 전 창 사양에 따라서도 바뀌었다(원고 표 4-10). 약 100동의 워밍업 미수렴 경고는 민감도 계산(20동, 9개 대안)에서 검토한 20동에서 대안 간 비교에 영향이 작았다(원고 표 4-8; 경고가 있던 전체 건물로 일반화하지 않음).</li><li>키네틱 장치의 구동 전력량은 작동 규칙으로 다시 센 작동 횟수와 제품 사양으로 추정한 값이며(원고 5.7절, <a href="#/alts">성능 개선안</a>에서 사양을 바꿔 다시 계산), 회당 작동 시간·대기전력·모터당 창 면적은 가정값이다.</li><li>그림자 계산은 20일마다 갱신하였다. 매 계산 간격 갱신과 비교한 대표 4동에서 EUI 변화는 −0.11~+0.27%p, 건물 피크전력 변화는 최대 1.8%p 달랐다(원고 표 4-9). 네 지역 모델도 실측 월 기준을 충족한 건물이 적었다(도심 1/83, 강남 6/349, 여의도 4/79, 마포 1/26; 원고 표 7-3).</li><li>257동 주변 350 m 이내 건물의 약 60%(건물별 중앙값)는 높이 자료가 없어 차폐면에서 빠졌으므로 주변 차폐가 작게 반영되었을 수 있다(네 지역은 0~11%; 원고 4.2.1항·7.1.3항). 수직 루버는 평면(등가 직사각형)의 단변 두 입면에 두었으므로 257동 중 108동에서는 실제 방위가 남·북에 가까운 입면에 설치되었다(두 집단의 결과는 비슷함; 원고 4.3.2항). 장치는 창과 같은 크기의 차양층(WindowMaterial:Blind)으로 계산되어 루버가 벽이나 아래층 창에 드리우는 입체 그림자는 반영되지 않았고, 방위와 관계없이 같은 장치를 두었다(원고 4.3.3항).</li><li>네 지역 계산 대상 591동 가운데 70동은 건축물대장 주용도가 업무시설이 아니고 기타 용도에 업무시설이 있는 건물이다(통계 대응 부분집합만 집계해도 36개 지역·대안 조합 모두 EUI 중앙값의 부호가 같음; 원고 7.8.2항). 강남에서 블라인드·수평 루버 컷오프 각도 제어의 감소(−0.27%, −0.14%)는 건물별 중앙값 기준이며 지역 합산(+0.33%, +0.33%)과 가구별 중앙값은 증가였고, 그림자 갱신 간격 민감도 범위 안의 값이어서 방향을 확정하지 않는다(원고 7.3.1항). 네 지역에서도 창 사양을 바꾸면 고정형 차양의 감소가 사라지거나 증가로 바뀌었다(원고 7.8.1항).</li></ol>`;
  r4Bind();
}


/* 구동 전력량 표 */
function drawDrive() {
  const P = +$('#dP').value || 0, Tt = +$('#dTt').value || 0, Tl = +$('#dTl').value || 0, Sb = +$('#dSb').value || 0, Am = +$('#dA').value || 6;
  const base = Object.fromEntries(q("SELECT sim_name, EUI FROM results_257 WHERE tag='S1'").map(r => [r.sim_name, r.EUI]));
  const dE = {}; for (const r of q("SELECT sim_name, tag, dEUI_pct FROM results_257")) (dE[r.tag] = dE[r.tag] || {})[r.sim_name] = r.dEUI_pct;
  const rows = [];
  for (const t of ORDER257) {
    const d = q('SELECT sim_name, SUM(win_area_m2) A, SUM(win_area_m2*tilt_moves) T, SUM(win_area_m2*lift_moves) L, MAX(floor_area_m2) F FROM drive_257 WHERE tag=? GROUP BY sim_name', [t]);
    if (!d.length) { rows.push({ name: ALT[t].name, cat: ALT[t].category, tilt: 0, lift: 0, drv: 0, e0: median(Object.values(dE[t] || {})), e1: median(Object.values(dE[t] || {})) }); continue; }
    const per = d.map(r => { const motors = r.A / Am; const kWh = motors * ((r.T / r.A) * P * Tt + (r.L / r.A) * P * Tl) / 3.6e6 + motors * Sb * 8760 / 1000; const drv = kWh / r.F; return { tilt: r.T / r.A, lift: r.L / r.A, drv, e0: dE[t][r.sim_name], e1: dE[t][r.sim_name] + drv / base[r.sim_name] * 100 }; });
    rows.push({ name: ALT[t].name, cat: ALT[t].category, tilt: median(per.map(x => x.tilt)), lift: median(per.map(x => x.lift)), drv: median(per.map(x => x.drv)), e0: median(per.map(x => x.e0)), e1: median(per.map(x => x.e1)), n: per.filter(x => x.e1 < 0).length });
  }
  $('#drvtab').innerHTML = table([{ h: '대안', k: 'name', f: (v, r) => `<span class="tag ${r.cat === '고정형 차양' ? 'mut' : 'kin'}">${esc(r.cat)}</span> ${esc(v)}` }, { h: '각도 조절(회/년, 모터당)', k: 'tilt', num: 1, f: v => num(v) }, { h: '내림·올림(회/년)', k: 'lift', num: 1, f: v => num(v) }, { h: '구동 전력량(kWh/m²·yr)', k: 'drv', num: 1, f: v => num(v, 3) }, { h: 'EUI 변화(구동 제외)', k: 'e0', num: 1, f: v => pct(v) }, { h: 'EUI 변화(구동 포함)', k: 'e1', num: 1, f: v => `<b>${pct(v)}</b>` }, { h: '구동 포함 감소 건물', k: 'n', num: 1, f: v => v == null ? '—' : v + '동' }], rows) +
    `<p class="small">257동 건물별 중앙값, 주변 차폐 포함. 구동 전력량 = (모터 수 × 각도 조절 횟수 × 전력 × 시간 + 모터 수 × 내림·올림 횟수 × 전력 × 시간 + 모터 수 × 대기전력 × 8,760시간) ÷ 바닥면적. 등가 모터 수 = 창 면적 ÷ 모터당 창 면적. 창 면적은 EnergyPlus 모델과 같은 값(기준 층고 3.96 m × 창면적비 40% × 입면 길이 × 층수)이며, 시간은 초를 3.6×10⁶으로 나누어 kWh로 바꾼다. EUI 변화(구동 포함) = 건물별 EUI 변화 + 구동 전력량 ÷ 개선 전 EUI × 100.</p>`;
}
/* 강남 권역 가구별 수치(테헤란로제2지구 가구 안 140동) */
function gbdSection() {
  const G = q('SELECT * FROM gbd_blocks'); if (!G.length) return '';
  const all = G.find(r => r.gagu === 'ALL'), blk = G.filter(r => r.gagu !== 'ALL'); if (!all) return '';
  const rows = ORDER257.map(t => ({ name: altName(t), dE: all[t + '_dE'], dP: all[t + '_dP'], both: all[t + '_both'], bothG: blk.filter(r => r[t + '_dE'] < 0 && r[t + '_dP'] < 0).length, rng: `${pr(Math.min(...blk.map(r => r[t + '_dE'])), Math.max(...blk.map(r => r[t + '_dE'])))}` }));
  return `<h2>강남 권역 가구별 수치 — 테헤란로제2지구 가구 ${blk.length}개, ${all.n}동</h2>
  <p>역삼 257동 가운데 테헤란로제2지구 가구 안의 ${all.n}동을 가구별로 더한 값(가구 EUI = 연간 에너지 합 ÷ 모델 바닥면적 합, 가구 피크전력 = 시간별 전력 합의 연간 최댓값, 개선 전 대비). 가구 안의 6층 미만 건물 등은 계산하지 않았으므로 가구 전체 값은 아니다. 블라인드 일사량 기준 제어에서 둘 다 감소한 가구 35개 가운데 4개는 피크전력 감소가 0.01% 미만이다(가구 049·062·071·078).</p>
  ${table([{ h: '대안', k: 'name' }, { h: '140동 합산 EUI', k: 'dE', num: 1, f: v => pct(v), cls: bad }, { h: '140동 합산 피크전력', k: 'dP', num: 1, f: v => pct(v), cls: bad }, { h: '가구별 EUI 범위', k: 'rng', num: 1 }, { h: '둘 다 감소한 가구', k: 'bothG', num: 1, f: v => `${v}/${blk.length}` }, { h: '둘 다 감소한 건물', k: 'both', num: 1, f: v => `${v}/${all.n}` }], rows, { nw: 1 })}
  <details><summary class="small">가구별 표 보기(${blk.length}개 가구)</summary>${table([{ h: '가구', k: 'gagu' }, { h: '건물', k: 'n', num: 1 }, ...['F0', 'S3', 'BT_T300'].flatMap(t => [{ h: altName(t) + ' EUI', k: t + '_dE', num: 1, f: v => pct(v), cls: bad }, { h: '피크전력', k: t + '_dP', num: 1, f: v => pct(v), cls: bad }])], blk, { nw: 1, maxh: 420 })}</details>
  ${note('가구 번호는 서울 UPIS(UQ161·UQ151, 2026-09판)로 나눈 본 연구의 순번이며, 결정도의 가구 번호와는 대조하지 않았다. ' + SIMNOTE)}`;
}

/* ---------------- 페이지: 데이터베이스 ---------------- */
const PRESETS = {
  '대안별 257동 요약': "-- 평균값(원고와 사이트의 표는 중앙값)\nSELECT a.name AS 대안, COUNT(*) AS 동수,\n       ROUND(AVG(r.dEUI_pct), 3) AS EUI_변화_평균,\n       SUM(r.dEUI_pct < 0) AS EUI_감소_동수,\n       SUM(r.dEUI_pct < 0 AND r.dpeak_pct < 0) AS 둘다_감소_동수\nFROM results_257 r JOIN alternatives a ON a.tag = r.tag\nWHERE a.category NOT LIKE '범위 제외%' AND a.tag <> 'S1'\nGROUP BY r.tag ORDER BY a.sort",
  '많이 가려진 건물 상위 10동': "SELECT name, block, floors, obstruction_deg, obstruction_class\nFROM buildings ORDER BY obstruction_deg DESC LIMIT 10",
  '가려진 정도 × 블라인드 고정': "SELECT obstruction_class, COUNT(*) n, ROUND(AVG(dEUI_pct), 3) EUI_평균, ROUND(AVG(dpeak_pct), 3) 피크전력_평균\nFROM v_results WHERE tag = 'F0' GROUP BY obstruction_class",
  '대블록별 블록 피크전력': "SELECT block, scenario, peak_kW, dpeak_pct, CF, peak_time\nFROM block_257_by_block WHERE scenario IN ('S1', 'F0', 'BT_T300', 'PK') ORDER BY block, scenario",
  '[상세] 역삼 외주부 존 냉방·조명(표 6-4)': "SELECT alt, ROUND(SUM(cool_kWh)/1866482.45, 2) 존_냉방, ROUND(SUM(light_kWh)/1866482.45, 2) 외주부_조명\nFROM zone707 WHERE calc = '역삼 257동' GROUP BY alt",
  '[상세] 지역별 7월 평균 일 전력 곡선(개선 전)': "SELECT calc, ROUND(SUM(h09)) h09, ROUND(SUM(h12)) h12, ROUND(SUM(h15)) h15, ROUND(SUM(h18)) h18\nFROM profile24_707 WHERE alt = 'S1' AND curve = 'jul_el_kW' GROUP BY calc",
  '지역별 운전 시간 시차와 합산 피크': "SELECT area, scen, n, peak_kW, dpeak_pct, CF, peak_time\nFROM shift707_area",
  '실측 기준 충족 건물': "SELECT name, split, cv_rmse_cal, nmbe_cal FROM buildings\nWHERE cv_rmse_cal <= 15 AND ABS(nmbe_cal) <= 5",
};
function pageDb() {
  const tabs = q("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name");
  const desc = { shift707_offsets: '운전 시간 시차 참고 계산: 707동 건물별 시차(D1 ±1시간, D2 ±2시간; 역삼 257동은 5.8절 값, 네 지역 591동은 같은 규칙·겹치는 141동은 역삼과 같은 값)', shift707_bld: '네 지역 591동 × D1·D2(1,182회)의 건물별 EUI·피크와 개선 전 대비 변화(장치 없음, 보정 기준·주변 차폐 포함)', shift707_area: '지역별(역삼·도심·강남·여의도·마포·네 지역 합) 합산 피크·동시율(CF)·부하율(LF)과 시차에 따른 피크 변화(역삼은 5.8절 block_257 값)', shift707_gagu: '네 지역 154개 가구별 합산 피크·동시율과 시차에 따른 피크 변화', bld707: '707동 통합: 건물 속성과 개선 전 지표(역삼 257동 + 네 지역 591동 − 겹침 141동, 같은 열 구조; 겹침은 역삼 계산값)', res707: '707동 × 9개 대안 × 조건(차폐 포함·차폐 제외·냉방 기간 작동·연중 작동·야간 걷음)의 EUI·피크·UDI·열쾌적·용도별·1차 에너지 변화(원고 표 5-2·5-3 재현)', drive707: '707동 × 키네틱 6종의 작동 횟수·구동 전력량(대기 0/0.5/1 W)·구동 포함 EUI 변화(원고 표 5-9·5-10 재현)', drive707_summary: '키네틱 6종 × 대기전력별 중앙값과 손익분기 대기전력(EUI 변화 중앙값이 0이 되는 모터당 대기전력)', cmp141: '역삼과 네 지역(강남)에 함께 속한 141동의 두 계산값 비교(같은 윤곽 135동 + 다른 윤곽 같은 건물 6동)', gagu4_peak: '네 지역 154개 가구 × 조건별 가구 합산 피크전력·피크 시각·동시율·전기 원단위', validation_gas: '네 지역 계산 대상의 가스 실측 대조(지번에 대상 1동·24개월 자료 425개 지번; 원고 표 7-3 가스 행)', validation_gas_monthly: '가스 실측 대조의 월별 값(실측 2023·2024 같은 달 평균, 모델 개선 전)', results_257_enduse: '역삼 257동 × 개선 전·9개 대안의 용도별 원단위와 월별 전기·가스(주변 차폐 포함)', zone_257: '역삼 257동 × 10개 조건의 입면별 외주부 조명·존 냉방·존 난방(5개 층대 합)', detail3_facade: '상세 3개 동 입면별 외주부 조명·존 냉방량(원고 표 6-2)', ys_zone_enduse: '역삼 지역 합산 외주부 존 냉방량·건물 냉방 전력·외주부 조명·건물 조명(원고 표 6-4)', ys_season: '역삼 지역 합산 냉방 기간·난방 기간별 전기·가스(원고 표 6-5)', meta: '연구 메타 정보(제목·목적·범위·독창성·구간 경계)', blocks: '4개 대블록(경계, 건물 수, 개선 전 블록 지표)', block_meta: '대상지 중심·도로', buildings: '257동 건물 속성(형태·밀집 조건·실측 비교·좌표·윤곽)', targets707: '계산 대상 707동 목록(역삼 257 + 네 지역 591 − 겹침 141; 원고 부록 표 C-1)', alternatives: '성능 개선안(구분·장치·작동·자연채광·계산 범위)', drive_257: '키네틱 장치 연간 작동 횟수(건물·대안·입면별 창 면적, 각도 조절·내림·올림 횟수, 바닥면적)', results_3bldg: '상세 3개 동 블록 결과(개선 전 대비, 차폐 포함·제외)', results_257: '257동 × 대안 건물별 결과(보정 기준 대비)', block_257: '257동 블록 합산 지표', block_257_by_block: '대블록별 블록 지표', block_257_hourly: '257동 합산 시간별 전력(8,760시간 × 개선 전·9개 대안·운전 시차 2개)', results_257_cond: '257동 × 대안 × 조건(차폐 포함·차폐 제외, 일사량 기준 제어 비교용 차폐 포함(연중 작동)·차폐 제외(연중 작동)) 결과와 용도별 원단위', enduse_257: '257동 합산 용도별 원단위 변화(난방·냉방·조명·팬·펌프·냉각탑)', validation: '실측 비교 요약(ASHRAE G14)', monthly: '건물별 월별 전력: 실측과 모델(보정 후)', districts: '서울 오피스 네 지역(대상 구역·건물 수)', area4_areas: '네 지역 요약(구역·가구·대상 수·형태·개선 전·실측 비교)', area4_summary: '네 지역 × 대상 집합(전체·통계 대응·공공 제외) × 대안 × 차폐 포함·제외 요약', area4_tertile: '네 지역 가려진 정도 구간별 EUI 변화', area4_fband: '네 지역 층수 구간별 EUI 변화', area4_enduse: '네 지역 합산 용도별 원단위 변화', area4_blocks: '네 지역 가구 단위 수치(가구별 중앙값)', area4_added: '네 지역 추가 조건(냉방 기간 작동·연중 작동·야간 걷음·장변 배치)', area4_sens: '네 지역 표본의 모델 가정 민감도', area4_drive: '네 지역 키네틱 구동 전력량', area4_cmp257: '역삼 257동(전체·가구 안 140동)과 강남 같은 건물 비교', area4_buildings: '네 지역 591동 건물별 속성과 대안별 EUI·피크전력 변화', gbd_blocks: '강남 테헤란로제2지구 가구별 수치(257동 중 140동, 대안별 EUI·피크전력 변화)', gbd_assign: '257동 건물 → 테헤란로제2지구 가구 배정', v_results: '보기: 결과 + 대안 + 건물 조건 결합' };
  const sch = tabs.map(t => { const cols = q(`PRAGMA table_info(${t.name})`).map(c => c.name); const n = q1(`SELECT COUNT(*) n FROM ${t.name}`).n; return { name: t.name, type: t.type === 'view' ? '보기' : '표', n, d: desc[t.name] || '', cols: cols.join(', ') }; });
  const csv = tabs.filter(t => t.type === 'table' && t.name !== 'block_257_hourly');
  $('#page-db').innerHTML = `
  <div class="kicker">연구 데이터베이스</div><h1>SQLite 하나에 모든 수치를 담았다</h1>
  <p>이 사이트의 모든 표와 그림은 <code>data/db/research.sqlite</code>를 브라우저에서 열어(sql.js) 질의한 결과이다. 데이터베이스는 계산 결과 내보내기와 원자료에서 <code>tools/build_db.py</code>로 다시 만들 수 있다.</p>
  <p><a class="btn sun" href="data/db/research.sqlite" download>research.sqlite 내려받기</a> &nbsp; ${csv.map(t => `<a class="tag" href="data/db/csv/${t.name}.csv" download>${t.name}.csv</a>`).join('')}</p>
  <h2>상세 자료(별도 파일)</h2>
  <p>기본 데이터베이스가 무거워지지 않도록 제6장 상세(존·월·24시간)와 지역별 8,760시간 합산은 따로 둔다. 707동(역삼 257동 + 네 지역 591동) 모두 본문 10개 조건(개선 전과 9개 대안, 보정 기준·주변 차폐 포함)을 같은 열 구조로 담았고, 건물 번호는 <code>bld707.id</code>와 같다. 두 대상에 함께 속하는 141동은 역삼 계산과 네 지역 계산이 모두 들어 있다(<code>calc</code> 열). 상세 DB만으로 원고 표 6-4·6-5의 90칸이 모두 재현된다(<a href="https://github.com/m48a2c999-svg/badtm/blob/main/tools/derived/u707/verify_detail707_ch6.json" target="_blank" rel="noopener">검증 결과</a>).</p>
  <p><a class="btn sun" href="data/db/research_detail.sqlite.gz" download>research_detail.sqlite.gz 내려받기</a> <span class="small">(압축 11.9 MB, 풀면 22.9 MB)</span> &nbsp; <a class="btn ghost" href="data/db/csv/hourly_area_8760.csv.gz" download>hourly_area_8760.csv.gz 내려받기</a> <span class="small">(1.3 MB)</span></p>
  ${table([{ h: '이름', k: 'n', f: v => `<code>${v}</code>` }, { h: '행', k: 'r', num: 1, f: v => num(v) }, { h: '내용', k: 'd' }], [
    { n: 'zone707', r: 169600, d: '건물 × 조건 × 층대(B1~B5) × 입면(S·E·N·W) 외주부 존의 조명·존 냉방·존 난방(kWh/년, 층 배수 반영 층대 합), 창면 입사 일사(win_inc), 존 UDI(0~1)' },
    { n: 'band707', r: 4240, d: '건물별 층대의 층 범위와 층 배수' },
    { n: 'monthly707', r: 28780, d: '건물 × 조건 × 항목의 1~12월 값(kWh): 전기·가스, 네 지역은 냉방 전기·난방 가스도(역삼 원계산은 월별 냉방·난방을 따로 저장하지 않음)' },
    { n: 'profile24_707', r: 14390, d: '7월 평균 일 전력 곡선(kW, 707동)과 1월 평균 일 난방 가스 곡선(kW, 네 지역 591동), 0~23시' },
    { n: 'hourly_area_8760.csv.gz', r: 8760, d: '지역(역삼·도심·강남·여의도·마포)별 계산 대상 전체의 시간별 전력 합(kW) × 10개 조건 = 50열, 운전 시간 시차(D1·D2, 장치 없음) 10열. 역삼은 기본 DB <code>block_257_hourly</code>와 피크가 같고, 네 지역은 가구별 합의 피크가 <code>gagu4_peak</code>와 같다' }])}
  <h2>구성</h2>${table([{ h: '이름', k: 'name', f: v => `<code>${v}</code>` }, { h: '종류', k: 'type' }, { h: '행', k: 'n', num: 1, f: v => num(v) }, { h: '내용', k: 'd' }, { h: '열', k: 'cols', f: v => `<span class="small mono">${esc(v)}</span>` }], sch)}
  <h2>연구 시스템(원고 부록 A)</h2>
  <p class="small">경계 → 건물 → 모델 → 실측 비교 → 성능 개선안 → 지표·DB → 공개의 7개 모듈(원고 표 A-1). 지역을 입력하면 M1·M2의 OpenStreetMap 부분과 실시간 시뮬레이션(간이)이 자동으로 실행되고, 건축물대장 결합과 M3~M6은 역삼 257동·상세 3개 동과 네 지역 591동에서 스크립트로 실행하였다(원고 A.2절).</p>
  ${table([{ h: '모듈', k: 'm' }, { h: '기능', k: 'f' }, { h: '입력 자료', k: 'i' }, { h: '출력', k: 'o' }, { h: '도구', k: 't' }], [
    { m: 'M1 경계', f: '권역·구역을 정하고 구역을 도시계획도로로 나누어 가구를 만든다', i: '서울 UPIS 지구단위계획구역(UQ161)·도시계획시설 도로(UQ151)·용도지역(UQ111)·개발진흥지구(UQ129), 2026-09판', o: '구역 목록, 가구 경계, 가구별 상업지역 비율', t: 'Python(geopandas)' },
    { m: 'M2 건물', f: '가구 안과 주변의 건물 윤곽에 건축물대장을 결합하고 계산 대상·높이를 정한다', i: 'OpenStreetMap 건물 윤곽, 카카오 로컬(좌표→지번), 건축물대장 표제부(용도·층수·높이·면적)', o: '대상 목록, 주변 건물 높이, 평균 차폐각', t: '브라우저(Overpass API), Python' },
    { m: 'M3 모델', f: '건물마다 에너지 모델을 자동으로 만든다', i: 'M2 건물, DOE 대형 사무소 기준 모델, 서울 TMYx 2011–2025', o: 'EnergyPlus 입력 파일(등가 직사각형, 5개 층대, 주변 건물 차폐면)', t: 'Python, EnergyPlus 23.2' },
    { m: 'M4 실측 비교', f: '개선 전 모델을 실측과 비교하고 전역 배율로 보정한다', i: '건축HUB 월별 전기(2023–2024)', o: 'CV(RMSE)·NMBE, 보정 배율', t: 'Python, ASHRAE Guideline 14' },
    { m: 'M5 성능 개선안', f: '고정형 차양·키네틱 파사드를 적용해 연간 계산한다(차폐 포함·제외)', i: 'M3 모델, 대안 9종', o: '건물별 시간 전력·EUI·UDI·열쾌적', t: 'EnergyPlus 23.2(병렬 실행)' },
    { m: 'M6 지표·DB', f: '건물·가구·블록 지표를 계산해 데이터베이스에 모은다', i: 'M4·M5 결과, M1·M2 속성', o: 'SQLite 데이터베이스, CSV', t: 'Python(sqlite3)' },
    { m: 'M7 공개', f: '결과 탐색, 자료 생성, 실시간 시뮬레이션(간이)을 웹에서 제공한다', i: 'M6 데이터베이스, M1 가구, M2 건물', o: '연구 홈페이지, 자료 생성기, 실시간 시뮬레이션', t: 'HTML·JavaScript(sql.js, Leaflet)' }])}
  <p class="small"><b>자료 생성기 시험 결과(원고 표 A-3, OpenStreetMap 건물 자료)</b></p>
  ${table([{ h: '권역', k: 'a' }, { h: '구역', k: 'b' }, { h: '가구', k: 'c', num: 1 }, { h: '가구 안 건물', k: 'd', num: 1 }, { h: '층수 정보가 있는 건물', k: 'e', num: 1 }], [
    { a: '강남', b: '테헤란로제2지구 지구단위계획구역', c: '82', d: '679', e: '422(62%)' },
    { a: '여의도', b: '여의도 금융중심 지구단위계획구역', c: '21', d: '215', e: '211(98%)' },
    { a: '도심', b: '세종로, 종로2·3가, 종로4·5가, 명동관광특구 지구단위계획구역 4개 + 도심 핵심부 도시정비형 재개발구역 등 23개(계 27개 구역)', c: '87', d: '1,879', e: '292(16%)' }])}
  <h2>SQL 질의</h2>
  <div class="ctrl"><label>대상<select id="qdb"><option value="main">기본 DB(research.sqlite)</option><option value="detail">상세 DB(research_detail, 처음 실행 시 11.9 MB 불러옴)</option></select></label><label>예시<select id="qpre">${Object.keys(PRESETS).map(k => `<option>${esc(k)}</option>`).join('')}</select></label><button class="btn" id="qrun">실행</button></div>
  <textarea class="sqlin" id="qtxt" spellcheck="false"></textarea><div id="qout"></div>
  ${note('브라우저 안의 사본에서만 실행되며 원본 파일은 바뀌지 않는다. 결과는 최대 500행까지 표시한다. ' + SIMNOTE)}`;
  const setPre = () => { const k = $('#qpre').value; $('#qtxt').value = PRESETS[k]; $('#qdb').value = k.startsWith('[상세]') ? 'detail' : 'main'; };
  $('#qpre').addEventListener('change', () => { setPre(); runQ(); }); $('#qrun').addEventListener('click', runQ); setPre(); runQ();
}
async function loadDetail() {
  if (DDB) return DDB;
  $('#qout').innerHTML = '<p class="small">상세 DB를 불러오는 중…</p>';
  const r = await fetch('data/db/research_detail.sqlite.gz?v=202612201100');
  const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  DDB = new SQLJS.Database(new Uint8Array(buf)); return DDB;
}
async function runQ() {
  let db = DB;
  if ($('#qdb') && $('#qdb').value === 'detail') { try { db = await loadDetail(); } catch (e) { $('#qout').innerHTML = `<div class="warn">상세 DB를 불러오지 못했습니다: ${esc(e.message)}</div>`; return; } }
  try { const res = db.exec($('#qtxt').value); if (!res.length) { $('#qout').innerHTML = '<p class="small">결과 없음</p>'; return; } const r = res[res.length - 1]; const rows = r.values.slice(0, 500).map(v => Object.fromEntries(r.columns.map((c, i) => [c, v[i]])));
    $('#qout').innerHTML = `<p class="small">${r.values.length}행</p>` + table(r.columns.map(c => ({ h: c, k: c, f: v => typeof v === 'number' ? num(v, Number.isInteger(v) ? 0 : 3) : esc(v) })), rows, { nw: 1, maxh: 420 });
  } catch (e) { $('#qout').innerHTML = `<div class="warn">${esc(e.message)}</div>`; }
}

/* ---------------- 라우팅 ---------------- */
const PAGES = { home: pageHome, site: pageSite, alts: pageAlts, results: pageResults, traits: pageTraits, valid: pageValid, plan: pagePlan, db: pageDb, story: () => pageStory(), refs: () => pageRefs(), reading: () => pageReading(), gen: () => pageGen(), live: () => pageLive() };
const BUILT = {};
/* 역삼 257동 결과를 보여 주는 페이지 위에 대상 범위를 밝힌다(총 707동 = 257동 + 591동 − 141동) */
function scopeNote(key) {
  if (!['alts', 'results', 'traits', 'valid', 'story', 'live'].includes(key)) return;
  const pg = $('#page-' + key); if (!pg || pg.querySelector('.scope-note')) return;
  const d = document.createElement('div'); d.className = 'scope-note';
  d.innerHTML = '이 페이지의 수치는 <b>역삼 257동</b>의 결과입니다. 본 연구의 계산 대상은 <b>총 707동</b>(역삼 257동 + 서울 오피스 네 지역 591동, 141동은 두 대상에 함께 속함)이며, 네 지역 591동의 결과는 <a href="#/plan">네 지역</a> 페이지에 있습니다.';
  pg.prepend(d);
}
function route() {
  const r = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'home'; const key = PAGES[r] ? r : 'home';
  if (!BUILT[key]) { PAGES[key](); BUILT[key] = 1; scopeNote(key); }
  $$('.page').forEach(p => p.classList.toggle('on', p.id === 'page-' + key));
  $$('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === key));
  document.body.classList.remove('navopen');
  if (key === 'gen' && GEN.map) setTimeout(() => GEN.map.invalidateSize(), 0);
  if (key === 'live' && LIVE.map) setTimeout(() => { LIVE.map.invalidateSize(); liveDraw(); }, 0);
  if (key === 'site') { setTimeout(() => { drawMap(); MAP.invalidateSize(); if (!$('#btable').innerHTML) drawBTable(); }, 0); }
  window.scrollTo(0, 0);
}
(async function boot() {
  try {
    const SQL = await initSqlJs({ locateFile: f => 'app/vendor/' + f }); SQLJS = SQL;
    const buf = await (await fetch('data/db/research.sqlite?v=202612201200')).arrayBuffer();
    DB = new SQL.Database(new Uint8Array(buf));
    for (const r of q('SELECT key, value FROM meta')) META[r.key] = r.value;
    for (const a of q('SELECT * FROM alternatives')) ALT[a.tag] = a;
    $('#boot').remove();
    window.addEventListener('hashchange', route); route();
  } catch (e) { $('#boot').innerHTML = `데이터베이스를 불러오지 못했습니다: ${esc(e.message)}`; console.error(e); }
})();
