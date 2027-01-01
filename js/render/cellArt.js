/** Иллюстрации клеток и организмов для сцены. Каждая функция рисует в прямоугольнике box. */
import { clamp } from '../sim/kinetics.js';
import { mix, withAlpha, glow, bubble, hash } from './drawKit.js';

const gauss = (x, mu, sig) => Math.exp(-((x - mu) ** 2) / (2 * sig * sig));

function drawCross(ctx, cx, cy, r, color = '#8b9aa6') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r, cy - r);
  ctx.lineTo(cx + r, cy + r);
  ctx.moveTo(cx + r, cy - r);
  ctx.lineTo(cx - r, cy + r);
  ctx.stroke();
}

export function drawNeuron(ctx, s, b, t) {
  const dead = s.dead;
  const cx = b.x + b.w * 0.37;
  const cy = b.y + b.h * 0.5;
  const act = clamp(s.activity / 1.1, 0, 1);
  const axEnd = b.x + b.w - 26;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Дендриты
  const dend = dead ? '#55656f' : mix('#2f8d8f', '#7ff0e0', 0.35);
  ctx.strokeStyle = dend;
  ctx.lineWidth = 2.4;
  const branches = [
    [[-15, -8], [-42, -27], [-58, -29]],
    [[-42, -27], [-50, -46]],
    [[-15, 8], [-44, 27], [-60, 25]],
    [[-15, -1], [-46, -4], [-63, -12]],
    [[-44, 27], [-52, 44]],
  ];
  for (const br of branches) {
    ctx.beginPath();
    ctx.moveTo(cx + br[0][0], cy + br[0][1]);
    for (let i = 1; i < br.length; i++) ctx.lineTo(cx + br[i][0], cy + br[i][1]);
    ctx.stroke();
  }

  // Аксон и миелиновые оболочки
  ctx.strokeStyle = dead ? '#4f5d67' : '#63cfc9';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 18, cy);
  ctx.lineTo(axEnd, cy);
  ctx.stroke();
  const segs = 4;
  const segLen = (axEnd - cx - 46) / segs;
  for (let i = 0; i < segs; i++) {
    const x = cx + 32 + i * segLen;
    ctx.fillStyle = dead ? 'rgba(120,135,145,.14)' : 'rgba(110,205,225,.16)';
    ctx.strokeStyle = dead ? 'rgba(130,145,155,.3)' : 'rgba(130,220,235,.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x, cy - 7.5, segLen - 8, 15, 6);
    ctx.fill();
    ctx.stroke();
  }
  // Терминали
  ctx.strokeStyle = dend;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(axEnd, cy);
  ctx.lineTo(axEnd + 11, cy - 13);
  ctx.moveTo(axEnd, cy);
  ctx.lineTo(axEnd + 12, cy + 13);
  ctx.moveTo(axEnd, cy);
  ctx.lineTo(axEnd + 14, cy + 1);
  ctx.stroke();
  for (const [dx, dy] of [[11, -13], [12, 13], [14, 1]]) {
    ctx.fillStyle = dead ? '#5f707c' : '#7ff0e0';
    ctx.beginPath();
    ctx.arc(axEnd + dx, cy + dy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Потенциалы действия бегут по аксону
  if (!dead && act > 0.04) {
    for (let i = 0; i < 3; i++) {
      const p = (t * (0.35 + act * 1.25) + i / 3) % 1;
      const px = cx + 26 + p * (axEnd - cx - 34);
      const fade = Math.sin(Math.PI * Math.min(1, p * 1.08));
      const strength = Math.min(1, 0.45 + act);
      glow(ctx, px, cy, 15, '#ffe08a', 0.5 * fade * strength);
      ctx.fillStyle = withAlpha('#fff2c2', 0.9 * fade * strength);
      ctx.beginPath();
      ctx.arc(px, cy, 3.4 + act * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Сома
  const somaCol = dead ? '#5d6f7b' : s.excitotox > 0.15 ? '#ff8a65' : mix('#38c9c0', '#ffb454', act * 0.65);
  glow(ctx, cx, cy, 40 + act * 14, somaCol, dead ? 0.12 : 0.35);
  ctx.fillStyle = dead ? '#16222b' : withAlpha(somaCol, 0.2);
  ctx.strokeStyle = somaCol;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = dead ? 'rgba(120,135,145,.2)' : withAlpha(somaCol, 0.38);
  ctx.beginPath();
  ctx.arc(cx, cy, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dead ? '#6c7c88' : '#eafff9';
  ctx.beginPath();
  ctx.arc(cx - 2.5, cy - 2.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  if (dead) drawCross(ctx, cx, cy, 8);

  // ROS-искры вокруг клетки
  if (!dead && s.ros > 0.55) {
    const n = Math.min(8, Math.round((s.ros - 0.4) * 7));
    for (let i = 0; i < n; i++) {
      const a = hash(i * 9.1) * 6.28 + t * 0.6;
      const rr = 27 + hash(i * 4.7) * 16;
      ctx.fillStyle = withAlpha('#ff6174', 0.65);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawCardiomyocyte(ctx, s, b, t) {
  const dead = s.dead;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h * 0.42;
  const hz = dead ? 0 : clamp(s.hr / 60, 0, 3.2);
  const beat = Math.pow(Math.max(0, Math.sin(t * hz * Math.PI * 2)), 3);
  const contr = dead ? 0 : clamp(s.contractility, 0, 1.6);
  const w = Math.min(b.w - 46, 154);
  const h = 46;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.1);
  ctx.scale(1 - 0.075 * beat * contr, 1 + 0.05 * beat * contr);
  const col = dead ? '#66747f' : mix('#ff7a66', '#ffd0a8', beat * 0.55 * Math.min(1, contr));
  glow(ctx, 0, 0, 82, col, dead ? 0.08 : 0.16 + 0.14 * beat);
  ctx.fillStyle = dead ? 'rgba(100,115,128,.14)' : withAlpha(col, 0.16);
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 19);
  ctx.fill();
  ctx.stroke();
  // Поперечная исчерченность
  ctx.strokeStyle = withAlpha(col, dead ? 0.2 : 0.5);
  ctx.lineWidth = 1.4;
  for (let x = -w / 2 + 10; x < w / 2 - 4; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, -h / 2 + 4);
    ctx.lineTo(x, h / 2 - 4);
    ctx.stroke();
  }
  // Ядро
  ctx.fillStyle = withAlpha(col, 0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, 21, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dead ? '#7d8b96' : '#fff3e6';
  ctx.beginPath();
  ctx.arc(4, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (dead) drawCross(ctx, cx, cy, 10);

  // ЭКГ внизу иллюстрации
  const ex0 = b.x + 10;
  const ex1 = b.x + b.w - 10;
  const ey = b.y + b.h - 16;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ex0, ey);
  ctx.lineTo(ex1, ey);
  ctx.stroke();
  const amp = dead ? 0 : Math.min(1, contr) * (1 - 0.35 * Math.min(1, s.arrhythmia * 2));
  ctx.strokeStyle = dead ? '#5f6d78' : '#ffb199';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = ex0; x <= ex1; x += 1.5) {
    const u = ((x - ex0) / (ex1 - ex0)) * 2.2;
    const frac = (((u - t * hz) % 1) + 1) % 1;
    const spike = amp * 7 * (
      0.14 * gauss(frac, 0.14, 0.035)
      - 0.18 * gauss(frac, 0.272, 0.012)
      + 0.95 * gauss(frac, 0.3, 0.013)
      - 0.32 * gauss(frac, 0.335, 0.015)
      + 0.24 * gauss(frac, 0.52, 0.05)
    );
    const y = ey - spike;
    if (x === ex0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawHepatocyte(ctx, s, b, t) {
  const dead = s.dead;
  const cx = b.x + b.w * 0.5;
  const cy = b.y + b.h * 0.5;
  const R = Math.min(b.h * 0.34, 56);
  const col = dead ? '#66747f' : mix('#f7c59f', '#ffb454', 0.2 + 0.35 * s.steatosis);

  ctx.save();
  glow(ctx, cx, cy, R * 1.7, col, dead ? 0.06 : 0.16);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const x = cx + Math.cos(a) * R;
    const y = cy + Math.sin(a) * R;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = dead ? 'rgba(100,115,128,.12)' : withAlpha(col, 0.1);
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // Ядро
  ctx.fillStyle = dead ? 'rgba(120,135,145,.2)' : withAlpha(col, 0.24);
  ctx.strokeStyle = withAlpha(col, 0.7);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.27, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = dead ? '#6f7e8a' : '#fff1e3';
  ctx.beginPath();
  ctx.arc(cx + 3, cy - 3, 2.8, 0, Math.PI * 2);
  ctx.fill();

  if (!dead) {
    // Гранулы гликогена
    const gn = Math.round(s.glycogen * 16);
    ctx.fillStyle = 'rgba(110,230,210,.85)';
    for (let i = 0; i < gn; i++) {
      const a = hash(i * 3.3) * 6.28;
      const rr = R * (0.48 + hash(i * 7.7) * 0.38);
      const gx = cx + Math.cos(a) * rr;
      const gy = cy + Math.sin(a) * rr * 0.92;
      ctx.beginPath();
      ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Липидные капли (стеатоз)
    const ln = Math.round(s.steatosis * 14);
    for (let i = 0; i < ln; i++) {
      const a = hash(i * 5.1 + 2) * 6.28 + 1.2;
      const rr = R * (0.32 + hash(i * 2.9 + 4) * 0.42);
      const lx = cx + Math.cos(a) * rr;
      const ly = cy + Math.sin(a) * rr;
      const lr = 3.5 + hash(i * 6.3) * 3.5;
      ctx.fillStyle = 'rgba(255,196,84,.2)';
      ctx.strokeStyle = 'rgba(255,196,84,.85)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Ацетальдегид
    if (s.acetaldehyde > 60) {
      const an = Math.min(12, Math.round(s.acetaldehyde / 90));
      ctx.fillStyle = withAlpha('#ff6174', 0.8);
      for (let i = 0; i < an; i++) {
        const a = hash(i * 8.8) * 6.28;
        const rr = R * (0.36 + hash(i * 4.4) * 0.3);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Пузырьки O₂ при работе каталазы
    const h2 = s.medium.h2o2 || 0;
    if (h2 > 3) {
      const n = h2 > 2000 ? 5 : 3;
      const a = clamp(h2 / 300, 0.35, 1);
      for (let i = 0; i < n; i++) {
        const ph = (t * 0.55 + i / n) % 1;
        const bx = cx + (hash(i * 3.7) - 0.5) * R * 1.2;
        const by = cy + R * 0.2 - ph * R * 1.55;
        bubble(ctx, bx, by, 3 + (i % 2) * 2, a * (1 - ph * 0.5));
      }
    }
  } else {
    drawCross(ctx, cx, cy, 11);
  }
  ctx.restore();
}

export function drawErythrocyte(ctx, s, b, t) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h * 0.47;
  const hem = s.hemolysis || 0;
  const scale = clamp(Math.pow(s.volume || 1, 0.55), 0.5, 1.28);
  const rx = 42 * scale;
  const ry = 27 * scale;
  let col = mix('#e84a5f', '#c81d5a', clamp(s.fCO * 1.25, 0, 1));
  col = mix(col, '#7a4a32', clamp(s.mHb * 1.6, 0, 1));

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(t * 0.45) * 0.1);
  const alpha = 1 - clamp(hem, 0, 1) * 0.92;
  glow(ctx, 0, 0, rx * 1.7, col, 0.16 * (1 - hem));
  if (hem < 0.97) {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    g.addColorStop(0, withAlpha(mix(col, '#ffd0c8', 0.4), 0.35 * alpha));
    g.addColorStop(0.72, withAlpha(col, 0.85 * alpha));
    g.addColorStop(1, withAlpha(mix(col, '#000000', 0.25), 0.95 * alpha));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(mix(col, '#ffffff', 0.35), 0.8 * alpha);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Двояковогнутость
    ctx.fillStyle = `rgba(0,0,0,${0.2 * alpha})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.52, ry * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${0.16 * alpha})`;
    ctx.beginPath();
    ctx.ellipse(-rx * 0.3, -ry * 0.38, rx * 0.2, ry * 0.14, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Выход гемоглобина при гемолизе
  if (hem > 0.02) {
    const n = Math.min(22, Math.round(hem * 26));
    for (let i = 0; i < n; i++) {
      const a = hash(i * 3.1) * 6.28;
      const d = rx + 8 + hash(i * 7.7) * 34 + Math.max(0, hem - 0.3) * 20;
      const px = Math.cos(a) * d * 1.05 + Math.sin(t * 0.5 + i) * 3;
      const py = Math.sin(a) * d * 0.75 + Math.cos(t * 0.4 + i) * 3;
      ctx.fillStyle = withAlpha('#d83a55', 0.75 * clamp(1 - d / (rx + 72), 0.15, 1));
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawBacteria(ctx, s, b, t) {
  const dead = s.dead || s.viability < 0.02;
  const count = clamp(Math.round((s.biomass / 2) * 7), 1, 7);
  const aliveCount = dead ? 0 : Math.round(count * s.viability);
  const col = '#5ad1c8';

  ctx.save();
  for (let i = 0; i < count; i++) {
    const hx = hash(i * 5.3 + 1);
    const hy = hash(i * 9.1 + 2);
    const ph = hash(i * 2.7 + 3) * 6.28;
    const px = b.x + 22 + hx * (b.w - 56) + Math.sin(t * (0.5 + s.mu * 8) + ph) * 5;
    const py = b.y + 16 + hy * (b.h - 34) + Math.cos(t * 0.45 + ph) * 4;
    const ang = hash(i * 4.1) * Math.PI + Math.sin(t * 0.35 + ph) * 0.12;
    const alive = i < aliveCount;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    if (alive) {
      glow(ctx, 0, 0, 18, col, 0.12);
      ctx.fillStyle = withAlpha(col, 0.2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-10.5, -4.2, 21, 8.4, 4.2);
      ctx.fill();
      ctx.stroke();
      // Жгутик
      ctx.strokeStyle = withAlpha(col, 0.55);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let k = 0; k <= 8; k++) {
        const x = -10.5 - k * 2.1;
        const y = Math.sin(t * 4 + k * 0.8 + ph) * 2.3 * (k / 8);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (s.mu > 0.008) {
        ctx.strokeStyle = withAlpha(col, 0.45);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(2.4, -3.2);
        ctx.lineTo(2.4, 3.2);
        ctx.stroke();
      }
      if (s.ampOcc > 0.3) {
        ctx.fillStyle = '#ffb454';
        ctx.beginPath();
        ctx.arc(2.4, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.setLineDash([3.5, 2.5]);
      ctx.strokeStyle = 'rgba(160,180,192,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-10.5, -4.2, 21, 8.4, 4.2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  // Пузырьки каталазы
  if ((s.medium.h2o2 || 0) > 3) {
    for (let i = 0; i < 4; i++) {
      const ph = (t * 0.7 + i / 4) % 1;
      bubble(ctx, b.x + 26 + hash(i * 2.3) * (b.w - 52), b.y + b.h - 6 - ph * (b.h - 16), 2.4 + (i % 2) * 1.6, 0.8 * (1 - ph * 0.5));
    }
  }
  ctx.restore();
}

export function drawYeast(ctx, s, b, t) {
  const dead = s.dead || s.viability < 0.02;
  const count = clamp(Math.ceil(Math.pow(Math.max(0.05, s.biomass), 0.55)), 1, 6);
  const aliveCount = dead ? 0 : Math.round(count * s.viability);
  const col = '#b6e36b';

  ctx.save();
  for (let i = 0; i < count; i++) {
    const px = b.x + 30 + hash(i * 6.3 + 1) * (b.w - 62) + Math.sin(t * 0.4 + i) * 2.5;
    const py = b.y + 22 + hash(i * 3.7 + 2) * (b.h - 44) + Math.cos(t * 0.33 + i * 1.3) * 2.5;
    const r = 10.5 + hash(i * 8.1) * 3.5;
    const alive = i < aliveCount;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(hash(i * 2.9) * Math.PI);
    if (alive) {
      glow(ctx, 0, 0, r * 2.1, col, 0.12);
      ctx.fillStyle = withAlpha(col, 0.16);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.18, r * 0.92, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (i % 2 === 0 && s.mu > 0.004) {
        ctx.beginPath();
        ctx.ellipse(r * 0.95, -r * 0.35, r * 0.45, r * 0.38, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = withAlpha(col, 0.35);
      ctx.beginPath();
      ctx.arc(r * 0.15, -r * 0.1, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.setLineDash([3.5, 2.5]);
      ctx.strokeStyle = 'rgba(160,180,192,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.18, r * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  // CO₂ брожения
  if (!dead && s.mu > 0.003) {
    for (let i = 0; i < 5; i++) {
      const ph = (t * 0.5 + i / 5) % 1;
      bubble(ctx, b.x + 22 + hash(i * 4.1 + 1) * (b.w - 44), b.y + b.h - 8 - ph * (b.h - 22), 2.2 + (i % 3) * 1.2, 0.75 * (1 - ph * 0.6));
    }
  }
  ctx.restore();
}

export function drawPlant(ctx, s, b, t) {
  const dead = s.dead;
  const cx = b.x + b.w * 0.58;
  const cy = b.y + b.h * 0.54;
  const cw = Math.min(b.w - 88, 142);
  const ch = b.h - 30;
  const health = clamp(s.chlorophyll, 0, 1);
  const col = dead ? '#66747f' : mix('#9c8a52', '#4ade80', health);

  ctx.save();
  // Солнце
  const sx = b.x + 26;
  const sy = b.y + 26;
  const light = dead ? 0 : clamp(s.ps, 0, 1);
  glow(ctx, sx, sy, 34, '#ffd166', 0.1 + 0.25 * light);
  ctx.fillStyle = withAlpha('#ffd166', 0.45 + 0.5 * light);
  ctx.beginPath();
  ctx.arc(sx, sy, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = withAlpha('#ffd166', 0.3 + 0.5 * light);
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + t * 0.15;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * 12, sy + Math.sin(a) * 12);
    ctx.lineTo(sx + Math.cos(a) * (16 + 3 * light), sy + Math.sin(a) * (16 + 3 * light));
    ctx.stroke();
  }

  // Клетка: оболочка
  ctx.fillStyle = dead ? 'rgba(100,115,128,.1)' : withAlpha(col, 0.09);
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(cx - cw / 2, cy - ch / 2, cw, ch, 13);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = withAlpha(col, 0.35);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - cw / 2 + 5, cy - ch / 2 + 5, cw - 10, ch - 10, 9);
  ctx.stroke();
  // Вакуоль
  ctx.fillStyle = dead ? 'rgba(100,115,128,.08)' : withAlpha(mix('#58c4dd', '#b6f0c0', health), 0.16);
  ctx.beginPath();
  ctx.roundRect(cx - cw * 0.2, cy - ch * 0.24, cw * 0.4, ch * 0.48, 10);
  ctx.fill();

  // Хлоропласты
  const spots = [[-0.36, -0.26], [0.34, -0.28], [-0.38, 0.25], [0.36, 0.27], [-0.05, -0.36], [0.02, 0.36]];
  const chlCol = dead ? '#5f6d78' : mix('#a89a55', '#3fd17a', health);
  for (let i = 0; i < spots.length; i++) {
    const px = cx + spots[i][0] * cw;
    const py = cy + spots[i][1] * ch;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(spots[i][0] * 0.9 + 0.2);
    ctx.fillStyle = withAlpha(chlCol, 0.85);
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(mix(chlCol, '#03211d', 0.45), 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-9, -1.5);
    ctx.lineTo(9, -1.5);
    ctx.moveTo(-8, 1.8);
    ctx.lineTo(7, 1.8);
    ctx.stroke();
    if (s.atrOcc > 0.2) {
      ctx.fillStyle = withAlpha('#b6e36b', Math.min(1, s.atrOcc * 1.4));
      ctx.beginPath();
      ctx.arc(-3, -0.5, 1.7, 0, Math.PI * 2);
      ctx.arc(4.5, 1.2, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (dead) drawCross(ctx, cx, cy, 12);

  // Пузырьки O₂ фотосинтеза
  if (!dead && s.ps > 0.12) {
    for (let i = 0; i < 4; i++) {
      const ph = (t * 0.45 + i / 4) % 1;
      const bx = cx - cw * 0.28 + hash(i * 3.1) * cw * 0.5;
      const by = cy - ch / 2 - 2 - ph * 10;
      bubble(ctx, bx, by, 2.4 + (i % 2) * 1.4, Math.min(1, s.ps) * 0.85 * (1 - ph * 0.7));
    }
  }
  ctx.restore();
}
