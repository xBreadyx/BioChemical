/**
 * «Организм» — учебная фармакокинетика/фармакодинамика (PK/PD) in vivo:
 * однокамерная модель с всасыванием (внутрь / в/м), внутривенным болюсом, распределением (Vd),
 * печёночным и почечным клиренсом, первым прохождением через печень и повторными дозами.
 * Учитываются пресеты пациента: ХБП (почечный клиренс 35 %) и цирроз (печёночный клиренс 40 %,
 * первый проход ослаблен). Модуль чистый, без DOM; дозы — мг/кг, концентрации — мг/л.
 */
import { clamp } from './kinetics.js';
import { getChemical } from '../data/chemicals.js';

const pct = (x) => Math.round(clamp(x, 0, 1) * 100);

/**
 * Курируемая таблица PK/PD (ориентировочные литературные параметры для человека/млекопитающих):
 * def/lo/hi — доза мг/кг; F — биодоступность внутрь; ka — константа всасывания, 1/ч;
 * vd — объём распределения, л/кг; cl — общий клиренс, л/ч/кг; renal — доля почечной экскреции;
 * range — терапевтический диапазон концентраций плазмы, мг/л (null — нет); toxic — токсический порог, мг/л;
 * effect/ec50 — фармакодинамический эффект и его EC₅₀ (мг/л).
 */
