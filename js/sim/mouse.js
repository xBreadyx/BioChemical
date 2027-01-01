/**
 * Опыт на мышах (in vivo) — учебная полуколичественная модель острой токсичности.
 * Для выбранного вещества и дозы (мг/кг) строится кривая экспозиции E(t) = доза/LD50 · g(t),
 * по профилю токсичности вычисляются признаки (поведение, дыхание, ЧСС, АД, температура, рефлексы)
 * и исход опыта. Значения LD50 — ориентировочные (литературные порядки величин для мышей),
 * модель предназначена только для обучения (принцип 3R: Replace, Reduce, Refine).
 */
import { clamp, hill } from './kinetics.js';
import { getChemical } from '../data/chemicals.js';

const pct = (x) => Math.round(clamp(x, 0, 1) * 100);

const GROUP_PRESETS = {
  protect: ['gi', 4000, 5, 5000, 200, 20, 60],
  minerals: ['gi', 2500, 0.05, 5000, 100, 25, 80],
  signal: ['stim', 30, 0.01, 100, 1, 5, 25],
  meds: ['gi', 500, 0.05, 5000, 20, 25, 80],
  drugs: ['convulsant', 10, 0.001, 500, 1, 5, 30],
  metabolism: ['gi', 2000, 1, 10000, 100, 15, 60],
  inorganic: ['metals', 300, 0.5, 2000, 20, 20, 90],
  immune: ['gi', 150, 0.05, 1000, 10, 15, 60],
};

