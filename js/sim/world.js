/**
 * Научное ядро симулятора: мир из 9 независимых камер (in vitro / микрокосм).
 * Мир не зависит от DOM и браузера — его можно запускать в Node для тестов.
 */
import { CHEMICALS, getChemical, doseToMicroMolar } from '../data/chemicals.js';
import { OBJECTS } from '../data/objects.js';
import { clamp } from './kinetics.js';
import { drugInteractions } from './interactions.js';
import { fmtNum, fmtDose } from '../utils/format.js';

export const STEP_DT = 0.25; // фиксированный шаг интегратора, мин
export const SAMPLE_DT = 0.5; // шаг записи истории, мин
export const MAX_SAMPLES = 1440; // окно истории: 1440 × 0,5 мин = 12 ч модельного времени
const CHEM_IDS = CHEMICALS.map((c) => c.id);

function makeHist() {
  return { t: [], series: {}, chems: {} };
}

export class World {
  constructor() {
    this.listeners = new Map();
    this.t = 0;
    this.objects = {};
    this.reset();
  }

  /** Подписка на события: 'log' (батч записей), 'bolus' (добавление вещества). */
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  emit(type, payload) {
    const set = this.listeners.get(type);
    if (set) for (const fn of set) fn(payload);
  }

  reset() {
    this.t = 0;
    this.stepAcc = 0;
    this.sampleAcc = 0;
    this.log = [];
    this.logSeq = 0;
    this.objects = {};
    for (const def of OBJECTS) {
      const state = def.model.createState();
      this.objects[def.id] = { def, model: def.model, state, flags: new Set(), hist: makeHist() };
    }
    for (const id of Object.keys(this.objects)) this.sampleObject(id);
    this.emit('reset', null);
  }

  /** Один шаг интегрирования фиксированной длины по всем камерам. */
  stepOnce() {
    this.t += STEP_DT;
    for (const id of Object.keys(this.objects)) {
      const o = this.objects[id];
      const ctx = { t: this.t, flag: (key, cond, text, level) => this.flag(o, key, cond, text, level) };
      o.model.step(o.state, STEP_DT, ctx);
      this.trackInteractions(o, id);
    }
    this.sampleAcc += STEP_DT;
    if (this.sampleAcc >= SAMPLE_DT - 1e-9) {
      this.sampleAcc -= SAMPLE_DT;
      for (const id of Object.keys(this.objects)) this.sampleObject(id);
    }
    if (this.pending && this.pending.length) {
      const batch = this.pending;
      this.pending = [];
      this.emit('log', batch);
    }
  }

  /** Продвинуть модельное время на dtSim минут (фиксированный шаг + аккумулятор). */
  advance(dtSim) {
    if (!(dtSim > 0)) return;
    this.stepAcc += dtSim;
    let guard = 0;
    while (this.stepAcc >= STEP_DT && guard < 600) {
      this.stepAcc -= STEP_DT;
      this.stepOnce();
      guard++;
    }
    if (guard >= 600) this.stepAcc = 0; // защита от «спирали смерти» после долгой заморозки
  }

  /** Лекарственные взаимодействия: запись в журнал при появлении и снятие флагов при исчезновении. */
  trackInteractions(o, id) {
    const active = drugInteractions(o.state, id);
    const keys = new Set();
    for (const it of active) {
      keys.add(it.id);
      this.flag(o, `ddi:${it.id}`, true, `Взаимодействие — ${it.title}: ${it.text}`, it.level);
    }
    if (o.ddiActive) {
      for (const k of o.ddiActive) if (!keys.has(k)) this.flag(o, `ddi:${k}`, false, '', 'info');
    }
    o.ddiActive = keys;
  }

  flag(o, key, cond, text, level) {
    if (cond) {
      if (!o.flags.has(key)) {
        o.flags.add(key);
        this.addLog(o.def, text, level);
      }
    } else if (o.flags.has(key)) {
      o.flags.delete(key);
    }
  }

  addLog(def, text, level) {
    if (!this.pending) this.pending = [];
    const entry = { seq: ++this.logSeq, t: this.t, objId: def.id, objName: def.name, text, level };
    this.pending.push(entry);
    this.log.push(entry);
    if (this.log.length > 150) this.log.shift();
  }

  sampleObject(id) {
    const o = this.objects[id];
    const h = o.hist;
    h.t.push(this.t);
    const series = o.model.chartSeries(o.state);
    for (const sr of series) {
      if (!h.series[sr.key]) h.series[sr.key] = [];
      h.series[sr.key].push(sr.value);
    }
    for (const cid of CHEM_IDS) {
      if (!h.chems[cid]) h.chems[cid] = [];
      h.chems[cid].push(o.state.medium[cid] || 0);
    }
    // Разреженная обрезка истории (раз в ~6 ч модельного времени), чтобы не копировать массивы каждый шаг
    const extra = h.t.length - MAX_SAMPLES;
    if (extra > MAX_SAMPLES * 0.25) {
      h.t.splice(0, extra);
      for (const key in h.series) h.series[key].splice(0, extra);
      for (const key in h.chems) h.chems[key].splice(0, extra);
    }
  }

  /**
   * Внести вещество в камеру.
   * displayValue — доза в единицах слайдера (µM, мМ или % разбавления).
   * Возвращает { ok, message }.
   */
  addChemical(objId, chemId, displayValue) {
    const o = this.objects[objId];
    const chem = getChemical(chemId);
    if (!o || !chem) return { ok: false, message: 'Неизвестная камера или вещество' };

    let message;
    if (chemId === 'water') {
      const pct = clamp(displayValue, 1, 90);
      const factor = Math.max(0.05, 1 - pct / 100);
      const m = o.state.medium;
      for (const key of Object.keys(m)) m[key] *= factor;
      o.state.dilution *= factor;
      if (o.model.onWater) o.model.onWater(o.state, pct, factor);
      message = `${chem.name}: среда разбавлена на ${fmtNum(pct, 0)}% (×${fmtNum(factor, 2)})`;
    } else {
      const handled = o.model.onAdd ? o.model.onAdd(o.state, chemId, doseToMicroMolar(chem, displayValue), displayValue) : false;
      if (!handled) {
        const amount = doseToMicroMolar(chem, displayValue);
        o.state.medium[chemId] = (o.state.medium[chemId] || 0) + amount;
      }
      const unit = objId === 'soil' && chemId === 'cadmium' ? 'мкмоль/кг' : objId === 'soil' && chemId === 'hcl' ? 'ммоль/кг' : chem.dose.unit;
      message = `${chem.name} ${fmtDose(displayValue)} ${unit}`;
    }

    this.emit('bolus', { objId, chemId, display: displayValue, message });
    this.addLog(o.def, `Внесено: ${message}`, chemId === 'water' ? 'info' : 'dose');
    return { ok: true, message };
  }

  getObject(id) {
    return this.objects[id] || null;
  }

  snapshot(objId) {
    const o = this.objects[objId];
    if (!o) return null;
    return {
      t: this.t,
      status: o.model.status(o.state),
      readouts: o.model.readouts(o.state),
      effects: o.model.effects(o.state),
      chart: o.model.chartSeries(o.state),
    };
  }
}
