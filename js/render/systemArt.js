/** Иллюстрации систем организма: гемодинамика (сосуд, манометр, пульсовая волна) и макрофаг. */
import { clamp } from '../sim/kinetics.js';
import { mix, withAlpha, glow, hash } from './drawKit.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';

function pulseShape(f) {
  if (f < 0.16) return 0.5 - 0.5 * Math.cos((Math.PI * f) / 0.16);
  const u = (f - 0.16) / 0.84;
  const notch = 0.14 * Math.exp(-((u - 0.36) ** 2) / (2 * 0.05 * 0.05));
  return clamp(1 - u + notch, 0, 1.12);
}

function drawCross(ctx, cx, cy, r, color = '#8b9aa6') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r, cy - r);
  ctx.lineTo(cx + r, cy + r);
  ctx.moveTo(cx + r, cy - r);
  ctx.lineTo(cx - r, cy + r);
  ctx.stroke();
}

export function drawHemodynamics(ctx, s, b, t) {
  const { x, y, w, h } = b;
  const cx = x + w / 2;
  const tone = clamp(s.tone, 0.3, 2.4);
  const vox = y + h * 0.32; // ось сосуда
  const maxR = Math.min(56, h * 0.14);
  const r = clamp(maxR / Math.pow(tone, 0.8), 11, maxR * 1.5);
  const hrHz = clamp(s.hr / 60, 0.5, 2.4);
  const beat = Math.sin(t * hrHz * Math.PI * 2);
  const wallCol = '#ff8a9a';

  ctx.save();

  // ── Сосуд с кровотоком ──────────────────────────
  glow(ctx, cx, vox, w * 0.42, '#ff7a8a', 0.07 + 0.05 * clamp(tone - 0.8, 0, 0.9));
  const edge = (px) => r * (1 + 0.05 * beat) + 1.8 * Math.sin(px * 0.03 + t * 0.8);
  const left = x + 12;
  const right = x + w - 12;

  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const px = left + (i / 40) * (right - left);
    const yy = vox - edge(px);
    if (i === 0) ctx.moveTo(px, yy);
    else ctx.lineTo(px, yy);
  }
  for (let i = 40; i >= 0; i--) {
    const px = left + (i / 40) * (right - left);
    ctx.lineTo(px, vox + edge(px));
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, vox - r, 0, vox + r);
  g.addColorStop(0, 'rgba(255,150,165,.30)');
  g.addColorStop(0.5, 'rgba(150,28,52,.5)');
  g.addColorStop(1, 'rgba(255,150,165,.30)');
  ctx.fillStyle = g;
  ctx.fill();

  // Стенки (эндотелий + гладкая мускулатура)
  ctx.lineCap = 'round';
  for (const sgn of [-1, 1]) {
    ctx.strokeStyle = withAlpha(wallCol, 0.9);
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const px = left + (i / 40) * (right - left);
      const yy = vox + sgn * edge(px);
      if (i === 0) ctx.moveTo(px, yy);
      else ctx.lineTo(px, yy);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,225,.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const px = left + (i / 40) * (right - left);
      const yy = vox + sgn * (edge(px) - 5);
      if (i === 0) ctx.moveTo(px, yy);
      else ctx.lineTo(px, yy);
    }
    ctx.stroke();
  }

  // Эритроциты, плывущие по сосуду
  const rr = 8.5;
  const flow = clamp(0.04 + 0.055 * clamp(s.co / 5, 0.25, 1.7), 0.03, 0.15);
  const maxLane = Math.max(0, r - rr - 3);
  for (let i = 0; i < 9; i++) {
    const u = (i / 9 + t * flow) % 1;
    const px = x + 26 + u * (w - 52);
    const lane = (((i * 0.618) % 1) - 0.5) * 1.15;
    const py = vox + lane * maxLane * (1 + 0.04 * beat) + Math.sin(i * 2.1 + t * 0.9) * 1.8;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.sin(i * 1.7 + t * 0.8) * 0.5);
    const a = clamp((r - rr) / 10, 0.25, 1);
    ctx.fillStyle = withAlpha('#e84a5f', 0.95 * a);
    ctx.beginPath();
    ctx.ellipse(0, 0, rr, rr * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(0,0,0,${0.22 * a})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rr * 0.55, rr * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Молекулы NO у эндотелия
  if (s.no > 0.22 && !s.dead) {
    const n = clamp(Math.round((s.no - 0.15) * 10), 1, 9);
    for (let i = 0; i < n; i++) {
      const px = left + 18 + hash(i * 3.7 + 1) * (right - left - 36);
      const side = i % 2 === 0 ? -1 : 1;
      const py = vox + side * (r + 12 + hash(i * 5.1) * 12) + Math.sin(t * 1.3 + i) * 3;
      glow(ctx, px, py, 10, '#c4b5fd', 0.35);
      ctx.fillStyle = 'rgba(196,181,253,.9)';
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── Манометр ────────────────────────────────────
  const R = Math.min(74, w * 0.14, h * 0.14);
  const gy = y + h - 30;
  const gx = x + 26 + R;
  const ang = (v) => Math.PI + ((clamp(v, 40, 160) - 40) / 120) * Math.PI;
  const segs = [[40, 70, '#ff6174'], [70, 105, '#3fe0c0'], [105, 160, '#ffb454']];
  ctx.lineCap = 'butt';
  ctx.lineWidth = 9;
  for (const [a, bv, col] of segs) {
    ctx.strokeStyle = withAlpha(col, 0.9);
    ctx.beginPath();
    ctx.arc(gx, gy, R, ang(a), ang(bv));
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.2)';
  ctx.lineWidth = 1.2;
  for (let v = 40; v <= 160; v += 20) {
    const a = ang(v);
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * (R - 14), gy + Math.sin(a) * (R - 14));
    ctx.lineTo(gx + Math.cos(a) * (R - 7), gy + Math.sin(a) * (R - 7));
    ctx.stroke();
  }
  const na = ang(s.map);
  ctx.strokeStyle = '#f4fbfd';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gx - Math.cos(na) * 7, gy - Math.sin(na) * 7);
  ctx.lineTo(gx + Math.cos(na) * (R - 13), gy + Math.sin(na) * (R - 13));
  ctx.stroke();
  ctx.fillStyle = '#f4fbfd';
  ctx.beginPath();
  ctx.arc(gx, gy, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#eaf4f8';
  ctx.font = `700 ${Math.round(R * 0.38)}px ${FONT}`;
  ctx.fillText(String(Math.round(s.map)), gx, gy - R * 0.3);
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = 'rgba(150,178,194,.9)';
  ctx.fillText('среднее АД, мм рт. ст.', gx, gy + 20);

  // ── Пульсовая волна ─────────────────────────────
  const wx0 = gx + R + 36;
  const wx1 = x + w - 16;
  const wy0 = y + h - 46;
  const amp = Math.min(52, h * 0.105);
  ctx.strokeStyle = 'rgba(255,255,255,.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(wx0, wy0 + 5);
  ctx.lineTo(wx1, wy0 + 5);
  ctx.moveTo(wx0, wy0 - amp);
  ctx.lineTo(wx1, wy0 - amp);
  ctx.stroke();
  ctx.beginPath();
  for (let px = wx0; px <= wx1; px += 1.5) {
    const xn = (px - wx0) / (wx1 - wx0);
    const u = xn * 3 - t * (0.35 + hrHz * 0.35);
    const frac = ((u % 1) + 1) % 1;
    const p = s.dbp + (s.sbp - s.dbp) * pulseShape(frac);
    const yy = wy0 - clamp((p - 40) / 120, 0, 1.25) * amp;
    if (px === wx0) ctx.moveTo(px, yy);
    else ctx.lineTo(px, yy);
  }
  ctx.strokeStyle = '#ffb199';
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 11.5px ${FONT}`;
  ctx.fillStyle = 'rgba(150,178,194,.9)';
  ctx.fillText(`АД ${Math.round(s.sbp)}/${Math.round(s.dbp)} мм рт. ст.`, wx0, wy0 - amp - 12);
  ctx.fillStyle = 'rgba(150,178,194,.65)';
  ctx.font = `500 10.5px ${FONT}`;
  ctx.fillText('пульсовая волна давления', wx0, wy0 + 24);

  ctx.restore();
}

export function drawImmune(ctx, s, b, t) {
  const { x, y, w, h } = b;
  const cx = x + w * 0.45;
  const cy = y + h * 0.5;
  const R0 = Math.min(w * 0.2, h * 0.26, 112);
  const dead = s.dead;
  const act = clamp(s.activation, 0, 1);
  const nfkb = act * (1 - 0.7 * clamp(s.cortOcc, 0, 1));
  const col = dead ? '#66747f' : mix('#a78bfa', '#ff8f8f', act * 0.85);

  ctx.save();

  // ЛПС: оранжевые кластеры, втягиваемые фагоцитозом
  const lps = s.medium.lps || 0;
  if (lps > 0.0002 && !dead) {
    const n = clamp(Math.ceil(Math.log10(lps * 5000 + 1) * 2.2), 1, 12);
    const maxD = Math.min(w, h) * 0.46;
    const strength = clamp(Math.log10(lps * 5000 + 1), 0.4, 1);
    for (let i = 0; i < n; i++) {
      const ph = (t * (0.045 + 0.07 * s.phagocytosis) + hash(i * 3.7 + 1)) % 1;
      const ang = hash(i * 7.1 + 2) * Math.PI * 2;
      const dist = R0 * 1.12 + (1 - ph) * (maxD - R0 * 1.1);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist * 0.9;
      const alpha = clamp(1 - ph * 0.35, 0.3, 1) * strength;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang + Math.PI / 2 + t * 0.2);
      ctx.fillStyle = withAlpha('#fb923c', 0.9 * alpha);
      ctx.strokeStyle = withAlpha('#fdba74', alpha);
      ctx.lineWidth = 1;
      for (const off of [-4.5, 0, 4.5]) {
        ctx.beginPath();
        ctx.arc(off, Math.sin(off) * 1.1, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Цитокины: выброс из клетки
  const cyt = s.cytokines || 0;
  if (cyt > 1 && !dead) {
    const n = clamp(Math.round(cyt / 9), 1, 11);
    for (let i = 0; i < n; i++) {
      const ph = (t * 0.22 + i / n) % 1;
      const ang = hash(i * 5.3 + 1) * Math.PI * 2 + 0.3 * Math.sin(t * 0.3 + i);
      const dist = R0 * (1.03 + 0.8 * ph);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist * 0.92 - ph * 20;
      glow(ctx, px, py, 9, '#ffb454', 0.3);
      ctx.fillStyle = withAlpha('#ffb454', clamp((1 - ph) * 1.3, 0, 1) * clamp(cyt / 40 + 0.25, 0.3, 1));
      ctx.beginPath();
      ctx.arc(px, py, 2.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Макрофаг: амёбоидная клетка с псевдоподией
  glow(ctx, cx, cy, R0 * 1.9, col, dead ? 0.06 : 0.13 + 0.16 * act);
  const aim = -0.5 + 0.5 * Math.sin(t * 0.28);
  ctx.beginPath();
  const N = 72;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    let rr = R0 * (1 + 0.045 * Math.sin(a * 3 + t * 0.35) + 0.035 * Math.sin(a * 5 - t * 0.25 + 1.1));
    const towards = Math.max(0, Math.cos(a - aim));
    rr += R0 * (0.1 + 0.22 * s.phagocytosis) * Math.pow(towards, 8);
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr * 0.94;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = dead ? 'rgba(100,115,128,.14)' : withAlpha(col, 0.15 + 0.06 * act);
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 3.4;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Ядро (бобовидное)
  ctx.fillStyle = dead ? 'rgba(130,145,155,.25)' : withAlpha(mix(col, '#2a1b4a', 0.55), 0.55);
  ctx.strokeStyle = withAlpha(col, 0.6);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx - R0 * 0.14, cy + R0 * 0.06, R0 * 0.34, R0 * 0.27, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx + R0 * 0.12, cy + R0 * 0.2, R0 * 0.3, R0 * 0.22, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Лизосомы и гранулы
  for (let i = 0; i < 7; i++) {
    const a = hash(i * 4.4 + 1) * 6.28;
    const d = R0 * (0.45 + hash(i * 2.2) * 0.35);
    const lx = cx + Math.cos(a) * d;
    const ly = cy + Math.sin(a) * d * 0.9;
    if (Math.hypot(lx - cx, ly - cy) < R0 * 0.32) continue;
    ctx.fillStyle = withAlpha('#fbbf24', 0.26 + 0.42 * act);
    ctx.beginPath();
    ctx.arc(lx, ly, 4 + hash(i * 7.3) * 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // NF-κB в ядре при активации
  if (!dead && nfkb > 0.15) {
    for (let i = 0; i < 4; i++) {
      const a = i * 1.9 + t * 0.4;
      ctx.fillStyle = withAlpha('#fef08a', clamp(nfkb, 0.2, 0.95));
      ctx.beginPath();
      ctx.arc(cx - R0 * 0.12 + Math.cos(a) * R0 * 0.12, cy + R0 * 0.1 + Math.sin(a) * R0 * 0.09, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ROS-искры респираторного взрыва
  if (!dead && s.ros > 0.3) {
    const n = clamp(Math.round((s.ros - 0.2) * 16), 1, 14);
    for (let i = 0; i < n; i++) {
      const a = hash(i * 9.3) * 6.28 + t * 0.8;
      const rr = R0 * (1.09 + hash(i * 4.1) * 0.24);
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      glow(ctx, px, py, 7, '#ff6174', 0.3);
      ctx.fillStyle = withAlpha('#ff6174', 0.8);
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (dead) drawCross(ctx, cx, cy, R0 * 0.3);
  ctx.restore();
}