// [профиль токсичности, LD50 (мг/кг), min, max, def (мг/кг), τ всасывания (мин), τ выведения (мин)]
const OVERRIDES = {
  pralidoxime: ['cns', 400, 1, 1000, 100, 10, 40],
  methylene_blue: ['gi', 200, 1, 500, 50, 15, 60],
  flumazenil: ['stim', 150, 0.1, 200, 10, 5, 25],
  naloxone: ['stim', 400, 0.1, 500, 10, 5, 25],
  dmsa: ['gi', 1500, 5, 2000, 200, 20, 60],
  vitamin_c: ['gi', 5000, 10, 5000, 500, 20, 60],
  vitamin_a: ['gi', 2000, 0.5, 3000, 50, 40, 120],
  vitamin_d: ['electrolyte', 5, 0.01, 50, 0.5, 60, 200],
  vitamin_e: ['gi', 5000, 10, 5000, 500, 20, 60],
  iron: ['irritant', 300, 1, 1000, 50, 15, 60],
  zinc: ['gi', 500, 1, 1000, 50, 20, 60],
  copper: ['irritant', 30, 0.1, 200, 5, 10, 50],
  selenium: ['gi', 15, 0.05, 100, 1, 20, 90],
  magnesium: ['cns', 900, 10, 3000, 300, 10, 50],
  calcium: ['electrolyte', 300, 5, 1500, 200, 5, 30],
  potassium: ['electrolyte', 700, 5, 2000, 300, 5, 30],
  manganese: ['metals', 400, 1, 1000, 50, 30, 120],
  acetylcholine: ['cholinesterase', 60, 0.05, 500, 5, 2, 8],
  adrenaline: ['stim', 3, 0.01, 50, 0.5, 3, 12],
  insulin: ['hypoglycemia', 0.08, 0.001, 5, 0.05, 8, 25],
  caffeine: ['stim', 180, 1, 500, 30, 10, 40],
  atropine: ['anticholinergic', 120, 0.1, 500, 10, 4, 25],
  ampicillin: ['gi', 6000, 50, 5000, 500, 20, 60],
  paracetamol: ['hepatic', 350, 5, 1500, 150, 80, 120],
  propranolol: ['cardiac', 50, 0.2, 300, 5, 8, 40],
  verapamil: ['cardiac', 30, 0.1, 200, 3, 6, 40],
  digoxin: ['cardiac', 3, 0.02, 30, 0.2, 20, 120],
  nitroglycerin: ['cardiac', 100, 0.5, 500, 5, 3, 15],
  aspirin: ['gi', 250, 5, 1000, 50, 20, 60],
  metformin: ['gi', 800, 5, 2000, 100, 25, 90],
  diazepam: ['cns', 20, 0.1, 200, 2, 5, 60],
  disulfiram: ['gi', 300, 1, 1000, 50, 25, 90],
  morphine: ['cns', 80, 0.5, 500, 8, 5, 45],
  streptomycin: ['metals', 200, 2, 1000, 50, 20, 90],
  doxycycline: ['gi', 500, 5, 2000, 30, 20, 80],
  sildenafil: ['cardiac', 150, 1, 1000, 10, 8, 40],
  furosemide: ['gi', 400, 1, 1000, 20, 15, 60],
  ttx: ['paralytic', 0.012, 0.001, 1, 0.01, 2, 15],
  atrazine: ['gi', 800, 5, 2000, 100, 30, 120],
  nicotine: ['convulsant', 3.5, 0.02, 100, 0.5, 3, 15],
  paraxon: ['cholinesterase', 2.5, 0.005, 50, 0.2, 4, 30],
  strychnine: ['convulsant', 1.2, 0.02, 20, 0.5, 4, 25],
  cocaine: ['cocaine', 60, 0.5, 1000, 10, 5, 30],
  glucose: ['gi', 8000, 100, 10000, 2000, 10, 40],
  ethanol: ['cns', 7000, 100, 15000, 5000, 8, 50],
  methanol: ['metabolic_acid', 3500, 50, 10000, 2000, 90, 180],
  hydrogen_sulfide: ['gas', 3, 0.05, 100, 1, 1, 10],
  ammonia: ['irritant', 300, 5, 2000, 100, 5, 30],
  h2o2: ['irritant', 200, 5, 2000, 100, 5, 30],
  cyanide: ['gas', 5, 0.05, 100, 1, 1, 8],
  cadmium: ['metals', 60, 0.5, 500, 10, 30, 120],
  lead: ['metals', 250, 1, 2000, 50, 30, 120],
  mercury: ['metals', 15, 0.1, 200, 2, 10, 90],
  arsenic: ['metals', 30, 0.5, 300, 5, 10, 60],
  silver: ['metals', 100, 0.5, 500, 10, 20, 90],
  chromium: ['metals', 60, 0.5, 500, 10, 20, 90],
  oxalic_acid: ['electrolyte', 300, 5, 2000, 100, 15, 60],
  sulfuric_acid: ['irritant', 200, 5, 2000, 100, 5, 30],
  hypochlorite: ['irritant', 200, 5, 2000, 100, 5, 30],
  hydrofluoric_acid: ['irritant', 30, 1, 200, 10, 5, 30],
  hcl: ['irritant', 300, 5, 2000, 100, 5, 30],
  nacl: ['electrolyte', 3000, 50, 10000, 1000, 20, 80],
  water: ['gi', 30000, 100, 30000, 3000, 20, 60],
  co: ['gas', 30, 1, 300, 20, 3, 20],
  nitrite: ['gas', 15, 0.5, 200, 5, 3, 20],
  nitrate: ['gas', 300, 10, 3000, 100, 10, 40],
  histamine: ['anaphylactoid', 100, 0.5, 500, 20, 3, 20],
  lps: ['septic', 8, 0.05, 100, 1, 15, 120],
  cortisol: ['gi', 1000, 1, 2000, 50, 20, 80],
  loratadine: ['cns', 200, 0.5, 500, 10, 15, 60],
  acetate: ['gi', 6000, 50, 5000, 500, 15, 60],
};

function baseSigns() {
  return { activity: 1, ataxia: 0, sedation: 0, convulsions: 0, salivation: 0, lacrimation: 0, diarrhea: 0, piloerection: 0, cyanosis: 0, dyspnea: 0, tremor: 0, mydriasis: 0, miosis: 0, hr: 600, rr: 160, map: 95, temp: 37, reflex: 1 };
}

