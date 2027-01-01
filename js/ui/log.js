/** Журнал событий: новые записи сверху, клик открывает камеру. */
import { el, clear } from '../utils/dom.js';
import { fmtSimTime } from '../utils/format.js';

const MAX_ITEMS = 80;

export class EventLog {
  constructor(listEl, onPick) {
    this.listEl = listEl;
    this.empty = true;
    this.showEmpty();
    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.log-item');
      if (btn && btn.dataset.objId) onPick(btn.dataset.objId);
    });
  }

  showEmpty() {
    clear(this.listEl);
    this.listEl.append(el('li', { class: 'log-empty', text: 'Здесь появятся события: добавьте вещество в камеру или выполните шаг сценария.' }));
    this.empty = true;
  }

  clear() {
    this.showEmpty();
  }

  /** @param {Array<{t:number,objId:string,objName:string,text:string,level:string}>} entries */
  push(entries) {
    if (!entries || !entries.length) return;
    if (this.empty) {
      clear(this.listEl);
      this.empty = false;
    }
    for (const e of entries) {
      const btn = el('button', { class: 'log-item', type: 'button', dataset: { level: e.level, objId: e.objId } }, [
        el('span', { class: 'log-item__time', text: fmtSimTime(e.t) }),
        el('span', { class: 'log-item__body' }, [
          el('span', { class: 'log-item__obj', text: e.objName }),
          el('span', { class: 'log-item__text', text: e.text }),
        ]),
      ]);
      this.listEl.prepend(el('li', {}, btn));
    }
    while (this.listEl.children.length > MAX_ITEMS) this.listEl.lastElementChild.remove();
  }
}
