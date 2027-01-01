/** Сохранение настроек интерфейса в localStorage (безопасно при недоступном хранилище). */

const KEY = 'biochem-lab:v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export function saveSettings(patch) {
  try {
    const next = { ...loadSettings(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* приватный режим или переполнение — молча игнорируем */
  }
}
