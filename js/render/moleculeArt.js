/**
 * Молекулярная сцена: фосфолипидный бислой, клеточная стенка, белки-мишени (каналы, рецепторы,
 * насосы, ферменты, рибосомы, ФС II), лиганды, лизис мембраны, утечка содержимого и ROS.
 * Рисует в логическом прямоугольнике box (используется диалогом «Молекулярный уровень»).
 */
import { clamp } from '../sim/kinetics.js';
import { CHEMICALS } from '../data/chemicals.js';
import { withAlpha, glow, hash } from './drawKit.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';

const KIND_HEAD = {
  erythrocyte: '#ff8fa3', vessel: '#ff9fb3', bacteria: '#5fe0d0', yeast: '#b6e36b', plant: '#4ade80', cell: '#6fd6e8',
};
const SHORT_SUB = {
  'этанол': 'EtOH', 'ацетальдегид': 'AcAl', 'ацетат': 'Ac⁻', 'парацетамол': 'APAP', 'NAPQI': 'NAPQI',
  'O₂': 'O₂', 'O₂Hb': 'O₂Hb', 'MetHb': 'MetHb', 'Hb': 'Hb', 'глюкоза': 'Glc', 'этанол + CO₂': 'EtOH',
  'NO₃⁻': 'NO₃⁻', 'аминокислоты': 'АК', 'арахидоновая кислота': 'АК', 'простагландины': 'PG', 'ампициллин': 'Amp', 'гидролизат': '–',
};

/** Плашка-токен молекулы (лиганд, ион, метаболит). */
export function drawToken(ctx, x, y, label, color, opts = {}) {
  const scale = opts.scale ?? 1;
  const fs = 9.5 * scale;
  ctx.save();
  ctx.font = `700 ${fs}px ${MONO}`;
  const tw = ctx.measureText(label).width;
  const w = Math.max(20 * scale, tw + 11 * scale);
  const h = 15.5 * scale;
  ctx.globalAlpha = clamp(opts.alpha ?? 1, 0, 1);
  if (opts.glow) glow(ctx, x, y, w * 0.9 + 9, color, 0.32 * (opts.glow === true ? 1 : opts.glow));
  ctx.fillStyle = withAlpha(color, 0.94);
  ctx.strokeStyle = opts.ring || 'rgba(5,15,23,.8)';
  ctx.lineWidth = opts.ring ? 2 : 1;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#051019';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.6);
  ctx.restore();
  return w;
}

function tinyLabel(ctx, text, x, y, color, maxW, size = 10.5, weight = 600, align = 'center') {
  ctx.save();
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y, maxW);
  ctx.restore();
}

function driftToken(ctx, x, y, label, color, t, k, opts = {}) {
  const dx = Math.sin(t * (0.35 + hash(k * 3.3) * 0.4) + k * 2.1) * 14;
  const dy = Math.cos(t * (0.3 + hash(k * 1.7) * 0.35) + k * 1.3) * 8;
  ctx.save();
  ctx.translate(x + dx, y + dy);
  ctx.rotate(Math.sin(t * 0.5 + k) * 0.08);
  drawToken(ctx, 0, 0, label, color, { scale: 0.86, alpha: 0.86, ...opts });
  ctx.restore();
}

/* ── Слой мембраны и среды ─────────────────────────── */

