/** Сценарии: выбор, полоса задания, диалог методики и выполнение шагов одной кнопкой. */
import { SCENARIOS, getScenario } from '../data/scenarios.js';
import { STEP_DT } from '../sim/world.js';
import { getChemical } from '../data/chemicals.js';
import { getObjectDef } from '../data/objects.js';
import { fmtDose } from '../utils/format.js';
import { el, clear } from '../utils/dom.js';

export class ScenarioManager {
  /**
   * @param {Object} opts
   * @param {import('../sim/world.js').World} opts.world
   * @param {Record<string, HTMLElement>} opts.els
   * @param {{ setSpeed?: Function, selectObject?: Function, selectChem?: Function, onScenario?: Function }} opts.actions
   */
  constructor({ world, els, actions }) {
    this.world = world;
    this.els = els;
    this.actions = actions;
    this.active = SCENARIOS[0];
    this.done = new Set();
    this.achieved = false;

    // Методики и задачи с автопроверкой — отдельными группами списка
    const methods = el('optgroup', { label: 'Сценарии-методики' });
    const tasks = el('optgroup', { label: 'Задачи с автопроверкой' });
    for (const s of SCENARIOS) (typeof s.check === 'function' ? tasks : methods).append(el('option', { value: s.id, text: s.title }));
    if (methods.children.length) els.select.append(methods);
    if (tasks.children.length) els.select.append(tasks);
    els.select.addEventListener('change', () => this.setScenario(els.select.value, { reset: true, openBrief: true }));
    els.briefBtn.addEventListener('click', () => this.openBrief());
    els.stepsBtn.addEventListener('click', () => this.openBrief());
    els.closeBtn.addEventListener('click', () => els.dialog.close());
    els.dialog.addEventListener('click', (e) => {
      if (e.target === els.dialog) els.dialog.close();
    });
    els.stepsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-step]');
      if (btn) this.applyStep(Number(btn.dataset.step));
    });
  }

  setScenario(id, { reset = false, openBrief = false } = {}) {
    const sc = getScenario(id);
    this.active = sc;
    this.done.clear();
    this.achieved = false;
    this.els.select.value = sc.id;
    if (reset) {
      this.world.reset();
      this.actions.afterReset?.(this.world);
      this.actions.setSpeed?.(sc.speed);
      this.actions.selectObject?.(sc.focus);
    }
    this.renderChrome();
    this.renderBrief();
    this.updateCheck();
    this.actions.onScenario?.(sc.id);
    if (openBrief) this.openBrief();
  }

  /** Сброс прогресса шагов (при нажатии «Сбросить опыт»). */
  handleReset() {
    this.done.clear();
    this.achieved = false;
    this.renderChrome();
    this.renderBrief();
    this.updateCheck();
  }

  openBrief() {
    this.renderBrief();
    const d = this.els.dialog;
    if (!d.open) d.showModal();
  }

  /** Восстановить сценарий и прогресс шагов из протокола (без сброса мира). */
  restore(id, doneSteps = []) {
    const sc = SCENARIOS.find((s) => s.id === id);
    if (!sc) return;
    this.active = sc;
    this.done = new Set(doneSteps.filter((i) => Number.isInteger(i) && i >= 0 && i < sc.steps.length));
    this.achieved = false;
    this.els.select.value = sc.id;
    this.renderChrome();
    this.renderBrief();
    this.updateCheck();
    this.actions.onScenario?.(sc.id);
  }

  /** Проверить цель задания (если она задана): бейдж, запись в журнал, строка в диалоге. */
  updateCheck() {
    const sc = this.active;
    const has = typeof sc.check === 'function';
    let ok = false;
    if (has) {
      try {
        ok = Boolean(sc.check(this.world));
      } catch {
        ok = false;
      }
    }
    if (ok && !this.achieved) {
      const def = getObjectDef(sc.focus) || { id: 'task', name: 'Задание' };
      this.world.addLog(def, 'Цель задания достигнута ✓', 'good');
    }
    const changed = ok !== this.achieved;
    this.achieved = ok;
    if (this.els.badgeEl) this.els.badgeEl.hidden = !(ok && has);
    if (this.els.taskBar) this.els.taskBar.classList.toggle('is-achieved', ok && has);
    if (this.els.briefCheckEl) this.els.briefCheckEl.hidden = !(ok && has);
    return changed;
  }

  applyStep(i) {
    const step = this.active.steps[i];
    if (!step) return;
    const def = getObjectDef(step.obj);
    if (step.wait) {
      // Шаг «подождать»: быстрая промотка модели на step.wait минут
      if (def) this.world.addLog(def, `Ожидание: +${step.wait} мин модельного времени`, 'info');
      const n = Math.max(1, Math.round(step.wait / STEP_DT));
      for (let k = 0; k < n; k++) this.world.stepOnce();
      this.done.add(i);
      this.actions.selectObject?.(step.obj);
    } else {
      const res = this.world.addChemical(step.obj, step.chem, step.dose);
      if (res.ok) {
        this.done.add(i);
        this.actions.selectObject?.(step.obj);
        this.actions.selectChem?.(step.chem);
      }
    }
    this.renderChrome();
    this.renderBrief();
    this.updateCheck();
    if (this.els.dialog.open) {
      const btn = this.els.stepsEl.querySelector(`button[data-step="${i}"]`);
      if (btn) btn.focus();
    }
  }

  renderChrome() {
    const sc = this.active;
    const hasSteps = sc.steps.length > 0;
    const isTask = typeof sc.check === 'function';
    this.els.taskBar.hidden = !(hasSteps || isTask);
    if (hasSteps || isTask) {
      this.els.taskTitle.textContent = sc.title;
      this.els.taskGoal.textContent = sc.goal;
      this.els.taskGoal.title = sc.goal;
      this.els.taskProgress.textContent = hasSteps ? `· ${this.done.size}/${sc.steps.length}` : '';
      this.els.briefBtn.textContent = isTask && !hasSteps ? 'Условие' : 'Методика';
    } else {
      this.els.briefBtn.textContent = 'Методика';
    }
  }

  renderBrief() {
    const sc = this.active;
    const { title, goal, stepsEl, tipsEl } = this.els;
    const hasSteps = sc.steps.length > 0;
    const isTask = typeof sc.check === 'function';
    if (this.els.eyebrowEl) {
      this.els.eyebrowEl.textContent = isTask ? (hasSteps ? 'Сценарий-задача' : 'Задача с автопроверкой') : 'Методика эксперимента';
    }
    if (this.els.briefCheckEl) {
      this.els.briefCheckEl.hidden = !(this.achieved && isTask);
      this.els.briefCheckEl.textContent = '✓ Цель задания достигнута — можно продолжать эксперимент или выбрать другую задачу.';
    }
    title.textContent = sc.title;
    goal.textContent = sc.goal;
    clear(stepsEl);
    sc.steps.forEach((step, i) => {
      const obj = getObjectDef(step.obj);
      if (!obj) return;
      const chem = step.wait ? null : getChemical(step.chem);
      if (!step.wait && !chem) return;
      const done = this.done.has(i);
      const num = el('span', { class: 'brief-step__num', text: String(i + 1), 'aria-hidden': 'true' });
      const meta = step.wait ? `${obj.name} · промотка времени +${step.wait} мин` : `${obj.name} ← ${chem.name}, ${fmtDose(step.dose)} ${chem.dose.unit}`;
      const body = el('div', { class: 'brief-step__body' }, [
        el('p', { class: 'brief-step__title', text: step.title }),
        el('p', { class: 'brief-step__meta', text: meta }),
        el('p', { class: 'brief-step__note', text: step.note }),
      ]);
      const btn = el('button', {
        class: `btn btn--sm brief-step__btn ${done ? 'btn--ghost' : 'btn--primary'}`,
        type: 'button',
        dataset: { step: String(i) },
        'aria-label': `${done ? 'Повторить' : 'Выполнить'} шаг ${i + 1}: ${step.title}`,
      }, done ? 'Повторить' : 'Выполнить');
      stepsEl.append(el('li', { class: `brief-step${done ? ' is-done' : ''}` }, [num, body, btn]));
    });
    clear(tipsEl);
    for (const tip of sc.tips || []) tipsEl.append(el('li', { text: tip }));
  }
}
