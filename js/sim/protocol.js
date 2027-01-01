/**
 * Протокол опыта: экспорт текущего состояния всех камер, показателей и журнала в JSON и CSV,
 * а также импорт JSON обратно в мир (состояния камер, модельное время, журнал).
 * История графиков в протокол не входит: после импорта график начинается с момента загрузки.
 */
import { CHEMICALS } from '../data/chemicals.js';
import { fmtSimTime } from '../utils/format.js';

export const PROTOCOL_APP = 'biochem-protocol';
export const PROTOCOL_VERSION = 1;

const round = (v) => {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : 6;
  return Number(v.toFixed(d));
};

function snapshotState(state) {
  const out = { medium: {} };
  if (state && typeof state === 'object') {
    for (const k of Object.keys(state)) {
      if (k === 'medium') continue;
      const v = state[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = round(v);
      else if (typeof v === 'boolean' || typeof v === 'string') out[k] = v;
    }
    const m = state.medium || {};
    for (const k of Object.keys(m)) {
      const v = m[k];
      if (typeof v === 'number' && Number.isFinite(v)) out.medium[k] = round(v);
    }
  }
  return out;
}

/**
 * Собрать протокол текущего состояния мира.
 * @param {import('./world.js').World} world
 * @param {{ scenarioId?: string, scenarioTitle?: string, doneSteps?: number[] }} meta
 */
export function buildProtocol(world, meta = {}) {
  const objects = {};
  for (const id of Object.keys(world.objects)) {
    const o = world.objects[id];
    const status = o.model.status(o.state);
    objects[id] = {
      name: o.def ? o.def.name : id,
      status: { label: status.label, level: status.level },
      readouts: o.model.readouts(o.state).map((r) => ({
        key: r.key, label: r.label, value: round(r.value), unit: r.unit || '', level: r.level || 'ok',
      })),
      effects: o.model.effects(o.state),
      state: snapshotState(o.state),
    };
  }
  return {
    app: PROTOCOL_APP,
    version: PROTOCOL_VERSION,
    exportedAt: new Date().toISOString(),
    t: round(world.t),
    scenario: meta.scenarioId ? { id: String(meta.scenarioId), title: String(meta.scenarioTitle || '') } : null,
    presetId: meta.presetId ? String(meta.presetId) : null,
    doneSteps: Array.isArray(meta.doneSteps) ? meta.doneSteps.filter((x) => Number.isInteger(x) && x >= 0) : [],
    log: (world.log || []).map((e) => ({ t: round(e.t), objId: e.objId, objName: e.objName, text: e.text, level: e.level })),
    objects,
  };
}

/** Разобрать JSON протокола с понятной ошибкой. */
export function parseProtocol(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Файл не является корректным JSON');
  }
  if (!data || typeof data !== 'object' || data.app !== PROTOCOL_APP) throw new Error('Это не протокол BIO//CHEM');
  if (data.version !== PROTOCOL_VERSION) throw new Error(`Неподдерживаемая версия протокола: ${data.version}`);
  if (!data.objects || typeof data.objects !== 'object') throw new Error('В протоколе нет данных камер');
  return data;
}

/** Допустимые уровни записей журнала. */
const LOG_LEVELS = new Set(['info', 'dose', 'good', 'warn', 'danger']);

/**
 * Применить протокол к миру. Состояния камер заменяются, время и журнал восстанавливаются.
 * @param {import('./world.js').World} world
 * @param {object} data результат parseProtocol
 */
export function applyProtocol(world, data) {
  if (!data || data.app !== PROTOCOL_APP || data.version !== PROTOCOL_VERSION) throw new Error('Повреждённый протокол');
  world.reset();
  const knownChems = new Set(CHEMICALS.map((c) => c.id));
  for (const id of Object.keys(world.objects)) {
    const o = world.objects[id];
    const inc = data.objects[id];
    if (!inc || typeof inc !== 'object') continue;
    const base = o.model.createState();
    const src = inc.state && typeof inc.state === 'object' ? inc.state : {};
    for (const k of Object.keys(base)) {
      if (k === 'medium') continue;
      const v = src[k];
      const b = base[k];
      if (typeof v === typeof b && (typeof v !== 'number' || Number.isFinite(v))) base[k] = v;
    }
    base.medium = { ...(base.medium || {}) };
    const med = src.medium && typeof src.medium === 'object' ? src.medium : (inc.medium || {});
    for (const k of Object.keys(med)) {
      if (!knownChems.has(k) && !(k in base.medium)) continue;
      const v = med[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) base.medium[k] = v;
    }
    o.state = base;
    o.flags = new Set();
    o.ddiActive = undefined;
    o.hist = { t: [], series: {}, chems: {} };
  }
  world.t = Number.isFinite(data.t) ? Math.max(0, data.t) : 0;
  world.stepAcc = 0;
  world.sampleAcc = 0;
  world.log = [];
  world.logSeq = 0;
  for (const e of Array.isArray(data.log) ? data.log : []) {
    if (!e || typeof e.text !== 'string' || !e.objId) continue;
    const obj = world.objects[e.objId];
    if (!obj) continue;
    world.log.push({
      seq: ++world.logSeq, t: Number.isFinite(e.t) ? Math.max(0, e.t) : 0, objId: e.objId,
      objName: obj.def ? obj.def.name : String(e.objName || e.objId), text: e.text.slice(0, 600),
      level: LOG_LEVELS.has(e.level) ? e.level : 'info',
    });
  }
  if (world.log.length > 150) world.log = world.log.slice(-150);
  for (const id of Object.keys(world.objects)) world.sampleObject(id);
  world.emit('reset', null);
  const scenarioId = data.scenario && typeof data.scenario.id === 'string' ? data.scenario.id : null;
  return {
    ok: true, t: world.t, scenarioId,
    presetId: typeof data.presetId === 'string' ? data.presetId : null,
    doneSteps: Array.isArray(data.doneSteps) ? data.doneSteps : [], log: world.log.slice(),
  };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV с таблицей показателей всех камер (разделитель «;», десятичная запятая — для Excel RU). */
export function protocolCSV(world) {
  const lines = ['Камера;Код;Показатель;Значение;Единица;Уровень;Статус'];
  for (const id of Object.keys(world.objects)) {
    const o = world.objects[id];
    const status = o.model.status(o.state).label;
    for (const r of o.model.readouts(o.state)) {
      const digits = Math.max(0, Math.min(6, r.digits ?? 2));
      const val = Number.isFinite(r.value) ? r.value.toFixed(digits).replace('.', ',') : '';
      lines.push([o.def ? o.def.name : id, r.key, r.label, val, r.unit || '', r.level || 'ok', status].map(csvCell).join(';'));
    }
  }
  return `${lines.join('\n')}\n`;
}

/** CSV журнала событий. */
export function journalCSV(world) {
  const lines = ['Время_мин;Время;Камера;Уровень;Событие'];
  for (const e of world.log || []) {
    lines.push([String(round(e.t)).replace('.', ','), fmtSimTime(e.t), e.objName || e.objId || '', e.level || 'info', e.text || ''].map(csvCell).join(';'));
  }
  return `${lines.join('\n')}\n`;
}
