/**
 * Диалог «Опыт на мышах» (in vivo, учебная модель острой токсичности):
 * выбор вещества и дозы в мг/кг, анимация симптомов у мыши, хронология и исход опыта.
 */
import { CHEMICALS, CHEMICAL_GROUPS } from '../data/chemicals.js';
import { simulateMouse, mouseConfig } from '../sim/mouse.js';
import { drawMouseScene, pill } from '../render/mouseArt.js';
import { withAlpha, glow } from '../render/drawKit.js';
import { clamp } from '../sim/kinetics.js';
import { el, clear } from '../utils/dom.js';

const W = 920;
const H = 420;
const SCENE = { x: 6, y: 44, w: 908, h: 318 };
const TL = { x: 28, y: 392, w: 864, h: 8 };
const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const OUTCOME_COLOR = { none: '#3fe0c0', mild: '#86efac', moderate: '#ffb454', severe: '#ff7a8a', dead: '#ff6174' };
const PLAY_MS = 9000;

function hazardColor(s) {
  if (!s.alive) return '#ff6174';
  if (s.convulsions > 0.3 || s.reflex < 0.5) return '#ff7a8a';
  if (s.ataxia > 0.3 || s.sedation > 0.3 || s.dyspnea > 0.3) return '#ffb454';
  if (s.activity > 1.1 || s.diarrhea > 0.2 || s.tremor > 0.25) return '#ffd08a';
  return '#3fe0c0';
}

