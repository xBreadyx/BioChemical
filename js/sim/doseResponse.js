/**
 * Кривые «доза–эффект»: для выбранной камеры, вещества и показателя модель прогоняется
 * в чистых мирах при N дозах по логарифмической шкале от dose.min до dose.max.
 * Оценка EC50 — первое пересечение половины размаха ответа (полуколичественно).
 */
import { World, STEP_DT } from './world.js';
import { getChemical } from '../data/chemicals.js';
import { getObjectDef } from '../data/objects.js';
import { fmtDose, fmtNum } from '../utils/format.js';

export const DOSE_TIME_OPTIONS = [5, 10, 20, 30, 60, 120];
export const DOSE_POINT_OPTIONS = [7, 9, 11, 13];
export const MAX_DOSE_MINUTES = 720;

/** Описание кривой: направление, размах, EC50 и точка экстремума. */
export function analyzeCurve(pts) {
  const vals = pts.map((p) => p.value);
  const n = vals.length;
  const first = vals[0];
  const last = vals[n - 1];
  let max = -Infinity;
  let min = Infinity;
  let maxI = 0;
  let minI = 0;
  for (let i = 0; i < n; i++) {
    if (vals[i] > max) { max = vals[i]; maxI = i; }
    if (vals[i] < min) { min = vals[i]; minI = i; }
  }
  const range = max - min;
  const hasEffect = range > 1e-4 * Math.max(1, Math.abs(max), Math.abs(first));
  let direction = 'none';
  if (hasEffect) {
    if (maxI > 0 && maxI < n - 1 && max > Math.max(first, last) + 1e-9) direction = 'bell';
    else if (minI > 0 && minI < n - 1 && min < Math.min(first, last) - 1e-9) direction = 'dip';
    else direction = last > first ? 'up' : 'down';
  }
  let ec50 = null;
  if (hasEffect) {
    const half = min + range / 2;
    for (let i = 1; i < n; i++) {
      const a = vals[i - 1];
      const b = vals[i];
      if ((a - half) * (b - half) <= 0 && a !== b) {
        const f = (half - a) / (b - a);
        const ld = Math.log(pts[i - 1].dose) + f * (Math.log(pts[i].dose) - Math.log(pts[i - 1].dose));
        ec50 = Math.exp(ld);
        break;
      }
    }
  }
  const extremeIndex = direction === 'bell' ? maxI : direction === 'dip' ? minI : -1;
  return {
    first, last, max, min, range, hasEffect, direction, ec50,
    ecMax: extremeIndex >= 0 ? pts[extremeIndex].dose : null,
    extremeValue: extremeIndex >= 0 ? vals[extremeIndex] : null,
  };
}

/**
 * Рассчитать кривую «доза–эффект».
 * @param {{objId:string, chemId:string, readoutKey?:string, minutes?:number, points?:number}} opts
 */
export function doseResponse({ objId, chemId, readoutKey = null, minutes = 30, points = 9 }) {
  const def = getObjectDef(objId);
  const chem = getChemical(chemId);
  if (!def || !chem) throw new Error('Неизвестная камера или вещество');
  const { min, max, unit } = chem.dose;
  const n = Math.max(3, Math.min(21, Math.round(points) || 9));
  const m = Math.max(0, Math.min(MAX_DOSE_MINUTES, Number(minutes) || 0));
  const steps = Math.round(m / STEP_DT);
  const baseReadouts = def.model.readouts(def.model.createState());
  const meta = baseReadouts.find((r) => r.key === readoutKey)
    || baseReadouts.find((r) => r.group !== 'medium')
    || baseReadouts[0];
  const key = meta.key;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const frac = i / (n - 1);
    const dose = min * Math.pow(max / min, frac);
    const w = new World();
    w.addChemical(objId, chemId, dose);
    for (let k = 0; k < steps; k++) w.stepOnce();
    const s = w.getObject(objId).state;
    const r = def.model.readouts(s).find((x) => x.key === key) || meta;
    const status = def.model.status(s);
    pts.push({ dose, value: r.value, level: r.level || 'ok', status: status.label });
  }
  return {
    ...analyzeCurve(pts),
    objId, objName: def.name, chemId, chemName: chem.name, chemColor: chem.color, unit, min, max,
    readoutKey: key, readoutLabel: meta.label, readoutUnit: meta.unit || '', digits: meta.digits ?? 1,
    minutes: m, points: pts,
  };
}

/** Текстовая расшифровка кривой для диалога. */
export function describeDoseResponse(res) {
  const u = res.unit;
  const ru = res.readoutUnit ? ` ${res.readoutUnit}` : '';
  const num = (v) => fmtNum(v, res.digits);
  const head = `«${res.readoutLabel}» (${res.objName}, ${res.minutes} мин)`;
  if (!res.hasEffect) {
    return `Показатель ${head} в диапазоне ${fmtDose(res.min)}–${fmtDose(res.max)} ${u} не меняется: ${num(res.first)} → ${num(res.last)}${ru}.`;
  }
  const dir = {
    up: 'растёт', down: 'снижается', bell: 'проходит через максимум', dip: 'проходит через минимум',
  }[res.direction] || 'меняется';
  let text = `Показатель ${head} ${dir}: ${num(res.first)} → ${num(res.last)}${ru} при дозе ${fmtDose(res.min)} → ${fmtDose(res.max)} ${u}`;
  if (res.ecMax !== null) text += `; экстремум ${num(res.extremeValue)}${ru} при ${fmtDose(res.ecMax)} ${u}`;
  if (res.ec50 !== null) text += `; EC₅₀ ≈ ${fmtDose(res.ec50)} ${u} (половина размаха ${num(res.range)}${ru})`;
  else text += '; половина размаха в диапазоне доз не достигается';
  return `${text}.`;
}