/** Профили токсичности: E — экспозиция в долях LD50; 1 соответствует гибели. */
const PROFILES = {
  gi: (E) => {
    const e = Math.min(E, 1.2);
    return { ...baseSigns(), activity: 1 - 0.35 * hill(e, 0.15, 1), ataxia: 0.15 * hill(e, 0.3, 1), piloerection: 0.6 * hill(e, 0.15, 1), diarrhea: hill(e, 0.12, 1), rr: 160 - 25 * hill(e, 0.2, 1), reflex: e > 0.75 ? 0.6 : 1 };
  },
  cns: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 1.9 * hill(e, 0.2, 1), 0.03, 1), ataxia: hill(e, 0.14, 1), sedation: hill(e, 0.16, 1), hr: 600 * (1 - 0.38 * hill(e, 0.25, 1)), rr: 160 * (1 - 0.82 * hill(e, 0.3, 1.3)), map: 95 * (1 - 0.22 * hill(e, 0.35, 1)), temp: 37 - 2.3 * hill(e, 0.28, 1), reflex: e > 0.45 ? 0.15 : 1 };
  },
  stim: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: 1 + 0.35 * hill(e, 0.08, 1), tremor: hill(e, 0.25, 1), convulsions: 0.7 * hill(e, 0.5, 2), mydriasis: hill(e, 0.2, 1), hr: 600 * (1 + 0.28 * hill(e, 0.15, 1)), map: 95 * (1 + 0.25 * hill(e, 0.15, 1)), rr: 160 * (1 + 0.35 * hill(e, 0.15, 1) - 0.5 * hill(e, 0.8, 2)), temp: 37 + 1.8 * hill(e, 0.2, 1), ataxia: 0.25 * hill(e, 0.5, 1) };
  },
  convulsant: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: 1 + 0.4 * hill(e, 0.06, 1), convulsions: hill(e, 0.1, 1.4), tremor: hill(e, 0.05, 1), salivation: 0.5 * hill(e, 0.2, 1), dyspnea: 0.6 * hill(e, 0.4, 1), rr: 160 * (1 + 0.2 * hill(e, 0.1, 1)) * (1 - 0.65 * hill(e, 0.55, 2)), hr: 600 * (1 + 0.25 * hill(e, 0.1, 1) - 0.4 * hill(e, 0.7, 2)), temp: 37 + 1.2 * hill(e, 0.2, 1), map: 95 * (1 + 0.1 * hill(e, 0.15, 1)), reflex: e > 0.6 ? 0.3 : 1 };
  },
  cholinesterase: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), salivation: hill(e, 0.08, 1), lacrimation: hill(e, 0.08, 1), diarrhea: hill(e, 0.15, 1), miosis: hill(e, 0.1, 1), tremor: hill(e, 0.1, 1), convulsions: 0.8 * hill(e, 0.45, 2), dyspnea: hill(e, 0.2, 1), activity: clamp(1 - 0.5 * hill(e, 0.3, 1), 0.1, 1), hr: 600 * (1 - 0.45 * hill(e, 0.12, 1)), rr: 160 * (1 - 0.5 * hill(e, 0.2, 1) - 0.3 * hill(e, 0.6, 2)), map: 95 * (1 - 0.2 * hill(e, 0.2, 1)), temp: 37 - 0.8 * hill(e, 0.3, 1), reflex: e > 0.55 ? 0.2 : 1 };
  },
  anticholinergic: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: 1 + 0.3 * hill(e, 0.1, 1), mydriasis: hill(e, 0.1, 1), tremor: hill(e, 0.35, 1), convulsions: 0.6 * hill(e, 0.55, 2), hr: 600 * (1 + 0.35 * hill(e, 0.12, 1)), map: 95 * (1 + 0.1 * hill(e, 0.2, 1)), temp: 37 + 2.2 * hill(e, 0.18, 1), rr: 160 * (1 + 0.2 * hill(e, 0.2, 1)) };
  },
  cardiac: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.55 * hill(e, 0.2, 1), 0.15, 1), ataxia: 0.35 * hill(e, 0.25, 1), hr: 600 * (1 - 0.62 * hill(e, 0.12, 1)), map: 95 * (1 - 0.45 * hill(e, 0.18, 1)), rr: 160 * (1 - 0.25 * hill(e, 0.3, 1) + 0.15 * hill(e, 0.1, 1)), dyspnea: 0.7 * hill(e, 0.35, 1), cyanosis: 0.6 * hill(e, 0.45, 1), temp: 37 - 1.2 * hill(e, 0.3, 1), reflex: e > 0.6 ? 0.3 : 1 };
  },
  cocaine: (E) => {
    const e = Math.min(E, 1.15);
    return { ...PROFILES.stim(e), convulsions: hill(e, 0.35, 2), hr: 600 * (1 + 0.4 * hill(e, 0.1, 1) - 0.35 * hill(e, 0.8, 3)), map: 95 * (1 + 0.35 * hill(e, 0.12, 1) - 0.2 * hill(e, 0.85, 3)), temp: 37 + 2.4 * hill(e, 0.2, 1), dyspnea: 0.5 * hill(e, 0.5, 1), cyanosis: 0.5 * hill(e, 0.65, 2) };
  },
  metabolic_acid: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.6 * hill(e, 0.25, 1), 0.05, 1), ataxia: hill(e, 0.25, 1), sedation: 0.8 * hill(e, 0.4, 1), dyspnea: 0.8 * hill(e, 0.2, 1), rr: 160 * (1 + 0.45 * hill(e, 0.2, 1) - 0.5 * hill(e, 0.7, 2)), hr: 600 * (1 + 0.15 * hill(e, 0.25, 1) - 0.3 * hill(e, 0.75, 2)), temp: 37 - 1.5 * hill(e, 0.35, 1), mydriasis: 0.5 * hill(e, 0.3, 1), reflex: e > 0.65 ? 0.25 : 1 };
  },
  gas: (E) => {
    const e = Math.min(E, 1.2);
    return { ...baseSigns(), activity: clamp(1 - 1.4 * hill(e, 0.15, 1), 0.02, 1), ataxia: 0.6 * hill(e, 0.1, 1), dyspnea: hill(e, 0.06, 1), rr: 160 * (1 + 0.45 * hill(e, 0.08, 1) - 0.9 * hill(e, 0.3, 1.6)), hr: 600 * (1 - 0.5 * hill(e, 0.2, 1) + 0.15 * hill(e, 0.05, 1)), map: 95 * (1 - 0.35 * hill(e, 0.2, 1)), cyanosis: hill(e, 0.2, 1), convulsions: 0.6 * hill(e, 0.4, 2), temp: 37 - 1 * hill(e, 0.25, 1), reflex: e > 0.3 ? 0.1 : 1 };
  },
  irritant: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.4 * hill(e, 0.15, 1), 0.1, 1), ataxia: 0.2 * hill(e, 0.3, 1), salivation: hill(e, 0.08, 1), lacrimation: hill(e, 0.08, 1), piloerection: 0.7 * hill(e, 0.12, 1), dyspnea: hill(e, 0.15, 1), rr: 160 * (1 + 0.25 * hill(e, 0.1, 1) - 0.55 * hill(e, 0.45, 2)), hr: 600 * (1 - 0.2 * hill(e, 0.25, 1) + 0.12 * hill(e, 0.08, 1)), map: 95 * (1 - 0.3 * hill(e, 0.35, 1)), temp: 37 - 0.8 * hill(e, 0.35, 1), cyanosis: 0.5 * hill(e, 0.6, 2), reflex: e > 0.7 ? 0.3 : 1 };
  },
  hepatic: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.55 * hill(e, 0.25, 1), 0.08, 1), ataxia: 0.6 * hill(e, 0.25, 1), sedation: 0.6 * hill(e, 0.35, 1), piloerection: 0.8 * hill(e, 0.2, 1), dyspnea: 0.4 * hill(e, 0.5, 1), rr: 160 * (1 - 0.3 * hill(e, 0.3, 1)), hr: 600 * (1 - 0.2 * hill(e, 0.35, 1)), temp: 37 - 2 * hill(e, 0.3, 1), reflex: e > 0.7 ? 0.3 : 1 };
  },
  metals: (E) => {
    const e = Math.min(E, 1.2);
    return { ...baseSigns(), activity: clamp(1 - 1.2 * hill(e, 0.18, 1), 0.04, 1), ataxia: 0.7 * hill(e, 0.15, 1), piloerection: 0.8 * hill(e, 0.15, 1), tremor: 0.6 * hill(e, 0.3, 1), diarrhea: 0.6 * hill(e, 0.25, 1), dyspnea: 0.7 * hill(e, 0.35, 1), rr: 160 * (1 - 0.5 * hill(e, 0.3, 1)), hr: 600 * (1 - 0.25 * hill(e, 0.3, 1)), map: 95 * (1 - 0.2 * hill(e, 0.35, 1)), temp: 37 - 1.5 * hill(e, 0.3, 1), reflex: e > 0.65 ? 0.25 : 1 };
  },
  septic: (E) => {
    const e = Math.min(E, 1.2);
    return { ...baseSigns(), activity: clamp(1 - 1.5 * hill(e, 0.12, 1), 0.04, 1), ataxia: 0.5 * hill(e, 0.15, 1), piloerection: hill(e, 0.1, 1), diarrhea: 0.6 * hill(e, 0.25, 1), dyspnea: hill(e, 0.25, 1), cyanosis: hill(e, 0.35, 1), rr: 160 * (1 - 0.45 * hill(e, 0.25, 1)), hr: 600 * (1 - 0.25 * hill(e, 0.3, 1) + 0.2 * hill(e, 0.1, 1)), map: 95 * (1 - 0.5 * hill(e, 0.2, 1)), temp: 37 - 2.5 * hill(e, 0.2, 1), reflex: e > 0.55 ? 0.2 : 1 };
  },
  anaphylactoid: (E) => {
    const e = Math.min(E, 1.2);
    return { ...baseSigns(), activity: clamp(1 - 1.2 * hill(e, 0.15, 1), 0.04, 1), ataxia: 0.5 * hill(e, 0.15, 1), salivation: 0.6 * hill(e, 0.2, 1), lacrimation: 0.7 * hill(e, 0.2, 1), dyspnea: hill(e, 0.12, 1), cyanosis: hill(e, 0.25, 1), rr: 160 * (1 + 0.2 * hill(e, 0.1, 1) - 0.6 * hill(e, 0.35, 2)), hr: 600 * (1 + 0.15 * hill(e, 0.1, 1) - 0.4 * hill(e, 0.5, 2)), map: 95 * (1 - 0.55 * hill(e, 0.15, 1)), temp: 37 - 1.5 * hill(e, 0.25, 1), reflex: e > 0.55 ? 0.2 : 1 };
  },
  hypoglycemia: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.6 * hill(e, 0.2, 1) + 0.2 * hill(e, 0.05, 1), 0.05, 1.3), tremor: hill(e, 0.2, 1), convulsions: 0.85 * hill(e, 0.45, 2), ataxia: hill(e, 0.2, 1), sedation: 0.6 * hill(e, 0.5, 1), salivation: 0.4 * hill(e, 0.3, 1), hr: 600 * (1 + 0.15 * hill(e, 0.25, 1)), temp: 37 - 1.8 * hill(e, 0.35, 1), reflex: e > 0.55 ? 0.2 : 1, rr: 160 * (1 - 0.2 * hill(e, 0.45, 1)) };
  },
  electrolyte: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 0.6 * hill(e, 0.25, 1), 0.1, 1), ataxia: 0.5 * hill(e, 0.25, 1), tremor: 0.5 * hill(e, 0.3, 1), hr: 600 * (1 - 0.5 * hill(e, 0.18, 1)), map: 95 * (1 - 0.25 * hill(e, 0.25, 1)), dyspnea: 0.6 * hill(e, 0.4, 1), rr: 160 * (1 - 0.4 * hill(e, 0.35, 1)), cyanosis: 0.5 * hill(e, 0.5, 1), temp: 37 - 0.8 * hill(e, 0.35, 1), reflex: e > 0.65 ? 0.25 : 1 };
  },
  paralytic: (E) => {
    const e = Math.min(E, 1.15);
    return { ...baseSigns(), activity: clamp(1 - 1.3 * hill(e, 0.08, 1), 0.02, 1), ataxia: 0.5 * hill(e, 0.08, 1), dyspnea: hill(e, 0.2, 1), rr: 160 * (1 - 0.92 * hill(e, 0.25, 1.5)), hr: 600 * (1 - 0.3 * hill(e, 0.4, 1)), map: 95 * (1 - 0.25 * hill(e, 0.45, 1)), cyanosis: hill(e, 0.35, 1), reflex: e > 0.35 ? 0.05 : 1, temp: 37 - 1 * hill(e, 0.4, 1) };
  },
};

