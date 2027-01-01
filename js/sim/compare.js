/**
 * Сравнение выбранной камеры с контролем: та же модель без внесённых веществ
 * за то же модельное время. Контроль считается в изолированном состоянии,
 * поэтому не зависит от текущих болюсов и журнала.
 */
import { OBJECTS } from '../data/objects.js';
import { STEP_DT } from './world.js';

export const MAX_CONTROL_MIN = 1440; // до 24 ч модельного времени

/**
 * Прогнать модель камеры без веществ на minutes минут.
 * @param {string} objId
 * @param {number} minutes
 * @returns {object|null} состояние контрольного опыта
 */
export function runControl(objId, minutes = 0) {
  const def = OBJECTS.find((o) => o.id === objId);
  if (!def) return null;
  const state = def.model.createState();
  const ctx = { t: 0, flag: () => {} };
  const total = Math.max(0, Math.min(MAX_CONTROL_MIN, Number(minutes) || 0));
  const n = Math.min(Math.round(MAX_CONTROL_MIN / STEP_DT), Math.round(total / STEP_DT));
  for (let i = 0; i < n; i++) {
    ctx.t = (i + 1) * STEP_DT;
    def.model.step(state, STEP_DT, ctx);
  }
  return state;
}

/**
 * Сравнить текущее состояние камеры мира с контролем.
 * @param {object} o объект мира (def, model, state)
 * @param {number} minutes модельное время опыта
 */
export function compareWithControl(o, minutes = 0) {
  if (!o || !o.model || !o.state) return null;
  const objId = o.def ? o.def.id : o.id;
  const m = Math.max(0, Number(minutes) || 0);
  const controlState = runControl(objId, m);
  if (!controlState) return null;
  const limited = m > MAX_CONTROL_MIN;
  const usedMinutes = Math.min(m, MAX_CONTROL_MIN);
  const ctrlStatus = o.model.status(controlState);
  const expStatus = o.model.status(o.state);
  const ctrlReadouts = o.model.readouts(controlState);
  const expReadouts = o.model.readouts(o.state);
  const rows = expReadouts.map((r) => {
    const c = ctrlReadouts.find((x) => x.key === r.key);
    const control = c ? c.value : 0;
    const delta = r.value - control;
    const digits = r.digits ?? 0;
    const significant = Boolean(c) && Math.abs(delta) >= 0.5 * Math.pow(10, -digits);
    return {
      key: r.key, group: r.group || 'cell', label: r.label, unit: r.unit || '', digits,
      control, experience: r.value, delta, significant,
      level: r.level || 'ok', controlLevel: c ? c.level || 'ok' : 'ok',
    };
  });
  return {
    objId, objName: o.def ? o.def.name : objId, minutes: usedMinutes, limited,
    control: { status: ctrlStatus.label, level: ctrlStatus.level },
    experience: { status: expStatus.label, level: expStatus.level },
    rows,
  };
}
