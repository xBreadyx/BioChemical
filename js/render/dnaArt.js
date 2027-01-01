/**
 * Панели «Молекулярного уровня»: двойная спираль ДНК с разрывами, список молекулярных событий,
 * сводка среды и молекулярная сцена для водоёма/почвы (молекулы, сорбция, pH, кислород).
 */
import { clamp } from '../sim/kinetics.js';
import { withAlpha, glow, hash, bubble } from './drawKit.js';
import { drawToken } from './moleculeArt.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';

function panelBg(ctx, box) {
  ctx.fillStyle = 'rgba(7,20,31,.9)';
  ctx.strokeStyle = 'rgba(126,180,200,.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.fill();
  ctx.stroke();
}

function eyebrow(ctx, text, x, y, color = 'rgba(140,180,200,.75)') {
  ctx.save();
  ctx.font = `700 9.5px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function wrapText(ctx, text, maxW, maxLines = 5) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) return lines;
    } else cur = test;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function bar(ctx, x, y, w, h, frac, colA, colB) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.08)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  const f = clamp(frac, 0, 1);
  if (f > 0.005) {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, colA);
    g.addColorStop(1, colB);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(h, w * f), h, h / 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ── ДНК ───────────────────────────────────────────── */

function helixGaps(damage, cx0, cx1, seed) {
  const gaps = [];
  if (damage < 0.1) return gaps;
  const n = Math.min(5, Math.round(damage * 4.5));
  for (let k = 0; k < n; k++) {
    const c = cx0 + 26 + hash(k * 3.7 + seed) * (cx1 - cx0 - 52);
    gaps.push({ c, hw: 4 + damage * 9 });
  }
  return gaps;
}

function inGap(x, gaps) {
  for (const g of gaps) if (Math.abs(x - g.c) < g.hw) return true;
  return false;
}

function drawDnaPanel(ctx, box, profile, t) {
  const dna = profile.dna || { present: false, damage: 0, label: '—', causes: [] };
  panelBg(ctx, box);
  eyebrow(ctx, 'ДНК · ЯДРО', box.x + 16, box.y + 18);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
  if (!dna.present) {
    // призрачная спираль и пояснение
    ctx.globalAlpha = 0.2;
    for (const [col, sign] of [['#7fe9db', 1], ['#a78bfa', -1]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = box.x + 26; x <= box.x + box.w - 26; x += 4) {
        const y = box.y + 108 + sign * 22 * Math.sin(0.07 * (x - box.x) + t * 0.9);
        if (x === box.x + 26) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#eaf4f8';
    ctx.font = `700 14px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(dna.label, box.x + box.w / 2, box.y + 152, box.w - 32);
    ctx.font = `500 10.5px ${FONT}`;
    ctx.fillStyle = 'rgba(150,180,195,.8)';
    ctx.fillText('молекулярный уровень: мембрана и белки', box.x + box.w / 2, box.y + 170, box.w - 32);
    ctx.restore();
    return;
  }
  const dmg = clamp(dna.damage, 0, 1);
  const cx0 = box.x + 18;
  const cx1 = box.x + box.w - 18;
  const yc = box.y + 104;
  const amp = 25;
  const k = 0.082;
  const phase = t * 1.25;
  const gapsA = helixGaps(dmg, cx0, cx1, 1.7);
  const gapsB = helixGaps(dmg, cx0, cx1, 6.1);
  // «водородные связи» (перекладины) — рвутся первыми
  ctx.lineWidth = 1.4;
  for (let x = cx0 + 8, i = 0; x <= cx1 - 8; x += 10, i++) {
    const s = Math.sin(k * (x - cx0) + phase);
    const c = Math.cos(k * (x - cx0) + phase);
    const y1 = yc + amp * s;
    const y2 = yc - amp * s;
    if (Math.abs(y1 - y2) < 7) continue;
    const broken = hash(i * 7.3 + 1.7) < dmg * 0.95 || (inGap(x, gapsA) || inGap(x, gapsB));
    if (broken) continue;
    const depth = 0.4 + 0.6 * Math.abs(c);
    ctx.strokeStyle = withAlpha(i % 2 ? '#ffb454' : '#7fe9db', 0.22 + 0.48 * depth);
    ctx.beginPath();
    ctx.moveTo(x, y1);
    ctx.lineTo(x, y2);
    ctx.stroke();
  }
  // две сахаро-фосфатные цепи с разрывами
  for (const [col, sign, gaps] of [['#7fe9db', 1, gapsA], ['#a78bfa', -1, gapsB]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    let drawing = false;
    for (let x = cx0; x <= cx1; x += 3) {
      const y = yc + sign * amp * Math.sin(k * (x - cx0) + phase);
      if (inGap(x, gaps)) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        drawing = true;
      } else ctx.lineTo(x, y);
      if (drawing && (x + 3 > cx1 || inGap(x + 3, gaps))) {
        ctx.stroke();
        drawing = false;
      }
    }
  }
  // оторванные фрагменты ДНК дрейфуют в стороны
  const nFrag = Math.min(8, Math.round(dmg * 7));
  for (let i = 0; i < nFrag; i++) {
    const bx = cx0 + 24 + hash(i * 5.1 + 1.3) * (cx1 - cx0 - 48);
    const p = (t * 0.22 + hash(i * 2.7 + 0.4)) % 1;
    const dir = hash(i * 1.9 + 3.3) > 0.5 ? 1 : -1;
    const fx = bx + Math.sin(t * 0.7 + i) * 10 + (hash(i * 4.3) - 0.5) * 46 * p;
    const fy = yc + dir * (14 + p * 44) + (hash(i * 6.1) - 0.5) * 28 * p;
    ctx.save();
    ctx.globalAlpha = 0.75 * (1 - p * 0.8);
    ctx.translate(fx, fy);
    ctx.rotate(hash(i * 2.3) * 6.28 + t * 0.4 * dir);
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#7fe9db';
    ctx.beginPath();
    ctx.moveTo(-9, -2.5);
    ctx.quadraticCurveTo(0, 1.5, 9, -2.5);
    ctx.stroke();
    ctx.strokeStyle = '#a78bfa';
    ctx.beginPath();
    ctx.moveTo(-9, 2.5);
    ctx.quadraticCurveTo(0, -1.5, 9, 2.5);
    ctx.stroke();
    ctx.restore();
  }
  // атакующие ROS
  if (dmg > 0.08) {
    const n = Math.min(7, 2 + Math.round(dmg * 6));
    for (let i = 0; i < n; i++) {
      const ax = cx0 + 20 + hash(i * 3.3 + 0.7) * (cx1 - cx0 - 40);
      const ay = yc + (hash(i * 4.9) - 0.5) * 34;
      const r = 10 + Math.abs(Math.sin(t * 1.6 + i * 1.2)) * 9;
      const px = ax + Math.cos(t * 1.2 + i * 2.1) * r;
      const py = ay + Math.sin(t * 1.5 + i * 1.6) * r * 0.6;
      glow(ctx, px, py, 9, '#ff6174', 0.4);
      ctx.fillStyle = '#ff8a65';
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // подписи и шкала повреждения
  const col = dmg < 0.08 ? '#86efac' : dmg < 0.3 ? '#ffd08a' : dmg < 0.62 ? '#ffb454' : '#ff7a8a';
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillStyle = col;
  ctx.fillText(dna.label, box.x + 16, box.y + box.h - 46, box.w - 92);
  ctx.font = `700 12.5px ${MONO}`;
  ctx.fillStyle = col;
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(dmg * 100)} %`, box.x + box.w - 16, box.y + box.h - 46);
  ctx.textAlign = 'left';
  ctx.font = `500 10px ${FONT}`;
  ctx.fillStyle = 'rgba(150,180,195,.85)';
  const causes = dna.causes && dna.causes.length ? `Причины: ${dna.causes.slice(0, 3).join(', ')}` : 'Повреждающие факторы не активны';
  ctx.fillText(causes, box.x + 16, box.y + box.h - 29, box.w - 32);
  ctx.restore();
  bar(ctx, box.x + 16, box.y + box.h - 15, box.w - 32, 6, dmg, '#3fe0c0', '#ff6174');
}

/* ── События ───────────────────────────────────────── */

function drawEventsPanel(ctx, box, profile, t) {
  panelBg(ctx, box);
  eyebrow(ctx, 'МОЛЕКУЛЯРНЫЕ СОБЫТИЯ', box.x + 16, box.y + 18);
  const pulse = 0.5 + 0.5 * Math.sin(t * 3);
  ctx.fillStyle = withAlpha('#3fe0c0', 0.4 + 0.5 * pulse);
  ctx.beginPath();
  ctx.arc(box.x + box.w - 18, box.y + 18, 3, 0, Math.PI * 2);
  ctx.fill();
  const events = profile.events || [];
  ctx.save();
  ctx.font = `500 11.5px ${FONT}`;
  const maxW = box.w - 40;
  let y = box.y + 38;
  const bottom = box.y + box.h - 10;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let i = 0; i < events.length && y < bottom - 12; i++) {
    const lines = wrapText(ctx, events[i], maxW, 2);
    const col = i === 0 ? '#7fe9db' : i === 1 ? '#c4b5fd' : '#dfeaf0';
    ctx.fillStyle = withAlpha(col, 0.92);
    ctx.beginPath();
    ctx.arc(box.x + 19, y + 6, 2.2, 0, Math.PI * 2);
    ctx.fill();
    for (const line of lines) {
      if (y > bottom - 12) break;
      ctx.fillText(line, box.x + 28, y);
      y += 14.5;
    }
    y += 3;
  }
  ctx.restore();
}

/* ── Сводка среды (правая верхняя панель) ──────────── */

function drawEnvPanel(ctx, box, profile, t) {
  const env = profile.env;
  panelBg(ctx, box);
  const isWater = env.kind === 'water';
  eyebrow(ctx, isWater ? 'ВОДОЁМ · ХИМИЧЕСКИЙ СОСТАВ' : 'ПОЧВА · СОРБЦИЯ И pH', box.x + 16, box.y + 18);
  const q = clamp(env.quality, 0, 100);
  const qCol = q >= 80 ? '#86efac' : q >= 55 ? '#ffd08a' : '#ff7a8a';
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillStyle = qCol;
  ctx.fillText(isWater ? 'Качество воды' : 'Качество почвы', box.x + 16, box.y + 44);
  ctx.textAlign = 'right';
  ctx.font = `700 13px ${MONO}`;
  ctx.fillText(`${Math.round(q)}/100`, box.x + box.w - 16, box.y + 44);
  ctx.restore();
  bar(ctx, box.x + 16, box.y + 56, box.w - 32, 6, q / 100, '#ff6174', '#3fe0c0');
  const rows = isWater
    ? [
      ['pH', env.ph.toFixed(2), clamp((env.ph - 3) / 6, 0, 1), env.ph < 6.5 || env.ph > 8.5 ? '#ff7a8a' : '#3fe0c0'],
      ['Кислород', `${env.o2.toFixed(1)} мг/л`, clamp(env.o2 / 10, 0, 1), env.o2 < 4 ? '#ff7a8a' : '#3fe0c0'],
      ['Щёлочность (ALK)', `${Math.round(env.alk)} мкМ-экв/л`, clamp(env.alk / 2500, 0, 1), '#7fb8ff'],
      ['Сорбировано Cd²⁺', `${Math.round(env.sorbed || 0)} мкМ`, clamp((env.sorbed || 0) / 50, 0, 1), '#ffb454'],
    ]
    : [
      ['pH почвенного раствора', env.ph.toFixed(2), clamp((env.ph - 3) / 5, 0, 1), env.ph < 5.5 ? '#ff7a8a' : '#3fe0c0'],
      ['Kd сорбции', `${Math.round(env.kd)} л/кг`, clamp(env.kd / 300, 0, 1), '#ffb454'],
      ['Подвижный Cd²⁺', `${env.cdDiss.toFixed(2)} мкМ`, clamp(env.cdDiss / 6, 0, 1), env.cdDiss > 0.5 ? '#ff7a8a' : '#3fe0c0'],
      ['Раствор / сорбция', `${Math.round(env.fDiss * 100)} / ${Math.round((1 - env.fDiss) * 100)} %`, clamp(env.fDiss, 0, 1), '#7fb8ff'],
    ];
  ctx.save();
  ctx.textBaseline = 'middle';
  rows.forEach(([label, value, frac, col], i) => {
    const y = box.y + 84 + i * 30;
    ctx.font = `500 10.5px ${FONT}`;
    ctx.fillStyle = 'rgba(165,195,210,.9)';
    ctx.textAlign = 'left';
    ctx.fillText(label, box.x + 16, y);
    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = col;
    ctx.textAlign = 'right';
    ctx.fillText(value, box.x + box.w - 16, y);
    bar(ctx, box.x + 16, y + 9, box.w - 32, 4, frac, withAlpha(col, 0.55), col);
  });
  ctx.restore();
}

/* ── Сцена для водоёма и почвы ────────────────────── */

function drawWaterMolecules(ctx, box, t) {
  for (let i = 0; i < 16; i++) {
    const x = box.x + 30 + ((hash(i * 3.1 + 0.5) * (box.w - 60) + Math.sin(t * 0.3 + i) * 20 + t * 4) % (box.w - 60) + (box.w - 60)) % (box.w - 60);
    const y = box.y + 50 + hash(i * 5.7 + 1.9) * 250 + Math.cos(t * 0.45 + i * 1.3) * 10;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#58c4dd';
    ctx.beginPath();
    ctx.arc(x, y, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bfefff';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(x + s * 4.4, y + s * 1.8, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawEnvScene(ctx, box, profile, state, t) {
  const env = profile.env;
  const isWater = env.kind === 'water';
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
  const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  if (isWater) {
    g.addColorStop(0, '#0b3a55');
    g.addColorStop(0.55, '#07283e');
    g.addColorStop(0.82, '#0a2233');
    g.addColorStop(1, '#2a2118');
  } else {
    g.addColorStop(0, '#1a140f');
    g.addColorStop(0.55, '#241a12');
    g.addColorStop(1, '#2f2116');
  }
  ctx.fillStyle = g;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  if (isWater) {
    // поверхность воды
    ctx.strokeStyle = 'rgba(127,233,255,.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = box.x; x <= box.x + box.w; x += 6) {
      const y = box.y + 46 + Math.sin(x * 0.045 + t * 1.2) * 3;
      if (x === box.x) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    eyebrow(ctx, 'ВОДОЁМ · МОЛЕКУЛЫ В РАСТВОРЕ', box.x + 14, box.y + 18);
    drawWaterMolecules(ctx, box, t);
    // донные отложения
    ctx.fillStyle = 'rgba(70,52,32,.85)';
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + box.h);
    for (let x = box.x; x <= box.x + box.w; x += 20) {
      ctx.lineTo(x, box.y + box.h - 34 - Math.sin(x * 0.05 + 1) * 6 - hash(x) * 6);
    }
    ctx.lineTo(box.x + box.w, box.y + box.h);
    ctx.closePath();
    ctx.fill();
    // кислородные пузыри
    const nO2 = clamp(Math.round(env.o2), 0, 8);
    for (let k = 0; k < nO2; k++) {
      const p = (t * 0.16 + hash(k * 3.3)) % 1;
      bubble(ctx, box.x + 40 + hash(k * 7.7 + 1) * (box.w - 80), box.y + box.h - 60 - p * (box.h - 130), 3 + hash(k) * 2.5, 0.55 * (1 - p * 0.6));
    }
    // сорбированный Cd²⁺ на дне
    if ((env.sorbed || 0) > 0.5) {
      for (let k = 0; k < Math.min(5, Math.round(env.sorbed / 8) + 1); k++) {
        drawToken(ctx, box.x + 60 + k * 44, box.y + box.h - 38 - hash(k * 2.1) * 8, 'Cd²⁺', '#fbbf24', { scale: 0.8, alpha: 0.85 });
      }
    }
  } else {
    eyebrow(ctx, 'ПОЧВА · ГУМУС И ПОЧВЕННЫЙ РАСТВОР', box.x + 14, box.y + 18);
    // гумусовые агрегаты
    for (let k = 0; k < 9; k++) {
      const hx = box.x + 40 + hash(k * 4.1 + 0.6) * (box.w - 80);
      const hy = box.y + 90 + hash(k * 2.3 + 1.8) * (box.h - 150);
      const rr = 20 + hash(k * 5.5) * 16;
      ctx.fillStyle = 'rgba(74,53,34,.55)';
      ctx.strokeStyle = 'rgba(160,120,80,.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(hx, hy, rr, rr * 0.72, hash(k) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // сорбированные молекулы на поверхности гумуса
      const pol = env.pollutants[k % Math.max(1, env.pollutants.length)];
      if (pol && (1 - env.fDiss) > 0.2) {
        drawToken(ctx, hx - rr * 0.4 + Math.sin(t * 0.6 + k) * 2, hy - rr * 0.5, pol.label, pol.color, { scale: 0.72, alpha: 0.75 * clamp(1 - env.fDiss + 0.3, 0, 1) });
      }
    }
    // корень растения справа
    ctx.strokeStyle = 'rgba(120,200,120,.45)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [[box.x + box.w - 26, box.y + box.h, box.x + box.w - 120, box.y + box.h - 250], [box.x + box.w - 70, box.y + box.h - 100, box.x + box.w - 150, box.y + box.h - 190], [box.x + box.w - 54, box.y + box.h - 60, box.x + box.w - 26, box.y + box.h - 170]]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 + 14, (y0 + y1) / 2, x1, y1);
      ctx.stroke();
    }
  }
  // молекулы-загрязнители: дрейфуют, периодически распадаются/реагируют
  env.pollutants.forEach((p, i) => {
    const n = p.conc > 100 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const seed = i * 6.1 + k * 3.3 + 1.1;
      const x = box.x + 44 + hash(seed * 1.7) * (box.w - 88);
      const y = box.y + 70 + hash(seed * 2.9) * (box.h - 160);
      const dx = Math.sin(t * (0.35 + hash(seed) * 0.3) + seed) * 18;
      const dy = Math.cos(t * 0.3 + seed * 1.7) * 10;
      const react = (t * 0.22 + hash(seed * 3.1)) % 1;
      ctx.save();
      ctx.globalAlpha = react > 0.86 ? 0.35 : 0.92;
      drawToken(ctx, x + dx, y + dy, p.label, p.color, { scale: 0.86, glow: 0.3 });
      ctx.restore();
      if (react > 0.86) {
        const q = (react - 0.86) / 0.14;
        for (let s = 0; s < 3; s++) {
          const a = s * 2.1 + i;
          ctx.fillStyle = withAlpha(p.color, 0.8 * (1 - q));
          ctx.beginPath();
          ctx.arc(x + dx + Math.cos(a) * (8 + q * 16), y + dy + Math.sin(a) * (6 + q * 12), 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });
  // ионы кислотности / щёлочности
  if (env.ph < 6.5) {
    const n = env.ph < 4 ? 6 : 3;
    for (let k = 0; k < n; k++) {
      const x = box.x + 50 + hash(k * 4.9 + 2.2) * (box.w - 100);
      const y = box.y + 80 + hash(k * 3.3 + 0.7) * (box.h - 170);
      drawToken(ctx, x + Math.sin(t * 0.7 + k) * 10, y + Math.cos(t * 0.5 + k) * 8, 'H⁺', '#ff8a95', { scale: 0.8, glow: 0.3 });
    }
  } else if (env.ph > 8.2) {
    for (let k = 0; k < 3; k++) {
      const x = box.x + 60 + hash(k * 4.9 + 2.2) * (box.w - 120);
      const y = box.y + 80 + hash(k * 3.3 + 0.7) * (box.h - 170);
      drawToken(ctx, x + Math.sin(t * 0.7 + k) * 10, y + Math.cos(t * 0.5 + k) * 8, 'OH⁻', '#7fb8ff', { scale: 0.8, glow: 0.3 });
    }
  }
  ctx.restore();
}

export { drawDnaPanel, drawEventsPanel, drawEnvPanel, drawEnvScene, wrapText };