/** Настройки опыта для вещества: профиль, LD50 и диапазон доз (мг/кг). */
export function mouseConfig(chemId) {
  const chem = getChemical(chemId);
  if (!chem) return null;
  const base = GROUP_PRESETS[chem.group] || GROUP_PRESETS.meds;
  const arr = OVERRIDES[chemId] || base;
  const [tox, ld50, lo, hi, def, ta, te] = arr;
  return { id: chemId, name: chem.name, short: chem.short, color: chem.color, group: chem.group, tox, ld50, lo, hi, def, ta, te };
}

/** Список веществ для выбора в опыте (все, у кого есть профиль). */
export function mouseSubstances() {
  return Object.keys(OVERRIDES);
}

export const OUTCOME_LABEL = {
  none: 'Без видимых эффектов',
  mild: 'Лёгкая интоксикация',
  moderate: 'Умеренная интоксикация',
  severe: 'Тяжёлая интоксикация',
  dead: 'Гибель животного',
};

const SIGN_RULES = [
  ['convulsions', 0.2, 'судороги'], ['tremor', 0.25, 'тремор'], ['ataxia', 0.25, 'атаксия'], ['sedation', 0.25, 'седация'],
  ['salivation', 0.25, 'слюнотечение'], ['lacrimation', 0.25, 'слезотечение'], ['diarrhea', 0.25, 'диарея'],
  ['piloerection', 0.25, 'взъерошенная шерсть'], ['cyanosis', 0.25, 'цианоз'], ['dyspnea', 0.25, 'одышка'],
  ['mydriasis', 0.25, 'мидриаз (расширение зрачков)'], ['miosis', 0.25, 'миоз (сужение зрачков)'],
];

