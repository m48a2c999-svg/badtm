/* 첫 화면 곡면 파노라마 — 역삼 257동 형상 위에서 태양·그림자·차양 움직임을 보여 주는 설명용 장면.
   형상: 연구 데이터베이스 buildings(OpenStreetMap 윤곽 + 높이). 태양·입면 일사·제어 상태: 3D 랩과 같은 계산(lab/data-engine.mjs, 맑은 날 설명용).
   연간 수치: results_257_cond(차폐 포함)의 저장된 EnergyPlus 결과를 그대로 조회한다(이 화면에서 다시 계산하지 않음). */
import { regionAround, snapshot } from '../lab/data-engine.mjs';

const D2R = Math.PI / 180;
const TAGS = ['S1', 'F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK'];
const DATE = '2023-07-21', T0 = 330, T1 = 1230;          // 5:30 ~ 20:30
const H = { ready: false, bld: [], idx: new Map(), res: new Map(), alt: {}, tag: 'BT_T300', id: 'ARK', minute: 600,
  play: true, yaw: -0.62, t: 0, last: 0, region: null, regionId: null, cv: null, sh: null, vis: true, hull: null };
const $ = s => document.querySelector(s);
const fmt = (v, d = 1) => Number.isFinite(v) ? v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
const sg = (v, d = 2) => Number.isFinite(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d) : '—';
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m % 60)).padStart(2, '0');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadData() {
  const rows = q('SELECT sim_name, name, floors, height_m, lat, lon, polygon FROM buildings');
  const lat0 = rows.reduce((s, r) => s + r.lat, 0) / rows.length, lon0 = rows.reduce((s, r) => s + r.lon, 0) / rows.length;
  const kx = 111320 * Math.cos(lat0 * D2R), ky = 110540;
  H.bld = rows.map(r => {
    let ring = JSON.parse(r.polygon).map(p => [(p[1] - lon0) * kx, (p[0] - lat0) * ky]);
    if (ring.length > 2 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring = ring.slice(0, -1);
    let a = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], n = ring[(i + 1) % ring.length]; a += p[0] * n[1] - n[0] * p[1]; }
    if (a < 0) ring = ring.reverse();                                   // 반시계 방향으로 통일(바깥 법선 계산용)
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    return { ...r, ring, cx, cy };
  });
  H.bld.forEach(b => H.idx.set(b.sim_name, b));
  for (const r of q("SELECT sim_name, tag, EUI, peak_kW, UDI, PMV_ok, dEUI_pct, dpeak_pct, dUDI_pp, dPMV_pp FROM results_257_cond WHERE cond = '차폐 포함'")) H.res.set(r.sim_name + '|' + r.tag, r);
  for (const a of q('SELECT tag, name, category FROM alternatives')) H.alt[a.tag] = a;
  H.ready = true;
}