const TABLE = {
  paracetamol: { def: 20, lo: 1, hi: 200, F: 0.88, ka: 1.5, vd: 0.9, cl: 0.32, renal: 0.05, range: [10, 20], toxic: 100, effect: 'анальгезия / жаропонижение', ec50: 6 },
  aspirin: { def: 10, lo: 0.5, hi: 100, F: 0.68, ka: 1.5, vd: 0.18, cl: 0.06, renal: 0.1, range: [30, 150], toxic: 300, effect: 'ЦОГ-1: антиагрегант / анальгетик', ec50: 30 },
  caffeine: { def: 3, lo: 0.2, hi: 50, F: 0.99, ka: 2.0, vd: 0.6, cl: 0.13, renal: 0.1, range: [2, 10], toxic: 20, effect: 'бодрствование (блокада A₁)', ec50: 4 },
  diazepam: { def: 0.2, lo: 0.01, hi: 5, F: 0.95, ka: 1.0, vd: 1.1, cl: 0.04, renal: 0.02, range: [0.1, 1.0], toxic: 2.0, effect: 'седация (GABA_A)', ec50: 0.25 },
  morphine: { def: 0.3, lo: 0.02, hi: 20, F: 0.3, ka: 0.8, vd: 3.5, cl: 1.2, renal: 0.1, range: [0.02, 0.1], toxic: 0.25, effect: 'анальгезия / угнетение ЦНС (μ)', ec50: 0.035 },
  naloxone: { def: 0.1, lo: 0.005, hi: 5, F: 0.05, ka: 1.5, vd: 2.0, cl: 1.2, renal: 0.05, range: null, toxic: 2.0, effect: 'антагонизм опиоидных рецепторов', ec50: 0.02 },
  propranolol: { def: 0.5, lo: 0.05, hi: 20, F: 0.26, ka: 1.5, vd: 4.0, cl: 0.9, renal: 0.02, range: [0.02, 0.1], toxic: 0.3, effect: 'β-блокада (↓ЧСС)', ec50: 0.04 },
  verapamil: { def: 1.0, lo: 0.1, hi: 30, F: 0.22, ka: 1.2, vd: 4.0, cl: 0.9, renal: 0.03, range: [0.05, 0.3], toxic: 0.6, effect: 'блокада Ca²⁺-каналов', ec50: 0.1 },
  digoxin: { def: 0.01, lo: 0.001, hi: 0.1, F: 0.7, ka: 1.0, vd: 7.0, cl: 0.16, renal: 0.7, range: [0.0008, 0.002], toxic: 0.0025, effect: '↑сократимость, ↓ЧСС (Na⁺/K⁺-АТФаза)', ec50: 0.0015 },
  furosemide: { def: 0.5, lo: 0.05, hi: 20, F: 0.5, ka: 1.5, vd: 0.15, cl: 0.06, renal: 0.7, range: [0.5, 3], toxic: 10, effect: 'диурез (блокада NKCC2)', ec50: 1.2 },
  sildenafil: { def: 0.7, lo: 0.05, hi: 20, F: 0.4, ka: 1.5, vd: 1.5, cl: 0.35, renal: 0.1, range: [0.05, 0.3], toxic: 0.6, effect: 'ингибирование ФДЭ5', ec50: 0.12 },
  metformin: { def: 10, lo: 1, hi: 100, F: 0.55, ka: 1.0, vd: 3.0, cl: 0.55, renal: 0.98, range: [1, 2.5], toxic: 5, effect: 'AMPK: ↓глюконеогенез', ec50: 1.8 },
  ampicillin: { def: 25, lo: 2, hi: 200, F: 0.5, ka: 1.5, vd: 0.35, cl: 0.35, renal: 0.8, range: [2, 20], toxic: 50, effect: 'бактерицидное действие (PBP)', ec50: 5 },
  doxycycline: { def: 3, lo: 0.2, hi: 50, F: 0.9, ka: 1.0, vd: 0.7, cl: 0.03, renal: 0.3, range: [1, 4], toxic: 10, effect: 'бактериостатик (30S)', ec50: 1.5 },
  streptomycin: { def: 15, lo: 1, hi: 200, F: 0.02, ka: 1.0, vd: 0.3, cl: 0.08, renal: 0.9, range: [5, 25], toxic: 40, effect: 'бактерицидный (30S)', ec50: 10 },
  atropine: { def: 0.02, lo: 0.002, hi: 2, F: 0.5, ka: 1.5, vd: 1.5, cl: 0.55, renal: 0.15, range: [0.001, 0.02], toxic: 0.05, effect: 'M-блокада: тахикардия, мидриаз', ec50: 0.008 },
  ethanol: { def: 1000, lo: 10, hi: 8000, F: 0.9, ka: 0.8, vd: 0.6, cl: 0.15, renal: 0.05, range: [100, 800], toxic: 3000, effect: 'седация / атаксия (ЦНС)', ec50: 700 },
  methanol: { def: 500, lo: 10, hi: 5000, F: 0.9, ka: 0.6, vd: 0.6, cl: 0.05, renal: 0.1, range: null, toxic: 200, effect: 'метаболический ацидоз (формиат)', ec50: 150 },
  paraxon: { def: 0.01, lo: 0.0005, hi: 1, F: 0.5, ka: 2.0, vd: 1.0, cl: 0.5, renal: 0.1, range: null, toxic: 0.002, effect: 'блокада ацетилхолинэстеразы', ec50: 0.0008 },
  strychnine: { def: 0.5, lo: 0.01, hi: 5, F: 0.6, ka: 1.0, vd: 1.2, cl: 0.25, renal: 0.1, range: null, toxic: 0.1, effect: 'судороги (блокада GlyR)', ec50: 0.04 },
  cyanide: { def: 2, lo: 0.05, hi: 20, F: 0.9, ka: 3.0, vd: 0.4, cl: 0.6, renal: 0.05, range: null, toxic: 0.3, effect: 'блокада цитохром-c-оксидазы', ec50: 0.1 },
};

export const PK_SUBSTANCES = Object.keys(TABLE);

export const PK_ROUTES = [
  { id: 'oral', label: 'Внутрь (per os)' },
  { id: 'iv', label: 'Внутривенно (болюс)' },
  { id: 'im', label: 'Внутримышечно' },
];

export const PK_PATIENTS = {
  healthy: { title: 'Здоровый организм', renal: 1, hepatic: 1, firstPass: 1, note: '' },
  ckd: { title: 'ХБП: почечный клиренс 35 %', renal: 0.35, hepatic: 1, firstPass: 1, note: 'почечный клиренс снижен до 35 %' },
  cirrhosis: { title: 'Цирроз печени: печёночный клиренс 40 %', renal: 1, hepatic: 0.4, firstPass: 0.4, note: 'печёночный клиренс 40 %, первый проход через печень ослаблен' },
};

