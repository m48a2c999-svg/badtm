/* 첫 화면 곡면 파노라마 — 역삼 257동 형상 위에서 연구 과정을 스크롤 순서대로 보여 주는 설명용 장면.
   형상: 연구 데이터베이스 buildings(OpenStreetMap 윤곽 + 높이). 태양·입면 일사·제어 상태: 3D 랩과 같은 계산(lab/data-engine.mjs, 맑은 날 설명용).
   연간 수치: results_257_cond(차폐 포함)의 저장된 EnergyPlus 결과를 그대로 조회한다(이 화면에서 다시 계산하지 않음).
   건물 색(모래·유리·테라코타 등)은 장식이며 실제 외장 색이 아니다. 05 단계의 초록·주황만 자료 값(건물별 EUI 변화)이다. */
import { regionAround, snapshot } from '../lab/data-engine.mjs';

const D2R = Math.PI / 180, PHI = 50 * D2R;
const TAGS = ['S1', 'F0', 'LH_F0', 'VF_F0', 'S3', 'LH_C', 'VF_C', 'BT_T300', 'LT_T300', 'PK'];
const DATE = '2023-07-21', T0 = 330, T1 = 1260;
const PAL = [[236, 224, 204], [198, 218, 234], [232, 196, 172], [204, 226, 210], [242, 216, 164], [216, 208, 232], [180, 204, 224], [246, 232, 214]];
const STEPS = [
  ['', '스크롤하면 연구 과정이 순서대로 펼쳐집니다', '역삼 257동의 하루 — 해가 움직이면 그림자와 차양이 따라 움직입니다. 화살표로 성능 개선안을, 건물을 눌러 대상 건물을 바꿀 수 있습니다.'],
  ['01 자료 결합', '건물 자료에서 형상이 올라옵니다', 'OpenStreetMap의 건물 윤곽·높이와 건축물대장의 용도·층수·연면적을 합쳐 역삼 257동의 형상을 만듭니다.'],
  ['02 자동 모델', '건물마다 모델을 만들고 주변 건물을 넣습니다', '건물마다 EnergyPlus 모델을 만들고, 350 m 안의 주변 건물을 햇빛을 가리는 면으로 넣습니다. 사례 건물은 아크플레이스(24층)입니다.'],
  ['03 태양과 차양', '해가 움직이면 차양이 반응합니다', '입면에 드는 일사가 시각마다 달라지고, 정해 둔 규칙에 따라 블라인드·루버가 움직입니다(맑은 날을 가정한 설명용 계산).'],
  ['04 대안 비교', '같은 건물에 아홉 가지 대안을 적용합니다', '고정형 차양 3종과 키네틱 파사드 6종을 적용해 연간 EUI·피크전력·자연채광·열쾌적을 개선 전과 비교합니다.'],
  ['05 밀집 조건', '같은 대안도 건물마다 방향이 갈립니다', '수평 루버 고정의 건물별 EUI 변화입니다. 초록은 감소, 주황은 증가 — 주변 건물에 많이 가려진 건물일수록 감소 쪽으로 움직였습니다.']
];
const H = { ready: false, bld: [], idx: new Map(), res: new Map(), alt: {}, tag: 'BT_T300', id: 'ARK', minute: 560, play: true,
  yaw: -0.62, t: 0, last: 0, region: null, regionId: null, cv: null, sh: null, vis: true, hull: null, p: 0, stage: 0, local: 0,
  zoom: 1, focus: 0, intro: 0, sub: -1 };
