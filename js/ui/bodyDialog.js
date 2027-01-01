/**
 * Диалог «Организм»: учебная PK/PD-симуляция — путь вещества в организме (внутрь / в/в / в/м),
 * концентрация в плазме, терапевтический диапазон, токсический порог, эффект и пресеты пациента
 * (ХБП, цирроз). Анимация: силуэт с органами, частицы в кровотоке, кривая концентрации.
 */
import { CHEMICALS, CHEMICAL_GROUPS } from '../data/chemicals.js';
import { pkConfig, simulatePk, PK_ROUTES, PK_PATIENTS } from '../sim/pk.js';
import { drawBodyScene, drawPkChart, drawPkStats } from '../render/bodyArt.js';
import { withAlpha } from '../render/drawKit.js';
import { clamp } from '../sim/kinetics.js';

const W = 920;
const H = 470;
const BODY = { x: 6, y: 44, w: 404, h: 418 };
const CHART = { x: 420, y: 44, w: 494, h: 252 };
const STATS = { x: 420, y: 304, w: 494, h: 158 };
const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const VERDICT_COLOR = { low: '#7fb8ff', therapeutic: '#3fe0c0', high: '#ffb454', toxic: '#ff6174' };
const PLAY_MS = 10000;

const num = (x, d) => x.toFixed(d).replace('.', ',');
const fmtC = (c) => {
  if (!(c > 0)) return '0';
  if (c >= 100) return String(Math.round(c));
  if (c >= 10) return num(c, 1);
  if (c >= 1) return num(c, 2);
  if (c >= 0.01) return num(c, 3);
  if (c >= 0.0001) return num(c, 4);
  return c.toExponential(1).replace('.', ',');
};

