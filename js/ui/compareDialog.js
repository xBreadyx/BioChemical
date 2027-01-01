/** Диалог «Контроль и опыт»: таблица показателей выбранной камеры против чистого контроля. */
import { compareWithControl } from '../sim/compare.js';
import { fmtNum } from '../utils/format.js';
import { el, clear } from '../utils/dom.js';

export class CompareDialog {
  /**
   * @param {{ dialog: HTMLDialogElement, closeBtn: HTMLElement, titleEl: HTMLElement, noteEl: HTMLElement, tableEl: HTMLElement }} els
   */
  constructor({ dialog, closeBtn, titleEl, noteEl, tableEl }) {
    this.dialog = dialog;
    this.titleEl = titleEl;
    this.noteEl = noteEl;
    this.tableEl = tableEl;
    this.last = null;
    closeBtn.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }

  /** @param {import('../sim/world.js').World} world @param {string} objId */
  open(world, objId) {
    const o = world.getObject(objId);
    if (!o) return;
    const res = compareWithControl(o, world.t);
    if (!res) return;
    this.last = res;
    this.titleEl.textContent = `Контроль и опыт: ${res.objName}`;
    this.noteEl.textContent = `Контроль — та же камера без внесённых веществ за ${fmtNum(res.minutes, 0)} мин модельного времени.`
      + ` Статус: контроль «${res.control.status}» → опыт «${res.experience.status}».`
      + (res.limited ? ' Модельное время больше 24 ч — контроль рассчитан на 24 ч.' : '');

    clear(this.tableEl);
    const table = el('table', { class: 'compare-table' });
    table.append(el('thead', {}, [el('tr', {}, [
      el('th', { text: 'Показатель' }), el('th', { text: 'Контроль' }), el('th', { text: 'Опыт' }), el('th', { text: 'Δ' }),
    ])]));
    const tbody = el('tbody');
    let mediumStarted = false;
    for (const r of res.rows) {
      if (r.group === 'medium' && !mediumStarted) {
        mediumStarted = true;
        tbody.append(el('tr', { class: 'compare-sep' }, [el('td', { colspan: '4', text: 'Среда' })]));
      }
      const unit = r.unit ? ` ${r.unit}` : '';
      const deltaText = r.significant ? `${r.delta > 0 ? '+' : '−'}${fmtNum(Math.abs(r.delta), r.digits)}${unit}` : '—';
      const deltaClass = r.significant ? (r.delta > 0 ? ' is-up' : ' is-down') : '';
      tbody.append(el('tr', { class: r.significant ? 'is-diff' : '', dataset: { key: r.key } }, [
        el('td', { text: r.label }),
        el('td', { class: 'num', text: `${fmtNum(r.control, r.digits)}${unit}` }),
        el('td', { class: 'num', text: `${fmtNum(r.experience, r.digits)}${unit}` }),
        el('td', { class: `num compare-delta${deltaClass}`, text: deltaText }),
      ]));
    }
    table.append(tbody);
    this.tableEl.append(table);
    if (!this.dialog.open) this.dialog.showModal();
  }
}