/* ---------- 장면 그리기(평면 캔버스) ---------- */
function sceneDraw(ctx, W, Ht, snaps) {
  const cssW = H.cv.getBoundingClientRect().width || W, zoom = cssW < 720 ? 1.9 : cssW < 1000 ? 1.35 : 1;
  const yaw = H.yaw, co = Math.cos(yaw), si = Math.sin(yaw), s = W / 1250 * zoom, tilt = 0.36, zf = 0.92, cx = W / 2, cy = Ht * 0.6;
  const sP = Math.sin(PHI), cP = Math.cos(PHI);
  const P = (x, y, z = 0) => {                                          // 평면 투영 → 원통(곡면) 변형을 꼭짓점마다 적용
    const fx = cx + (x * co - y * si) * s, fy = cy - (x * si + y * co) * s * tilt - z * s * zf;
    const ph = (fx - W / 2) / (W / 2) * PHI, v = 0.74 + 0.26 * (Math.cos(ph) - cP) / (1 - cP);
    return [W / 2 + Math.sin(ph) / sP * W / 2, Ht / 2 + (fy - Ht / 2) * v];
  };
  const depth = (x, y) => x * si + y * co;
  ctx.clearRect(0, 0, W, Ht);
  ctx.save(); drumPath(ctx, W, Ht); ctx.clip();
  // 하늘과 바닥
  const g = ctx.createLinearGradient(0, 0, 0, Ht); g.addColorStop(0, '#fdfdfd'); g.addColorStop(0.42, '#f1f1f1'); g.addColorStop(1, '#d9d9d9');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, Ht);
  ctx.lineWidth = Math.max(1, s * 0.6); ctx.strokeStyle = 'rgba(0,0,0,.05)'; ctx.beginPath();
  for (let n = -1200; n <= 1200; n += 100) { for (let m = -1200; m < 1200; m += 100) { ctx.moveTo(...P(n, m)); ctx.lineTo(...P(n, m + 100)); ctx.moveTo(...P(m, n)); ctx.lineTo(...P(m + 100, n)); } }
  ctx.stroke();
  const sp = snaps.sp, sunUp = sp.alt > 1.5;
  const ux = Math.sin(sp.az * D2R), uy = Math.cos(sp.az * D2R);
  // 그림자: 별도 캔버스에 칠한 뒤 한 번에 옅게 겹침
  if (sunUp) {
    const sc = H.sh.getContext('2d'); sc.clearRect(0, 0, W, Ht); sc.fillStyle = '#000';
    const L = 1 / Math.tan(sp.alt * D2R);
    for (const b of H.bld) {
      const len = Math.min(900, b.height_m * L), ox = -ux * len, oy = -uy * len, r = b.ring;
      const hp = convex(r.map(p => P(p[0], p[1])).concat(r.map(p => P(p[0] + ox, p[1] + oy))));
      sc.beginPath(); hp.forEach((p, i) => i ? sc.lineTo(...p) : sc.moveTo(...p)); sc.closePath(); sc.fill();
    }
    ctx.save(); ctx.globalAlpha = 0.13 + 0.05 * Math.min(1, sp.alt / 40); ctx.drawImage(H.sh, 0, 0); ctx.restore();
  }
  // 건물: 먼 것부터
  const lightK = sunUp ? Math.min(1, sp.alt / 25) : 0;
  const order = [...H.bld].sort((a, b) => depth(b.cx, b.cy) - depth(a.cx, a.cy));
  H.hull = [];
  for (const b of order) {
    const tgt = b.sim_name === H.id, r = b.ring, h = b.height_m;
    const faces = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i], qq = r[(i + 1) % r.length], dx = qq[0] - p[0], dy = qq[1] - p[1], L = Math.hypot(dx, dy) || 1;
      const nx = dy / L, ny = -dx / L;                                 // 바깥 법선(반시계 고리)
      if (nx * si + ny * co >= 0) continue;                           // 보는 쪽을 향한 면만
      faces.push({ p, qq, nx, ny, d: depth((p[0] + qq[0]) / 2, (p[1] + qq[1]) / 2) });
    }
    faces.sort((a, c) => c.d - a.d);
    for (const f of faces) {
      const lit = Math.max(0, f.nx * ux + f.ny * uy) * lightK;
      let v = tgt ? 236 + 16 * lit : 206 + 40 * lit - 10 * Math.abs(f.nx * co - f.ny * si);
      v = Math.round(Math.min(252, v));
      ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1])); ctx.lineTo(...P(f.qq[0], f.qq[1])); ctx.lineTo(...P(f.qq[0], f.qq[1], h)); ctx.lineTo(...P(f.p[0], f.p[1], h)); ctx.closePath();
      ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fill();
      ctx.strokeStyle = tgt ? '#111' : 'rgba(0,0,0,.28)'; ctx.lineWidth = tgt ? 1.6 * s : 0.55 * s; ctx.stroke();
      if (tgt) drawDevices(ctx, P, f, b, snaps, s);
    }
    ctx.beginPath(); r.forEach((p, i) => i ? ctx.lineTo(...P(p[0], p[1], h)) : ctx.moveTo(...P(p[0], p[1], h))); ctx.closePath();
    ctx.fillStyle = tgt ? '#ffffff' : '#f7f7f7'; ctx.fill(); ctx.strokeStyle = tgt ? '#111' : 'rgba(0,0,0,.3)'; ctx.lineWidth = tgt ? 1.8 * s : 0.55 * s; ctx.stroke();
    const pts = []; r.forEach(p => { pts.push(P(p[0], p[1])); pts.push(P(p[0], p[1], h)); }); H.hull.push({ id: b.sim_name, pts });
  }
  // 태양 경로와 태양
  const T = H.idx.get(H.id);
  if (T) {
    const sky = (alt, az, R = 520) => { const xy = P(T.cx + Math.sin(az * D2R) * Math.cos(alt * D2R) * R, T.cy + Math.cos(az * D2R) * Math.cos(alt * D2R) * R, Math.sin(alt * D2R) * R * 0.62); return [Math.max(30 * s, Math.min(W - 30 * s, xy[0])), Math.max(34 * s, xy[1])]; };
    ctx.save(); ctx.setLineDash([3 * s, 5 * s]); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1 * s; ctx.beginPath();
    let first = true; for (let m = 300; m <= 1260; m += 15) { const p = H.path[m]; if (!p || p.alt < 0) continue; const xy = sky(p.alt, p.az); if (first) { ctx.moveTo(...xy); first = false; } else ctx.lineTo(...xy); }
    ctx.stroke(); ctx.restore();
    if (sp.alt > 0) {
      const sxy = sky(sp.alt, sp.az);
      const best = snaps.best;
      if (best) {
        const fp = P(best.x, best.y, T.height_m * 0.55);
        ctx.save(); ctx.strokeStyle = best.snap.blocked ? 'rgba(0,0,0,.3)' : 'rgba(0,0,0,.65)'; ctx.lineWidth = 1.2 * s; if (best.snap.blocked) ctx.setLineDash([5 * s, 4 * s]);
        ctx.beginPath(); ctx.moveTo(...sxy); ctx.lineTo(...fp); ctx.stroke(); ctx.restore();
        if (!best.snap.blocked && best.snap.direct) for (let i = 0; i < 4; i++) { const k = (H.t * 0.45 + i / 4) % 1; ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(sxy[0] + (fp[0] - sxy[0]) * k, sxy[1] + (fp[1] - sxy[1]) * k, 2.2 * s, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(...fp, 3.5 * s, 0, 7); ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.beginPath(); ctx.arc(...sxy, 22 * s, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.arc(...sxy, 10 * s, 0, 7); ctx.fill(); ctx.stroke();
    }
    const roof = P(T.cx, T.cy, T.height_m);
    ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.font = `600 ${15 * s}px 'IBM Plex Sans KR', sans-serif`;
    ctx.fillText(T.name || T.sim_name, roof[0], roof[1] - 30 * s);
    ctx.fillStyle = '#666'; ctx.font = `400 ${11 * s}px 'IBM Plex Mono', monospace`; ctx.fillText(T.floors + 'F · ' + fmt(T.height_m, 0) + ' m', roof[0], roof[1] - 14 * s);
  }
  const gl = ctx.createLinearGradient(0, 0, W, 0);
  gl.addColorStop(0, 'rgba(255,255,255,.92)'); gl.addColorStop(0.16, 'rgba(255,255,255,0)'); gl.addColorStop(0.84, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,.92)');
  ctx.fillStyle = gl; ctx.fillRect(0, 0, W, Ht);
  const gb = ctx.createLinearGradient(0, Ht * 0.72, 0, Ht); gb.addColorStop(0, 'rgba(0,0,0,0)'); gb.addColorStop(1, 'rgba(0,0,0,.16)');
  ctx.fillStyle = gb; ctx.fillRect(0, 0, W, Ht);
  ctx.restore();
  ctx.save(); drumPath(ctx, W, Ht); ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 1 * s; ctx.stroke(); ctx.restore();
}
function drumPath(ctx, W, Ht) {
  const sP = Math.sin(PHI), cP = Math.cos(PHI), v = x => { const ph = Math.asin(Math.max(-1, Math.min(1, (x - W / 2) / (W / 2) * sP))); return 0.74 + 0.26 * (Math.cos(ph) - cP) / (1 - cP); };
  ctx.beginPath();
  for (let x = 0; x <= W; x += W / 120) ctx.lineTo(x, Ht / 2 - Ht / 2 * v(x));
  for (let x = W; x >= 0; x -= W / 120) ctx.lineTo(x, Ht / 2 + Ht / 2 * v(x));
  ctx.closePath();
}

/* 선택 건물 입면의 장치(블라인드·루버) — 제어 상태에 따라 굵기·진하기가 바뀐다 */
function drawDevices(ctx, P, f, b, snaps, s) {
  const az = (Math.atan2(f.nx, f.ny) / D2R + 360) % 360, face = Math.round(az / 90) % 4 * 90;
  const sn = snaps.faces[face]; if (!sn) return;
  const c = sn.control, tag = H.tag, h = b.height_m, fl = Math.min(b.floors, 40);
  // 층 띠(창)
  ctx.strokeStyle = 'rgba(0,0,0,.16)'; ctx.lineWidth = 0.6 * s;
  for (let k = 1; k < fl; k++) { const z = h * k / fl; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1], z)); ctx.lineTo(...P(f.qq[0], f.qq[1], z)); ctx.stroke(); }
  if (sn.direct && !sn.blocked) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1])); ctx.lineTo(...P(f.qq[0], f.qq[1])); ctx.lineTo(...P(f.qq[0], f.qq[1], h)); ctx.lineTo(...P(f.p[0], f.p[1], h)); ctx.closePath(); ctx.fill(); }
  if (tag === 'S1' || !c.deployed) return;
  const amt = Math.sin(Math.max(0, c.angle) * D2R), col = c.active ? '#111' : '#6f6f6f';
  ctx.strokeStyle = col;
  if (tag.startsWith('VF')) {
    const L = Math.hypot(f.qq[0] - f.p[0], f.qq[1] - f.p[1]), n = Math.max(3, Math.min(24, Math.round(L / 3.5)));
    ctx.lineWidth = (0.8 + amt * 2.6) * s;
    for (let j = 1; j < n; j++) { const x = f.p[0] + (f.qq[0] - f.p[0]) * j / n, y = f.p[1] + (f.qq[1] - f.p[1]) * j / n; ctx.beginPath(); ctx.moveTo(...P(x, y, 0)); ctx.lineTo(...P(x, y, h)); ctx.stroke(); }
  } else {
    ctx.lineWidth = (0.7 + amt * 2.4) * s;
    for (let k = 0; k < fl; k++) { const z = h * (k + 0.55) / fl; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1], z)); ctx.lineTo(...P(f.qq[0], f.qq[1], z)); ctx.stroke(); }
  }
}