function signsAtPeak(samples) {
  let best = samples[0];
  for (const s of samples) if (s.E > best.E) best = s;
  return best;
}

/** Перечислить наблюдаемые признаки по пиковому состоянию. */
export function observedSigns(peak) {
  const out = [];
  for (const [key, th, label] of SIGN_RULES) if ((peak[key] || 0) > th) out.push(label);
  if (peak.reflex < 0.5) out.push('утрата рефлекса');
  if (peak.hr > 720) out.push('тахикардия');
  else if (peak.hr < 420) out.push('брадикардия');
  if (peak.rr > 195) out.push('тахипноэ');
  else if (peak.rr < 90) out.push('брадипноэ');
  if (peak.temp > 38.0) out.push('гипертермия');
  else if (peak.temp < 36.2) out.push('гипотермия');
  if (peak.activity > 1.15) out.push('возбуждение');
  else if (peak.activity < 0.45) out.push('малоподвижность');
  if (peak.map > 112) out.push('гипертензия');
  else if (peak.map < 78) out.push('гипотензия');
  return out;
}

/**
 * Провести опыт на мыши: кинетика экспозиции, признаки по профилю, исход.
 * @param {string} chemId вещество
 * @param {number} dose доза, мг/кг
 * @param {{minutes?: number, dt?: number}} [opts]
 */
