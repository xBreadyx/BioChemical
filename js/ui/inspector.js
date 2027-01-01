/** Инспектор выбранной камеры: статус, показатели с полосами, активные механизмы. */
import { getObjectDef } from '../data/objects.js';
import { el, clear } from '../utils/dom.js';
import { fmtNum } from '../utils/format.js';

export class Inspector {
  /**
   * @param {Record<string, HTMLElement>} els — tag, name, desc, status, metrics, effects
   * @param {import('../sim/world.js').World} world
   */
  constructor(els, world) {
    this.els = els;
    this.world = world;
    this.objId = null;
    this.refs = new Map();
    this.metricsSig = null;
    this.effectsSig = null;
    this.lastAt = 0;
  }

  setObject(id) {
    if (id === this.objId) return;
    this.objId = id;
    const def = getObjectDef(id);
    if (!def) return;
    this.els.tag.textContent = def.tag;
    this.els.name.textContent = def.name;
    this.els.desc.textContent = def.description;
    clear(this.els.metrics);
    this.refs.clear();
    this.metricsSig = null;
    this.effectsSig = null;
    this.lastAt = 0;
    this.update(performance.now(), true);
  }

  /** Принудительно обновить (после сброса опыта). */
  refresh() {
    this.effectsSig = '__stale__';
    this.lastAt = 0;
    this.metricsSig = null;
    this.update(performance.now(), true);
  }

  update(now, force = false) {
    if (!this.objId) return;
    if (!force && now - this.lastAt < 90) return;
    this.lastAt = now;
    const o = this.world.getObject(this.objId);
    if (!o) return;

    const status = o.model.status(o.state);
    const pill = this.els.status;
    if (pill.dataset.level !== status.level) pill.dataset.level = status.level;
    if (pill.textContent !== status.label) pill.textContent = status.label;

    const readouts = o.model.readouts(o.state);
    const sig = readouts.map((r) => `${r.group || 'cell'}:${r.key}`).join('|');
    if (sig !== this.metricsSig) {
      this.metricsSig = sig;
      this.buildMetrics(readouts);
    }
    for (const r of readouts) {
      const ref = this.refs.get(r.key);
      if (!ref) continue;
      const text = r.text || `${fmtNum(r.value, r.digits)}${r.unit ? ` ${r.unit}` : ''}`;
      if (ref.value.textContent !== text) ref.value.textContent = text;
      const pct = `${Math.max(0, Math.min(100, r.pct)).toFixed(1)}%`;
      if (ref.bar.style.width !== pct) ref.bar.style.width = pct;
      const level = r.level || 'ok';
      if (ref.row.dataset.level !== level) ref.row.dataset.level = level;
    }

    const effects = o.model.effects(o.state);
    const esig = effects.join('\n');
    if (esig !== this.effectsSig) {
      this.effectsSig = esig;
      clear(this.els.effects);
      if (!effects.length) {
        this.els.effects.append(el('li', { class: 'effects-empty', text: 'Выраженных эффектов нет — камера в исходном состоянии.' }));
      } else {
        for (const text of effects) this.els.effects.append(el('li', { text }));
      }
    }
  }

  buildMetrics(readouts) {
    const host = this.els.metrics;
    clear(host);
    this.refs.clear();
    let mediumStarted = false;
    for (const r of readouts) {
      if (r.group === 'medium' && !mediumStarted) {
        mediumStarted = true;
        host.append(el('div', { class: 'metrics-sep', text: 'Среда' }));
      }
      const bar = el('i', { 'aria-hidden': 'true' });
      const value = el('span', { class: 'metric__value' });
      const row = el('div', { class: 'metric', dataset: { key: r.key, level: r.level || 'ok' } }, [
        el('div', { class: 'metric__top' }, [el('span', { class: 'metric__label', text: r.label }), value]),
        el('div', { class: 'metric__bar' }, [bar]),
      ]);
      host.append(row);
      this.refs.set(r.key, { row, value, bar });
    }
  }
}