/* ---------- 곡면(원통) 변형: 꼭짓점마다 적용(sceneDraw의 P) ---------- */
const PHI = 50 * D2R;

/* ---------- 계산(설명용)과 표시 ---------- */
function computeSnaps() {
  if (H.regionId !== H.id) {
    const list = H.bld.map(b => ({ sim_name: b.sim_name, lat: b.lat, lon: b.lon, height_m: b.height_m, polygon: b.polygon }));
    H.region = regionAround(list, H.id); H.regionId = H.id; H.list = list;
  }
  const faces = {}; let best = null;
  const T = H.idx.get(H.id);
  for (const face of [0, 90, 180, 270]) {
    const sn = snapshot(H.list, H.id, H.tag, DATE, H.minute, face, true, H.region);
    faces[face] = sn;
    if (!best || sn.irr > best.snap.irr) {
      const th = face * D2R, half = Math.max(...T.ring.map(p => (p[0] - T.cx) * Math.sin(th) + (p[1] - T.cy) * Math.cos(th)));
      best = { face, snap: sn, x: T.cx + half * Math.sin(th), y: T.cy + half * Math.cos(th) };
    }
  }
  return { sp: faces[180].sp, faces, best };
}
function readout(snaps) {
  const T = H.idx.get(H.id), a = H.alt[H.tag] || { name: H.tag, category: '' }, r = H.res.get(H.id + '|' + H.tag), base = H.res.get(H.id + '|S1');
  const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
  set('hxTime', hhmm(H.minute)); set('hxAltName', a.name); set('hxAltCat', a.category || '');
  set('hxBld', (T.name || T.sim_name) + ' · ' + T.floors + '층');
  const b = snaps.best, dir = ['북', '동', '남', '서'][b.face / 90];
  set('hxFace', dir + '향 입면 일사 ' + fmt(b.snap.irr, 0) + ' W/m²');
  set('hxCtl', H.tag === 'S1' ? '장치 없음(개선 전)' : b.snap.control.label);
  const tg = H.tag === 'S1';
  set('hxE', tg ? fmt(base && base.EUI, 1) : sg(r && r.dEUI_pct) + '%'); set('hxP', tg ? fmt(base && base.peak_kW, 0) : sg(r && r.dpeak_pct) + '%');
  set('hxU', tg ? fmt(base && base.UDI, 1) : sg(r && r.dUDI_pp) + '%p'); set('hxM', tg ? fmt(base && base.PMV_ok, 1) : sg(r && r.dPMV_pp) + '%p');
  set('hxEu', tg ? 'kWh/(m²·yr)' : '개선 전 대비'); set('hxPu', tg ? 'kW' : '개선 전 대비'); set('hxUu', tg ? '%' : '개선 전 대비'); set('hxMu', tg ? '%' : '개선 전 대비');
}