export class MouseDialog {
  /**
   * @param {{ dialog: HTMLDialogElement, closeBtn: HTMLElement, canvas: HTMLCanvasElement, chemSel: HTMLSelectElement,
   *   doseRange: HTMLInputElement, doseValueEl: HTMLElement, durSel: HTMLSelectElement, ratioBtns: HTMLElement[],
   *   replayBtn: HTMLElement, summaryEl: HTMLElement, signsEl: HTMLElement, noteEl: HTMLElement }} els
   */
  constructor(els) {
    this.els = els;
    this.ctx = els.canvas.getContext('2d');
    this.dialog = els.dialog;
    this.res = null;
    this.cfg = null;
    this.pendingPlay = false;
    this.playStart = 0;
    this.t0 = 0;
    this.raf = 0;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;

    for (const g of CHEMICAL_GROUPS) {
      const items = CHEMICALS.filter((c) => c.group === g.id && mouseConfig(c.id));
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

    els.closeBtn.addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    this.dialog.addEventListener('close', () => this.stop());
    els.chemSel.addEventListener('change', () => {
      const cfg = mouseConfig(els.chemSel.value);
      if (cfg) {
        this.cfg = cfg;
        this.setDose(cfg.def);
      }
      this.run();
    });
    els.doseRange.addEventListener('input', () => {
      this.updateDoseLabel();
      this.run({ keepPlay: false });
    });
    els.durSel.addEventListener('change', () => this.run());
    for (const b of els.ratioBtns) {
      b.addEventListener('click', () => {
        if (!this.cfg) return;
        const target = clamp(this.cfg.ld50 * Number(b.dataset.ratio), this.cfg.lo, this.cfg.hi);
        this.setDose(target);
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
    const cfg = mouseConfig(chemId) || mouseConfig('ethanol');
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
    const f = (Math.log(clamp(dose, cfg.lo, cfg.hi)) - a) / (b - a);
    return clamp(f, 0, 1);
  }

  doseFromPos(pos) {
    const cfg = this.cfg;
    const a = Math.log(cfg.lo);
    const b = Math.log(cfg.hi);
    return Math.exp(a + clamp(pos, 0, 1) * (b - a));
  }

  currentDose() {
    return this.cfg ? this.doseFromPos(Number(this.els.doseRange.value) / 1000) : 0;
  }

  setDose(dose) {
    if (!this.cfg) return;
    this.els.doseRange.value = String(Math.round(this.logPos(dose) * 1000));
    this.updateDoseLabel();
  }

  updateDoseLabel() {
    if (!this.cfg) return;
    const d = this.currentDose();
    const ratio = d / this.cfg.ld50;
    const txt = `${d < 1 ? d.toFixed(3) : d < 10 ? d.toFixed(2) : Math.round(d)} мг/кг · ${ratio < 1 ? ratio.toFixed(2) : ratio < 10 ? ratio.toFixed(1) : Math.round(ratio)} × LD50`;
    this.els.doseValueEl.textContent = txt;
    this.els.doseRange.setAttribute('aria-valuetext', txt);
  }

  run() {
    this.cfg = mouseConfig(this.els.chemSel.value) || this.cfg;
    if (!this.cfg) return;
    const dose = this.currentDose();
    const minutes = Number(this.els.durSel.value) || 240;
    this.res = simulateMouse(this.cfg.id, dose, { minutes });
    this.renderText();
    this.replay();
  }

  replay() {
    this.playStart = performance.now();
    this.pendingPlay = true;
  }

  renderText() {
    const r = this.res;
    if (!r) return;
    this.els.summaryEl.textContent = r.summary;
    this.els.noteEl.textContent = `${r.ld50Note} Модель учебная и полуколичественная: LD50 — ориентировочные литературные значения, кинетика упрощена (одно вещество, без повторных введений и видовых различий). Опыты на животных в реальности заменяют клеточными и компьютерными моделями — принцип 3R (Replace, Reduce, Refine).`;
    this.els.canvas.setAttribute('aria-label', `Опыт на мышах: ${r.summary}`);
    clear(this.els.signsEl);
    if (!r.signs.length) {
      this.els.signsEl.append(el('li', { class: 'mouse-sign mouse-sign--none', text: 'Признаков интоксикации не выявлено' }));
    } else {
      for (const s of r.signs) this.els.signsEl.append(el('li', { class: 'mouse-sign', text: s }));
    }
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
    if (!this.cssW || !this.cssH) return;
    const ctx = this.ctx;
    const r = this.res;
    const cfg = r.cfg;
    const tReal = (now - this.t0) / 1000;
    const progress = clamp((now - this.playStart) / PLAY_MS, 0, 1);
    const idx = Math.min(r.samples.length - 1, Math.round(progress * (r.samples.length - 1)));
    const sample = r.samples[idx];
    const oCol = OUTCOME_COLOR[r.outcome] || '#3fe0c0';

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
    const dTxt = `${r.dose < 1 ? r.dose.toFixed(3) : r.dose < 10 ? r.dose.toFixed(2) : Math.round(r.dose)} мг/кг`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = '#eaf4f8';
    ctx.fillText(cfg.name, 18, 20);
    const nw = ctx.measureText(cfg.name).width;
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = 'rgba(170,205,220,.85)';
    ctx.fillText(`· ${dTxt} · ${r.peakE < 1 ? r.peakE.toFixed(2) : r.peakE.toFixed(1)} × LD50`, 18 + nw + 10, 20, 300);
    let rx = 904;
    rx -= pill(ctx, rx, 20, `T+ ${Math.round(sample.t)} / ${r.minutes} мин`, '#8fb4c7') + 6;
    rx -= pill(ctx, rx, 20, r.outcomeLabel, oCol) + 6;
    ctx.restore();

    drawMouseScene(ctx, SCENE, sample, cfg, tReal);

    // Хронология: цветовая полоса тяжести состояния, курсор и шкала времени
    ctx.save();
    ctx.fillStyle = 'rgba(7,20,31,.9)';
    ctx.strokeStyle = 'rgba(126,180,200,.18)';
    ctx.beginPath();
    ctx.roundRect(6, 368, 908, 48, 12);
    ctx.fill();
    ctx.stroke();
    const n = r.samples.length;
    const segW = TL.w / n;
    for (let i = 0; i < n; i++) {
      const sm = r.samples[i];
      ctx.fillStyle = withAlpha(hazardColor(sm), i <= idx ? 0.95 : 0.35);
      ctx.fillRect(TL.x + i * segW, TL.y, Math.max(1.5, segW + 0.5), TL.h);
    }
    if (r.deathT != null) {
      const dx = TL.x + (r.deathT / r.minutes) * TL.w;
      ctx.strokeStyle = '#ff6174';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(dx, TL.y - 8);
      ctx.lineTo(dx, TL.y + TL.h + 8);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff8a95';
      ctx.font = `700 9px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(`гибель ${Math.round(r.deathT)} мин`, clamp(dx, TL.x + 46, TL.x + TL.w - 46), TL.y - 14);
    }
    const cx = TL.x + (sample.t / r.minutes) * TL.w;
    glow(ctx, cx, TL.y + TL.h / 2, 16, '#ffffff', 0.25);
    ctx.fillStyle = '#eaf4f8';
    ctx.beginPath();
    ctx.arc(cx, TL.y + TL.h / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 9.5px ${MONO}`;
    ctx.fillStyle = 'rgba(160,195,210,.8)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('0 мин', TL.x, TL.y + 24);
    ctx.textAlign = 'right';
    ctx.fillText(`${r.minutes} мин`, TL.x + TL.w, TL.y + 24);
    ctx.textAlign = 'center';
    ctx.fillText('хронология состояния: активность → атаксия → судороги → гибель', TL.x + TL.w / 2, TL.y + 24);
    ctx.restore();
  }
}
