/**
 * Анимация опыта на мышах: мышь в клетке, её поза и симптомы зависят от текущей точки
 * кинетики (активность, атаксия, судороги, седация, дыхание, цианоз, слюнотечение и т. д.).
 * Рисует в логическом прямоугольнике box (диалог «Опыт на мышах»).
 */
import { clamp } from '../sim/kinetics.js';
import { mix, withAlpha, glow, hash } from './drawKit.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';

function pill(ctx, right, y, text, color) {
  ctx.save();
  ctx.font = `700 10px ${MONO}`;
  const w = ctx.measureText(text).width + 18;
  const x = right - w;
  ctx.fillStyle = withAlpha(color, 0.13);
  ctx.strokeStyle = withAlpha(color, 0.42);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y - 9, w, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + 0.5);
  ctx.restore();
  return w;
}

function drawCage(ctx, box, t) {
  const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  g.addColorStop(0, '#12212d');
  g.addColorStop(0.6, '#0d1a25');
  g.addColorStop(1, '#0a141d');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(126,180,200,.2)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // фон клетки: стенка с прутьями и полка
  const floorY = box.y + box.h - 62;
  ctx.fillStyle = 'rgba(122,96,62,.22)';
  ctx.fillRect(box.x + 1, floorY, box.w - 2, 61);
  // опилки
  for (let i = 0; i < 70; i++) {
    const x = box.x + 12 + hash(i * 3.7 + 0.3) * (box.w - 24);
    const y = floorY + 6 + hash(i * 5.1 + 1.7) * 50;
    const w = 6 + hash(i * 2.3) * 9;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(196,160,108,.4)' : 'rgba(140,112,76,.38)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + (hash(i * 7.1) - 0.5) * 4);
    ctx.stroke();
  }
  // задняя стенка: вертикальные прутья
  ctx.strokeStyle = 'rgba(130,175,200,.08)';
  ctx.lineWidth = 2;
  for (let x = box.x + 40; x < box.x + box.w - 20; x += 46) {
    ctx.beginPath();
    ctx.moveTo(x, box.y + 8);
    ctx.lineTo(x, floorY + 8);
    ctx.stroke();
  }
  // поилка и корм
  ctx.fillStyle = 'rgba(127,233,255,.14)';
  ctx.strokeStyle = 'rgba(127,233,255,.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(box.x + box.w - 96, box.y + 24, 54, 20, 7);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(box.x + box.w - 96, box.y + 40);
  ctx.lineTo(box.x + box.w - 122, box.y + 66);
  ctx.stroke();
  ctx.fillStyle = 'rgba(200,170,120,.3)';
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    ctx.ellipse(box.x + box.w - 150 - k * 15, floorY + 18 + (k % 2) * 7, 6, 4, k * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // подпись
  ctx.fillStyle = 'rgba(150,185,205,.6)';
  ctx.font = `700 9.5px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('КЛЕТКА · НАБЛЮДЕНИЕ ЗА ЖИВОТНЫМ', box.x + 14, box.y + 16);
}

function drawTail(ctx, t, activity, alive, col) {
  const sway = alive ? Math.sin(t * (1.2 + activity * 2) + 0.4) * (8 + 14 * Math.min(1.3, activity)) : 0;
  ctx.strokeStyle = col;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-78, 8);
  ctx.bezierCurveTo(-118, 22, -150, -14 + sway * 0.4, -176, 6 + sway);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,200,190,.25)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawPaw(ctx, x, y, rx, ry, col, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Нарисовать мышь в клетке по текущему сэмплу кинетики.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,w:number,h:number}} box
 * @param {object} s сэмпл simulateMouse (t, E, активность, признаки…)
 * @param {object} cfg настройки вещества (mouseConfig)
 * @param {number} tReal время анимации, с
 */
export function drawMouseScene(ctx, box, s, cfg, tReal) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
  drawCage(ctx, box, tReal);
  const alive = s.alive !== false && !s.dead;
  const act = clamp(s.activity ?? 1, 0, 1.4);
  const sed = clamp(s.sedation || 0, 0, 1);
  const atx = clamp(s.ataxia || 0, 0, 1);
  const conv = clamp(s.convulsions || 0, 0, 1);
  const trem = clamp(s.tremor || 0, 0, 1);
  const pilo = clamp(s.piloerection || 0, 0, 1);
  const cyan = clamp(s.cyanosis || 0, 0, 1);
  const dyp = clamp(s.dyspnea || 0, 0, 1);
  const reflex = s.reflex ?? 1;
  const floorY = box.y + box.h - 92;
  const cxBase = box.x + box.w * 0.48;
  const cyBase = floorY - 8;

  // движение по клетке
  const walk = alive && reflex > 0.4 ? Math.max(0, act - 0.3) : 0;
  const moveX = alive ? Math.sin(tReal * (0.45 + walk * 0.9)) * (24 + 70 * Math.min(1.2, walk)) : 0;
  const walkPhase = tReal * (2.2 + walk * 5.5);
  const bob = alive ? Math.abs(Math.sin(walkPhase)) * 3.5 * Math.min(1.2, walk) : 0;
  const jx = alive ? Math.sin(tReal * 47) * 3.4 * conv + Math.sin(tReal * 38) * 1.3 * trem : 0;
  const jy = alive ? Math.cos(tReal * 41) * 2.6 * conv + Math.cos(tReal * 36) * 1.0 * trem : 0;
  const rot = !alive ? -0.09 : Math.sin(tReal * 1.6 + 0.4) * 0.1 * atx + Math.sin(tReal * 33) * 0.05 * conv + Math.sin(tReal * 0.7) * 0.02;
  const breatheRate = alive ? clamp((s.rr ?? 160) / 160, 0.2, 1.6) : 0;
  const breathe = alive ? Math.sin(tReal * (2.2 + breatheRate * 2.6)) * (1.6 + 2.6 * dyp) : 0;
  const hrRate = alive ? clamp((s.hr ?? 600) / 600, 0.15, 1.6) : 0;

  const furBase = '#b8a591';
  const fur = mix(mix(furBase, '#8fa9c9', cyan * 0.6), '#8d8f93', alive ? 0 : 0.5);
  const furDark = mix('#8f7d6b', '#6b7890', cyan * 0.5);
  const pink = mix('#f0a8a8', '#8fb0d8', cyan * 0.55);

  ctx.save();
  ctx.translate(cxBase + moveX + jx, cyBase + bob + jy);
  ctx.rotate(rot);
  const squash = (1 - 0.16 * sed - 0.08 * (1 - reflex)) * (1 + 0.03 * breathe);
  ctx.scale(1, squash);
  if (!alive) ctx.scale(1.02, 0.9);

  // тень
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath();
  ctx.ellipse(-6, 62, 108, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  // хвост
  drawTail(ctx, tReal, alive ? Math.min(1.3, act) : 0, alive, furDark);
  // задние лапы
  const legSwing = alive && walk > 0.02 ? Math.sin(walkPhase) * 13 * walk : 0;
  const legUp = alive ? 0 : -16;
  drawPaw(ctx, -42 - legSwing, 46 + legUp * 0.4, 17, 9, furDark, alive ? 0.08 : -0.9);
  // туловище
  glow(ctx, 0, 0, 120, '#ffb454', 0.06 + 0.1 * Math.min(1, hrRate * 0.4));
  ctx.fillStyle = fur;
  ctx.strokeStyle = withAlpha('#4b3a2c', 0.55);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 88, 50, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // светлая грудка
  ctx.fillStyle = withAlpha(mix('#e8d8c4', '#9fb6d4', cyan * 0.5), 0.65);
  ctx.beginPath();
  ctx.ellipse(48, 16, 34, 27, 0.15, 0, Math.PI * 2);
  ctx.fill();
  // взъерошенная шерсть
  if (pilo > 0.2) {
    ctx.strokeStyle = withAlpha(furDark, 0.85);
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = -2.4 + i * 0.19;
      const x0 = Math.cos(a) * 84;
      const y0 = Math.sin(a) * 48;
      const len = (5 + hash(i * 3.1) * 6) * pilo;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + Math.cos(a - 0.5) * len, y0 + Math.sin(a - 0.5) * len);
      ctx.stroke();
    }
  }
  // задняя лапа поверх
  drawPaw(ctx, -34 + legSwing * 0.6, 50, 15, 8, fur, alive ? 0.05 : -0.7);
  // голова (наклоняется при седации/атаксии)
  const headDrop = (sed * 12 + atx * 5) + (alive ? 0 : 6);
  ctx.save();
  ctx.translate(80, -18 + headDrop);
  ctx.rotate(0.05 + sed * 0.28 + (alive ? Math.sin(tReal * 0.9) * 0.04 : 0.1));
  // ухо
  ctx.fillStyle = furDark;
  ctx.beginPath();
  ctx.arc(-8, -38, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pink;
  ctx.beginPath();
  ctx.arc(-8, -38, 9.5, 0, Math.PI * 2);
  ctx.fill();
  // морда
  ctx.fillStyle = fur;
  ctx.strokeStyle = withAlpha('#4b3a2c', 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(4, -6, 36, 31, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // нос
  ctx.fillStyle = pink;
  ctx.beginPath();
  ctx.ellipse(40, 2, 6.5, 5, 0.2, 0, Math.PI * 2);
  ctx.fill();
  // усы
  ctx.strokeStyle = 'rgba(240,235,225,.55)';
  ctx.lineWidth = 1.1;
  for (const dy of [-7, -1, 6]) {
    ctx.beginPath();
    ctx.moveTo(38, 4 + dy * 0.4);
    ctx.quadraticCurveTo(58, dy * 2.4, 72, dy * 3.2 + Math.sin(tReal * 2 + dy) * 1.5);
    ctx.stroke();
  }
  // глаз
  if (!alive) {
    ctx.strokeStyle = '#2a1f18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(10, -18);
    ctx.lineTo(20, -8);
    ctx.moveTo(20, -18);
    ctx.lineTo(10, -8);
    ctx.stroke();
  } else if (sed > 0.45 && reflex > 0.4) {
    ctx.strokeStyle = '#2a1f18';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(10, -13);
    ctx.quadraticCurveTo(15, -9, 20, -13);
    ctx.stroke();
  } else {
    const er = 4.6 + 2.2 * (s.mydriasis || 0) - 2.4 * (s.miosis || 0);
    ctx.fillStyle = '#1a1410';
    ctx.beginPath();
    ctx.arc(15, -13, Math.max(1.6, er), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    ctx.arc(13.6, -14.6, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  // слюнотечение
  if ((s.salivation || 0) > 0.2 && alive) {
    for (let k = 0; k < 3; k++) {
      const p = (tReal * 0.9 + k / 3) % 1;
      ctx.fillStyle = withAlpha('#bfefff', 0.7 * (1 - p));
      ctx.beginPath();
      ctx.arc(36 + k * 2, 10 + p * 22, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // слезотечение
  if ((s.lacrimation || 0) > 0.2 && alive) {
    const p = (tReal * 0.7) % 1;
    ctx.fillStyle = withAlpha('#bfefff', 0.75 * (1 - p));
    ctx.beginPath();
    ctx.arc(16, -6 + p * 16, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // передние лапы
  drawPaw(ctx, 52 - legSwing * 0.8, 42, 12, 7, fur, alive ? -0.1 : 0.7);
  if (!alive) drawPaw(ctx, 20, 40, 10, 6, furDark, 1.1);
  ctx.restore();

  // диарея: следы на опилках
  if ((s.diarrhea || 0) > 0.25 && alive) {
    ctx.fillStyle = 'rgba(120,84,44,.4)';
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.ellipse(cxBase - 60 - k * 24 + Math.sin(tReal * 0.3 + k) * 5, floorY + 26 + k * 6, 9, 4, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // показатели в углах сцены
  let rx = box.x + box.w - 14;
  const hrCol = !alive ? '#a9b6c2' : s.hr > 720 ? '#ff6174' : s.hr < 420 ? '#ffb454' : '#3fe0c0';
  const rrCol = !alive ? '#a9b6c2' : s.rr > 195 || s.rr < 90 ? '#ffb454' : '#3fe0c0';
  const tCol = !alive ? '#a9b6c2' : s.temp > 38 || s.temp < 36.2 ? '#ffb454' : '#3fe0c0';
  rx -= pill(ctx, rx, box.y + 20, `ЧСС ${Math.round(s.hr)}`, hrCol) + 6;
  rx -= pill(ctx, rx, box.y + 20, `ЧД ${Math.round(s.rr)}`, rrCol) + 6;
  rx -= pill(ctx, rx, box.y + 20, `T ${s.temp.toFixed(1)}°C`, tCol) + 6;
  // статус поведения
  const behavior = !alive ? 'Нет движений, нет дыхания' : conv > 0.35 ? 'Судороги' : trem > 0.35 ? 'Тремор' : sed > 0.45 ? 'Седация, лежит' : atx > 0.35 ? 'Атаксия, шаткая походка' : act > 1.15 ? 'Возбуждена' : act < 0.5 ? 'Малоподвижна' : 'Активна, исследует клетку';
  ctx.fillStyle = !alive ? '#ff8a95' : conv > 0.35 || trem > 0.35 || sed > 0.45 ? '#ffcf8a' : '#9fe8d8';
  ctx.font = `700 11.5px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(behavior, box.x + 14, box.y + box.h - 18);
  ctx.restore();
}

export { pill };