function size() {
  const cv = H.cv, r = cv.getBoundingClientRect(), dpr = Math.min(1.75, window.devicePixelRatio || 1);
  const W = Math.max(320, Math.round(r.width * dpr)), Ht = Math.max(200, Math.round(r.height * dpr));
  if (cv.width !== W || cv.height !== Ht) {
    cv.width = W; cv.height = Ht;
    H.sh = document.createElement('canvas'); H.sh.width = W; H.sh.height = Ht;
  }
  return [W, Ht];
}
function render() {
  const [W, Ht] = size();
  const snaps = computeSnaps();
  sceneDraw(H.cv.getContext('2d'), W, Ht, snaps);
  readout(snaps);
}
function frame(now) {
  requestAnimationFrame(frame);
  const home = document.getElementById('page-home');
  if (!H.ready || !H.cv || !document.body.contains(H.cv)) return bind();
  if (!home || !home.classList.contains('on') || !H.vis || document.hidden) { H.last = now; return; }
  const dt = Math.min(0.1, (now - (H.last || now)) / 1000);
  if (dt < 1 / 32 && H.drawn) return;                                   // 약 30 fps
  H.last = now; H.t += dt;
  if (H.play && !reduce) { H.minute += dt * 32; if (H.minute > T1) H.minute = T0; }
  H.yaw = -0.62 + Math.sin(H.t / 18) * 0.10;
  render(); H.drawn = true;
}
function step(d) { const i = TAGS.indexOf(H.tag); H.tag = TAGS[(i + d + TAGS.length) % TAGS.length]; H.drawn = false; render(); }
function pick(ev) {
  const r = H.cv.getBoundingClientRect(), dpr = H.cv.width / r.width, x = (ev.clientX - r.left) * dpr, y = (ev.clientY - r.top) * dpr;
  const inside = (pt, poly) => { const hull = convex(poly); let c = false; for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) { const a = hull[i], b = hull[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (let i = H.hull.length - 1; i >= 0; i--) if (inside([x, y], H.hull[i].pts)) { H.id = H.hull[i].id; render(); return; }
}
function convex(pts) { const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const v of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], v) <= 0) lo.pop(); lo.push(v); } for (let i = p.length - 1; i >= 0; i--) { const v = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], v) <= 0) up.pop(); up.push(v); } return lo.slice(0, -1).concat(up.slice(0, -1)); }

