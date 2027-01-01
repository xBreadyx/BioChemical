/** График в доке: кинетика концентраций (µM / мМ, лин. или лог.) и нормированные показатели камеры. */
import { CHEMICALS } from '../data/chemicals.js';
import { fmtDose, fmtNum, fmtSimTime } from '../utils/format.js';
import { el, clear } from '../utils/dom.js';
import { clamp } from '../sim/kinetics.js';

const EFFECT_COLORS = ['#38e0c8', '#ffb454', '#ff7a8a', '#a78bfa'];
const FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return f * p;
}

function axisNum(v) {
  const a = Math.abs(v);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return v.toLocaleString('ru-RU', { maximumFractionDigits: d });
}

export class ChartView {
  constructor({ canvas, legendEl, world, getObjId }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.legendEl = legendEl;
    this.world = world;
    this.getObjId = getObjId;
    this.mode = 'chems';
    this.log = false;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    this.lastDraw = 0;
    this.legendSig = '';
    this.legendRefs = [];
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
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
    this.lastDraw = 0;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.lastDraw = 0;
    this.legendSig = '';
  }

  setLog(flag) {
    if (flag === this.log) return;
    this.log = flag;
    this.lastDraw = 0;
  }

  invalidate() {
    this.lastDraw = 0;
    this.legendSig = '';
  }

  render(now) {
    if (!this.cssW || !this.cssH) return;
    if (now - this.lastDraw < 66) return;
    this.lastDraw = now;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    const o = this.world.getObject(this.getObjId());
    if (!o || !o.hist.t.length) return;
    const pad = { l: 50, r: 12, t: 12, b: 20 };
    const pw = this.cssW - pad.l - pad.r;
    const ph = this.cssH - pad.t - pad.b;
    if (pw < 40 || ph < 24) return;
    if (this.mode === 'chems') this.drawChems(ctx, o, pad, pw, ph);
    else this.drawEffects(ctx, o, pad, pw, ph);
  }

