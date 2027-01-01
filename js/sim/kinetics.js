/** Общие кинетические примитивы. Концентрации — мкМ, время — минуты. */

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/** Уравнение Хилла: доля занятых мишеней при концентрации c, Kd = k, коэффициенте n. */
export function hill(c, k, n = 1) {
  if (c <= 0) return 0;
  const a = Math.pow(c / k, n);
  return a / (1 + a);
}

/** Уравнение Михаэлиса — Ментен: c / (Km + c). */
export function michaelis(c, km) {
  return c > 0 ? c / (km + c) : 0;
}

/** Логистическая функция. */
export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

/** Экспоненциальное сглаживание первого порядка: точное решение dc/dt = rate·(target − c). */
export function lowPass(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Необратимая деградация вещества в среде (ферменты, гидролиз, выведение). Возвращает, сколько распалось. */
export function decayMedium(state, id, k, dt) {
  const c = state.medium[id];
  if (!c) return 0;
  const removed = c * (1 - Math.exp(-k * dt));
  state.medium[id] = c - removed;
  return removed;
}

/** Добавить вещество в среду (мкМ). */
export function addMedium(state, id, amount) {
  state.medium[id] = (state.medium[id] || 0) + amount;
}

/** Нормализовать значение в проценты шкалы [lo, hi]. */
export function pctOf(value, lo, hi) {
  return clamp(((value - lo) / (hi - lo)) * 100, 0, 100);
}
