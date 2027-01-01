/**
 * «Организм» — анимация PK/PD: силуэт человека с органами (ЖКТ, печень, почки, сердце, мозг),
 * путь лекарства (капсулы/капельница/шприц), частицы в кровотоке, график концентрации в плазме
 * с терапевтическим диапазоном и токсическим порогом, панель показателей.
 */
import { clamp } from '../sim/kinetics.js';
import { mix, withAlpha, glow, hash } from './drawKit.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const VERDICT_COLOR = { low: '#7fb8ff', therapeutic: '#3fe0c0', high: '#ffb454', toxic: '#ff6174' };

const num = (x, d) => x.toFixed(d).replace('.', ',');
function fmtC(c) {
  if (!(c > 0)) return '0';
  if (c >= 100) return String(Math.round(c));
  if (c >= 10) return num(c, 1);
  if (c >= 1) return num(c, 2);
  if (c >= 0.01) return num(c, 3);
  if (c >= 0.0001) return num(c, 4);
  return c.toExponential(1).replace('.', ',');
}

function panel(ctx, box) {
  ctx.fillStyle = 'rgba(7,20,31,.9)';
  ctx.strokeStyle = 'rgba(126,180,200,.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
}

function eyebrow(ctx, text, x, y) {
  ctx.save();
  ctx.font = `700 9.5px ${FONT}`;
  ctx.fillStyle = 'rgba(140,180,200,.75)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawHeart(ctx, x, y, s, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, 9);
  ctx.bezierCurveTo(-16, -4, -11, -15, 0, -6);
  ctx.bezierCurveTo(11, -15, 16, -4, 0, 9);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.restore();
}