export const PK_VERDICT = {
  low: 'Ниже терапевтического диапазона',
  therapeutic: 'Терапевтический диапазон',
  high: 'Выше терапевтического диапазона',
  toxic: 'Токсическая концентрация',
};

/** Настройки PK/PD для вещества (или null, если вещество не входит в курируемую таблицу). */
export function pkConfig(chemId) {
  const chem = getChemical(chemId);
  const p = TABLE[chemId];
  if (!chem || !p) return null;
  return { id: chemId, name: chem.name, short: chem.short, color: chem.color, group: chem.group, ...p };
}

const num = (x, d) => x.toFixed(d).replace('.', ',');
const fmtConc = (c) => {
  if (!(c > 0)) return '0';
  if (c >= 100) return Math.round(c).toString();
  if (c >= 10) return num(c, 1);
  if (c >= 1) return num(c, 2);
  if (c >= 0.01) return num(c, 3);
  if (c >= 0.0001) return num(c, 4);
  return c.toExponential(1).replace('.', ',');
};
const doseWord = (n) => {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'доз';
  if (b === 1) return 'доза';
  if (b >= 2 && b <= 4) return 'дозы';
  return 'доз';
};

/**
 * Провести PK/PD-опыт «Организм».
 * @param {{ chemId: string, dose: number, route?: 'oral'|'iv'|'im', intervalH?: number, durationH?: number, presetId?: string }} opts
 */
