/** Примитивы для рисования на сцене: цвета, хэш-позиции, пузырьки, молекулы. */
import { CHEMICALS } from '../data/chemicals.js';
import { clamp } from '../sim/kinetics.js';

const cache = new Map();

export function rgb(hex) {
  let c = cache.get(hex);
  if (c) return c;
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
  const n = parseInt(h, 16);
  c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  cache.set(hex, c);
  return c;
}

/** Смешать два hex-цвета: t = 0 → a, t = 1 → b. Возвращает hex. */
export function mix(a, b, t) {
  const A = rgb(a);
  const B = rgb(b);
  const k = clamp(t, 0, 1);
  const to = (i) => Math.round(A[i] + (B[i] - A[i]) * k).toString(16).padStart(2, '0');
  return `#${to(0)}${to(1)}${to(2)}`;
}

export function withAlpha(hex, alpha) {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}

/** Детерминированная псевдослучайная величина 0..1. */
export function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function glow(ctx, x, y, r, hex, alpha = 0.3) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, withAlpha(hex, alpha));
  g.addColorStop(1, withAlpha(hex, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function bubble(ctx, x, y, r, alpha, stroke = '#bfefff') {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.3;
  ctx.fillStyle = 'rgba(190,235,255,.08)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.32, Math.PI * 0.9, Math.PI * 1.7);
  ctx.stroke();
  ctx.restore();
}

/**
 * Молекулы веществ в среде камеры: количество точек растёт логарифмически с концентрацией.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,w:number,h:number}} box
 * @param {{medium: Record<string, number>}} state
 * @param {number} t — время в секундах (для дрейфа)
 */
export function drawParticles(ctx, box, state, t, opts = {}) {
  const medium = state.medium;
  if (!medium) return;
  const maxCount = opts.max || 26;
  const perChem = opts.perChem || 8;
  let drawn = 0;
  for (let ci = 0; ci < CHEMICALS.length && drawn < maxCount; ci++) {
    const chem = CHEMICALS[ci];
    const c = medium[chem.id] || 0;
    if (c <= 1e-3) continue;
    const n = clamp(Math.ceil(Math.log10(c + 1) * (opts.k || 1.15)), 1, perChem);
    for (let k = 0; k < n && drawn < maxCount; k++, drawn++) {
      const h1 = hash(ci * 31.7 + k * 7.3 + 1.3);
      const h2 = hash(ci * 17.1 + k * 13.9 + 5.7);
      const h3 = hash(ci * 0.7 + k * 3.3);
      const px = box.x + box.pad + h1 * (box.w - box.pad * 2) + Math.sin(t * (0.5 + h3 * 0.6) + h2 * 6.28) * 7;
      const py = box.y + box.pad + h2 * (box.h - box.pad * 2) + Math.cos(t * (0.4 + h3 * 0.5) + h1 * 6.28) * 6;
      const r = 2 + h3 * 1.1 + (c > 1000 ? 0.4 : 0);
      ctx.fillStyle = withAlpha(chem.color, 0.82);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath();
      ctx.arc(px - r * 0.3, py - r * 0.3, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
