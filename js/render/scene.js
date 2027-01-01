/**
 * Сцена: два раздела — «Клетки и среды» (9 камер) и «Системы организма» (кровоток и давление, иммунная клетка).
 * Отрисовка камер, попадания указателя, всплывающие подписи внесения веществ.
 */
import { OBJECTS, getObjectDef } from '../data/objects.js';
import { getChemical, chemColor } from '../data/chemicals.js';
import { fmtNum } from '../utils/format.js';
import { clamp } from '../sim/kinetics.js';
import { drawParticles, withAlpha } from './drawKit.js';
import * as cell from './cellArt.js';
import * as env from './envArt.js';
import * as sys from './systemArt.js';

export const STAGE_W = 1120;
export const STAGE_H = 650;
export const ORDER = [
  'neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'bacteria', 'yeast', 'plant', 'water', 'soil',
  'hemodynamics', 'immune',
];
export const PAGES = ['cells', 'systems'];
export const PAGE_OF = Object.fromEntries(ORDER.map((id) => [id, id === 'hemodynamics' || id === 'immune' ? 'systems' : 'cells']));
export const PAGE_FIRST = { cells: 'neuron', systems: 'hemodynamics' };

const PAGE_IDS = {
  cells: ORDER.slice(0, 9),
  systems: ['hemodynamics', 'immune'],
};

const PAGE_LAYOUTS = {
  cells: {
    neuron: { x: 20, y: 50, w: 242, h: 284 },
    cardiomyocyte: { x: 278, y: 50, w: 242, h: 284 },
    hepatocyte: { x: 20, y: 348, w: 242, h: 284 },
    erythrocyte: { x: 278, y: 348, w: 242, h: 284 },
    bacteria: { x: 536, y: 50, w: 280, h: 186 },
    yeast: { x: 536, y: 244, w: 280, h: 186 },
    plant: { x: 536, y: 438, w: 280, h: 186 },
    water: { x: 832, y: 50, w: 268, h: 284 },
    soil: { x: 832, y: 348, w: 268, h: 284 },
  },
  systems: {
    hemodynamics: { x: 20, y: 50, w: 540, h: 584 },
    immune: { x: 576, y: 50, w: 524, h: 584 },
  },
};

const ZONE_HEADERS = {
  cells: [
    { x0: 20, x1: 520, title: 'ОРГАНИЗМ ЧЕЛОВЕКА', color: '#7fe9db' },
    { x0: 536, x1: 816, title: 'МИКРОБЫ · ГРИБЫ · РАСТЕНИЯ', color: '#ffd08a' },
    { x0: 832, x1: 1100, title: 'АБИОТИЧЕСКАЯ СРЕДА', color: '#b9c9ff' },
  ],
  systems: [
    { x0: 20, x1: 1100, title: 'СИСТЕМЫ ОРГАНИЗМА', hint: 'кровоток · давление · иммунный ответ', color: '#f6a6c1' },
  ],
};

const ILLUSTRATIONS = {
  neuron: cell.drawNeuron,
  cardiomyocyte: cell.drawCardiomyocyte,
  hepatocyte: cell.drawHepatocyte,
  erythrocyte: cell.drawErythrocyte,
  bacteria: cell.drawBacteria,
  yeast: cell.drawYeast,
  plant: cell.drawPlant,
  water: env.drawWater,
  soil: env.drawSoil,
  hemodynamics: sys.drawHemodynamics,
  immune: sys.drawImmune,
};

const LEVEL_COLOR = { ok: '#3fe0c0', info: '#7fb8ff', warn: '#ffb454', danger: '#ff6174', dead: '#a9b6c2' };
const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const ENV_IDS = new Set(['water', 'soil']);

export class Scene {
  constructor({ canvas, tooltip, world, onPick }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tooltip = tooltip;
    this.world = world;
    this.onPick = onPick;
    this.page = 'cells';
    this.selectedId = 'neuron';
    this.hoverId = null;
    this.dropId = null;
    this.activeChemId = null;
    this.bursts = [];
    this.tooltipSig = '';
    this.scale = 1;
    this.offX = 0;
    this.offY = 0;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);

