/** Палитра веществ: поиск, список, выбор, ползунок дозы (логарифмическая шкала), drag-and-drop. */
import { CHEMICALS, CHEMICAL_GROUPS, getChemical } from '../data/chemicals.js';
import { el, clear, setVar } from '../utils/dom.js';
import { fmtDose } from '../utils/format.js';
import { clamp } from '../sim/kinetics.js';

export class Palette {
  /**
   * @param {Object} opts
   * @param {HTMLElement} opts.listEl
   * @param {HTMLElement} opts.countEl
   * @param {HTMLElement} opts.cardEl
   * @param {Record<string, HTMLElement>} opts.els — name, formula, text, hint, range, value, clear
   * @param {HTMLElement} [opts.searchEl] — поле поиска по веществам
   * @param {HTMLElement} [opts.searchClearEl] — кнопка очистки поиска
   * @param {HTMLElement} [opts.emptyEl] — сообщение «ничего не найдено»
   * @param {(chemId: string|null, t: number, dose: number) => void} opts.onChange
   * @param {() => void} [opts.onDragEnd]
   */
  constructor({ listEl, countEl, cardEl, els, searchEl = null, searchClearEl = null, emptyEl = null, onChange, onDragEnd }) {
    this.listEl = listEl;
    this.countEl = countEl;
    this.cardEl = cardEl;
    this.els = els;
    this.searchEl = searchEl;
    this.searchClearEl = searchClearEl;
    this.emptyEl = emptyEl;
    this.onChange = onChange;
    this.onDragEnd = onDragEnd;
    this.selectedId = null;
    this.value = 0.5;
    this.query = '';
    this.items = new Map();
    this.haystack = new Map();
    this.groupEls = [];
    this.total = CHEMICALS.filter((c) => c.palette !== false).length;
    this.build();
    countEl.textContent = `${this.total} веществ`;

    if (searchEl) {
      searchEl.addEventListener('input', () => this.setFilter(searchEl.value));
      searchEl.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && searchEl.value) {
          e.stopPropagation();
          searchEl.value = '';
          this.setFilter('');
        }
      });
    }
    if (searchClearEl && searchEl) {
      searchClearEl.addEventListener('click', () => {
        searchEl.value = '';
        this.setFilter('');
        searchEl.focus();
      });
    }

    els.range.addEventListener('input', () => {
      this.value = Number(els.range.value) / 1000;
      this.updateDoseUI();
      this.onChange(this.selectedId, this.value, this.getDoseDisplay());
    });
    els.clear.addEventListener('click', () => this.select(null));
  }

  build() {
    clear(this.listEl);
    this.items.clear();
    this.haystack.clear();
    this.groupEls = [];
    for (const group of CHEMICAL_GROUPS) {
      const chems = CHEMICALS.filter((c) => c.group === group.id && c.palette !== false);
      if (!chems.length) continue;
      const wrap = el('div', { class: 'chem-group', role: 'group', 'aria-label': group.title });
      wrap.append(el('p', { class: 'chem-group__title', text: group.title }));
      for (const c of chems) {
        const btn = el(
          'button',
          {
            class: 'chem-item', type: 'button', draggable: 'true', 'aria-pressed': 'false',
            dataset: { chemId: c.id }, title: c.summary, style: { '--chem-color': c.color },
          },
          [
            el('span', { class: 'chem-item__dot', 'aria-hidden': 'true' }),
            el('span', { class: 'chem-item__short', text: c.short }),
            el('span', { class: 'chem-item__name', text: c.name }),
          ],
        );
        btn.addEventListener('click', () => this.select(this.selectedId === c.id ? null : c.id));
        btn.addEventListener('dragstart', (e) => {
          if (this.selectedId !== c.id) this.select(c.id);
          if (e.dataTransfer) {
            e.dataTransfer.setData('text/plain', c.id);
            e.dataTransfer.effectAllowed = 'copy';
          }
          btn.classList.add('is-drag');
        });
        btn.addEventListener('dragend', () => {
          btn.classList.remove('is-drag');
          this.onDragEnd?.();
        });
        wrap.append(btn);
        this.items.set(c.id, btn);
        this.haystack.set(c.id, `${c.name} ${c.short} ${c.formula} ${c.summary} ${c.mechanism} ${group.title}`.toLocaleLowerCase('ru'));
      }
      this.groupEls.push(wrap);
      this.listEl.append(wrap);
    }
    this.applyVisibility();
  }

  /** Фильтр по названию, формуле, механизму или группе (все слова запроса должны найтись). */
  setFilter(query) {
    this.query = String(query || '').trim().toLocaleLowerCase('ru');
    if (this.searchClearEl) this.searchClearEl.hidden = !this.query;
    this.applyVisibility();
  }

  applyVisibility() {
    const tokens = this.query.split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const [id, btn] of this.items) {
      const ok = tokens.length === 0 || tokens.every((t) => this.haystack.get(id).includes(t));
      btn.hidden = !ok;
      if (ok) shown++;
    }
    for (const g of this.groupEls) {
      const any = Array.from(g.querySelectorAll('.chem-item')).some((b) => !b.hidden);
      g.hidden = !any;
    }
    if (this.emptyEl) this.emptyEl.hidden = shown > 0;
    this.countEl.textContent = tokens.length ? `Найдено: ${shown} из ${this.total}` : `${this.total} веществ`;
  }

  /** Выбрать вещество (null — снять выбор). Доза сбрасывается на типовую для вещества. */
  select(id) {
    const chem = id ? getChemical(id) : null;
    this.selectedId = chem ? chem.id : null;
    for (const [cid, btn] of this.items) {
      const on = cid === this.selectedId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const { cardEl, els } = this;
    if (chem) {
      cardEl.classList.remove('is-empty');
      setVar(cardEl, '--chem-color', chem.color);
      els.name.textContent = chem.name;
      els.formula.textContent = chem.formula;
      els.text.textContent = chem.mechanism;
      els.clear.hidden = false;
      els.range.disabled = false;
      const { min, max, def } = chem.dose;
      const t = clamp(Math.log(def / min) / Math.log(max / min), 0, 1);
      this.value = t;
      els.range.value = String(Math.round(t * 1000));
      els.hint.textContent = 'Кликните по камере на сцене или перетащите вещество на неё.';
      this.updateDoseUI();
    } else {
      cardEl.classList.add('is-empty');
      setVar(cardEl, '--chem-color', '#647c8c');
      els.name.textContent = 'Вещество не выбрано';
      els.formula.textContent = '';
      els.text.textContent = '';
      els.hint.textContent = '';
      els.value.textContent = '—';
      els.clear.hidden = true;
      els.range.disabled = true;
    }
    this.onChange(this.selectedId, this.value, this.getDoseDisplay());
  }

  /** Текущая доза в единицах вещества (µM, мМ или %). */
  getDoseDisplay() {
    const chem = this.selectedId ? getChemical(this.selectedId) : null;
    if (!chem) return 0;
    const { min, max } = chem.dose;
    return min * Math.pow(max / min, this.value);
  }

  updateDoseUI() {
    const chem = this.selectedId ? getChemical(this.selectedId) : null;
    if (!chem) {
      this.els.value.textContent = '—';
      return;
    }
    this.els.value.textContent = `${fmtDose(this.getDoseDisplay())} ${chem.dose.unit}`;
    setVar(this.els.range, '--fill', `${(this.value * 100).toFixed(1)}%`);
  }
}
