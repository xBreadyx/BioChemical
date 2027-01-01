/** Форматирование чисел и времени для интерфейса (русская локаль). */

export function fmtNum(value, digits = 0) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** «Умное» число знаков после запятой для доз (от 0,001 до 1000). */
export function fmtDose(v) {
  const a = Math.abs(v);
  const max = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return v.toLocaleString('ru-RU', { maximumFractionDigits: max });
}

/** Модельное время (минуты) → «T+ 02:35» или «1 сут 03:10». */
export function fmtSimTime(min, plus = false) {
  const total = Math.max(0, Math.floor(min + 1e-6));
  const days = Math.floor(total / 1440);
  const hh = Math.floor((total % 1440) / 60);
  const mm = total % 60;
  const base = `${days > 0 ? `${days} сут ` : ''}${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return plus ? `T+ ${base}` : base;
}

/** Компактная длительность для легенды: «42 мин», «3,5 ч». */
export function fmtSpan(min) {
  if (min < 90) return `${fmtNum(min, 0)} мин`;
  if (min < 2880) return `${fmtNum(min / 60, 1)} ч`;
  return `${fmtNum(min / 1440, 1)} сут`;
}