    this.handleMove = this.handleMove.bind(this);
    this.handleLeave = this.handleLeave.bind(this);
    this.handleClick = this.handleClick.bind(this);
    canvas.addEventListener('pointermove', this.handleMove);
    canvas.addEventListener('pointerleave', this.handleLeave);
    canvas.addEventListener('click', this.handleClick);
  }

  destroy() {
    this.ro.disconnect();
    this.canvas.removeEventListener('pointermove', this.handleMove);
    this.canvas.removeEventListener('pointerleave', this.handleLeave);
    this.canvas.removeEventListener('click', this.handleClick);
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
    this.scale = Math.min(w / STAGE_W, h / STAGE_H);
    this.offX = (w - STAGE_W * this.scale) / 2;
    this.offY = (h - STAGE_H * this.scale) / 2;
  }

  toLogical(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left - this.offX) / this.scale,
      y: (clientY - r.top - this.offY) / this.scale,
    };
  }

  chamberAt(clientX, clientY) {
    const p = this.toLogical(clientX, clientY);
    const layout = PAGE_LAYOUTS[this.page];
    for (const id of PAGE_IDS[this.page]) {
      const r = layout[id];
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return id;
    }
    return null;
  }

  /** Переключить раздел сцены: 'cells' | 'systems'. */
  setPage(page) {
    const next = page === 'systems' ? 'systems' : 'cells';
    if (next === this.page) return;
    this.page = next;
    this.hoverId = null;
    this.dropId = null;
    this.tooltip.hidden = true;
    this.tooltipSig = '';
  }

  setSelected(id) {
    this.selectedId = id;
  }

  setActiveChem(chemId) {
    this.activeChemId = chemId;
    this.canvas.style.cursor = this.hoverId ? (chemId ? 'copy' : 'pointer') : 'default';
    this.refreshTooltip();
  }

  setDropHover(id) {
    this.dropId = id;
  }

  burst(objId, chemId, label) {
    this.bursts.push({ objId, chemId, label, at: performance.now() });
    if (this.bursts.length > 12) this.bursts.shift();
  }

  handleClick(e) {
    const id = this.chamberAt(e.clientX, e.clientY);
    if (id) this.onPick(id);
  }

  handleLeave() {
    this.hoverId = null;
    this.tooltip.hidden = true;
    this.canvas.style.cursor = 'default';
  }

  handleMove(e) {
    if (e.pointerType === 'touch') {
      this.tooltip.hidden = true;
      return;
    }
    this.lastPtr = { x: e.clientX, y: e.clientY };
    const hit = this.chamberAt(e.clientX, e.clientY);
    if (hit !== this.hoverId) {
      this.hoverId = hit;
      this.canvas.style.cursor = hit ? (this.activeChemId ? 'copy' : 'pointer') : 'default';
    }
    if (!hit) {
      this.tooltip.hidden = true;
      return;
    }
    const chem = this.activeChemId ? getChemical(this.activeChemId) : null;
    const rec = this.world.objects[hit];
    const st = rec.model.status(rec.state);
    const sig = `${hit}|${st.label}|${st.level}|${this.activeChemId || ''}`;
    if (sig !== this.tooltipSig) {
      this.tooltipSig = sig;
      const strong = document.createElement('strong');
      strong.textContent = rec.def.name;
      const span = document.createElement('span');
      span.textContent = `Статус: ${st.label}`;
      const em = document.createElement('em');
      em.textContent = chem ? `Клик — внести: ${chem.name}` : 'Клик — выбрать камеру';
      this.tooltip.replaceChildren(strong, span, em);
    }
    this.tooltip.hidden = false;
    const tw = this.tooltip.offsetWidth;
    const th = this.tooltip.offsetHeight;
    let x = e.clientX + 16;
    let y = e.clientY + 16;
    if (x + tw > window.innerWidth - 8) x = e.clientX - tw - 12;
    if (y + th > window.innerHeight - 8) y = e.clientY - th - 12;
    this.tooltip.style.left = `${Math.max(8, x)}px`;
    this.tooltip.style.top = `${Math.max(8, y)}px`;
  }

  refreshTooltip() {
    this.tooltipSig = '';
    if (this.hoverId && this.lastPtr) {
      this.handleMove({ clientX: this.lastPtr.x, clientY: this.lastPtr.y, pointerType: 'mouse' });
    } else if (!this.hoverId) {
      this.tooltip.hidden = true;
    }
  }

  render(nowMs) {
    const ctx = this.ctx;
    if (!this.cssW || !this.cssH) return;
    const t = nowMs / 1000;
    const s = this.scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#06111a';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.translate(this.offX, this.offY);
    ctx.scale(s, s);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, STAGE_W, STAGE_H);
    ctx.clip();

    this.drawBackdrop(ctx);
    this.drawZoneHeaders(ctx);
    const map = OBJECTS_BY_ID;
    for (const id of PAGE_IDS[this.page]) this.drawChamber(ctx, map[id], t);
    this.drawBursts(ctx, nowMs);
    ctx.restore();
  }

  drawBackdrop(ctx) {
    const bg = ctx.createLinearGradient(0, 0, STAGE_W, STAGE_H);
    bg.addColorStop(0, '#07141f');
    bg.addColorStop(0.55, '#081826');
    bg.addColorStop(1, '#06111a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    const g1 = ctx.createRadialGradient(150, -40, 0, 150, -40, 520);
    g1.addColorStop(0, this.page === 'systems' ? 'rgba(246,166,193,.1)' : 'rgba(56,224,200,.1)');
    g1.addColorStop(1, 'rgba(56,224,200,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    const g2 = ctx.createRadialGradient(1040, 680, 0, 1040, 680, 560);
    g2.addColorStop(0, 'rgba(127,184,255,.09)');
    g2.addColorStop(1, 'rgba(127,184,255,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    ctx.fillStyle = 'rgba(130,190,210,.07)';
    for (let y = 14; y < STAGE_H; y += 26) {
      for (let x = 14; x < STAGE_W; x += 26) ctx.fillRect(x, y, 1.6, 1.6);
    }
  }

  drawZoneHeaders(ctx) {
    ctx.textBaseline = 'alphabetic';
    for (const z of ZONE_HEADERS[this.page]) {
      ctx.font = `700 11.5px ${FONT}`;
      ctx.fillStyle = z.color;
      ctx.textAlign = 'left';
      ctx.fillText(z.title, z.x0, 30);
      const tw = ctx.measureText(z.title).width;
      let right = z.x1;
      if (z.hint) {
        ctx.font = `500 11px ${FONT}`;
        ctx.fillStyle = 'rgba(150,178,194,.8)';
        ctx.textAlign = 'right';
        ctx.fillText(z.hint, z.x1, 30);
        right = z.x1 - ctx.measureText(z.hint).width - 12;
      }
      ctx.strokeStyle = 'rgba(126,180,200,.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(z.x0 + tw + 10, 26);
      ctx.lineTo(right, 26);
      ctx.stroke();
    }
  }

  drawChamber(ctx, def, t) {
    const r = PAGE_LAYOUTS[this.page][def.id];
    if (!r || !def) return;
    const rec = this.world.objects[def.id];
    const s = rec.state;
    const selected = def.id === this.selectedId;
    const hover = def.id === this.hoverId;
    const drop = def.id === this.dropId;
    const x = r.x;
    const y = r.y;
    const w = r.w;
    const h = r.h;

    // Корпус камеры
    ctx.save();
    const g = ctx.createLinearGradient(x, y, x, y + h);
    if (selected) {
      g.addColorStop(0, withAlpha(def.accent, 0.16));
      g.addColorStop(0.3, 'rgba(14,36,52,.94)');
      g.addColorStop(1, 'rgba(8,22,32,.96)');
    } else {
      g.addColorStop(0, 'rgba(19,43,60,.9)');
      g.addColorStop(1, 'rgba(8,22,32,.93)');
    }
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    if (selected) {
      ctx.shadowColor = withAlpha(def.accent, 0.55);
      ctx.shadowBlur = 22;
    }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = selected || drop ? 2 : 1;
    ctx.strokeStyle = drop ? '#86f5e5' : selected ? def.accent : hover ? 'rgba(170,225,240,.5)' : 'rgba(126,180,200,.16)';
    ctx.stroke();
    ctx.restore();

    // Заголовок камеры
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `700 16px ${FONT}`;
    ctx.fillStyle = '#eaf4f8';
    ctx.fillText(def.name, x + 15, y + 26);
    ctx.textAlign = 'right';
    ctx.font = `600 10px ${FONT}`;
    ctx.fillStyle = 'rgba(150,178,194,.82)';
    ctx.fillText(def.tag.toUpperCase(), x + w - 14, y + 25);

    // Иллюстрация и молекулы в среде
    const box = { x: x + 8, y: y + 36, w: w - 16, h: h - 36 - 34 };
    ILLUSTRATIONS[def.id](ctx, s, box, t);
    const isEnv = ENV_IDS.has(def.id);
    const big = this.page === 'systems';
    drawParticles(
      ctx,
      { x: box.x, y: box.y, w: box.w, h: box.h, pad: big ? 18 : isEnv ? 12 : 9 },
      s,
      t,
      { max: big ? 22 : isEnv ? 28 : 22, perChem: isEnv || big ? 8 : 7 },
    );

    // Подвал: статус и ключевой показатель
    ctx.strokeStyle = 'rgba(126,180,200,.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + h - 33.5);
    ctx.lineTo(x + w - 14, y + h - 33.5);
    ctx.stroke();

    const status = rec.model.status(s);
    const levelColor = LEVEL_COLOR[status.level] || LEVEL_COLOR.info;
    ctx.fillStyle = levelColor;
    ctx.beginPath();
    ctx.arc(x + 20, y + h - 16, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = levelColor;
    ctx.fillText(status.label, x + 29, y + h - 12, w - 120);

    const ro = rec.model.readouts(s)[0];
    if (ro) {
      const val = ro.unit === 'из 100'
        ? `${fmtNum(ro.value, ro.digits)}/100`
        : ro.text || `${fmtNum(ro.value, ro.digits)}${ro.unit ? ` ${ro.unit}` : ''}`;
      ctx.textAlign = 'right';
      ctx.font = `600 12px ${MONO}`;
      ctx.fillStyle = '#dfeaf0';
      ctx.fillText(val, x + w - 15, y + h - 12);
    }

    // Уголки выбранной камеры
    if (selected) {
      ctx.strokeStyle = def.accent;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      const o = 6;
      const len = 12;
      const corners = [
        [x - o, y - o, 1, 1],
        [x + w + o, y - o, -1, 1],
        [x - o, y + h + o, 1, -1],
        [x + w + o, y + h + o, -1, -1],
      ];
      for (const [cx, cy, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * len);
        ctx.stroke();
      }
    }
  }

  drawBursts(ctx, nowMs) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const bu = this.bursts[i];
      const age = (nowMs - bu.at) / 1000;
      if (age > 1.5) {
        this.bursts.splice(i, 1);
        continue;
      }
      const r = PAGE_LAYOUTS[this.page][bu.objId];
      if (!r) continue; // вспышка произошла в камере другого раздела сцены
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h * 0.46;
      const p = age / 1.5;
      const col = chemColor(bu.chemId);
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.75;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 16 + p * Math.min(r.w, r.h) * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = clamp((1 - p) * 1.7, 0, 1);
      ctx.font = `700 12px ${FONT}`;
      const tw = ctx.measureText(bu.label).width + 22;
      const lx = clamp(cx - tw / 2, r.x + 6, r.x + r.w - tw - 6);
      const ly = r.y + 40 - p * 10;
      ctx.fillStyle = 'rgba(6,17,25,.93)';
      ctx.strokeStyle = withAlpha(col, 0.85);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw, 24, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f2fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bu.label, lx + tw / 2, ly + 12.5);
      ctx.restore();
    }
  }
}

const OBJECTS_BY_ID = Object.fromEntries(OBJECTS.map((o) => [o.id, o]));
export { getObjectDef };
