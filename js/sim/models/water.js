/**
 * Пресный водоём (абиотическая водная среда, 20 °C, освещённость).
 * Карбонатная буферная система (ALK/DIC) определяет pH; растворённый кислород зависит от
 * аэрации, окисления глюкозы и нитрита, фотолиза H₂O₂. Описаны гидролиз, фотолиз, сорбция Cd²⁺.
 */
import { clamp, hill, decayMedium, pctOf } from '../kinetics.js';

const ALK_INIT = 1200; // мкМ-экв/л
const DIC_INIT = 1250; // мкМ
const O2_SAT = 285; // мкМ ≈ 9,1 мг/л при 20 °C
const O2_TO_MG = 0.032; // мг/л на 1 мкМ O₂

// Константы скоростей распада (мин⁻¹) и подписи периодов полураспада
const DECAY = {
  acetylcholine: [0.012, 'Ацетилхолин: гидролиз, t½ ≈ 58 мин'],
  adrenaline: [0.06, 'Адреналин: окисление, t½ ≈ 12 мин'],
  insulin: [0.01, 'Инсулин: гидролиз пептидных связей, t½ ≈ 70 мин'],
  ethanol: [0.003, 'Этанол: испарение и биоразложение, t½ ≈ 4 ч'],
  cyanide: [0.02, 'Цианид: улетучивание HCN и окисление, t½ ≈ 35 мин'],
  co: [0.03, 'CO: дегазация в атмосферу, t½ ≈ 23 мин'],
  ampicillin: [0.002, 'Ампициллин: гидролиз β-лактамного кольца, t½ ≈ 5,8 ч'],
  caffeine: [0.0005, 'Кофеин: медленное биоразложение, t½ ≈ 23 ч'],
  atrazine: [0.0002, 'Атразин: устойчив, t½ ≈ 2,4 сут'],
  ttx: [0.00002, 'Тетродотоксин: термически и химически устойчив'],
  histamine: [0.02, 'Гистамин: быстрое биоразложение, t½ ≈ 35 мин'],
  lps: [0.0015, 'ЛПС (эндотоксин): медленная инактивация, t½ ≈ 7,7 ч'],
  cortisol: [0.002, 'Кортизол: устойчив, t½ ≈ 5,8 ч'],
  loratadine: [0.0005, 'Лоратадин: медленный фотолиз, t½ ≈ 23 ч'],
  nac: [0.006, 'N-ацетилцистеин: окисляется до дисульфидов, t½ ≈ 2 ч'],
  vitamin_c: [0.004, 'Витамин C: окисляется растворённым O₂, t½ ≈ 2,9 ч'],
  paracetamol: [0.0006, 'Парацетамол: медленное разложение, t½ ≈ 19 ч'],
  nicotine: [0.001, 'Никотин: медленное биоразложение, t½ ≈ 11,5 ч'],
  zinc: [0.0003, 'Цинк: медленное выведение и сорбция, t½ ≈ 1,6 сут'],
  copper: [0.0008, 'Медь: сорбируется взвесью и донными отложениями, t½ ≈ 14 ч'],
  selenium: [0.0003, 'Селен: медленная инактивация, t½ ≈ 1,6 сут'],
  vitamin_e: [0.0006, 'Витамин E: медленное окисление, t½ ≈ 19 ч'],
  vitamin_a: [0.0005, 'Витамин A: медленный фотолиз, t½ ≈ 23 ч'],
  vitamin_d: [0.0003, 'Витамин D: медленное разложение, t½ ≈ 1,6 сут'],
  propranolol: [0.001, 'Пропранолол: медленное разложение, t½ ≈ 11,5 ч'],
  verapamil: [0.0005, 'Верапамил: устойчив, t½ ≈ 23 ч'],
  digoxin: [0.0004, 'Дигоксин: устойчив, t½ ≈ 29 ч'],
  nitroglycerin: [0.005, 'Нитроглицерин: гидролиз и фотолиз, t½ ≈ 2,3 ч'],
  aspirin: [0.004, 'Аспирин: гидролиз до салицилата, t½ ≈ 2,9 ч'],
  metformin: [0.0001, 'Метформин: очень устойчив, t½ ≈ 4,8 сут'],
  diazepam: [0.0002, 'Диазепам: стойкий, t½ ≈ 2,4 сут'],
  streptomycin: [0.0003, 'Стрептомицин: медленное разложение, t½ ≈ 1,6 сут'],
  sildenafil: [0.0006, 'Силденафил: медленное разложение, t½ ≈ 19 ч'],
  furosemide: [0.0008, 'Фуросемид: фотолиз, t½ ≈ 14 ч'],
  paraxon: [0.004, 'Параоксон: гидролиз, t½ ≈ 2,9 ч'],
  methanol: [0.002, 'Метанол: испарение и биоразложение, t½ ≈ 5,8 ч'],
  pralidoxime: [0.003, 'Пралидоксим: гидролиз, t½ ≈ 3,9 ч'],
  flumazenil: [0.001, 'Флумазенил: медленное разложение, t½ ≈ 11,5 ч'],
  methylene_blue: [0.002, 'Метиленовый синий: медленное фоторазложение, t½ ≈ 5,8 ч'],
  sodium_thiosulfate: [0.01, 'Тиосульфат натрия: окисляется растворённым O₂, t½ ≈ 1,2 ч'],
  doxycycline: [0.0004, 'Доксициклин: устойчив, t½ ≈ 29 ч'],
  lead: [0.0002, 'Свинец: медленная сорбция и осаждение, t½ ≈ 2,4 сут'],
  mercury: [0.0005, 'Ртуть: сорбируется взвесью и осаждается, t½ ≈ 23 ч'],
  arsenic: [0.0003, 'Мышьяк: медленное окисление и сорбция, t½ ≈ 1,6 сут'],
  hydrofluoric_acid: [0.002, 'Плавиковая кислота: нейтрализуется карбонатным буфером, t½ ≈ 5,8 ч'],
  dmsa: [0.002, 'DMSA: окисляется до дисульфидов, t½ ≈ 5,8 ч'],
  morphine: [0.0003, 'Морфин: устойчив, t½ ≈ 1,6 сут'],
  naloxone: [0.001, 'Налоксон: медленное разложение, t½ ≈ 11,5 ч'],
  strychnine: [0.0002, 'Стрихнин: устойчив, t½ ≈ 2,4 сут'],
  cocaine: [0.0005, 'Кокаин: медленный гидролиз, t½ ≈ 23 ч'],
  disulfiram: [0.001, 'Дисульфирам: медленное разложение, t½ ≈ 11,5 ч'],
  oxalic_acid: [0.001, 'Щавелевая кислота: нейтрализуется и разлагается, t½ ≈ 11,5 ч'],
  sulfuric_acid: [0.0005, 'Серная кислота: нейтрализуется щёлочностью, t½ ≈ 23 ч'],
  hypochlorite: [0.02, 'Гипохлорит: расходуется на окисление примесей, t½ ≈ 35 мин'],
  silver: [0.0004, 'Серебро: сорбируется взвесью и осаждается, t½ ≈ 29 ч'],
  chromium: [0.0003, 'Хромат: медленно восстанавливается и сорбируется, t½ ≈ 1,6 сут'],
};
const DECAY_LIST = Object.entries(DECAY);

