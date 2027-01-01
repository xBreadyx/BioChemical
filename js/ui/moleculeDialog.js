/**
 * Диалог «Молекулярный уровень»: живая анимация мембраны, ДНК, рецепторов и ферментов
 * выбранной камеры. Читает состояние мира в реальном времени (окно можно не закрывать —
 * модель продолжает идти, и сцена реагирует на дозы веществ).
 */
import { OBJECTS, getObjectDef } from '../data/objects.js';
import { molecularProfile } from '../sim/molecular.js';
import { drawCellScene } from '../render/moleculeArt.js';
import { drawDnaPanel, drawEventsPanel, drawEnvPanel, drawEnvScene } from '../render/dnaArt.js';
import { withAlpha, glow } from '../render/drawKit.js';
import { clamp } from '../sim/kinetics.js';

const W = 920;
const H = 500;
const CELL_BOX = { x: 6, y: 44, w: 600, h: 450 };
const DNA_BOX = { x: 614, y: 44, w: 300, h: 206 };
const EVENTS_BOX = { x: 614, y: 258, w: 300, h: 236 };
const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const LEVEL_COLOR = { ok: '#3fe0c0', info: '#7fb8ff', warn: '#ffb454', danger: '#ff6174', dead: '#a9b6c2' };

function chip(ctx, right, y, text, color) {
  ctx.save();
  ctx.font = `700 10px ${MONO}`;
  const w = ctx.measureText(text).width + 18;
  const x = right - w;
  ctx.fillStyle = withAlpha(color, 0.14);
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

export class MoleculeDialog {
  /**
   * @param {{ dialog: HTMLDialogElement, closeBtn: HTMLElement, canvas: HTMLCanvasElement, objSelect: HTMLSelectElement }} els
   */
  constructor({ dialog, closeBtn, canvas, objSelect }) {
    this.dialog = dialog;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.objSelect = objSelect;
    this.world = null;
    this.objId = 'neuron';
    this.raf = 0;
    this.t0 = 0;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    for (const o of OBJECTS) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.name;
      objSelect.append(opt);
    }
    closeBtn.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => this.stop());
    objSelect.addEventListener('change', () => {
      this.objId = objSelect.value;
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.frame = this.frame.bind(this);
    this.resize();
  }

  /** @param {import('../sim/world.js').World} world @param {string} objId */
  open(world, objId) {
    this.world = world;
    this.objId = objId && getObjectDef(objId) ? objId : 'neuron';
    this.objSelect.value = this.objId;
    if (!this.dialog.open) this.dialog.showModal();
    this.resize();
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
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  frame(now) {
    if (!this.dialog.open) {
      this.stop();
      return;
    }
    const rec = this.world && this.world.objects[this.objId];
    if (rec) this.render(now, rec);
    this.raf = requestAnimationFrame(this.frame);
  }

  render(now, rec) {
    if (!this.cssW || !this.cssH) return;
    const ctx = this.ctx;
    const s = rec.state;
    const t = (now - this.t0) / 1000;
    const profile = molecularProfile(this.objId, s);
    const status = rec.model.status(s);
    const levelCol = LEVEL_COLOR[status.level] || LEVEL_COLOR.info;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#06111a';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    const scale = Math.min(this.cssW / W, this.cssH / H);
    const offX = (this.cssW - W * scale) / 2;
    const offY = (this.cssH - H * scale) / 2;
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);

    // Шапка: камера, статус, ключевые молекулярные показатели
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
    ctx.fillText(rec.def.name, 18, 20);
    const nw = ctx.measureText(rec.def.name).width;
    glow(ctx, 18 + nw + 22, 20, 12, levelCol, 0.35);
    ctx.fillStyle = levelCol;
    ctx.beginPath();
    ctx.arc(18 + nw + 20, 20, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `700 11.5px ${FONT}`;
    ctx.fillText(status.label, 18 + nw + 30, 20);

    let rx = 904;
    const ros = s.ros;
    if (typeof ros === 'number') {
      const rosCol = ros > 1 ? '#ff6174' : ros > 0.5 ? '#ffb454' : '#3fe0c0';
      rx -= chip(ctx, rx, 20, `ROS ${ros.toFixed(2)}`, rosCol) + 6;
    }
    if (profile.dna && profile.dna.present) {
      const d = profile.dna.damage;
      const dCol = d < 0.08 ? '#3fe0c0' : d < 0.3 ? '#ffd08a' : d < 0.62 ? '#ffb454' : '#ff6174';
      rx -= chip(ctx, rx, 20, `ДНК ${Math.round(d * 100)} %`, dCol) + 6;
    }
    if (profile.membrane) {
      const m = profile.membrane;
      const mCol = m.integrity < 0.5 || m.stress > 0.7 ? '#ff6174' : m.stress > 0.3 || m.integrity < 0.88 ? '#ffb454' : '#3fe0c0';
      rx -= chip(ctx, rx, 20, `Мембрана ${Math.round(m.integrity * 100)} %`, mCol) + 6;
    } else if (profile.env) {
      const e = profile.env;
      const qCol = e.quality >= 80 ? '#3fe0c0' : e.quality >= 55 ? '#ffb454' : '#ff6174';
      rx -= chip(ctx, rx, 20, `pH ${e.ph.toFixed(2)}`, e.ph < 6.5 || e.ph > 8.5 ? '#ff6174' : '#3fe0c0') + 6;
      rx -= chip(ctx, rx, 20, `Качество ${Math.round(clamp(e.quality, 0, 100))}/100`, qCol) + 6;
    }
    ctx.restore();

    // Основные панели
    if (profile.env) {
      drawEnvScene(ctx, CELL_BOX, profile, s, t);
      drawEnvPanel(ctx, DNA_BOX, profile, t);
    } else {
      drawCellScene(ctx, CELL_BOX, profile, s, t);
      drawDnaPanel(ctx, DNA_BOX, profile, t);
    }
    drawEventsPanel(ctx, EVENTS_BOX, profile, t);
  }
}