function drawBackground(ctx, box, mem) {
  const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  g.addColorStop(0, 'rgba(8,24,38,.92)');
  g.addColorStop(0.32, 'rgba(7,22,34,.82)');
  g.addColorStop(0.36, 'rgba(12,30,42,.92)');
  g.addColorStop(1, 'rgba(6,18,28,.95)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(126,180,200,.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const ves = mem.kind === 'vessel';
  tinyLabel(ctx, ves ? 'ПРОСВЕТ СОСУДА' : 'ВНЕКЛЕТОЧНАЯ СРЕДА', box.x + 14, box.y + 16, 'rgba(150,185,205,.72)', 250, 9.5, 700, 'left');
  tinyLabel(ctx, ves ? 'ЭНДОТЕЛИЙ → ГЛАДКАЯ МЫШЦА' : 'ЦИТОПЛАЗМА', box.x + 14, box.y + box.h - 14, 'rgba(150,185,205,.72)', 250, 9.5, 700, 'left');
}

function drawMediumTokens(ctx, box, state, t) {
  const m = state.medium || {};
  const chosen = [];
  for (const c of CHEMICALS) {
    if (c.id === 'water' || c.id === 'glucose') continue;
    const conc = m[c.id] || 0;
    if (conc > 0.05) chosen.push({ id: c.id, label: c.short, color: c.color, conc });
  }
  chosen.sort((a, b) => b.conc - a.conc);
  chosen.slice(0, 6).forEach((c, i) => {
    const n = c.conc > 100 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const seed = i * 5.3 + k * 2.9 + 1.7;
      const x = box.x + 48 + hash(seed * 1.3) * (box.w - 96);
      const y = box.y + 34 + hash(seed * 2.7) * 86;
      driftToken(ctx, x, y, c.label, c.color, t * 0.8, seed);
    }
  });
}

function drawLipid(ctx, x, yHead, dir, headCol, tailCol, t, i, ox) {
  const r = 7.2;
  const jitter = Math.sin(t * 1.5 + i * 0.63 + (dir < 0 ? 1.7 : 0)) * 1.1;
  const hx = x + jitter;
  ctx.strokeStyle = tailCol;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(hx + s * 2.6, yHead + dir * r);
    const wob = Math.sin(t * 1.9 + i * 0.8 + s) * (ox ? 2.6 : 1.1);
    ctx.quadraticCurveTo(hx + s * (4.2 + wob), yHead + dir * (r + 9), hx + s * (2.6 + wob * 0.6), yHead + dir * (r + 18));
    ctx.stroke();
  }
  if (ox) glow(ctx, hx, yHead, 15, '#ff6174', 0.35);
  ctx.fillStyle = headCol;
  ctx.beginPath();
  ctx.arc(hx, yHead, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.beginPath();
  ctx.arc(hx - 2.2, yHead - 2.2, 2.1, 0, Math.PI * 2);
  ctx.fill();
}