const fmt = (v, d = 1) => Number.isFinite(v) ? v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
const sg = (v, d = 2) => Number.isFinite(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d) : '—';
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m % 60)).padStart(2, '0');
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => t * t * (3 - 2 * t);
const mix = (a, b, u) => a.map((x, i) => x + (b[i] - x) * u);
const rgb = c => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadData() {
  const rows = q('SELECT sim_name, name, floors, height_m, lat, lon, polygon FROM buildings');
  const lat0 = rows.reduce((s, r) => s + r.lat, 0) / rows.length, lon0 = rows.reduce((s, r) => s + r.lon, 0) / rows.length;
  const kx = 111320 * Math.cos(lat0 * D2R), ky = 110540;
  H.bld = rows.map(r => {
    let ring = JSON.parse(r.polygon).map(p => [(p[1] - lon0) * kx, (p[0] - lat0) * ky]);
    if (ring.length > 2 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring = ring.slice(0, -1);
    let a = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], nx = ring[(i + 1) % ring.length]; a += p[0] * nx[1] - nx[0] * p[1]; }
    if (a < 0) ring = ring.reverse();
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    let h = 0; for (const ch of r.sim_name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const col = r.height_m > 90 ? PAL[[1, 6, 1, 3][h % 4]] : PAL[h % PAL.length];
    return { ...r, ring, cx, cy, col, hash: h };
  });
  H.bld.forEach(b => H.idx.set(b.sim_name, b));
  for (const r of q("SELECT sim_name, tag, EUI, peak_kW, UDI, PMV_ok, dEUI_pct, dpeak_pct, dUDI_pp, dPMV_pp FROM results_257_cond WHERE cond = '차폐 포함'")) H.res.set(r.sim_name + '|' + r.tag, r);
  for (const a of q('SELECT tag, name, category FROM alternatives')) H.alt[a.tag] = a;
  H.ready = true;
}
function divCol(v) { const t = clamp((v ?? 0) / 2, -1, 1), mid = [240, 238, 232]; return t < 0 ? mix(mid, [47, 125, 107], -t) : mix(mid, [232, 84, 30], t); }