/** pH из щёлочности и DIC (мкМ) — равновесие карбонатной системы, бисекция. */
export function solvePH(alkMicro, dicMicro) {
  const K1 = 10 ** -6.35;
  const K2 = 10 ** -10.33;
  const Kw = 1e-14;
  const alk = alkMicro * 1e-6;
  const dic = Math.max(0, dicMicro) * 1e-6;
  const f = (pH) => {
    const H = 10 ** -pH;
    const den = H * H + K1 * H + K1 * K2;
    return dic * ((K1 * H) / den) + 2 * dic * ((K1 * K2) / den) + Kw / H - H - alk;
  };
  let lo = 1.2;
  let hi = 12.8;
  for (let i = 0; i < 44; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function waterQuality(s) {
  const m = s.medium;
  let q = 100;
  const pH = s.pH;
  if (pH < 6.5) q -= (6.5 - pH) * 15;
  else if (pH > 8.5) q -= (pH - 8.5) * 12;
  const o2mg = s.o2 * O2_TO_MG;
  if (o2mg < 6) q -= (6 - o2mg) * 7;
  q -= Math.min(28, ((m.nitrate || 0) / 1000) * 6);
  q -= Math.min(20, (m.nitrite || 0) / 40);
  q -= Math.min(30, (m.cadmium || 0) * 8);
  q -= Math.min(12, (m.h2o2 || 0) / 60);
  q -= Math.min(15, (m.cyanide || 0) / 15);
  q -= Math.min(12, hill(m.atrazine || 0, 0.8, 1) * 12);
  q -= Math.min(8, (m.ampicillin || 0) / 40);
  q -= Math.min(18, (m.lps || 0) * 10);
  q -= Math.min(6, (m.histamine || 0) * 0.5);
  q -= Math.min(6, (m.cortisol || 0) * 1.5);
  q -= Math.min(6, (m.loratadine || 0) * 1.5);
  q -= Math.min(10, (m.paracetamol || 0) * 0.002 + (m.nicotine || 0) * 0.08);
  q -= Math.min(12, (m.iron || 0) * 0.15); // растворённое железо: мутность и ржавый осадок
  q -= Math.min(22, (m.zinc || 0) * 0.25);
  q -= Math.min(28, (m.copper || 0) * 2.2);
  q -= Math.min(18, (m.selenium || 0) * 2.5);
  q -= Math.min(14, (m.manganese || 0) * 0.2); // растворённый Mn²⁺: металлический привкус и токсичность
  q -= Math.min(12, (m.propranolol || 0) * 0.3 + (m.verapamil || 0) * 0.25 + (m.digoxin || 0) * 0.6); // кардиотропные препараты
  q -= Math.min(12, (m.diazepam || 0) * 0.2 + (m.streptomycin || 0) * 0.1 + (m.metformin || 0) * 0.01 + (m.sildenafil || 0) * 0.2 + (m.furosemide || 0) * 0.02 + (m.doxycycline || 0) * 0.05);
  q -= Math.min(10, (m.aspirin || 0) * 0.0008 + (m.nitroglycerin || 0) * 0.03);
  q -= Math.min(25, (m.paraxon || 0) * 20); // фосфорорганический инсектицид: высокотоксичен для гидробионтов
  q -= Math.min(6, (m.methylene_blue || 0) * 0.3); // краситель-микрозагрязнитель
  q -= Math.min(25, (m.lead || 0) * 2.5); // свинец: нейро- и гематотоксин для гидробионтов
  q -= Math.min(30, (m.mercury || 0) * 8); // ртуть: высокотоксичный тиоловый яд
  q -= Math.min(25, (m.arsenic || 0) * 1.5); // мышьяк: угнетает тканевое дыхание
  q -= Math.min(18, (m.hydrofluoric_acid || 0) * 0.004); // фторид и кислотность
  q -= Math.min(10, (m.morphine || 0) * 0.2 + (m.naloxone || 0) * 0.2); // опиоиды — микрозагрязнители
  q -= Math.min(20, (m.strychnine || 0) * 1.5); // стрихнин: судорожный яд для животных
  q -= Math.min(18, (m.cocaine || 0) * 1); // кокаин: стимулятор и микрозагрязнитель
  q -= Math.min(8, (m.disulfiram || 0) * 0.5);
  q -= Math.min(18, (m.oxalic_acid || 0) * 0.004); // щавелевая кислота: кислотность и оксалат
  q -= Math.min(16, hill(m.ammonia || 0, 800, 1) * 16); // аммиак/аммоний: токсичен для рыб, эвтрофикация
  q -= Math.min(16, hill(m.hypochlorite || 0, 300, 1) * 16); // гипохлорит: дезинфектант, в избытке токсичен
  q -= Math.min(20, hill(m.hydrogen_sulfide || 0, 50, 1) * 20); // сероводород: токсичен для рыб
  q -= Math.min(22, (m.silver || 0) * 1.2);
  q -= Math.min(25, (m.chromium || 0) * 1.5); // хромат Cr(VI): канцероген
  return clamp(q, 0, 100);
}

export const water = {
  id: 'water',

  createState() {
    return {
      medium: {},
      dilution: 1,
      o2: O2_SAT,
      cdSorbed: 0,
      feOxide: 0,
      mnOxide: 0,
      pH: 7.8,
      alk: ALK_INIT,
      dic: DIC_INIT,
      quality: 100,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;

    // Карбонатное равновесие (гидрокарбонат натрия добавляет щёлочность и DIC)
    const bic = m.bicarbonate || 0;
    // HF, серная и щавелевая кислоты расходуют щёлочность (H⁺ + HCO₃⁻ → H₂CO₃)
    const alk = ALK_INIT * s.dilution - (m.hcl || 0) + bic - (m.hydrofluoric_acid || 0) - 2 * (m.sulfuric_acid || 0) - 2 * (m.oxalic_acid || 0);
    const dic = DIC_INIT * s.dilution + bic;
    const pH = solvePH(alk, dic);
    s.pH = pH;
    s.alk = alk;
    s.dic = dic;

    // Фотолиз H₂O₂: 2 H₂O₂ → 2 H₂O + O₂
    const h2Removed = decayMedium(s, 'h2o2', 0.03, dt);
    s.o2 = Math.min(420, s.o2 + 0.5 * h2Removed);

    // Микробное окисление глюкозы (C₆H₁₂O₆ + 6 O₂ → 6 CO₂ + 6 H₂O)
    const gRemoved = decayMedium(s, 'glucose', 0.02, dt);
    s.o2 = Math.max(0, s.o2 - 6 * gRemoved);

    // Нитрит → нитрат (NO₂⁻ + ½O₂ → NO₃⁻): расход O₂ и выделение H⁺
    const no2 = m.nitrite || 0;
    if (no2 > 0) {
      const kOx = 0.05 * clamp(s.o2 / 150, 0, 1.2);
      const removed = no2 * (1 - Math.exp(-kOx * dt));
      m.nitrite = no2 - removed;
      m.nitrate = (m.nitrate || 0) + removed;
      m.hcl = (m.hcl || 0) + removed; // H⁺ расходует щёлочность
      s.o2 = Math.max(0, s.o2 - 0.5 * removed);
    }

    // Нитрификация аммиака: NH₄⁺ + 2 O₂ → NO₃⁻ + H₂O + 2 H⁺
    const nh = m.ammonia || 0;
    if (nh > 0) {
      const kOx = 0.012 * clamp(s.o2 / 150, 0, 1.2);
      const removed = nh * (1 - Math.exp(-kOx * dt));
      m.ammonia = nh - removed;
      m.nitrate = (m.nitrate || 0) + removed;
      m.hcl = (m.hcl || 0) + 2 * removed; // H⁺ расходует щёлочность
      s.o2 = Math.max(0, s.o2 - 2 * removed);
    }

    // Окисление сероводорода: H₂S + 2 O₂ → SO₄²⁻ + 2 H⁺
    const h2s = m.hydrogen_sulfide || 0;
    if (h2s > 0) {
      const kOx = 0.02 * clamp(s.o2 / 100, 0, 1.2);
      const removed = h2s * (1 - Math.exp(-kOx * dt));
      m.hydrogen_sulfide = h2s - removed;
      m.hcl = (m.hcl || 0) + 2 * removed;
      s.o2 = Math.max(0, s.o2 - 2 * removed);
    }

    // Сорбция Cd²⁺ на взвеси: при низком pH ослабевает
    const cd = m.cadmium || 0;
    if (cd > 0) {
      const kSorb = 0.03 * clamp((pH - 4.2) / 3.3, 0.04, 1.2);
      const removed = cd * (1 - Math.exp(-kSorb * dt));
      m.cadmium = cd - removed;
      s.cdSorbed += removed;
    }

    // Железо: Fe²⁺ окисляется до Fe³⁺ и выпадает в осадок при нейтральном pH; в кислой среде остаётся в воде
    const fe = m.iron || 0;
    if (fe > 0) {
      const kFe = 0.03 * clamp((pH - 3.2) / 3.6, 0.02, 1);
      const removed = fe * (1 - Math.exp(-kFe * dt));
      m.iron = fe - removed;
      s.feOxide += removed;
      s.o2 = Math.max(0, s.o2 - 0.25 * removed); // окисление Fe²⁺ расходует O₂
    }

    // Марганец: Mn²⁺ при нейтральном pH окисляется до MnO₂ и выпадает в осадок
    const mn = m.manganese || 0;
    if (mn > 0) {
      const kMn = 0.05 * clamp((pH - 5) / 2.5, 0.02, 1);
      const removed = mn * (1 - Math.exp(-kMn * dt));
      m.manganese = mn - removed;
      s.mnOxide += removed;
      s.o2 = Math.max(0, s.o2 - 0.5 * removed); // 2 Mn²⁺ + O₂ → 2 MnO₂
    }

    for (const [id, [k]] of DECAY_LIST) decayMedium(s, id, k, dt);

    // Аэрация (обмен с атмосферой)
    s.o2 = clamp(s.o2 + 0.012 * (O2_SAT - s.o2) * dt, 0, 420);
    s.quality = waterQuality(s);

    // События
    ctx.flag('acid', pH < 6.2, `Закисление водоёма: pH ${pH.toFixed(2)}`, 'warn');
    ctx.flag('acidbad', pH < 4.8, `Сильное закисление (pH ${pH.toFixed(2)}): гибель гидробионтов`, 'danger');
    ctx.flag('o2', s.o2 * O2_TO_MG < 4, `Дефицит кислорода: ${(s.o2 * O2_TO_MG).toFixed(1)} мг/л`, 'warn');
    ctx.flag('n', (m.nitrate || 0) > 500, `Нитрат ${Math.round(m.nitrate)} мкМ: риск эвтрофикации (цветение)`, 'warn');
    ctx.flag('no2', (m.nitrite || 0) > 20, `Нитрит ${Math.round(m.nitrite)} мкМ токсичен для рыб; окисляется до нитрата`, 'warn');
    ctx.flag('cd', (m.cadmium || 0) > 0.5, `Растворённый Cd²⁺ ${(m.cadmium || 0).toFixed(2)} мкМ: токсичен для гидробионтов`, 'danger');
    ctx.flag('atr', (m.atrazine || 0) > 0.2, 'Атразин в воде: хроническая токсичность для водорослей', 'warn');
    ctx.flag('h2o2', (m.h2o2 || 0) > 30, `H₂O₂ ${Math.round(m.h2o2)} мкМ: окислитель для планктона`, 'warn');
    ctx.flag('cn', (m.cyanide || 0) > 5, 'Цианид в воде высокотоксичен для рыб', 'danger');
    ctx.flag('lps', (m.lps || 0) > 0.05, `ЛПС (эндотоксин) ${(m.lps || 0).toFixed(2)} мкМ: бактериальное загрязнение воды`, 'warn');
    ctx.flag('pharma', ((m.cortisol || 0) + (m.loratadine || 0)) > 1, 'Следы лекарств (кортизол, лоратадин) — микрозагрязнители воды', 'info');
    ctx.flag('pharma2', (m.paracetamol || 0) > 20 || (m.nicotine || 0) > 5, 'Фармацевтические загрязнители воды: парацетамол, никотин', 'warn');
    ctx.flag('bic', bic > 50, `Гидрокарбонат натрия ${(bic / 1000).toFixed(1)} мМ: щёлочность и DIC растут, pH ${pH.toFixed(2)}`, 'info');
    ctx.flag('fe', (m.iron || 0) > 20, `Растворённое железо ${Math.round(m.iron)} мкМ: мутность и ржавый осадок`, 'warn');
    ctx.flag('zn', (m.zinc || 0) > 5, `Цинк ${Math.round(m.zinc)} мкМ в воде: токсичен для гидробионтов`, 'warn');
    ctx.flag('cu', (m.copper || 0) > 1, `Медь ${(m.copper || 0).toFixed(2)} мкМ: высокотоксична для гидробионтов`, 'danger');
    ctx.flag('se', (m.selenium || 0) > 2, `Селен ${(m.selenium || 0).toFixed(1)} мкМ: токсичен для гидробионтов при избытке`, 'warn');
    ctx.flag('mn', (m.manganese || 0) > 30, `Растворённый Mn²⁺ ${Math.round(m.manganese || 0)} мкМ: металлический привкус и токсичность для гидробионтов`, 'warn');
    const medsWater = (m.propranolol || 0) + (m.verapamil || 0) + (m.digoxin || 0) * 4 + (m.diazepam || 0)
      + (m.streptomycin || 0) * 0.1 + (m.metformin || 0) * 0.001 + (m.aspirin || 0) * 0.002 + (m.nitroglycerin || 0) * 0.1
      + (m.sildenafil || 0) + (m.furosemide || 0) * 0.02 + (m.doxycycline || 0) * 0.05 + (m.morphine || 0) * 0.3 + (m.naloxone || 0) * 0.3;
    ctx.flag('meds', medsWater > 0.25, 'Лекарственные препараты в воде — стойкие микрозагрязнители фармацевтического происхождения', 'warn');
    ctx.flag('paraxon', (m.paraxon || 0) > 0.05, `Параоксон ${(m.paraxon || 0).toFixed(2)} мкМ: фосфорорганический инсектицид высокотоксичен для гидробионтов`, 'danger');
    ctx.flag('methanol', (m.methanol || 0) > 1000, `Метанол ${((m.methanol || 0) / 1000).toFixed(1)} мМ: токсичен для водной биоты`, 'warn');
    ctx.flag('pb', (m.lead || 0) > 2, `Свинец ${Math.round(m.lead || 0)} мкМ в воде: нейро- и гематотоксин для гидробионтов`, 'danger');
    ctx.flag('hg', (m.mercury || 0) > 0.2, `Ртуть ${(m.mercury || 0).toFixed(2)} мкМ в воде: высокотоксичный тиоловый яд`, 'danger');
    ctx.flag('as', (m.arsenic || 0) > 10, `Мышьяк ${Math.round(m.arsenic || 0)} мкМ в воде: угнетает тканевое дыхание гидробионтов`, 'warn');
    ctx.flag('hf', (m.hydrofluoric_acid || 0) > 300, `Плавиковая кислота ${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ: закисление и фторидная токсичность`, 'danger');
    ctx.flag('stry', (m.strychnine || 0) > 0.1, `Стрихнин ${(m.strychnine || 0).toFixed(1)} мкМ в воде: судорожный яд, высокотоксичен для животных`, 'danger');
    ctx.flag('coc', (m.cocaine || 0) > 0.5, `Кокаин ${(m.cocaine || 0).toFixed(1)} мкМ в воде: стимулятор и фармацевтический микрозагрязнитель`, 'warn');
    ctx.flag('nh', (m.ammonia || 0) > 200, `Аммиак/аммоний ${Math.round(m.ammonia || 0)} мкМ: токсичен для рыб, нитрификация расходует O₂ и подкисляет воду`, 'warn');
    ctx.flag('hypo', hill(m.hypochlorite || 0, 300, 1) > 0.3, `Гипохлорит ${Math.round(m.hypochlorite || 0)} мкМ: дезинфектант; в высоких дозах токсичен для гидробионтов`, 'warn');
    ctx.flag('h2s', (m.hydrogen_sulfide || 0) > 5, `Сероводород ${(m.hydrogen_sulfide || 0).toFixed(1)} мкМ: запах тухлых яиц, токсичен для рыб, окисляется с расходом O₂`, 'danger');
    ctx.flag('ag', (m.silver || 0) > 0.5, `Серебро ${(m.silver || 0).toFixed(1)} мкМ в воде: токсично для гидробионтов`, 'warn');
    ctx.flag('cr', (m.chromium || 0) > 5, `Хромат Cr(VI) ${Math.round(m.chromium || 0)} мкМ: канцероген и окислитель`, 'danger');
    ctx.flag('oxal', (m.oxalic_acid || 0) > 500, `Щавелевая кислота ${((m.oxalic_acid || 0) / 1000).toFixed(1)} мМ: закисление и оксалатная токсичность`, 'warn');
  },

  status(s) {
    const q = s.quality;
    if (q >= 80) return { label: 'Чистая вода', level: 'ok' };
    if (q >= 55) return { label: 'Умеренное загрязнение', level: 'warn' };
    if (q >= 30) return { label: 'Сильное загрязнение', level: 'danger' };
    return { label: 'Критическое загрязнение', level: 'danger' };
  },

  readouts(s) {
    const m = s.medium;
    const o2mg = s.o2 * O2_TO_MG;
    const q = s.quality;
    const cd = m.cadmium || 0;
    return [
      { key: 'quality', label: 'Качество воды', value: q, unit: 'из 100', digits: 0, pct: q,
        level: q >= 80 ? 'ok' : q >= 55 ? 'warn' : 'bad' },
      { key: 'ph', label: 'pH', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 3, 9),
        level: s.pH < 5.5 || s.pH > 9.5 ? 'bad' : s.pH < 6.5 || s.pH > 8.5 ? 'warn' : 'ok' },
      { key: 'o2', label: 'Растворённый кислород', value: o2mg, unit: 'мг/л', digits: 1, pct: pctOf(o2mg, 0, 12),
        level: o2mg < 3 ? 'bad' : o2mg < 6 ? 'warn' : 'ok' },
      { key: 'nitrate', label: 'Нитрат (NO₃⁻)', value: m.nitrate || 0, unit: 'мкМ', digits: 0, pct: pctOf(m.nitrate || 0, 0, 4000),
        level: (m.nitrate || 0) > 1000 ? 'bad' : (m.nitrate || 0) > 250 ? 'warn' : 'ok' },
      { key: 'nitrite', label: 'Нитрит (NO₂⁻)', value: m.nitrite || 0, unit: 'мкМ', digits: 0, pct: pctOf(m.nitrite || 0, 0, 200),
        level: (m.nitrite || 0) > 50 ? 'bad' : (m.nitrite || 0) > 10 ? 'warn' : 'ok' },
      { key: 'cd', label: 'Растворённый Cd²⁺', value: cd, unit: 'мкМ', digits: 2, pct: pctOf(cd, 0, 3),
        level: cd > 1 ? 'bad' : cd > 0.25 ? 'warn' : 'ok' },
      { key: 'h2o2', label: 'Перекись водорода', value: m.h2o2 || 0, unit: 'мкМ', digits: 0, pct: pctOf(m.h2o2 || 0, 0, 1500),
        level: (m.h2o2 || 0) > 150 ? 'bad' : (m.h2o2 || 0) > 30 ? 'warn' : 'ok' },
      { key: 'salinity', label: 'Солёность (NaCl)', value: (m.nacl || 0) / 1000, unit: 'мМ', digits: 0, pct: pctOf((m.nacl || 0) / 1000, 0, 500),
        level: (m.nacl || 0) / 1000 > 250 ? 'bad' : (m.nacl || 0) / 1000 > 100 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    const m = s.medium;
    return [
      { key: 'quality', label: 'Качество воды', value: s.quality, unit: 'из 100', digits: 0, domain: [0, 100] },
      { key: 'ph', label: 'pH', value: s.pH, unit: '', digits: 2, domain: [3, 9] },
      { key: 'o2', label: 'Кислород', value: s.o2 * O2_TO_MG, unit: 'мг/л', digits: 1, domain: [0, 12] },
      { key: 'cd', label: 'Растворённый Cd²⁺', value: m.cadmium || 0, unit: 'мкМ', digits: 2, domain: [0, 3] },
    ];
  },

  effects(s) {
    const out = [];
    const m = s.medium;
    const alk = s.alk;
    out.push(`Карбонатный буфер: ALK ${Math.round(alk)} мкМ-экв/л, DIC ${Math.round(s.dic)} мкМ → pH ${s.pH.toFixed(2)}`);
    if (s.pH < 6.2) out.push('Закисление: H⁺ связывает гидрокарбонат, буферная ёмкость истощается');
    if ((m.nitrate || 0) > 250) out.push(`Биогенное загрязнение: нитрат ${Math.round(m.nitrate)} мкМ → риск эвтрофикации и «цветения»`);
    if ((m.nitrite || 0) > 1) out.push('Нитрит окисляется до нитрата (расход O₂, выделение H⁺)');
    if (s.o2 * O2_TO_MG < 5) out.push(`Гипоксия: растворено ${(s.o2 * O2_TO_MG).toFixed(1)} мг/л O₂ (норма ≈ 9)`);
    if ((m.glucose || 0) > 5) out.push('Микробное окисление глюкозы расходует растворённый O₂');
    if ((m.cadmium || 0) > 0.05 || s.cdSorbed > 0.05) {
      const tot = (m.cadmium || 0) + s.cdSorbed;
      out.push(`Cd²⁺: растворено ${Math.round(((m.cadmium || 0) / tot) * 100)}%, в донных отложениях ${Math.round(s.cdSorbed)}%`);
      if (s.pH < 6) out.push('Низкий pH ослабляет сорбцию Cd²⁺ — металл остаётся в воде');
    }
    if ((m.hcl || 0) > 0) out.push(`Сильные кислоты/нитрификация: ${Math.round(m.hcl)} мкМ-экв H⁺`);
    for (const [id, [, text]] of DECAY_LIST) {
      if (id === 'adrenaline' && (m[id] || 0) < 0.1) continue;
      if (id !== 'adrenaline' && (m[id] || 0) > 0.01) out.push(text);
    }
    if ((m.bicarbonate || 0) > 10) {
      out.push(`Гидрокарбонат натрия ${((m.bicarbonate || 0) / 1000).toFixed(1)} мМ: щёлочность ${Math.round(s.alk)} мкМ-экв/л, DIC ${Math.round(s.dic)} мкМ — вода стала жёстче, pH ${s.pH.toFixed(2)}`);
    }
    if ((m.iron || 0) > 0.5 || (s.feOxide || 0) > 0.5) {
      out.push(`Железо: растворено ${Math.round(m.iron || 0)} мкМ, осело Fe(III) ${Math.round(s.feOxide || 0)} мкМ${s.pH < 4.5 ? ' (кислая среда удерживает железо в растворе)' : ''}`);
    }
    if ((m.magnesium || 0) > 50) {
      out.push(`Магний ${((m.magnesium || 0) / 1000).toFixed(1)} мМ: жёсткость воды растёт (Mg²⁺ — природный минерал, не загрязнитель)`);
    }
    if ((m.calcium || 0) > 50) {
      out.push(`Кальций ${((m.calcium || 0) / 1000).toFixed(1)} мМ: жёсткость воды растёт (Ca²⁺ — природный минерал, не загрязнитель)`);
    }
    if ((m.potassium || 0) > 200) {
      out.push(`Калий ${((m.potassium || 0) / 1000).toFixed(1)} мМ: биогенный катион, питательный элемент (не загрязнитель)`);
    }
    if ((m.manganese || 0) > 0.5 || s.mnOxide > 0.5) {
      out.push(`Марганец: растворено ${Math.round(m.manganese || 0)} мкМ, осело MnO₂ ${Math.round(s.mnOxide)} мкМ (окисление при нейтральном pH)`);
    }
    if ((m.lead || 0) > 0.5) out.push(`Свинец ${Math.round(m.lead || 0)} мкМ: сорбируется взвесью, токсичен для гидробионтов (в организме хелатируется DMSA)`);
    if ((m.mercury || 0) > 0.05) out.push(`Ртуть ${(m.mercury || 0).toFixed(2)} мкМ: связывает тиолы, накапливается в донных отложениях и пищевой цепи`);
    if ((m.arsenic || 0) > 0.5) out.push(`Мышьяк ${Math.round(m.arsenic || 0)} мкМ: медленно окисляется до арсената и сорбируется взвесью`);
    if ((m.hydrofluoric_acid || 0) > 100) out.push(`Плавиковая кислота ${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ: расходует щёлочность (ALK ${Math.round(alk)} мкМ-экв/л), фторид токсичен для гидробионтов`);
    if ((m.morphine || 0) > 1 || (m.naloxone || 0) > 0.5) out.push('Опиоиды (морфин, налоксон) — стойкие фармацевтические микрозагрязнители воды');
    if ((m.ammonia || 0) > 50) out.push(`Аммиак ${Math.round(m.ammonia || 0)} мкМ: нитрифицируется до нитрата (NH₄⁺ + 2 O₂ → NO₃⁻ + H₂O + 2 H⁺), расходуя O₂ и щёлочность`);
    if ((m.hydrogen_sulfide || 0) > 0.5) out.push(`Сероводород ${(m.hydrogen_sulfide || 0).toFixed(1)} мкМ: окисляется до сульфата (H₂S + 2 O₂ → SO₄²⁻ + 2 H⁺) с расходом O₂; токсичен для рыб`);
    if ((m.hypochlorite || 0) > 10) out.push('Гипохлорит: дезинфектант (окисляет органику и микробы); в высоких дозах токсичен для гидробионтов');
    if ((m.silver || 0) > 0.1) out.push(`Серебро ${(m.silver || 0).toFixed(1)} мкМ: сорбируется взвесью и донными отложениями, токсично для гидробионтов`);
    if ((m.chromium || 0) > 0.5) out.push(`Хромат Cr(VI) ${Math.round(m.chromium || 0)} мкМ: канцерогенный окислитель, медленно восстанавливается до Cr(III)`);
    return out;
  },
};