function drawBodyScene(ctx, box, res, sample, effectCur, t) {
  panel(ctx, box);
  const cfg = res.cfg;
  const cx = box.x + box.w / 2 - 8;
  const top = box.y + 14;
  const fig = '#173a50';
  const stroke = 'rgba(130,190,210,.42)';
  const preset = res.presetId;

  // силуэт
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fig;
  ctx.beginPath();
  ctx.roundRect(cx - 9, top + 66, 18, 22, 5); // шея
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx - 50 + 8, top + 236, 28, 128, 12); // левая нога
  ctx.roundRect(cx + 22 - 8, top + 236, 28, 128, 12); // правая нога
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx - 76, top + 92, 22, 128, 11); // левая рука
  ctx.roundRect(cx + 54, top + 92, 22, 128, 11); // правая рука
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx - 50, top + 80, 100, 162, 42); // торс
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, top + 42, 29, 0, Math.PI * 2); // голова
  ctx.fill();
  ctx.stroke();

  // ЖКТ (желудок и кишечник)
  ctx.strokeStyle = 'rgba(224,176,122,.55)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 4, top + 112);
  ctx.quadraticCurveTo(cx - 22, top + 140, cx - 8, top + 160);
  ctx.quadraticCurveTo(cx + 10, top + 176, cx - 12, top + 186);
  ctx.quadraticCurveTo(cx - 26, top + 196, cx - 2, top + 204);
  ctx.quadraticCurveTo(cx + 22, top + 210, cx + 8, top + 220);
  ctx.stroke();

  // лёгкие (фон)
  ctx.fillStyle = 'rgba(111,214,232,.10)';
  ctx.beginPath();
  ctx.ellipse(cx - 17, top + 116, 13, 24, 0.12, 0, Math.PI * 2);
  ctx.ellipse(cx + 17, top + 116, 13, 24, -0.12, 0, Math.PI * 2);
  ctx.fill();

  const rel = clamp(sample.c / Math.max(res.cmax, 1e-12), 0, 1);
  // мозг
  const brainCol = mix('#6fd6e8', '#ff6174', effectCur * 0.85);
  glow(ctx, cx, top + 42, 30, brainCol, 0.22 + 0.25 * effectCur);
  ctx.fillStyle = withAlpha(brainCol, 0.42);
  ctx.strokeStyle = brainCol;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(cx, top + 40, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 8, top + 36);
  ctx.quadraticCurveTo(cx - 3, top + 42, cx + 2, top + 36);
  ctx.quadraticCurveTo(cx + 6, top + 42, cx + 10, top + 38);
  ctx.stroke();

  // сердце
  const pulse = 1 + 0.1 * Math.sin(t * (5 + effectCur * 4));
  const heartCol = mix('#ff8fa3', '#ff4d6d', 0.3 + 0.5 * rel);
  glow(ctx, cx - 12, top + 134, 20 + 8 * rel, heartCol, 0.2 + 0.3 * rel);
  drawHeart(ctx, cx - 12, top + 134, 1.05 * pulse, heartCol);

  // печень (метаболизм; при циррозе — тусклая, с пометкой)
  const liverCol = preset === 'cirrhosis' ? mix('#a9744a', '#6b5a3a', 0.5) : mix('#c08457', '#ffb454', 0.25 + 0.45 * rel);
  ctx.fillStyle = withAlpha(liverCol, 0.82);
  ctx.strokeStyle = preset === 'cirrhosis' ? '#ffb454' : 'rgba(255,200,140,.6)';
  ctx.lineWidth = 1.4;
  if (rel > 0.05 && preset !== 'cirrhosis') glow(ctx, cx + 24, top + 160, 30, '#ffb454', 0.15 + 0.25 * rel);
  ctx.beginPath();
  ctx.moveTo(cx + 6, top + 152);
  ctx.quadraticCurveTo(cx + 26, top + 138, cx + 46, top + 148);
  ctx.quadraticCurveTo(cx + 50, top + 170, cx + 34, top + 178);
  ctx.quadraticCurveTo(cx + 12, top + 176, cx + 6, top + 152);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // почки (выведение; при ХБП — тусклые)
  for (const s of [-1, 1]) {
    const kx = cx + s * 20;
    const ky = top + 196;
    const kCol = preset === 'ckd' ? '#607d94' : mix('#7fb8ff', '#3fe0c0', 0.4);
    if (preset !== 'ckd' && rel > 0.05) glow(ctx, kx, ky, 18, '#7fb8ff', 0.15 + 0.25 * rel);
    ctx.fillStyle = withAlpha(kCol, 0.85);
    ctx.strokeStyle = preset === 'ckd' ? '#ffb454' : 'rgba(150,210,255,.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(kx - s * 2, ky, 9, 13, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // мочевой пузырь и капли (почечная экскреция)
  ctx.strokeStyle = 'rgba(150,210,255,.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 16, top + 206);
  ctx.quadraticCurveTo(cx - 6, top + 228, cx - 1, top + 242);
  ctx.moveTo(cx + 16, top + 206);
  ctx.quadraticCurveTo(cx + 8, top + 226, cx + 3, top + 242);
  ctx.stroke();
  if (sample.c > 1e-9 && preset !== 'ckd') {
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.7 + k / 3) % 1;
      ctx.fillStyle = withAlpha(mix(cfg.color, '#7fb8ff', 0.5), 0.8 * (1 - p) * (0.4 + 0.6 * rel));
      ctx.beginPath();
      ctx.arc(cx - 1 + (k - 1) * 3, top + 250 + p * 16, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sample.c > 1e-9 && preset === 'ckd') {
    ctx.fillStyle = 'rgba(255,180,84,.85)';
    ctx.font = `700 9px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('задержка', cx, top + 262);
  }

  // частицы лекарства в кровотоке (по замкнутому контуру)
  const nPart = sample.c > 1e-12 ? clamp(Math.round(rel * 20) + 1, 1, 22) : 0;
  const cyc = top + 140;
  const rx = 56;
  const ry = 92;
  for (let k = 0; k < nPart; k++) {
    const s = (t * 0.14 + k / nPart + hash(k * 3.1) * 0.04) % 1;
    const a = s * Math.PI * 2;
    const px = cx + rx * Math.sin(a);
    const py = cyc - ry * Math.cos(a);
    glow(ctx, px, py, 7 + 4 * rel, cfg.color, 0.35);
    ctx.fillStyle = withAlpha(cfg.color, 0.55 + 0.4 * rel);
    ctx.beginPath();
    ctx.arc(px, py, 2 + 1.6 * rel, 0, Math.PI * 2);
    ctx.fill();
  }

  // путь введения
  if (res.route === 'oral') {
    for (let k = 0; k < 2; k++) {
      const p = (t * 0.42 + k * 0.5) % 1;
      const x = cx + (1 - p) * (1 - p) * 0 + 2 * (1 - p) * p * 26 + p * p * -8;
      const y = (1 - p) * (1 - p) * (top + 64) + 2 * (1 - p) * p * (top + 108) + p * p * (top + 160);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.5 + Math.sin(t * 2 + k) * 0.15);
      ctx.globalAlpha = 1 - p * 0.55;
      ctx.fillStyle = cfg.color;
      ctx.beginPath();
      ctx.roundRect(-9, -4, 18, 8, 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath();
      ctx.roundRect(-9, -4, 7, 8, 4);
      ctx.fill();
      ctx.restore();
    }
  } else if (res.route === 'iv') {
    // капельница
    const bx = box.x + box.w - 62;
    const by = box.y + 14;
    ctx.fillStyle = 'rgba(10,28,42,.92)';
    ctx.strokeStyle = withAlpha(cfg.color, 0.7);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, 42, 56, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = withAlpha(cfg.color, 0.45);
    ctx.beginPath();
    ctx.roundRect(bx + 4, by + 16, 34, 36, 6);
    ctx.fill();
    ctx.strokeStyle = withAlpha(cfg.color, 0.65);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx + 4, by + 58);
    ctx.quadraticCurveTo(bx - 12, by + 100, cx + 64, top + 160);
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const p = (t * 1.1 + k / 3) % 1;
      const dx = bx + 4 + (cx + 64 - bx - 4) * p;
      const dy = by + 58 + (top + 160 - by - 58) * p + Math.sin(p * Math.PI) * 14;
      ctx.fillStyle = withAlpha(cfg.color, 0.85 * (1 - p));
      ctx.beginPath();
      ctx.arc(dx + Math.sin(p * 5) * 4, dy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(190,225,240,.85)';
    ctx.font = `700 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('в/в капельница', bx + 21, by + 70);
  } else {
    // внутримышечно: шприц
    const sx = cx - 84;
    const sy = top + 152;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.35 + Math.sin(t * 1.6) * 0.03);
    ctx.fillStyle = 'rgba(190,225,240,.25)';
    ctx.strokeStyle = 'rgba(190,225,240,.75)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-26, -7, 46, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = withAlpha(cfg.color, 0.8);
    ctx.beginPath();
    ctx.roundRect(-22, -4, 26, 8, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(38, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-38, 0);
    ctx.moveTo(-38, -7);
    ctx.lineTo(-38, 7);
    ctx.stroke();
    ctx.restore();
  }

  // подписи органов с выносками
  ctx.save();
  ctx.font = `600 9.5px ${FONT}`;
  ctx.textBaseline = 'middle';
  const label = (text, x, y, align, col = 'rgba(175,210,225,.9)') => {
    ctx.fillStyle = col;
    ctx.textAlign = align;
    ctx.fillText(text, x, y, 118);
  };
  ctx.strokeStyle = 'rgba(130,180,200,.35)';
  ctx.lineWidth = 1;
  // мозг
  ctx.beginPath();
  ctx.moveTo(cx + 17, top + 34);
  ctx.lineTo(cx + 76, top + 26);
  ctx.stroke();
  label('мозг / ЦНС', cx + 80, top + 26, 'left');
  // сердце
  ctx.beginPath();
  ctx.moveTo(cx - 26, top + 128);
  ctx.lineTo(box.x + 76, top + 122);
  ctx.stroke();
  label('сердце', box.x + 14, top + 122, 'left');
  // печень
  ctx.beginPath();
  ctx.moveTo(cx + 46, top + 156);
  ctx.lineTo(box.x + box.w - 72, top + 152);
  ctx.stroke();
  label('печень: метаболизм', box.x + box.w - 14, top + 148, 'right', preset === 'cirrhosis' ? '#ffcf8a' : 'rgba(175,210,225,.9)');
  if (preset === 'cirrhosis') label('цирроз: клиренс 40 %, первый проход ↓', box.x + box.w - 14, top + 162, 'right', '#ffb454');
  // почки
  ctx.beginPath();
  ctx.moveTo(cx - 28, top + 194);
  ctx.lineTo(box.x + 82, top + 190);
  ctx.stroke();
  label('почки: выведение', box.x + 14, top + 190, 'left', preset === 'ckd' ? '#ffcf8a' : 'rgba(175,210,225,.9)');
  if (preset === 'ckd') label('ХБП: клиренс 35 %', box.x + 14, top + 204, 'left', '#ffb454');
  // ЖКТ
  label(res.route === 'oral' ? 'ЖКТ: всасывание' : res.route === 'iv' ? 'в/в: сразу в кровь' : 'мышца: депо', box.x + 14, top + 232, 'left', 'rgba(175,210,225,.9)');
  ctx.restore();

  // нижняя подпись
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 11.5px ${FONT}`;
  ctx.fillStyle = withAlpha(cfg.color, 0.95);
  ctx.fillText(`Плазма: ${fmtC(sample.c)} мг/л`, box.x + 14, box.y + box.h - 18);
  ctx.font = `500 10px ${FONT}`;
  ctx.fillStyle = 'rgba(160,195,210,.85)';
  ctx.fillText(`эффект ${Math.round(effectCur * 100)} % · ${cfg.effect}`, box.x + 150, box.y + box.h - 18, box.w - 160);
  ctx.restore();
  ctx.restore();
}

function drawPkChart(ctx, box, res, sample, t) {
  panel(ctx, box);
  const cfg = res.cfg;
  eyebrow(ctx, 'КОНЦЕНТРАЦИЯ В ПЛАЗМЕ, МГ/Л', box.x + 14, box.y + 16);
  const pad = { l: 50, r: 14, t: 26, b: 24 };
  const x0 = box.x + pad.l;
  const x1 = box.x + box.w - pad.r;
  const y0 = box.y + pad.t;
  const y1 = box.y + box.h - pad.b;
  const pw = x1 - x0;
  const ph = y1 - y0;
  const yMax = Math.max(res.cmax * 1.12, cfg.toxic * 1.15, cfg.range ? cfg.range[1] * 1.15 : 0, 1e-12);
  const X = (th) => x0 + (th / res.durationH) * pw;
  const Y = (c) => y1 - (c / yMax) * ph;

  // сетка и ось Y
  ctx.font = `500 9.5px ${MONO}`;
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i++) {
    const val = (yMax * i) / 3;
    const y = Y(val);
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,180,195,.75)';
    ctx.textAlign = 'right';
    ctx.fillText(fmtC(val), x0 - 6, y);
  }
  // терапевтический диапазон
  if (cfg.range) {
    const yb = Y(Math.min(cfg.range[1], yMax));
    const yt = Y(Math.min(cfg.range[0], yMax));
    ctx.fillStyle = 'rgba(63,224,192,.13)';
    ctx.fillRect(x0, yb, pw, Math.max(1, yt - yb));
    ctx.strokeStyle = 'rgba(63,224,192,.35)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, yb);
    ctx.lineTo(x1, yb);
    ctx.moveTo(x0, yt);
    ctx.lineTo(x1, yt);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // токсический порог
  if (cfg.toxic <= yMax * 1.001) {
    const yt = Y(cfg.toxic);
    ctx.strokeStyle = 'rgba(255,97,116,.8)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x0, yt);
    ctx.lineTo(x1, yt);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff8a95';
    ctx.font = `700 9px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`токсично > ${fmtC(cfg.toxic)} мг/л`, x1 - 4, yt - 8);
  }
  // кривая
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0 - 4, pw, ph + 8);
  ctx.clip();
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, withAlpha(cfg.color, 0.32));
  grad.addColorStop(1, withAlpha(cfg.color, 0.02));
  ctx.beginPath();
  ctx.moveTo(X(res.samples[0].t), y1);
  for (const s of res.samples) ctx.lineTo(X(s.t), Y(s.c));
  ctx.lineTo(X(res.samples[res.samples.length - 1].t), y1);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  res.samples.forEach((s, i) => {
    if (i === 0) ctx.moveTo(X(s.t), Y(s.c));
    else ctx.lineTo(X(s.t), Y(s.c));
  });
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
  // отметки доз
  for (const td of res.doseTimes) {
    const x = X(td);
    ctx.fillStyle = 'rgba(255,208,138,.9)';
    ctx.beginPath();
    ctx.moveTo(x, y1 + 3);
    ctx.lineTo(x + 3.5, y1 + 8);
    ctx.lineTo(x - 3.5, y1 + 8);
    ctx.closePath();
    ctx.fill();
  }
  // Cmax
  const pxm = X(res.tmax);
  const pym = Y(res.cmax);
  ctx.fillStyle = '#eaf4f8';
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(pxm, pym, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(210,230,240,.9)';
  ctx.font = `600 9px ${FONT}`;
  ctx.textAlign = pxm > x1 - 70 ? 'right' : 'left';
  ctx.fillText('Cmax', pxm + (pxm > x1 - 70 ? -6 : 6), pym - 8);
  // курсор
  const cx = X(sample.t);
  const cy = Y(sample.c);
  ctx.strokeStyle = 'rgba(255,255,255,.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, y0 - 2);
  ctx.lineTo(cx, y1);
  ctx.stroke();
  glow(ctx, cx, cy, 16, '#ffffff', 0.35);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();
  // ось X
  ctx.strokeStyle = 'rgba(126,180,200,.35)';
  ctx.beginPath();
  ctx.moveTo(x0, y1);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  const stepH = res.durationH <= 12 ? 3 : res.durationH <= 24 ? 6 : res.durationH <= 48 ? 12 : 24;
  ctx.font = `500 9.5px ${MONO}`;
  ctx.fillStyle = 'rgba(150,180,195,.8)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let th = 0; th <= res.durationH + 1e-9; th += stepH) ctx.fillText(String(th), X(th), y1 + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(150,180,195,.7)';
  ctx.font = `500 9px ${FONT}`;
  ctx.fillText('время, ч', x1, y1 + 11);
  ctx.restore();
}