/* ---------- 장면 ---------- */
function sceneDraw(ctx, W, Ht, snaps) {
  const T = H.idx.get(H.id), cssW = H.cv.getBoundingClientRect().width || W, base = cssW < 720 ? 1.9 : cssW < 1000 ? 1.35 : 1;
  const yaw = H.yaw, co = Math.cos(yaw), si = Math.sin(yaw), s = W / 1250 * base * H.zoom, tilt = 0.36, zf = 0.92, cx = W / 2, cy = Ht * 0.6;
  const fx = T.cx * H.focus, fy = T.cy * H.focus, sP = Math.sin(PHI), cP = Math.cos(PHI);
  const P = (x, y, z = 0) => {
    x -= fx; y -= fy;
    const px = cx + (x * co - y * si) * s, py = cy - (x * si + y * co) * s * tilt - z * s * zf;
    const ph = clamp((px - W / 2) / (W / 2), -1.6, 1.6) * PHI, v = 0.74 + 0.26 * (Math.cos(ph) - cP) / (1 - cP);
    return [W / 2 + Math.sin(ph) / sP * W / 2, Ht / 2 + (py - Ht / 2) * v];
  };
  const depth = (x, y) => x * si + y * co;
  const sp = snaps.sp, night = clamp((5 - sp.alt) / 9), warm = clamp(1 - Math.abs(sp.alt - 8) / 14) * (1 - night * 0.4), sunUp = sp.alt > 1.5;
  ctx.clearRect(0, 0, W, Ht);
  ctx.save(); drumPath(ctx, W, Ht); ctx.clip();
  // 하늘·바닥: 시각에 따라 색이 바뀐다
  let top = mix([226, 240, 251], [255, 214, 170], warm), bot = mix([250, 247, 240], [255, 236, 214], warm);
  top = mix(top, [34, 44, 78], night); bot = mix(bot, [70, 78, 112], night);
  const g = ctx.createLinearGradient(0, 0, 0, Ht); g.addColorStop(0, rgb(top)); g.addColorStop(0.5, rgb(mix(top, bot, 0.7))); g.addColorStop(1, rgb(bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, Ht);
  ctx.lineWidth = Math.max(1, s * 0.6); ctx.strokeStyle = night > 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(30,42,56,.06)'; ctx.beginPath();
  for (let n = -1200; n <= 1200; n += 100) for (let m = -1200; m < 1200; m += 100) { ctx.moveTo(...P(n, m)); ctx.lineTo(...P(n, m + 100)); ctx.moveTo(...P(m, n)); ctx.lineTo(...P(m + 100, n)); }
  ctx.stroke();
  const ux = Math.sin(sp.az * D2R), uy = Math.cos(sp.az * D2R), st = H.stage, loc = H.local;
  const grow = b => {                                                    // 건물이 올라오는 정도
    const d = Math.hypot(b.cx, b.cy) / 1100;
    if (st === 1) return ease(clamp(loc * 1.7 - d * 0.6));
    if (H.intro < 1) return ease(clamp(H.intro * 1.7 - d * 0.6));
    return 1;
  };
  // 그림자
  if (sunUp) {
    const sc = H.sh.getContext('2d'); sc.clearRect(0, 0, W, Ht); sc.fillStyle = '#1c2a4a';
    const L = 1 / Math.tan(sp.alt * D2R);
    for (const b of H.bld) {
      const gk = grow(b); if (gk < 0.03) continue;
      const len = Math.min(900, b.height_m * gk * L), ox = -ux * len, oy = -uy * len, r = b.ring;
      const hp = convex(r.map(p => P(p[0], p[1])).concat(r.map(p => P(p[0] + ox, p[1] + oy))));
      sc.beginPath(); hp.forEach((p, i) => i ? sc.lineTo(...p) : sc.moveTo(...p)); sc.closePath(); sc.fill();
    }
    ctx.save(); ctx.globalAlpha = 0.16 + 0.06 * Math.min(1, sp.alt / 40); ctx.drawImage(H.sh, 0, 0); ctx.restore();
  }
  // 건물
  const lightK = sunUp ? Math.min(1, sp.alt / 25) : 0;
  const order = [...H.bld].sort((a, b) => depth(b.cx, b.cy) - depth(a.cx, a.cy));
  const modelK = st === 2 ? ease(clamp(loc * 2)) : 0, condK = st === 5 ? ease(clamp(loc * 2.5)) : 0;
  const ctag = H.tag === 'S1' ? 'LH_F0' : H.tag;
  H.hull = [];
  for (const b of order) {
    const tgt = b.sim_name === H.id, r = b.ring, gk = grow(b), h = Math.max(0.4, b.height_m * gk);
    let col = tgt ? [255, 252, 244] : b.col, alpha = 1;
    if (modelK && !tgt) { const near = Math.hypot(b.cx - T.cx, b.cy - T.cy) < 350; col = mix(col, near ? [150, 176, 204] : [228, 228, 228], modelK); alpha = near ? 1 : 1 - 0.6 * modelK; }
    if (condK) { const rr = H.res.get(b.sim_name + '|' + ctag); col = mix(col, divCol(rr && rr.dEUI_pct), condK); }
    const pulse = !tgt && lightK ? 0.5 + 0.5 * Math.sin(H.t * 1.3 + (b.hash % 97)) : 0;
    ctx.globalAlpha = alpha;
    const faces = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i], qq = r[(i + 1) % r.length], dx = qq[0] - p[0], dy = qq[1] - p[1], L = Math.hypot(dx, dy) || 1, nx = dy / L, ny = -dx / L;
      if (nx * si + ny * co >= 0) continue;
      faces.push({ p, qq, nx, ny, L, d: depth((p[0] + qq[0]) / 2, (p[1] + qq[1]) / 2) });
    }
    faces.sort((a, c) => c.d - a.d);
    for (const f of faces) {
      const lit = Math.max(0, f.nx * ux + f.ny * uy) * lightK;
      let c = mix(col, [255, 255, 255], 0.28 * lit + 0.05 * pulse * lit); c = c.map(v => v * (0.80 + 0.2 * lit - 0.05 * Math.abs(f.nx * co - f.ny * si)));
      c = mix(c, mix([255, 196, 140], c, 0.75), warm * lit); c = mix(c, [46, 56, 92], night * 0.72);
      const a = P(f.p[0], f.p[1]), b2 = P(f.qq[0], f.qq[1]), c2 = P(f.qq[0], f.qq[1], h), d2 = P(f.p[0], f.p[1], h);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b2); ctx.lineTo(...c2); ctx.lineTo(...d2); ctx.closePath();
      ctx.fillStyle = rgb(c); ctx.fill();
      ctx.strokeStyle = tgt ? '#E8541E' : night > 0.5 ? 'rgba(255,255,255,.14)' : 'rgba(30,42,56,.3)'; ctx.lineWidth = tgt ? 1.8 * s : 0.55 * s; ctx.stroke();
      if (!tgt && gk > 0.9 && b.height_m > 28 && f.L > 9) {                // 유리 띠와 밤의 창 불빛
        const rows = Math.min(7, Math.floor(b.height_m / 16));
        for (let k = 1; k <= rows; k++) {
          const z = h * k / (rows + 1), on = ((b.hash >> (k % 13)) + Math.floor(f.L)) % 3 !== 0;
          ctx.strokeStyle = night > 0.35 ? (on ? `rgba(255,214,128,${0.25 + 0.6 * night})` : 'rgba(255,255,255,.05)') : `rgba(70,110,150,${0.16 + 0.10 * lit})`;
          ctx.lineWidth = (night > 0.35 ? 1.6 : 1) * s; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1], z)); ctx.lineTo(...P(f.qq[0], f.qq[1], z)); ctx.stroke();
        }
      }
      if (tgt && gk > 0.9) drawDevices(ctx, P, f, b, snaps, s, night);
    }
    ctx.beginPath(); r.forEach((p, i) => i ? ctx.lineTo(...P(p[0], p[1], h)) : ctx.moveTo(...P(p[0], p[1], h))); ctx.closePath();
    const rc = mix(mix(col, [255, 255, 255], 0.45), [58, 68, 104], night * 0.7);
    ctx.fillStyle = rgb(rc); ctx.fill(); ctx.strokeStyle = tgt ? '#E8541E' : night > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(30,42,56,.32)'; ctx.lineWidth = tgt ? 2 * s : 0.55 * s; ctx.stroke();
    ctx.globalAlpha = 1;
    const pts = []; r.forEach(p => { pts.push(P(p[0], p[1])); pts.push(P(p[0], p[1], h)); }); H.hull.push({ id: b.sim_name, pts });
  }
  // 02: 주변 차폐 범위(350 m)
  if (modelK) { ctx.save(); ctx.setLineDash([6 * s, 5 * s]); ctx.strokeStyle = `rgba(31,111,139,${0.7 * modelK})`; ctx.lineWidth = 1.4 * s; ctx.beginPath(); for (let a = 0; a <= 360; a += 6) { const xy = P(T.cx + Math.sin(a * D2R) * 350, T.cy + Math.cos(a * D2R) * 350); a ? ctx.lineTo(...xy) : ctx.moveTo(...xy); } ctx.stroke(); ctx.restore(); }
  // 태양 경로와 태양
  const sky = (alt, az, R = 520) => { const xy = P(T.cx + Math.sin(az * D2R) * Math.cos(alt * D2R) * R, T.cy + Math.cos(az * D2R) * Math.cos(alt * D2R) * R, Math.sin(alt * D2R) * R * 0.62); return [clamp(xy[0], 30 * s, W - 30 * s), Math.max(34 * s, xy[1])]; };
  ctx.save(); ctx.setLineDash([3 * s, 5 * s]); ctx.strokeStyle = night > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(232,84,30,.4)'; ctx.lineWidth = 1 * s; ctx.beginPath();
  let first = true; for (let m = 300; m <= 1260; m += 15) { const p = H.path[m]; if (!p || p.alt < 0) continue; const xy = sky(p.alt, p.az); if (first) { ctx.moveTo(...xy); first = false; } else ctx.lineTo(...xy); }
  ctx.stroke(); ctx.restore();
  if (sp.alt > 0) {
    const sxy = sky(sp.alt, sp.az), best = snaps.best, tk = grow(T);
    if (best && tk > 0.9 && st !== 1) {
      const fp = P(best.x, best.y, T.height_m * 0.55);
      ctx.save(); ctx.strokeStyle = best.snap.blocked ? 'rgba(120,130,140,.6)' : 'rgba(242,150,40,.9)'; ctx.lineWidth = 1.6 * s; if (best.snap.blocked) ctx.setLineDash([5 * s, 4 * s]);
      ctx.beginPath(); ctx.moveTo(...sxy); ctx.lineTo(...fp); ctx.stroke(); ctx.restore();
      if (!best.snap.blocked && best.snap.direct) for (let i = 0; i < 5; i++) { const k = (H.t * 0.45 + i / 5) % 1; ctx.fillStyle = '#F2A33D'; ctx.beginPath(); ctx.arc(sxy[0] + (fp[0] - sxy[0]) * k, sxy[1] + (fp[1] - sxy[1]) * k, 2.6 * s, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#E8541E'; ctx.beginPath(); ctx.arc(...fp, 4 * s, 0, 7); ctx.fill();
    }
    const halo = ctx.createRadialGradient(sxy[0], sxy[1], 4 * s, sxy[0], sxy[1], (44 + 5 * Math.sin(H.t * 2)) * s); halo.addColorStop(0, 'rgba(255,190,80,.55)'); halo.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(...sxy, 50 * s, 0, 7); ctx.fill();
    ctx.fillStyle = warm > 0.4 ? '#F07A3E' : '#F2B33D'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.arc(...sxy, 11 * s, 0, 7); ctx.fill(); ctx.stroke();
  }
  const fz = s / H.zoom ** 0.5;
  if (grow(T) > 0.9) {
    const roof = P(T.cx, T.cy, T.height_m);
    ctx.textAlign = 'center'; ctx.font = `600 ${15 * fz}px 'IBM Plex Sans KR', sans-serif`; ctx.lineWidth = 4 * fz; ctx.strokeStyle = night > 0.5 ? 'rgba(20,26,50,.8)' : 'rgba(255,255,255,.85)'; ctx.fillStyle = night > 0.5 ? '#fff' : '#1a1a1a';
    ctx.strokeText(T.name || T.sim_name, roof[0], roof[1] - 30 * fz); ctx.fillText(T.name || T.sim_name, roof[0], roof[1] - 30 * fz);
    ctx.fillStyle = night > 0.5 ? '#ddd' : '#666'; ctx.font = `400 ${11 * fz}px 'IBM Plex Mono', monospace`; ctx.fillText(T.floors + 'F · ' + fmt(T.height_m, 0) + ' m', roof[0], roof[1] - 14 * fz);
  }
  if (condK) {                                                           // 05: 범례
    const u = W / 1250, x0 = W * 0.36, y0 = Ht * 0.14, w = W * 0.28, hgt = 9 * u, lg = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    lg.addColorStop(0, rgb(divCol(-2))); lg.addColorStop(0.5, rgb(divCol(0))); lg.addColorStop(1, rgb(divCol(2)));
    ctx.globalAlpha = condK; ctx.fillStyle = lg; ctx.fillRect(x0, y0, w, hgt); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, w, hgt);
    ctx.fillStyle = '#333'; ctx.font = `500 ${Math.max(10, 11 * u)}px 'IBM Plex Mono', monospace`; ctx.textAlign = 'left'; ctx.fillText('−2% 감소', x0, y0 + hgt + 14 * u); ctx.textAlign = 'right'; ctx.fillText('증가 +2%', x0 + w, y0 + hgt + 14 * u);
    ctx.textAlign = 'center'; ctx.fillText((H.alt[ctag] ? H.alt[ctag].name : ctag) + ' · 건물별 EUI 변화', x0 + w / 2, y0 - 7 * u); ctx.globalAlpha = 1;
  }
  const gl = ctx.createLinearGradient(0, 0, W, 0);
  gl.addColorStop(0, 'rgba(255,255,255,.9)'); gl.addColorStop(0.14, 'rgba(255,255,255,0)'); gl.addColorStop(0.86, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,.9)');
  ctx.fillStyle = gl; ctx.fillRect(0, 0, W, Ht);
  ctx.restore();
  ctx.save(); drumPath(ctx, W, Ht); ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
}
function drumPath(ctx, W, Ht) {
  const sP = Math.sin(PHI), cP = Math.cos(PHI), v = x => { const ph = Math.asin(clamp((x - W / 2) / (W / 2) * sP, -1, 1)); return 0.74 + 0.26 * (Math.cos(ph) - cP) / (1 - cP); };
  ctx.beginPath();
  for (let x = 0; x <= W; x += W / 120) ctx.lineTo(x, Ht / 2 - Ht / 2 * v(x));
  for (let x = W; x >= 0; x -= W / 120) ctx.lineTo(x, Ht / 2 + Ht / 2 * v(x));
  ctx.closePath();
}
/* 선택 건물 입면의 장치 — 작동 중이면 주황, 대기·고정이면 청록 */
function drawDevices(ctx, P, f, b, snaps, s, night) {
  const az = (Math.atan2(f.nx, f.ny) / D2R + 360) % 360, face = Math.round(az / 90) % 4 * 90;
  const sn = snaps.faces[face]; if (!sn) return;
  const c = sn.control, tag = H.tag, h = b.height_m, fl = Math.min(b.floors, 40);
  ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1])); ctx.lineTo(...P(f.qq[0], f.qq[1])); ctx.lineTo(...P(f.qq[0], f.qq[1], h)); ctx.lineTo(...P(f.p[0], f.p[1], h)); ctx.closePath();
  ctx.fillStyle = night > 0.4 ? `rgba(255,214,128,${0.35 * night})` : sn.direct && !sn.blocked ? 'rgba(255,214,128,.55)' : 'rgba(150,196,222,.35)'; ctx.fill();
  ctx.strokeStyle = 'rgba(30,42,56,.22)'; ctx.lineWidth = 0.6 * s;
  for (let k = 1; k < fl; k++) { const z = h * k / fl; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1], z)); ctx.lineTo(...P(f.qq[0], f.qq[1], z)); ctx.stroke(); }
  if (tag === 'S1' || !c.deployed) return;
  const amt = Math.sin(Math.max(0, c.angle) * D2R), wave = c.active ? 0.5 + 0.5 * Math.sin(H.t * 3) : 0;
  ctx.strokeStyle = c.active ? '#E8541E' : '#2F7D6B';
  if (tag.startsWith('VF')) {
    const n = Math.max(3, Math.min(24, Math.round(f.L / 3.5))); ctx.lineWidth = (0.9 + amt * 2.6 + wave * 0.5) * s;
    for (let j = 1; j < n; j++) { const x = f.p[0] + (f.qq[0] - f.p[0]) * j / n, y = f.p[1] + (f.qq[1] - f.p[1]) * j / n; ctx.beginPath(); ctx.moveTo(...P(x, y, 0)); ctx.lineTo(...P(x, y, h)); ctx.stroke(); }
  } else {
    ctx.lineWidth = (0.8 + amt * 2.4 + wave * 0.5) * s;
    for (let k = 0; k < fl; k++) { const z = h * (k + 0.55) / fl; ctx.beginPath(); ctx.moveTo(...P(f.p[0], f.p[1], z)); ctx.lineTo(...P(f.qq[0], f.qq[1], z)); ctx.stroke(); }
  }
}