function bind() {
  const cv = document.getElementById('hxc');
  if (!cv || cv === H.cv) return;
  H.cv = cv; H.drawn = false;
  if (!H.ready) { try { loadData(); } catch (e) { console.error(e); return; } }
  if (!H.path) { const { sunPos } = H.eng; H.path = {}; const T = H.idx.get('ARK') || H.bld[0]; for (let m = 300; m <= 1260; m += 15) H.path[m] = sunPos([2023, 7, 21], m, T.lat, T.lon); }
  if (reduce) { H.play = false; H.minute = 840; }
  document.getElementById('hxPrev').onclick = () => step(-1);
  document.getElementById('hxNext').onclick = () => step(1);
  const pb = document.getElementById('hxPlay');
  const label = () => { pb.textContent = H.play ? '❚❚' : '▶'; pb.setAttribute('aria-label', H.play ? '시간 흐름 멈춤' : '시간 흐름 재생'); };
  pb.onclick = () => { H.play = !H.play; label(); }; label();
  cv.addEventListener('click', pick);
  new IntersectionObserver(es => { H.vis = es[0].isIntersecting; }).observe(cv);
  window.addEventListener('resize', () => { H.drawn = false; });
  render();
}
async function start() {
  H.eng = await import('../lab/engine.mjs');
  const wait = () => { if (typeof DB !== 'undefined' && DB && document.getElementById('hxc')) { bind(); requestAnimationFrame(frame); } else setTimeout(wait, 150); };
  wait();
}
start();