export function simulatePk(opts = {}) {
  const cfg = pkConfig(opts.chemId);
  if (!cfg) return null;
  const route = ['oral', 'iv', 'im'].includes(opts.route) ? opts.route : 'oral';
  const dose = Math.max(0, Number(opts.dose) || 0);
  const intervalH = Math.max(0, Number(opts.intervalH) || 0);
  const durationH = clamp(Number(opts.durationH) || 24, 2, 96);
  const patient = PK_PATIENTS[opts.presetId] || PK_PATIENTS.healthy;
  const dt = 0.02;
  const sampleEvery = 0.25;

  // Клиренс и биодоступность с учётом пациента
  const clRen = cfg.cl * cfg.renal * patient.renal;
  const clHep = cfg.cl * (1 - cfg.renal) * patient.hepatic;
  const clEff = clRen + clHep;
  const k = clEff / cfg.vd;
  const halfLife = Math.LN2 / k;
  const lossFactor = cfg.renal * patient.renal + (1 - cfg.renal) * patient.firstPass;
  const fOral = clamp(1 - (1 - cfg.F) * lossFactor, 0, 1);
  const fRoute = route === 'oral' ? fOral : route === 'im' ? 0.9 : 1;
  const ka = route === 'im' ? cfg.ka * 0.6 : cfg.ka;

  // Расписание доз
  const doseTimes = [];
  if (intervalH > 0) {
    for (let td = 0; td < durationH - 1e-9; td += intervalH) doseTimes.push(+td.toFixed(4));
  } else doseTimes.push(0);
  // Для внутривенного болюса при многократном введении — капельно/болюсом в те же моменты
  let ag = 0;
  let ac = 0;
  const samples = [];
  let cmax = 0;
  let tmax = 0;
  let auc = 0;
  let prevC = 0;
  let lastSampleT = -1;
  let nextDose = 0;
  const steps = Math.round(durationH / dt);
  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    while (nextDose < doseTimes.length && t >= doseTimes[nextDose] - 1e-9) {
      if (route === 'iv') ac += dose;
      else ag += dose;
      nextDose++;
    }
    const c = ac / cfg.vd;
    if (c > cmax) {
      cmax = c;
      tmax = t;
    }
    if (t - lastSampleT >= sampleEvery - 1e-9) {
      auc += ((prevC + c) / 2) * (t - lastSampleT || sampleEvery);
      samples.push({ t: +t.toFixed(3), c });
      lastSampleT = t;
      prevC = c;
    }
    // шаг интегрирования: всасывание и элиминация (точное экспоненциальное решение)
    if (ag > 0) {
      const absorbed = ag * (1 - Math.exp(-ka * dt));
      ag -= absorbed;
      ac += absorbed * fRoute;
    }
    ac *= Math.exp(-k * dt);
  }
  // AUC по сэмплам надёжнее пересчитать трапецией
  auc = 0;
  for (let i = 1; i < samples.length; i++) {
    auc += ((samples[i].c + samples[i - 1].c) / 2) * (samples[i].t - samples[i - 1].t);
  }
  const residual = samples[samples.length - 1].c;
  const peakEffect = clamp(cmax / (cfg.ec50 + cmax), 0, 1);
  let verdict;
  if (cmax > cfg.toxic) verdict = 'toxic';
  else if (!cfg.range) verdict = 'low';
  else if (cmax > cfg.range[1]) verdict = 'high';
  else if (cmax >= cfg.range[0]) verdict = 'therapeutic';
  else verdict = 'low';

  const routeLabel = PK_ROUTES.find((r) => r.id === route).label.toLowerCase();
  const doseStr = dose < 0.01 ? num(dose, 4) : dose < 1 ? num(dose, 3) : dose < 10 ? num(dose, 2) : dose < 1000 ? String(Math.round(dose * 10) / 10).replace('.', ',') : String(Math.round(dose));
  const rangeStr = cfg.range ? ` (терапевтический диапазон ${fmtConc(cfg.range[0])}–${fmtConc(cfg.range[1])} мг/л)` : '';
  const verdictPhrase = verdict === 'toxic' ? `токсическая концентрация (порог ${fmtConc(cfg.toxic)} мг/л)`
    : verdict === 'therapeutic' ? `терапевтический диапазон${rangeStr}`
      : verdict === 'high' ? `выше терапевтического диапазона${rangeStr}`
        : cfg.range ? `ниже терапевтического диапазона${rangeStr}` : `ниже токсической концентрации (порог ${fmtConc(cfg.toxic)} мг/л)`;
  const dosesNote = doseTimes.length > 1 ? `${doseTimes.length} ${doseWord(doseTimes.length)} каждые ${intervalH} ч` : 'однократно';
  const summary = `${cfg.name} ${doseStr} мг/кг ${routeLabel}, ${dosesNote}, ${durationH} ч (${patient.title}): `
    + `Cmax ${fmtConc(cmax)} мг/л через ${tmax < 1 ? num(tmax, 2) : num(tmax, 1)} ч; t½ ${halfLife < 1 ? num(halfLife, 2) : num(halfLife, 1)} ч; AUC ${auc < 10 ? num(auc, 2) : num(auc, 1)} мг·ч/л; `
    + `через ${durationH} ч — ${fmtConc(residual)} мг/л. ${verdictLabelOf(verdict, cfg)}; эффект ${pct(peakEffect)} % (${cfg.effect}).${patient.note ? ` Пациент: ${patient.note}.` : ''}`;

  const verdictLabel = verdictLabelOf(verdict, cfg);
  return {
    cfg, route, dose, intervalH, durationH, presetId: Object.keys(PK_PATIENTS).find((id) => PK_PATIENTS[id] === patient) || 'healthy',
    patient, samples, doseTimes, cmax, tmax, auc, halfLife, k, clEff, fRoute, vd: cfg.vd,
    residual, peakEffect, verdict, verdictLabel, summary, effectLabel: cfg.effect,
    localEffect: samples.map((s) => clamp(s.c / (cfg.ec50 + s.c), 0, 1)),
  };
}

/** Словесный вердикт с учётом наличия терапевтического диапазона. */
function verdictLabelOf(verdict, cfg) {
  if (verdict === 'low' && !cfg.range) return 'Ниже токсической концентрации';
  return PK_VERDICT[verdict];
}

export { fmtConc, pct };