/* ---------- 계산(설명용)과 표시 ---------- */
function computeSnaps() {
  if (H.regionId !== H.id) {
    H.list = H.list || H.bld.map(b => ({ sim_name: b.sim_name, lat: b.lat, lon: b.lon, height_m: b.height_m, polygon: b.polygon }));
    H.region = regionAround(H.list, H.id); H.regionId = H.id;
  }
  const faces = {}; let best = null; const T = H.idx.get(H.id);
  for (const face of [0, 90, 180, 270]) {
    const sn = snapshot(H.list, H.id, H.tag, DATE, H.minute, face, true, H.region); faces[face] = sn;
    if (!best || sn.irr > best.snap.irr) { const th = face * D2R, half = Math.max(...T.ring.map(p => (p[0] - T.cx) * Math.sin(th) + (p[1] - T.cy) * Math.cos(th))); best = { face, snap: sn, x: T.cx + half * Math.sin(th), y: T.cy + half * Math.cos(th) }; }
  }
  return { sp: faces[180].sp, faces, best };
}
function readout(snaps) {
  const T = H.idx.get(H.id), a = H.alt[H.tag] || { name: H.tag, category: '' }, r = H.res.get(H.id + '|' + H.tag), base = H.res.get(H.id + '|S1');
  const set = (id, v, cls) => { const el = document.getElementById(id); if (!el) return; if (el.textContent !== v) el.textContent = v; if (cls !== undefined && el.className !== cls) el.className = cls; };
  set('hxTime', hhmm(H.minute)); set('hxAltName', a.name); set('hxAltCat', a.category || '');
  set('hxBld', (T.name || T.sim_name) + ' · ' + T.floors + '층');
  const b = snaps.best;
  set('hxFace', ['북', '동', '남', '서'][b.face / 90] + '향 입면 일사 ' + fmt(b.snap.irr, 0) + ' W/m²');
  set('hxCtl', H.tag === 'S1' ? '장치 없음(개선 전)' : b.snap.control.label);
  const tg = H.tag === 'S1', cl = (v, lowGood) => tg || !Number.isFinite(v) || Math.abs(v) < 0.005 ? '' : (v < 0) === lowGood ? 'good' : 'bad';
  set('hxE', tg ? fmt(base && base.EUI, 1) : sg(r && r.dEUI_pct) + '%', cl(r && r.dEUI_pct, true)); set('hxP', tg ? fmt(base && base.peak_kW, 0) : sg(r && r.dpeak_pct) + '%', cl(r && r.dpeak_pct, true));
  set('hxU', tg ? fmt(base && base.UDI, 1) : sg(r && r.dUDI_pp) + '%p', cl(r && r.dUDI_pp, false)); set('hxM', tg ? fmt(base && base.PMV_ok, 1) : sg(r && r.dPMV_pp) + '%p', cl(r && r.dPMV_pp, false));
  const u = tg ? ['kWh/(m²·yr)', 'kW', '%', '%'] : Array(4).fill('개선 전 대비'); ['hxEu', 'hxPu', 'hxUu', 'hxMu'].forEach((id, i) => set(id, u[i]));
  const S = STEPS[H.stage]; set('hxSk', S[0]); set('hxSt', S[1]); set('hxSx', S[2]);
  document.querySelectorAll('#hxDots i').forEach((el, i) => el.classList.toggle('on', i === H.stage));
  const bar = document.getElementById('hxBar'); if (bar) bar.style.width = (H.p * 100).toFixed(1) + '%';
}