  drawEmpty(ctx, text) {
    ctx.fillStyle = 'rgba(150,175,190,.85)';
    ctx.font = `500 12.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, this.cssW / 2, this.cssH / 2 - 4);
    ctx.textBaseline = 'alphabetic';
  }

  drawGrid(ctx, pad, pw, ph, yTicks, t0, t1, unitLabel) {
    ctx.lineWidth = 1;
    ctx.font = `500 10.5px ${MONO}`;
    ctx.textBaseline = 'middle';
    for (const tick of yTicks) {
      const y = pad.t + ph * (1 - tick.pos);
      ctx.strokeStyle = 'rgba(255,255,255,.06)';
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(150,175,190,.85)';
      ctx.textAlign = 'right';
      ctx.fillText(tick.label, pad.l - 7, y);
    }
    if (unitLabel) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(150,175,190,.7)';
      ctx.font = `600 10px ${FONT}`;
      ctx.fillText(unitLabel, 4, pad.t - 2);
    }
    ctx.textBaseline = 'alphabetic';
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const frac = i / n;
      const x = pad.l + pw * frac;
      if (i > 0 && i < n) {
        ctx.strokeStyle = 'rgba(255,255,255,.05)';
        ctx.beginPath();
        ctx.moveTo(x, pad.t);
        ctx.lineTo(x, pad.t + ph);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(150,175,190,.85)';
      ctx.font = `500 10.5px ${MONO}`;
      ctx.textAlign = i === 0 ? 'left' : i === n ? 'right' : 'center';
      ctx.fillText(fmtSimTime(t0 + (t1 - t0) * frac, false), x, pad.t + ph + 14);
    }
    ctx.strokeStyle = 'rgba(126,180,200,.25)';
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, pad.t + ph);
    ctx.lineTo(pad.l + pw, pad.t + ph);
    ctx.stroke();
  }

  /** Маркеры событий на графике: тонкие линии для внесений (dose) и красные пунктирные — для опасных событий (danger). */
  drawMarkers(ctx, pad, pw, ph, t0, t1, mapX) {
    const log = this.world.log || [];
    if (!log.length) return;
    ctx.save();
    for (const e of log) {
      if (!(e.t >= t0 - 1e-6 && e.t <= t1 + 1e-6)) continue;
      const isDanger = e.level === 'danger';
      if (!isDanger && e.level !== 'dose') continue;
      const x = Math.max(pad.l + 0.5, Math.min(pad.l + pw - 0.5, mapX(e.t)));
      ctx.beginPath();
      ctx.lineWidth = isDanger ? 1.5 : 1;
      ctx.setLineDash(isDanger ? [4, 3] : [2, 4]);
      ctx.strokeStyle = isDanger ? 'rgba(255,97,116,.55)' : 'rgba(233,243,247,.2)';
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isDanger) {
        ctx.fillStyle = '#ff6174';
        ctx.beginPath();
        ctx.arc(x, pad.t - 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  setLegend(items, sig) {
    if (sig !== this.legendSig) {
      this.legendSig = sig;
      clear(this.legendEl);
      this.legendRefs = [];
      for (const it of items) {
        const val = el('b', { class: 'legend__val' });
        const node = el('span', { class: 'legend__item', style: { '--c': it.color }, title: it.title || it.label }, [
          el('i', { class: 'legend__dot', 'aria-hidden': 'true' }),
          it.label,
          val,
        ]);
        this.legendEl.append(node);
        this.legendRefs.push({ val, node });
      }
    }
    for (let i = 0; i < items.length; i++) {
      const ref = this.legendRefs[i];
      if (ref && ref.val.textContent !== items[i].value) ref.val.textContent = items[i].value;
    }
  }

  drawChems(ctx, o, pad, pw, ph) {
    const h = o.hist;
    const list = [];
    for (const chem of CHEMICALS) {
      const arr = h.chems[chem.id];
      if (!arr || !arr.length) continue;
      let mx = 0;
      for (let i = 0; i < arr.length; i++) if (arr[i] > mx) mx = arr[i];
      if (mx > 1e-4) list.push({ chem, arr, mx });
    }
    if (!list.length) {
      this.drawEmpty(ctx, 'Добавьте вещество в камеру — здесь появится кинетика его концентрации');
      this.setLegend([], '');
      return;
    }
    const times = h.t;
    const t0 = times[0];
    const t1 = Math.max(times[times.length - 1], t0 + 0.5);
    const gMax = Math.max(...list.map((it) => it.mx));
    const unit = gMax >= 1000 ? 'мМ' : 'мкМ';
    const div = gMax >= 1000 ? 1000 : 1;

    let mapY;
    if (this.log) {
      let minPos = Infinity;
      for (const it of list) for (const v of it.arr) if (v > 0 && v < minPos) minPos = v;
      const lo = Math.floor(Math.log10(minPos)) - 0.35;
      const hi = Math.ceil(Math.log10(gMax)) + 0.35;
      mapY = (v) => pad.t + ph * (1 - (Math.log10(v) - lo) / (hi - lo));
      const yTicks = [];
      for (let d = Math.ceil(lo); d <= Math.floor(hi); d++) {
        yTicks.push({ pos: (d - lo) / (hi - lo), label: axisNum(10 ** d / div) });
      }
      this.drawGrid(ctx, pad, pw, ph, yTicks, t0, t1, `${unit} · лог. шкала`);
    } else {
      const yMax = niceMax(gMax);
      mapY = (v) => pad.t + ph * (1 - v / yMax);
      const yTicks = [];
      for (let i = 0; i <= 4; i++) yTicks.push({ pos: i / 4, label: axisNum((yMax * i) / 4 / div) });
      this.drawGrid(ctx, pad, pw, ph, yTicks, t0, t1, unit);
    }
    const mapX = (t) => pad.l + ((t - t0) / (t1 - t0)) * pw;
    this.drawMarkers(ctx, pad, pw, ph, t0, t1, mapX);

    for (const it of list) {
      const arr = it.arr;
      ctx.strokeStyle = it.chem.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < arr.length; i++) {
        const v = arr[i];
        if (this.log && v <= 0) {
          started = false;
          continue;
        }
        const x = mapX(times[i]);
        const y = mapY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const lv = arr[arr.length - 1];
      if (lv > 0 || !this.log) {
        ctx.fillStyle = it.chem.color;
        ctx.beginPath();
        ctx.arc(mapX(times[times.length - 1]), mapY(lv), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const items = list.map((it) => {
      const last = it.arr[it.arr.length - 1];
      const cu = it.chem.dose.unit;
      const shown = cu === 'мМ' ? last / 1000 : last;
      return {
        id: it.chem.id,
        label: it.chem.name,
        color: it.chem.color,
        value: `${fmtDose(shown)} ${cu === '%' ? '%' : cu}`,
        title: `${it.chem.summary} ${it.chem.mechanism}`,
      };
    });
    this.setLegend(items, items.map((it) => it.id).join(','));
  }

  drawEffects(ctx, o, pad, pw, ph) {
    const h = o.hist;
    const defs = o.model.chartSeries(o.state);
    const times = h.t;
    const t0 = times[0];
    const t1 = Math.max(times[times.length - 1], t0 + 0.5);
    const series = defs.map((d, i) => ({ def: d, color: EFFECT_COLORS[i % EFFECT_COLORS.length], arr: h.series[d.key] || [] }));
    if (!series.some((s) => s.arr.length > 1)) {
      this.drawEmpty(ctx, 'Показатели появятся после первых шагов модели');
      this.setLegend([], '');
      return;
    }
    const yTicks = [0, 25, 50, 75, 100].map((p) => ({ pos: p / 100, label: `${p}%` }));
    this.drawGrid(ctx, pad, pw, ph, yTicks, t0, t1, '');
    const mapX = (t) => pad.l + ((t - t0) / (t1 - t0)) * pw;
    this.drawMarkers(ctx, pad, pw, ph, t0, t1, mapX);
    for (const s of series) {
      const dom = s.def.domain && s.def.domain.length === 2 ? s.def.domain : [0, 100];
      const [lo, hi] = dom;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < s.arr.length; i++) {
        const v = clamp((s.arr[i] - lo) / (hi - lo), 0, 1);
        const x = mapX(times[i]);
        const y = pad.t + ph * (1 - v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const last = s.arr[s.arr.length - 1];
      const lv = clamp((last - lo) / (hi - lo), 0, 1);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(mapX(times[times.length - 1]), pad.t + ph * (1 - lv), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const items = defs.map((d, i) => ({
      id: d.key,
      label: d.label,
      color: EFFECT_COLORS[i % EFFECT_COLORS.length],
      value: `${fmtNum(d.value, d.digits)}${d.unit ? ` ${d.unit}` : ''}`,
    }));
    this.setLegend(items, `e:${items.map((it) => it.id).join(',')}`);
  }
}