function drawPkStats(ctx, box, res, sample, effectCur) {
  panel(ctx, box);
  const cfg = res.cfg;
  const verCol = VERDICT_COLOR[res.verdict] || '#7fb8ff';
  ctx.save();
  ctx.textBaseline = 'middle';
  // левая колонка: текущая концентрация и эффект
  ctx.textAlign = 'left';
  ctx.font = `700 9.5px ${FONT}`;
  ctx.fillStyle = 'rgba(140,180,200,.75)';
  ctx.fillText('СЕЙЧАС В ПЛАЗМЕ', box.x + 14, box.y + 18);
  ctx.font = `800 26px ${MONO}`;
  ctx.fillStyle = withAlpha(cfg.color, 0.98);
  const cText = fmtC(sample.c);
  ctx.fillText(cText, box.x + 14, box.y + 44);
  const cw = ctx.measureText(cText).width;
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = 'rgba(175,210,225,.85)';
  ctx.fillText('мг/л', box.x + 14 + cw + 6, box.y + 50);
  // вердикт-чип
  const vTxt = res.verdictLabel;
  ctx.font = `700 10px ${FONT}`;
  const vw = Math.min(box.w / 2 - 18, ctx.measureText(vTxt).width + 18);
  ctx.fillStyle = withAlpha(verCol, 0.15);
  ctx.strokeStyle = withAlpha(verCol, 0.45);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(box.x + 14, box.y + 64, vw, 20, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = verCol;
  ctx.textAlign = 'center';
  ctx.fillText(vTxt, box.x + 14 + vw / 2, box.y + 74.5, vw - 8);
  // шкала эффекта
  ctx.textAlign = 'left';
  ctx.font = `600 10.5px ${FONT}`;
  ctx.fillStyle = 'rgba(190,220,235,.92)';
  ctx.fillText(`Эффект: ${Math.round(effectCur * 100)} % · ${cfg.effect}`, box.x + 14, box.y + 97, box.w / 2 - 22);
  const bx = box.x + 14;
  const bw = box.w / 2 - 26;
  ctx.fillStyle = 'rgba(255,255,255,.08)';
  ctx.beginPath();
  ctx.roundRect(bx, box.y + 110, bw, 6, 3);
  ctx.fill();
  const eCol = effectCur < 0.4 ? '#3fe0c0' : effectCur < 0.75 ? '#ffd08a' : '#ff6174';
  ctx.fillStyle = eCol;
  ctx.beginPath();
  ctx.roundRect(bx, box.y + 110, Math.max(4, bw * clamp(effectCur, 0, 1)), 6, 3);
  ctx.fill();
  ctx.font = `500 9.5px ${FONT}`;
  ctx.fillStyle = presetNoteColor(res.presetId);
  ctx.fillText(res.patient.title, box.x + 14, box.y + 134, box.w / 2 - 22);
  // правая колонка: PK-показатели
  const rx = box.x + box.w / 2 + 10;
  const rw = box.w / 2 - 24;
  const rows = [
    ['Cmax', `${fmtC(res.cmax)} мг/л`],
    ['Tmax', `${num(res.tmax, res.tmax < 1 ? 2 : 1)} ч`],
    ['t½', `${num(res.halfLife, res.halfLife < 10 ? 1 : 0)} ч`],
    ['AUC', `${res.auc < 10 ? num(res.auc, 2) : num(res.auc, 1)} мг·ч/л`],
    ['Биодоступность F', `${Math.round(res.fRoute * 100)} %`],
    ['Клиренс CL', `${num(res.clEff, res.clEff < 0.1 ? 3 : 2)} л/ч/кг`],
  ];
  rows.forEach(([k, v], i) => {
    const y = box.y + 20 + i * 22;
    ctx.font = `500 10.5px ${FONT}`;
    ctx.fillStyle = 'rgba(150,185,200,.85)';
    ctx.textAlign = 'left';
    ctx.fillText(k, rx, y);
    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = '#e3f0f6';
    ctx.textAlign = 'right';
    ctx.fillText(v, rx + rw, y);
  });
  ctx.restore();
  ctx.restore();
}

function presetNoteColor(presetId) {
  return presetId === 'healthy' ? 'rgba(150,185,200,.7)' : '#ffcf8a';
}

export { drawBodyScene, drawPkChart, drawPkStats };