/* ---------- 스크롤 → 단계 ---------- */
const CUT = [0, 0.12, 0.30, 0.46, 0.68, 0.84, 1.0001];
function scrollState() {
  const wrap = document.getElementById('hxScroll'); if (!wrap) return;
  const r = wrap.getBoundingClientRect(), stk = document.getElementById('hxSticky'), top = parseFloat(getComputedStyle(stk).top) || 0;
  const span = r.height - stk.offsetHeight, tp = span > 10 ? clamp((top - r.top) / span) : 0;
  H.p += (tp - H.p) * (reduce ? 1 : 0.18); if (Math.abs(tp - H.p) < 0.0005) H.p = tp;
  let st = 0; while (st < 5 && H.p >= CUT[st + 1]) st++;
  const prev = H.stage; H.stage = st; H.local = clamp((H.p - CUT[st]) / (CUT[st + 1] - CUT[st]));
  if (st !== prev) { if (st === 5) H.tag = 'LH_F0'; H.sub = -1; }
  if (st === 3) H.minute = T0 + (T1 - 60 - T0) * H.local;
  if (st === 1 || st === 2) H.minute += (600 - H.minute) * 0.1;
  if (st === 4) { const seq = ['F0', 'S3', 'BT_T300'], k = Math.min(2, Math.floor(H.local * 3)); if (k !== H.sub) { H.sub = k; H.tag = seq[k]; } H.minute += (840 - H.minute) * 0.08; }
  if (st === 5) H.minute += (840 - H.minute) * 0.08;
  const zt = st === 2 ? 1 + 0.9 * ease(clamp(H.local * 2)) : st === 3 ? 1.9 : st === 4 ? 1.9 - 0.3 * H.local : 1, ft = st >= 2 && st <= 4 ? 1 : 0;
  H.zoom += (zt - H.zoom) * 0.1; H.focus += (ft - H.focus) * 0.1;
}
function size() {
  const cv = H.cv, r = cv.getBoundingClientRect(), dpr = Math.min(1.75, window.devicePixelRatio || 1);
  const W = Math.max(320, Math.round(r.width * dpr)), Ht = Math.max(200, Math.round(r.height * dpr));
  if (cv.width !== W || cv.height !== Ht) { cv.width = W; cv.height = Ht; H.sh = document.createElement('canvas'); H.sh.width = W; H.sh.height = Ht; }
  return [W, Ht];
}
function render() { const [W, Ht] = size(), snaps = computeSnaps(); sceneDraw(H.cv.getContext('2d'), W, Ht, snaps); readout(snaps); }
function frame(now) {
  requestAnimationFrame(frame);
  const home = document.getElementById('page-home');
  if (!H.ready || !H.cv || !document.body.contains(H.cv)) return bind();
  if (!home || !home.classList.contains('on') || !H.vis || document.hidden) { H.last = now; return; }
  const dt = Math.min(0.1, (now - (H.last || now)) / 1000);
  if (dt < 1 / 32 && H.drawn) return;
  H.last = now; H.t += dt; H.intro = reduce ? 1 : Math.min(1, H.intro + dt / 2.2);
  scrollState();
  if (H.stage === 0 && H.play && !reduce) { H.minute += dt * 30; if (H.minute > T1) H.minute = T0; }
  H.yaw = -0.62 + Math.sin(H.t / 16) * 0.12 + (H.p - 0.5) * 0.5;
  render(); H.drawn = true;
}
function step(d) { const i = TAGS.indexOf(H.tag); H.tag = TAGS[(i + d + TAGS.length) % TAGS.length]; H.drawn = false; }
function pick(ev) {
  const r = H.cv.getBoundingClientRect(), k = H.cv.width / r.width, x = (ev.clientX - r.left) * k, y = (ev.clientY - r.top) * k;
  const inside = (pt, poly) => { const hl = convex(poly); let c = false; for (let i = 0, j = hl.length - 1; i < hl.length; j = i++) { const a = hl[i], b = hl[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (let i = H.hull.length - 1; i >= 0; i--) if (inside([x, y], H.hull[i].pts)) { H.id = H.hull[i].id; H.drawn = false; return; }
}
function convex(pts) { const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const v of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], v) <= 0) lo.pop(); lo.push(v); } for (let i = p.length - 1; i >= 0; i--) { const v = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], v) <= 0) up.pop(); up.push(v); } return lo.slice(0, -1).concat(up.slice(0, -1)); }

