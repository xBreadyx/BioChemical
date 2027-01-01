/** Иллюстрации абиотических сред: пресный водоём и почва. */
import { clamp } from '../sim/kinetics.js';
import { mix, withAlpha, glow, bubble, hash } from './drawKit.js';

export function drawWater(ctx, s, b, t) {
  const pH = s.pH;
  const m = s.medium;
  const top = b.y + 24;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 12);
  ctx.clip();

  // Воздух над водой
  const sky = ctx.createLinearGradient(0, b.y, 0, top);
  sky.addColorStop(0, '#0c1e2c');
  sky.addColorStop(1, '#13364a');
  ctx.fillStyle = sky;
  ctx.fillRect(b.x, b.y, b.w, 24);

  // Вода
  const g = ctx.createLinearGradient(0, top, 0, b.y + b.h);
  g.addColorStop(0, '#15506e');
  g.addColorStop(0.5, '#0b2d42');
  g.addColorStop(1, '#061622');
  ctx.fillStyle = g;
  ctx.fillRect(b.x, top, b.w, b.h - 24);

  // Оттенок pH
  if (pH < 6.2) {
    ctx.fillStyle = `rgba(255,170,60,${Math.min(0.22, (6.2 - pH) * 0.06)})`;
    ctx.fillRect(b.x, top, b.w, b.h - 24);
  } else if (pH > 8.5) {
    ctx.fillStyle = `rgba(80,200,180,${Math.min(0.12, (pH - 8.5) * 0.05)})`;
    ctx.fillRect(b.x, top, b.w, b.h - 24);
  }

  // Лучи света в толще воды
  ctx.strokeStyle = 'rgba(160,225,245,.07)';
  ctx.lineWidth = 7;
  for (let i = 0; i < 3; i++) {
    const lx = b.x + 30 + i * 62 + Math.sin(t * 0.3 + i) * 12;
    ctx.beginPath();
    ctx.moveTo(lx, top + 2);
    ctx.lineTo(lx - 34, b.y + b.h - 24);
    ctx.stroke();
  }

  // Поверхность воды
  ctx.strokeStyle = 'rgba(160,230,248,.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = b.x; x <= b.x + b.w; x += 4) {
    const y = top + Math.sin(x * 0.06 + t * 1.3) * 2.2 + Math.sin(x * 0.021 - t * 0.7) * 1.5;
    if (x === b.x) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Кислотный дождь при внесении кислоты
  const hcl = m.hcl || 0;
  if (hcl > 30) {
    ctx.strokeStyle = `rgba(255,150,170,${Math.min(0.55, 0.16 + hcl / 24000)})`;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) {
      const x = b.x + 18 + hash(i * 3.3) * (b.w - 36);
      const y = b.y + ((t * 115 + i * 37) % 60);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 9);
      ctx.stroke();
    }
  }

  // Пузырьки кислорода
  const o2mg = s.o2 * 0.032;
  const bubN = o2mg > 7 ? 4 : o2mg > 4 ? 2 : 0;
  for (let i = 0; i < bubN; i++) {
    const ph = (t * 0.22 + i / bubN) % 1;
    const bx = b.x + 24 + hash(i * 5.1 + 1) * (b.w - 48);
    const by = b.y + b.h - 28 - ph * (b.h - 74);
    bubble(ctx, bx, by, 2.6 + (i % 2) * 1.6, 0.7 * (1 - ph * 0.5) * Math.min(1, o2mg / 6));
  }

  // Донные отложения
  ctx.fillStyle = '#1a2a23';
  ctx.beginPath();
  ctx.moveTo(b.x, b.y + b.h);
  for (let x = b.x; x <= b.x + b.w; x += 12) {
    ctx.lineTo(x, b.y + b.h - 16 - Math.sin(x * 0.09 + 1) * 3 - hash(x) * 3);
  }
  ctx.lineTo(b.x + b.w, b.y + b.h);
  ctx.closePath();
  ctx.fill();

  // Сорбированный кадмий
  const sorbed = Math.min(24, Math.round((s.cdSorbed || 0) * 0.8));
  for (let i = 0; i < sorbed; i++) {
    const x = b.x + 10 + hash(i * 4.7 + 2) * (b.w - 20);
    const y = b.y + b.h - 5 - hash(i * 8.3) * 11;
    ctx.fillStyle = 'rgba(175,196,216,.9)';
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawSoil(ctx, s, b, t) {
  const m = s.medium;
  const q = clamp((s.quality ?? 100) / 100, 0, 1);
  const W = b.w;
  const H = b.h;
  const x0 = b.x;
  const y0 = b.y;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, y0, W, H, 12);
  ctx.clip();

  const topH = 15;
  const humusH = H * 0.5;

  // Минеральный слой
  const g = ctx.createLinearGradient(0, y0 + topH, 0, y0 + H);
  g.addColorStop(0, '#221d1a');
  g.addColorStop(0.5, '#1a1715');
  g.addColorStop(1, '#10141a');
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0 + topH, W, H - topH);

  // Гумусовый горизонт
  const gh = ctx.createLinearGradient(0, y0 + topH, 0, y0 + topH + humusH);
  gh.addColorStop(0, '#3d2e21');
  gh.addColorStop(1, '#241b15');
  ctx.fillStyle = gh;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + topH);
  ctx.lineTo(x0 + W, y0 + topH);
  for (let x = x0 + W; x >= x0; x -= 10) {
    ctx.lineTo(x, y0 + topH + humusH + Math.sin(x * 0.07) * 4 + (hash(x) - 0.5) * 6);
  }
  ctx.closePath();
  ctx.fill();

  // Красноватый оттенок при подкислении
  if (s.pH < 5.8) {
    ctx.fillStyle = `rgba(255,110,70,${Math.min(0.16, (5.8 - s.pH) * 0.06)})`;
    ctx.fillRect(x0, y0 + topH, W, humusH);
  }

  // Текстура гумуса
  for (let i = 0; i < 46; i++) {
    const tx = x0 + hash(i * 3.1 + 1) * W;
    const ty = y0 + topH + 6 + hash(i * 7.3 + 2) * (humusH - 10);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,205,150,.1)' : 'rgba(0,0,0,.22)';
    ctx.beginPath();
    ctx.arc(tx, ty, 1.1 + hash(i * 2.2) * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Камешки в минеральном слое
  for (let i = 0; i < 12; i++) {
    const tx = x0 + hash(i * 4.3 + 5) * W;
    const ty = y0 + topH + humusH + 12 + hash(i * 9.7 + 3) * (H - topH - humusH - 16);
    ctx.fillStyle = 'rgba(150,160,165,.12)';
    ctx.beginPath();
    ctx.ellipse(tx, ty, 4 + hash(i * 1.7) * 5, 2.5 + hash(i * 2.9) * 2.5, hash(i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Трава: зеленее при высоком качестве почвы
  const grassCol = mix('#6b5a37', '#4f9a56', clamp(q * 1.2, 0, 1));
  ctx.fillStyle = grassCol;
  ctx.fillRect(x0, y0, W, topH * 0.55);
  ctx.strokeStyle = grassCol;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const gx = x0 + 6 + i * ((W - 12) / 17);
    const sway = Math.sin(t * 0.9 + i * 0.7) * 2.4;
    ctx.beginPath();
    ctx.moveTo(gx, y0 + topH * 0.6);
    ctx.quadraticCurveTo(gx + sway * 0.4, y0 + 4, gx + sway, y0 - 1 + (i % 3));
    ctx.stroke();
  }

  // Сорбированный кадмий в гумусе
  const sorbed = Math.max(0, (s.cdTotal || 0) - (s.cdDiss || 0) * (s.waterContent || 0.3));
  const n = Math.min(22, Math.round(sorbed / 2.2));
  for (let i = 0; i < n; i++) {
    const tx = x0 + 12 + hash(i * 6.1 + 3) * (W - 24);
    const ty = y0 + topH + 10 + hash(i * 2.3 + 7) * (humusH - 18);
    ctx.fillStyle = 'rgba(175,195,215,.9)';
    ctx.beginPath();
    ctx.arc(tx, ty, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath();
    ctx.arc(tx - 0.7, ty - 0.7, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Пузырьки H₂O₂
  if ((m.h2o2 || 0) > 2) {
    for (let i = 0; i < 4; i++) {
      const ph = (t * 0.7 + i / 4) % 1;
      bubble(ctx, x0 + 24 + hash(i * 4.4) * (W - 48), y0 + H - 20 - ph * (H - 60), 2.4 + (i % 2) * 1.5, 0.8 * (1 - ph * 0.5));
    }
  }

  // Мягкая подсветка сверху
  const sh = ctx.createLinearGradient(0, y0, 0, y0 + H);
  sh.addColorStop(0, 'rgba(255,255,255,.06)');
  sh.addColorStop(0.25, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(x0, y0, W, H);
  ctx.restore();
}
