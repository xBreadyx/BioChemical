/** Диалог «Доза–эффект»: выбор вещества, показателя, времени и построение кривой с EC₅₀. */
import { CHEMICALS, getChemical } from '../data/chemicals.js';
import { getObjectDef } from '../data/objects.js';
import { doseResponse, describeDoseResponse, DOSE_TIME_OPTIONS, DOSE_POINT_OPTIONS } from '../sim/doseResponse.js';
import { fmtDose, fmtNum } from '../utils/format.js';
import { el, clear } from '../utils/dom.js';

const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';

/** Нарисовать кривую «доза–эффект» на canvas (лог. шкала доз по X, показатель по Y). */
export function drawDoseCurve(canvas, res) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 260;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const pad = { l: 58, r: 18, t: 18, b: 36 };
  const pw = w - pad.l - pad.r;
  const ph = h - pad.t - pad.b;
  if (pw < 40 || ph < 30) return;
  const vals = res.points.map((p) => p.value);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (res.hasEffect) {
    const extra = (hi - lo) * 0.14 || Math.abs(hi) * 0.1 || 1;
    lo -= extra;
    hi += extra;
    if (vals.every((v) => v >= 0) && lo < 0) lo = 0;
  } else {
    const d = Math.max(Math.abs(hi) * 0.06, Math.pow(10, -res.digits) * 2);
    lo -= d;
    hi += d;
  }
  const xMin = res.points[0].dose;
  const xMax = res.points[res.points.length - 1].dose;
  const logSpan = Math.log(xMax / xMin) || 1;
  const mapX = (dose) => pad.l + (Math.log(dose / xMin) / logSpan) * pw;
  const mapY = (v) => pad.t + ph * (1 - (v - lo) / (hi - lo));

  // Сетка и подписи Y
  ctx.font = `500 10.5px ${MONO}`;
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    const y = mapY(v);
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(pad.l + pw, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,175,190,.85)';
    ctx.textAlign = 'right';
    ctx.fillText(fmtNum(v, Math.min(3, Math.max(0, res.digits - 1))), pad.l - 7, y);
  }
  if (res.readoutUnit) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(150,175,190,.7)';
    ctx.font = `600 10px ${FONT}`;
    ctx.fillText(res.readoutUnit, 6, pad.t - 6);
  }
  // Подписи X (логарифмическая шкала доз)
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const dose = xMin * Math.pow(xMax / xMin, i / ticks);
    const x = mapX(dose);
    if (i > 0 && i < ticks) {
      ctx.strokeStyle = 'rgba(255,255,255,.05)';
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(150,175,190,.85)';
    ctx.font = `500 10.5px ${MONO}`;
    ctx.textAlign = i === 0 ? 'left' : i === ticks ? 'right' : 'center';
    ctx.fillText(fmtDose(dose), x, pad.t + ph + 13);
  }
  ctx.fillStyle = 'rgba(150,175,190,.7)';
  ctx.font = `600 10px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`доза, ${res.unit} (лог. шкала)`, pad.l + pw, pad.t + ph + 27);
  // Оси
  ctx.strokeStyle = 'rgba(126,180,200,.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t);
  ctx.lineTo(pad.l, pad.t + ph);
  ctx.lineTo(pad.l + pw, pad.t + ph);
  ctx.stroke();

  const color = res.chemColor || '#38e0c8';
  // EC50 — вертикальная пунктирная линия
  if (res.ec50) {
    const x = mapX(res.ec50);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255,180,84,.75)';
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + ph);
    ctx.stroke();
    ctx.restore();
    const label = `EC₅₀ ≈ ${fmtDose(res.ec50)} ${res.unit}`;
    ctx.font = `600 11px ${FONT}`;
    const tw = ctx.measureText(label).width;
    const lx = Math.min(pad.l + pw - tw - 6, Math.max(pad.l + 4, x + 6));
    ctx.fillStyle = 'rgba(8,20,29,.85)';
    ctx.fillRect(lx - 4, pad.t + 2, tw + 8, 16);
    ctx.fillStyle = '#ffb454';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx, pad.t + 10);
  }
  // Кривая и точки
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  res.points.forEach((p, i) => {
    const x = mapX(p.dose);
    const y = mapY(p.value);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  for (const p of res.points) {
    const x = mapX(p.dose);
    const y = mapY(p.value);
    ctx.fillStyle = '#0b1a25';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export class DoseDialog {
  /**
   * @param {Object} els
   * @param {HTMLDialogElement} els.dialog
   * @param {HTMLElement} els.closeBtn
   * @param {HTMLElement} els.objEl
   * @param {HTMLSelectElement} els.chemSel
   * @param {HTMLSelectElement} els.readoutSel
   * @param {HTMLSelectElement} els.timeSel
   * @param {HTMLSelectElement} els.pointsSel
   * @param {HTMLButtonElement} els.runBtn
   * @param {HTMLCanvasElement} els.canvas
   * @param {HTMLElement} els.summaryEl
   * @param {HTMLElement} els.statusEl
   */
  constructor(els) {
    this.els = els;
    this.dialog = els.dialog;
    this.objId = null;
    this.last = null;
    this.timer = 0;
    for (const opt of DOSE_TIME_OPTIONS) els.timeSel.append(el('option', { value: String(opt), text: `${opt} мин` }));
    els.timeSel.value = '30';
    for (const opt of DOSE_POINT_OPTIONS) els.pointsSel.append(el('option', { value: String(opt), text: `${opt} точек` }));
    els.pointsSel.value = '9';
    for (const c of CHEMICALS) {
      if (c.palette === false) continue;
      els.chemSel.append(el('option', { value: c.id, text: c.name }));
    }
    els.closeBtn.addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    els.runBtn.addEventListener('click', () => this.run());
    for (const s of [els.chemSel, els.readoutSel, els.timeSel, els.pointsSel]) s.addEventListener('change', () => this.run());
  }

  /** Открыть диалог для камеры objId (вещество по умолчанию — chemId). */
  open(objId, chemId = null) {
    const def = getObjectDef(objId);
    if (!def) return;
    this.objId = objId;
    this.els.objEl.textContent = def.name;
    if (chemId && getChemical(chemId)) this.els.chemSel.value = chemId;
    const readouts = def.model.readouts(def.model.createState());
    clear(this.els.readoutSel);
    for (const r of readouts) {
      const unit = r.unit ? `, ${r.unit}` : '';
      this.els.readoutSel.append(el('option', { value: r.key, text: `${r.label}${unit}` }));
    }
    const preferred = readouts.find((r) => r.group !== 'medium') || readouts[0];
    this.els.readoutSel.value = preferred.key;
    if (!this.dialog.open) this.dialog.showModal();
    this.run();
  }

  run() {
    if (!this.objId) return;
    const opts = {
      objId: this.objId, chemId: this.els.chemSel.value, readoutKey: this.els.readoutSel.value,
      minutes: Number(this.els.timeSel.value) || 30, points: Number(this.els.pointsSel.value) || 9,
    };
    this.els.runBtn.disabled = true;
    this.els.statusEl.textContent = 'Считаем кривую…';
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      try {
        const res = doseResponse(opts);
        this.last = res;
        drawDoseCurve(this.els.canvas, res);
        this.els.summaryEl.textContent = describeDoseResponse(res);
        this.els.statusEl.textContent = `Точек: ${res.points.length} · время: ${res.minutes} мин · дозы: ${fmtDose(res.min)}–${fmtDose(res.max)} ${res.unit}`;
      } catch (err) {
        this.els.summaryEl.textContent = 'Не удалось рассчитать кривую.';
        this.els.statusEl.textContent = err instanceof Error ? err.message : String(err);
      } finally {
        this.els.runBtn.disabled = false;
      }
    }, 20);
  }
}