function drawWall(ctx, box, top, mem, t) {
  const kind = mem.kind;
  if (kind !== 'bacteria' && kind !== 'yeast' && kind !== 'plant' && mem.wall <= 0.01) return;
  const x0 = box.x + 14;
  const x1 = box.x + box.w - 14;
  const y = top - 17;
  const col = kind === 'bacteria' ? '#2dd4bf' : kind === 'yeast' ? '#d9c27a' : '#4ade80';
  const dmg = clamp(mem.wallDamage ?? mem.wall ?? 0, 0, 1);
  const n = Math.floor((x1 - x0) / 15);
  for (let i = 0; i < n; i++) {
    const x = x0 + i * 15 + 3;
    const broken = hash(i * 5.7 + 2.3) < dmg * 0.85;
    if (broken) {
      if (hash(i * 2.1) < 0.55) {
        const p = (t * 0.3 + hash(i * 3.3)) % 1;
        ctx.fillStyle = withAlpha(col, 0.5 * (1 - p));
        ctx.beginPath();
        ctx.roundRect(x + Math.sin(t + i) * 6 - 4, y - 4 - p * 34, 10, 5, 2);
        ctx.fill();
      }
      continue;
    }
    ctx.fillStyle = withAlpha(col, 0.42);
    ctx.strokeStyle = withAlpha(col, 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (kind === 'bacteria') {
      ctx.roundRect(x, y, 12, 6, 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'plant') {
      ctx.moveTo(x, y + 5);
      ctx.lineTo(x + 12, y + 1);
      ctx.lineTo(x + 12, y + 5);
      ctx.lineTo(x, y + 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.arc(x + 6, y + 4, 4.5, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 1, y + 4, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawRbcLumen(ctx, box, t) {
  for (let k = 0; k < 6; k++) {
    const dir = k % 2 ? 1 : -1;
    const x = box.x + 30 + ((hash(k * 3.1 + 0.7) * (box.w - 60) + dir * t * (10 + k * 2)) % (box.w - 60) + (box.w - 60)) % (box.w - 60);
    const y = box.y + 44 + hash(k * 1.9 + 2.2) * 84;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 0.6 + k) * 0.25);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
    g.addColorStop(0, 'rgba(255,120,140,.25)');
    g.addColorStop(0.6, 'rgba(255,93,108,.85)');
    g.addColorStop(1, 'rgba(180,40,60,.9)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,20,40,.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/* ── Белки-мишени ──────────────────────────────────── */

function drawChannel(ctx, x, top, bandH, tg, t, idx) {
  const occ = clamp(tg.occ || 0, 0, 1);
  const blocked = Boolean(tg.blocked) && occ > 0.2;
  const col = blocked ? '#ff6174' : '#8fd8e6';
  const ionCol = tg.ionColor || '#7fe9ff';
  const cy = top + bandH / 2;
  ctx.save();
  // ионный канал: две «стойки» с порой
  ctx.fillStyle = 'rgba(20,48,66,.96)';
  ctx.strokeStyle = withAlpha(col, 0.85);
  ctx.lineWidth = 1.4;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(x + s * 13 - 6, top - 10, 12, bandH + 20, 5);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = blocked ? 'rgba(255,97,116,.14)' : withAlpha(ionCol, 0.06 + 0.08 * clamp(tg.flow || 0, 0, 1));
  ctx.fillRect(x - 7, top - 8, 14, bandH + 16);
  // поток ионов
  if (!blocked && (tg.flow || 0) > 0.05) {
    const n = 2 + Math.round(clamp(tg.flow, 0, 1) * 3);
    for (let k = 0; k < n; k++) {
      const p = (t * (0.45 + 0.5 * tg.flow) + k / n + hash(idx * 3.1)) % 1;
      const iy = top - 22 + p * (bandH + 44);
      const ix = x + Math.sin(t * 3 + k * 2 + idx) * 2.2;
      const a = Math.sin(Math.PI * p) * 0.95;
      glow(ctx, ix, iy, 10, ionCol, 0.4 * a);
      ctx.fillStyle = withAlpha(ionCol, a);
      ctx.beginPath();
      ctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = withAlpha(ionCol, 0.85);
    ctx.font = `700 8.5px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tg.ion || '', x + 24, top + 12, 34);
  }
  // лиганд: активатор сбоку или блокатор-пробка в поре
  if (tg.ligand && occ > 0.06) {
    if (blocked) {
      glow(ctx, x, cy, 26, '#ff6174', 0.35 + 0.1 * Math.sin(t * 4 + idx));
      drawToken(ctx, x, cy + Math.sin(t * 3 + idx) * 1.5, tg.ligand.label, tg.ligand.color, { scale: 0.9, glow: 0.5, ring: '#ff6174' });
    } else {
      const ty = top - 20 - Math.abs(Math.sin(t * 1.3 + idx)) * 2.5;
      drawToken(ctx, x + 25, ty, tg.ligand.label, tg.ligand.color, { scale: 0.84, glow: 0.6 });
      ctx.strokeStyle = withAlpha(tg.ligand.color, 0.55);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + 18, top - 7);
      ctx.quadraticCurveTo(x + 22, top - 4, x + 17, top);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawReceptor(ctx, x, top, bandH, tg, t, idx) {
  const occ = clamp(tg.occ || 0, 0, 1);
  const blocked = Boolean(tg.blocked) && occ > 0.2 && tg.ligand;
  const col = blocked ? '#ff6174' : '#9fd7e8';
  ctx.save();
  // «чаша» рецептора на мембране + ножка
  ctx.fillStyle = 'rgba(20,48,66,.96)';
  ctx.strokeStyle = withAlpha(col, 0.85);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x - 5, top - 2, 10, bandH + 4, 4);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x - 21, top - 26, 42, 26, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(5,16,26,.92)';
  ctx.beginPath();
  ctx.arc(x, top - 14, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = withAlpha(col, 0.6);
  ctx.stroke();
  // активация вниз (в цитоплазму)
  if (!blocked && (tg.flow || 0) > 0.06) {
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.8 + k / 3) % 1;
      glow(ctx, x, top + 14 + p * 36, 9, '#7ff0e0', 0.35 * (1 - p));
      ctx.fillStyle = withAlpha('#7ff0e0', 0.75 * (1 - p));
      ctx.beginPath();
      ctx.arc(x + Math.sin(t * 2 + k) * 4, top + 14 + p * 36, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (blocked) glow(ctx, x, top - 16, 30, '#ff6174', 0.32 + 0.08 * Math.sin(t * 4 + idx));
  if (tg.ligand && occ > 0.06) {
    const ty = top - 34 - Math.abs(Math.sin(t * 1.2 + idx)) * 2.5;
    drawToken(ctx, x, ty, tg.ligand.label, tg.ligand.color, { scale: 0.86, glow: 0.6, ring: blocked ? '#ff6174' : undefined });
    ctx.strokeStyle = withAlpha(tg.ligand.color, 0.6);
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x, ty + 8);
    ctx.lineTo(x, top - 20);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawPump(ctx, x, top, bandH, tg, t, idx) {
  const occ = clamp(tg.occ || 0, 0, 1);
  const blocked = Boolean(tg.blocked) && (occ > 0.2 || (tg.blocked && tg.ligand));
  const col = blocked ? '#ff6174' : '#ffd08a';
  const cy = top + bandH / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(20,48,66,.96)';
  ctx.strokeStyle = withAlpha(col, 0.85);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x - 18, top - 8, 36, bandH + 16, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = withAlpha(col, 0.75);
  ctx.font = `700 8.5px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ATP', x, cy + 22);
  if (!blocked && (tg.flow || 0) > 0.08) {
    for (let k = 0; k < 4; k++) {
      const p = (t * 0.55 + k / 4 + hash(idx)) % 1;
      const s = k % 2 ? 1 : -1;
      const px = x + s * 24;
      const py = s > 0 ? top + bandH + 18 - p * 36 : top - 20 + p * 36;
      glow(ctx, px, py, 8, s > 0 ? '#ffd08a' : '#7fe9ff', 0.3 * Math.sin(Math.PI * p));
      ctx.fillStyle = withAlpha(s > 0 ? '#ffd08a' : '#7fe9ff', 0.85 * Math.sin(Math.PI * p));
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (tg.ligand && occ > 0.03) {
    if (blocked) {
      glow(ctx, x, cy, 26, '#ff6174', 0.32);
      drawToken(ctx, x, cy, tg.ligand.label, tg.ligand.color, { scale: 0.86, glow: 0.45, ring: '#ff6174' });
    } else {
      drawToken(ctx, x + 26, top - 18, tg.ligand.label, tg.ligand.color, { scale: 0.82, glow: 0.5 });
    }
  }
  ctx.restore();
}

function drawMembraneEnzyme(ctx, x, top, tg, t, idx) {
  const occ = clamp(tg.occ || 0, 0, 1);
  const blocked = Boolean(tg.blocked) && occ > 0.2;
  const col = blocked ? '#ff6174' : '#9fe8d8';
  const y = top - 14;
  ctx.save();
  if (tg.kind === 'psii') {
    // фотосистема II: золотистые лучи света и поток электронов
    if (!blocked) {
      ctx.strokeStyle = withAlpha('#ffe08a', 0.35 + 0.15 * Math.sin(t * 2.2));
      ctx.lineWidth = 1.4;
      for (let k = 0; k < 4; k++) {
        const a = -2.5 + k * 0.33 + Math.sin(t * 0.7 + k) * 0.05;
        ctx.beginPath();
        ctx.moveTo(x - 42 + k * 18, top - 60);
        ctx.lineTo(x - 26 + k * 12, top - 36);
        ctx.stroke();
      }
    }
    glow(ctx, x, y, 30, blocked ? '#ff6174' : '#ffd08a', 0.25);
  }
  ctx.fillStyle = 'rgba(20,48,66,.97)';
  ctx.strokeStyle = withAlpha(col, 0.9);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 20, 0.35, Math.PI * 2 - 0.35);
  ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (tg.kind === 'psii' && !blocked && (tg.flow || 0) > 0.08) {
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.7 + k / 3) % 1;
      glow(ctx, x + 22 + p * 50, top + 10 + p * 26, 8, '#ffe08a', 0.4 * (1 - p));
      ctx.fillStyle = withAlpha('#ffe08a', 0.85 * (1 - p));
      ctx.beginPath();
      ctx.arc(x + 22 + p * 50, top + 10 + p * 26, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // продукты ферментной реакции (для AChE/PBP)
  if (!blocked && tg.kind !== 'psii' && (tg.flow || 0) > 0.08) {
    for (let k = 0; k < 2; k++) {
      const p = (t * 0.55 + k * 0.5 + hash(idx)) % 1;
      const px = x + 18 + p * 26;
      const py = y - 16 - p * 22;
      glow(ctx, px, py, 8, '#7ff0e0', 0.35 * (1 - p));
      ctx.fillStyle = withAlpha('#7ff0e0', 0.85 * (1 - p));
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (blocked) glow(ctx, x, y, 32, '#ff6174', 0.3 + 0.08 * Math.sin(t * 4 + idx));
  if (tg.ligand && occ > 0.06) {
    drawToken(ctx, x + 2, y - 34 - Math.abs(Math.sin(t * 1.25 + idx)) * 2, tg.ligand.label, tg.ligand.color, { scale: 0.84, glow: 0.5, ring: blocked ? '#ff6174' : undefined });
  }
  if (tg.antidote) {
    const ax = x - 40 + Math.sin(t * 1.1 + idx) * 3;
    const ay = y - 26 + Math.cos(t * 0.9 + idx) * 3;
    const active = !blocked || occ < 0.2;
    glow(ctx, x, y, 34 + 4 * Math.sin(t * 5), '#86efac', active ? 0.28 : 0.14);
    drawToken(ctx, ax, ay, tg.antidote.label, tg.antidote.color, { scale: 0.86, glow: 0.7, ring: '#86efac' });
    ctx.strokeStyle = withAlpha('#86efac', 0.65);
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(ax + 14, ay + 6);
    ctx.quadraticCurveTo(x - 12, y - 20, x - 6, y - 6);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawCytoTarget(ctx, x, y, tg, t, idx) {
  const occ = clamp(tg.occ || 0, 0, 1);
  const blocked = Boolean(tg.blocked) && occ > 0.2;
  const col = blocked ? '#ff6174' : '#9fe8d8';
  ctx.save();
  if (tg.kind === 'ribosome') {
    // рибосома 30S/50S и мРНК
    ctx.fillStyle = 'rgba(36,30,64,.96)';
    ctx.strokeStyle = withAlpha(col, 0.85);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(x, y - 8, 22, 13, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y + 11, 26, 15, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(180,200,215,.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 44, y + 30);
    ctx.quadraticCurveTo(x, y + 22, x + 46, y + 32);
    ctx.stroke();
    if (!blocked && (tg.flow || 0) > 0.06) {
      for (let k = 0; k < 3; k++) {
        const p = (t * 0.6 + k / 3 + hash(idx)) % 1;
        const px = x - 40 + p * 80;
        const py = y + 30 - Math.sin(p * Math.PI) * 6;
        glow(ctx, px, py, 8, '#ffe08a', 0.35 * Math.sin(Math.PI * p));
        ctx.fillStyle = withAlpha('#ffe08a', 0.9 * Math.sin(Math.PI * p));
        ctx.beginPath();
        ctx.arc(px, py, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (blocked) glow(ctx, x, y, 34, '#ff6174', 0.28 + 0.08 * Math.sin(t * 4 + idx));
    if (tg.ligand && occ > 0.06) {
      drawToken(ctx, x + 24, y - 24 - Math.abs(Math.sin(t * 1.2 + idx)) * 2, tg.ligand.label, tg.ligand.color, { scale: 0.84, glow: 0.5, ring: blocked ? '#ff6174' : undefined });
    }
    ctx.restore();
    tinyLabel(ctx, tg.name, x, y + 52, blocked ? '#ff9aa6' : 'rgba(190,225,235,.9)', 150, 10, 600);
    return;
  }
  // фермент/переносчик: «пакман» с активным центром
  ctx.fillStyle = 'rgba(20,48,66,.97)';
  ctx.strokeStyle = withAlpha(col, 0.9);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 22, 0.42, Math.PI * 2 - 0.42);
  ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = withAlpha(col, 0.22);
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, Math.PI * 2);
  ctx.fill();
  // субстрат → продукт
  if (!blocked && (tg.flow || 0) > 0.08 && (tg.substrate || tg.product)) {
    for (let k = 0; k < 2; k++) {
      const p = (t * 0.42 + k * 0.5 + hash(idx * 2.3)) % 1;
      const sCol = tg.ligand ? tg.ligand.color : '#7fe9db';
      if (p < 0.45) {
        const px = x - 52 + (p / 0.45) * 40;
        const py = y - 6 - p * 10;
        ctx.fillStyle = withAlpha(sCol, 0.4 + p);
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const q = (p - 0.45) / 0.55;
        const px = x + 22 + q * 44;
        const py = y + 4 + q * 12;
        glow(ctx, px, py, 9, '#ffd08a', 0.35 * (1 - q));
        ctx.fillStyle = withAlpha('#ffd08a', 0.4 + q * 0.6);
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (blocked) glow(ctx, x, y, 34, '#ff6174', 0.3 + 0.08 * Math.sin(t * 4 + idx));
  if (tg.ligand && occ > 0.06) {
    const lx = blocked ? x + 28 : x + 26;
    const ly = y - (blocked ? 2 : 20) - (blocked ? 0 : Math.abs(Math.sin(t * 1.2 + idx)) * 2.5);
    drawToken(ctx, lx, ly, tg.ligand.label, tg.ligand.color, { scale: 0.86, glow: 0.55, ring: blocked ? '#ff6174' : undefined });
  }
  ctx.restore();
  tinyLabel(ctx, tg.name, x, y + 38, blocked ? '#ff9aa6' : 'rgba(190,225,235,.92)', 176, 10, 600);
  if (tg.note) tinyLabel(ctx, tg.note, x, y + 52, 'rgba(140,175,190,.85)', 176, 9.5, 500);
}

function drawTargets(ctx, box, profile, t) {
  const top = box.y + 150;
  const bandH = 60;
  const x0 = box.x + 46;
  const x1 = box.x + box.w - 46;
  const memT = profile.targets.filter((tg) => tg.place === 'membrane');
  memT.forEach((tg, i) => {
    const x = x0 + ((i + 0.5) / memT.length) * (x1 - x0);
    if (tg.kind === 'channel') drawChannel(ctx, x, top, bandH, tg, t, i);
    else if (tg.kind === 'receptor') drawReceptor(ctx, x, top, bandH, tg, t, i);
    else if (tg.kind === 'pump') drawPump(ctx, x, top, bandH, tg, t, i);
    else drawMembraneEnzyme(ctx, x, top, tg, t, i);
    const occ = clamp(tg.occ || 0, 0, 1);
    const col = tg.blocked && occ > 0.2 ? '#ff9aa6' : 'rgba(190,225,235,.92)';
    tinyLabel(ctx, tg.name, x, top + bandH + 30, col, Math.max(84, (x1 - x0) / memT.length - 6), 10, 600);
    if (occ > 0.08) tinyLabel(ctx, `${Math.round(occ * 100)} %${tg.blocked ? ' · блокада' : ''}`, x, top + bandH + 44, tg.blocked ? '#ff7a8a' : '#86efac', 110, 9, 600);
  });
  const cyT = profile.targets.filter((tg) => tg.place === 'cyto');
  if (!cyT.length) return;
  const cytoTop = top + bandH + 62;
  const cytoH = box.y + box.h - 14 - cytoTop;
  const cols = cyT.length === 1 ? 1 : 2;
  const rows = Math.ceil(cyT.length / cols);
  cyT.forEach((tg, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = box.x + box.w * (cols === 1 ? 0.5 : (col === 0 ? 0.3 : 0.7));
    const y = cytoTop + 34 + ((row + 0.5) / rows) * (cytoH - 52);
    drawCytoTarget(ctx, x, y, tg, t, i);
  });
}

function drawDamageFx(ctx, box, mem, t) {
  const top = box.y + 150;
  const bandH = 60;
  const x0 = box.x + 14;
  const x1 = box.x + box.w - 14;
  const integ = clamp(mem.integrity, 0, 1);
  const stress = clamp(mem.stress, 0, 1);
  // ROS-атака на мембрану
  if (stress > 0.22) {
    const n = Math.min(9, Math.round(stress * 8));
    for (let k = 0; k < n; k++) {
      const rx = x0 + ((hash(k * 4.3 + 1.1) * (x1 - x0) + t * (16 + k * 3)) % (x1 - x0));
      const ry = top - 8 - Math.abs(Math.sin(t * 1.8 + k * 1.3)) * (16 + hash(k) * 20);
      glow(ctx, rx, ry, 11, '#ff6174', 0.45);
      ctx.fillStyle = '#ff8a65';
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, Math.PI * 2);
      ctx.fill();
      if (k < 3) {
        ctx.fillStyle = 'rgba(255,170,140,.85)';
        ctx.font = `700 7.5px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(k % 2 ? '•OH' : 'H₂O₂', rx, ry - 8);
      }
    }
  }
  // пузыри-выпячивания (блёббинг) при стрессе
  if (stress > 0.42 && integ > 0.05) {
    const n = stress > 0.7 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const bx = x0 + (0.18 + 0.3 * k + hash(k * 3.7) * 0.1) * (x1 - x0);
      const r = 13 + hash(k * 2.1) * 9 + Math.sin(t * 1.6 + k) * 1.8;
      ctx.fillStyle = 'rgba(255,120,130,.10)';
      ctx.strokeStyle = withAlpha('#ff8a95', 0.55 + 0.15 * Math.sin(t * 2 + k));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, top + 12, r, Math.PI, 0);
      ctx.stroke();
      ctx.fill();
    }
  }
  // утечка содержимого цитоплазмы через повреждения
  if (integ < 0.84) {
    const n = Math.round((1 - integ) * 12);
    const label = mem.kind === 'erythrocyte' ? 'Hb' : mem.kind === 'bacteria' ? 'K⁺' : mem.kind === 'plant' ? 'K⁺' : 'K⁺';
    const col = mem.kind === 'erythrocyte' ? '#ff6174' : '#7fe9ff';
    for (let k = 0; k < n; k++) {
      const p = (t * 0.38 + hash(k * 5.1 + 0.9)) % 1;
      const lx = x0 + hash(k * 7.3 + 2.1) * (x1 - x0) + Math.sin(t * 0.9 + k) * 6;
      const ly = top + 34 - p * 128;
      const a = Math.sin(Math.PI * Math.min(1, p * 1.06)) * 0.9;
      if (a < 0.05) continue;
      drawToken(ctx, lx, ly, k % 3 === 1 && mem.kind !== 'erythrocyte' ? 'ATP' : label, k % 3 === 1 && mem.kind !== 'erythrocyte' ? '#ffd08a' : col, { scale: 0.78, alpha: a });
    }
  }
  // подпись состояния мембраны
  ctx.save();
  ctx.font = `700 10.5px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const col = integ < 0.5 || stress > 0.7 ? '#ff8a95' : stress > 0.3 ? '#ffcf8a' : 'rgba(160,205,220,.85)';
  ctx.fillStyle = col;
  ctx.fillText(mem.label, box.x + 14, box.y + box.h - 30);
  ctx.restore();
}

/**
 * Отрисовать клеточную молекулярную сцену: среда, стенка, мембрана, белки, повреждения.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,w:number,h:number}} box
 * @param {object} profile молекулярный профиль (js/sim/molecular.js)
 * @param {object} state состояние камеры
 * @param {number} t время анимации, с
 */
export function drawCellScene(ctx, box, profile, state, t) {
  const mem = profile.membrane || { kind: 'cell', integrity: 1, stress: 0, wall: 0, wallDamage: 0, label: 'Мембрана цела' };
  const top = box.y + 150;
  const bandH = 60;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
  drawBackground(ctx, box, mem);
  if (mem.kind === 'vessel') drawRbcLumen(ctx, box, t);
  drawMediumTokens(ctx, box, state, t);

  const x0 = box.x + 14;
  const x1 = box.x + box.w - 14;
  const integ = clamp(mem.integrity, 0, 1);
  const stress = clamp(mem.stress, 0, 1);
  drawWall(ctx, box, top, mem, t);

  // фосфолипидный бислой: головки наружу, хвосты внутрь; при повреждении липиды отрываются
  const headBase = KIND_HEAD[mem.kind] || KIND_HEAD.cell;
  const pGone = clamp((1 - integ) * 0.8, 0, 0.82);
  const step = 15.5;
  const n = Math.floor((x1 - x0 - 12) / step);
  for (let leaf = 0; leaf < 2; leaf++) {
    const yHead = leaf === 0 ? top + 8 : top + bandH - 8;
    const dir = leaf === 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const x = x0 + 8 + i * step;
      const gone = hash(i * 9.1 + leaf * 4.7 + 1.3) < pGone;
      if (gone) {
        // оторванный липид дрейфует в среде
        const p = (t * 0.12 + hash(i * 3.1 + leaf) * 1.4) % 1;
        const fx = x + Math.sin(t * 0.5 + i + leaf * 2) * 12;
        const fy = (leaf === 0 ? top - 16 : top + bandH + 16) + (leaf === 0 ? -1 : 1) * p * 44;
        ctx.save();
        ctx.globalAlpha = 0.45 * (1 - p);
        ctx.translate(fx, fy);
        ctx.rotate(Math.sin(t * 0.6 + i) * 0.9);
        drawLipid(ctx, 0, 0, dir, withAlpha(headBase, 0.8), withAlpha(headBase, 0.55), t, i, false);
        ctx.restore();
        continue;
      }
      const ox = hash(i * 5.3 + leaf * 2.9) < stress * 0.85;
      const headCol = ox ? '#ff8a65' : headBase;
      const tailCol = ox ? withAlpha('#ff6174', 0.8) : withAlpha(headBase, 0.55);
      drawLipid(ctx, x, yHead, dir, headCol, tailCol, t, i + leaf * 31, ox);
    }
  }
  // тонкая линия гидрофобной середины
  ctx.strokeStyle = 'rgba(180,225,235,.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, top + bandH / 2);
  ctx.lineTo(x1, top + bandH / 2);
  ctx.stroke();

  drawTargets(ctx, box, profile, t);
  drawDamageFx(ctx, box, mem, t);
  ctx.restore();
}