export function simulateMouse(chemId, dose, opts = {}) {
  const cfg = mouseConfig(chemId);
  if (!cfg) return null;
  const minutes = clamp(opts.minutes ?? 240, 10, 720);
  const dt = opts.dt ?? 2;
  const D = Math.max(0, Number(dose) || 0) / cfg.ld50;
  const { ta, te } = cfg;
  const tPeak = ta * Math.log(1 + te / ta);
  const gmax = (1 - Math.exp(-tPeak / ta)) * Math.exp(-tPeak / te);
  const prof = PROFILES[cfg.tox] || PROFILES.gi;
  const samples = [];
  let dead = false;
  let deathT = null;
  let peakE = 0;
  for (let t = 0; t <= minutes + 1e-9; t += dt) {
    const g = ((1 - Math.exp(-t / ta)) * Math.exp(-t / te)) / gmax;
    const E = D * g;
    peakE = Math.max(peakE, E);
    if (!dead && E >= 1) {
      dead = true;
      deathT = t;
    }
    const sgn = prof(Math.min(E, 1.15));
    if (dead) {
      const k = clamp((t - deathT) / 20, 0, 1);
      sgn.activity = 0;
      sgn.reflex = 0;
      sgn.rr = 0;
      sgn.hr = 0;
      sgn.convulsions = 0;
      sgn.map = Math.max(15, sgn.map * (1 - k));
      sgn.temp = sgn.temp - 2 * k;
      sgn.cyanosis = Math.max(sgn.cyanosis, 0.6 * k);
      sgn.dead = true;
      sgn.alive = false;
    } else {
      sgn.dead = false;
      sgn.alive = true;
    }
    samples.push({ t, E, ...sgn });
  }
  const peak = signsAtPeak(samples);
  const signs = observedSigns(peak);
  let outcome = deathT != null ? 'dead' : peakE < 0.08 ? 'none' : peakE < 0.25 ? 'mild' : peakE < 0.55 ? 'moderate' : 'severe';
  if (outcome === 'none' && signs.length) outcome = 'mild';
  const last = samples[samples.length - 1];
  const recovered = deathT == null && outcome !== 'none' && peakE > 0.2 && last.E < 0.15 && last.activity > 0.85;
  const ratio = D;
  const summary = `${cfg.name}: ${dose < 1 ? dose.toFixed(3) : dose.toFixed(dose < 10 ? 2 : 0)} мг/кг (${ratio < 10 ? ratio.toFixed(ratio < 1 ? 2 : 1) : Math.round(ratio)} × LD50). `
    + `Итог: ${OUTCOME_LABEL[outcome]}${deathT != null ? `, гибель через ${Math.round(deathT)} мин` : ''}.`
    + `${signs.length ? ` Признаки: ${signs.slice(0, 6).join(', ')}.` : ''}${recovered ? ' К концу опыта животное восстановилось.' : ''}`;
  return {
    cfg, dose, minutes, dt, samples, peakE, deathT, outcome, outcomeLabel: OUTCOME_LABEL[outcome],
    signs, recovered, summary,
    ld50Note: `Ориентировочная LD50 для мыши: ${cfg.ld50 < 1 ? cfg.ld50 : Math.round(cfg.ld50)} мг/кг (${cfg.tox}).`,
  };
}

export { pct };