function pill(ctx, right, y, text, color) {
  ctx.save();
  ctx.font = `700 10px ${MONO}`;
  const w = ctx.measureText(text).width + 18;
  const x = right - w;
  ctx.fillStyle = withAlpha(color, 0.14);
  ctx.strokeStyle = withAlpha(color, 0.45);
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

export class BodyDialog {
  /**
   * @param {{ dialog: HTMLDialogElement, closeBtn: HTMLElement, canvas: HTMLCanvasElement, chemSel: HTMLSelectElement,
   *   routeSel: HTMLSelectElement, intervalSel: HTMLSelectElement, durSel: HTMLSelectElement, patientSel: HTMLSelectElement,
   *   doseRange: HTMLInputElement, doseValueEl: HTMLElement, multBtns: HTMLElement[], replayBtn: HTMLElement,
   *   summaryEl: HTMLElement, noteEl: HTMLElement }} els
   */
  constructor(els) {
    this.els = els;
    this.ctx = els.canvas.getContext('2d');
    this.dialog = els.dialog;
    this.res = null;
    this.cfg = null;
    this.playStart = 0;
    this.t0 = 0;
    this.raf = 0;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;

    for (const g of CHEMICAL_GROUPS) {
      const items = CHEMICALS.filter((c) => c.group === g.id && pkConfig(c.id));
      if (!items.length) continue;
      const og = document.createElement('optgroup');
      og.label = g.title;
      for (const c of items) {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name;
        og.append(opt);
      }
      els.chemSel.append(og);
    }
    for (const r of PK_ROUTES) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.label;
      els.routeSel.append(opt);
    }
    for (const [id, p] of Object.entries(PK_PATIENTS)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = p.title;
      els.patientSel.append(opt);
    }

    els.closeBtn.addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    this.dialog.addEventListener('close', () => this.stop());
    els.chemSel.addEventListener('change', () => {
      const cfg = pkConfig(els.chemSel.value);
      if (cfg) {
        this.cfg = cfg;
        this.setDose(cfg.def);
      }
      this.run();
    });
    els.doseRange.addEventListener('input', () => {
      this.updateDoseLabel();
      this.run();
    });
    for (const s of [els.routeSel, els.intervalSel, els.durSel, els.patientSel]) s.addEventListener('change', () => this.run());
    for (const b of els.multBtns) {
      b.addEventListener('click', () => {
        if (!this.cfg) return;
        this.setDose(clamp(this.cfg.def * Number(b.dataset.mult), this.cfg.lo, this.cfg.hi));
        this.run();
      });
    }
    els.replayBtn.addEventListener('click', () => this.replay());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(els.canvas);
    this.frame = this.frame.bind(this);
    this.resize();
  }

  /** @param {string} [chemId] вещество по умолчанию (например, выбранное в палитре) */
  open(chemId) {
    const cfg = pkConfig(chemId) || pkConfig('paracetamol');
    if (cfg) {
      this.els.chemSel.value = cfg.id;
      this.cfg = cfg;
      this.setDose(cfg.def);
    }
    if (!this.dialog.open) this.dialog.showModal();
    this.resize();
    this.run();
    this.start();
  }

  start() {
    if (this.raf) return;
    this.t0 = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resize() {
    const w = this.els.canvas.clientWidth;
    const h = this.els.canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.els.canvas.width = Math.round(w * dpr);
    this.els.canvas.height = Math.round(h * dpr);
  }

  logPos(dose) {
    const cfg = this.cfg;
    const a = Math.log(cfg.lo);
    const b = Math.log(cfg.hi);
    return clamp((Math.log(clamp(dose, cfg.lo, cfg.hi)) - a) / (b - a), 0, 1);
  }

  currentDose() {
    const cfg = this.cfg;
    if (!cfg) return 0;
    const a = Math.log(cfg.lo);
    const b = Math.log(cfg.hi);
    return Math.exp(a + clamp(Number(this.els.doseRange.value) / 1000, 0, 1) * (b - a));
  }

  setDose(dose) {
    if (!this.cfg) return;
    this.els.doseRange.value = String(Math.round(this.logPos(dose) * 1000));
    this.updateDoseLabel();
  }

  updateDoseLabel() {
    if (!this.cfg) return;
    const d = this.currentDose();
    const txt = `${d < 0.01 ? d.toFixed(4) : d < 1 ? d.toFixed(3) : d < 10 ? d.toFixed(2) : d < 100 ? d.toFixed(1) : Math.round(d)} мг/кг`;
    this.els.doseValueEl.textContent = txt;
    this.els.doseRange.setAttribute('aria-valuetext', txt);
  }

  run() {
    this.cfg = pkConfig(this.els.chemSel.value) || this.cfg;
    if (!this.cfg) return;
    const dose = this.currentDose();
    const route = this.els.routeSel.value;
    const intervalH = Number(this.els.intervalSel.value) || 0;
    const durationH = Number(this.els.durSel.value) || 24;
    const presetId = this.els.patientSel.value;
    this.res = simulatePk({ chemId: this.cfg.id, dose, route, intervalH, durationH, presetId });
    if (!this.res) return;
    this.els.summaryEl.textContent = this.res.summary;
    this.els.canvas.setAttribute('aria-label', `Организм: ${this.res.summary}`);
    this.replay();
  }

  replay() {
    this.playStart = performance.now();
  }

  frame(now) {
    if (!this.dialog.open) {
      this.stop();
      return;
    }
    if (this.res) this.render(now);
    this.raf = requestAnimationFrame(this.frame);
  }

  render(now) {
    if (!this.cssW || !this.cssH || !this.res) return;
    const ctx = this.ctx;
    const r = this.res;
    const cfg = r.cfg;
    const tReal = (now - this.t0) / 1000;
    const progress = clamp((now - this.playStart) / PLAY_MS, 0, 1);
    const sampleT = progress * r.durationH;
    const idx = Math.min(r.samples.length - 1, Math.max(0, Math.round((sampleT / r.durationH) * (r.samples.length - 1))));
    const sample = r.samples[idx];
    const effectCur = r.localEffect[idx];
    const vCol = VERDICT_COLOR[r.verdict] || '#7fb8ff';

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.els.canvas.width, this.els.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#06111a';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    const scale = Math.min(this.cssW / W, this.cssH / H);
    const offX = (this.cssW - W * scale) / 2;
    const offY = (this.cssH - H * scale) / 2;
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);

    // Шапка
    ctx.save();
    ctx.fillStyle = 'rgba(7,20,31,.92)';
    ctx.strokeStyle = 'rgba(126,180,200,.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(6, 2, 908, 36, 12);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = '#eaf4f8';
    ctx.fillText(cfg.name, 18, 20);
    const nw = ctx.measureText(cfg.name).width;
    const dTxt = `${fmtC(r.dose)} мг/кг · ${PK_ROUTES.find((x) => x.id === r.route).label.split(' ')[0].toLowerCase()}`;
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = 'rgba(170,205,220,.85)';
    ctx.fillText(`· ${dTxt}`, 18 + nw + 8, 20, 260);
    let rx = 904;
    rx -= pill(ctx, rx, 20, `T+ ${num(sample.t, sample.t < 10 ? 1 : 0)} / ${r.durationH} ч`, '#8fb4c7') + 6;
    rx -= pill(ctx, rx, 20, r.verdictLabel, vCol) + 6;
    ctx.restore();

    drawBodyScene(ctx, BODY, r, sample, effectCur, tReal);
    drawPkChart(ctx, CHART, r, sample, tReal);
    drawPkStats(ctx, STATS, r, sample, effectCur);
  }
}