function bind() {
  const cv = document.getElementById('hxc');
  if (!cv || cv === H.cv) return;
  H.cv = cv; H.drawn = false; H.intro = 0;
  if (!H.ready) { try { loadData(); } catch (e) { console.error(e); return; } }
  if (!H.path) { H.path = {}; const T = H.idx.get('ARK') || H.bld[0]; for (let m = 300; m <= 1260; m += 15) H.path[m] = H.eng.sunPos([2023, 7, 21], m, T.lat, T.lon); }
  if (reduce) { H.play = false; H.minute = 840; }
  const setTop = () => { const hd = document.querySelector('header.top'); document.documentElement.style.setProperty('--hx-top', (hd ? hd.offsetHeight : 0) + 'px'); };
  setTop(); window.addEventListener('resize', () => { setTop(); H.drawn = false; });
  document.getElementById('hxPrev').onclick = () => step(-1);
  document.getElementById('hxNext').onclick = () => step(1);
  const pb = document.getElementById('hxPlay'), label = () => { pb.textContent = H.play ? '❚❚' : '▶'; pb.setAttribute('aria-label', H.play ? '시간 흐름 멈춤' : '시간 흐름 재생'); };
  pb.onclick = () => { H.play = !H.play; label(); }; label();
  cv.addEventListener('click', pick);
  document.querySelectorAll('#hxDots i').forEach((el, i) => el.onclick = () => { const w = document.getElementById('hxScroll'), stk = document.getElementById('hxSticky'), span = w.offsetHeight - stk.offsetHeight; window.scrollTo({ top: w.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(stk).top) || 0) + span * (CUT[i] + 0.02), behavior: reduce ? 'auto' : 'smooth' }); });
  new IntersectionObserver(es => { H.vis = es[0].isIntersecting; }).observe(cv);
  render();
}
async function start() {
  H.eng = await import('../lab/engine.mjs');
  const wait = () => { if (typeof DB !== 'undefined' && DB && document.getElementById('hxc')) { bind(); requestAnimationFrame(frame); } else setTimeout(wait, 150); };
  wait();
}
start();
