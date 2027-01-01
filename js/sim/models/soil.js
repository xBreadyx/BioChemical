/**
 * Почва (абиотическая модель: гумусовый горизонт, 1 кг).
 * pH определяется буферной ёмкостью; Cd²⁺ распределяется между гумусом и почвенным раствором
 * (Kd зависит от pH), вымывается в подвижной форме. Идёт микробная деградация веществ.
 * Особые дозы: Cd²⁺ — мкмоль/кг почвы, HCl — ммоль/кг почвы (те же числа, что и в слайдере).
 */
import { clamp, hill, decayMedium, pctOf } from '../kinetics.js';

const PH0 = 6.5;
const ACID_BUFFER = 45000; // мкМ H⁺ на 1 кг почвы на единицу pH
const KD_BASE = 100; // л/кг при pH 6,5
const VW0 = 0.3; // л почвенного раствора на кг при исходной влажности
const FIELD = 0.45; // полная влагоёмкость, л/кг

const DECAY = {
  acetylcholine: 0.05,
  adrenaline: 0.08,
  insulin: 0.03,
  glucose: 0.03,
  ethanol: 0.02,
  co: 0.02,
  cyanide: 0.03,
  h2o2: 0.25,
  ampicillin: 0.004,
  caffeine: 0.0008,
  atrazine: 0.00015,
  ttx: 0.00005,
  histamine: 0.05,
  lps: 0.002,
  cortisol: 0.0004,
  loratadine: 0.0003,
  nac: 0.02,
  vitamin_c: 0.01,
  paracetamol: 0.0004,
  nicotine: 0.0008,
  iron: 0.02,
  zinc: 0.0003,
  copper: 0.0006,
  selenium: 0.0002,
  manganese: 0.02,
  vitamin_e: 0.001,
  vitamin_a: 0.0005,
  vitamin_d: 0.0003,
  propranolol: 0.0006,
  verapamil: 0.0002,
  digoxin: 0.0001,
  nitroglycerin: 0.02,
  aspirin: 0.01,
  metformin: 0.0001,
  diazepam: 0.0001,
  streptomycin: 0.0002,
  sildenafil: 0.0003,
  furosemide: 0.001,
  paraxon: 0.006,
  methanol: 0.003,
  pralidoxime: 0.004,
  flumazenil: 0.0005,
  methylene_blue: 0.0006,
  sodium_thiosulfate: 0.02,
  doxycycline: 0.0004,
  lead: 0.00005,
  mercury: 0.00012,
  arsenic: 0.0002,
  hydrofluoric_acid: 0.01,
  dmsa: 0.005,
  morphine: 0.0003,
  naloxone: 0.0008,
  strychnine: 0.00003,
  cocaine: 0.0004,
  disulfiram: 0.0006,
  oxalic_acid: 0.008,
  sulfuric_acid: 0.002,
  hypochlorite: 0.03,
  silver: 0.00004,
  chromium: 0.00008,
  ammonia: 0.02,
};
const DECAY_LIST = Object.entries(DECAY);

export function soilQuality(s) {
  const m = s.medium;
  let q = 100;
  const pH = s.pH;
  if (pH < 5.5) q -= (5.5 - pH) * 12;
  if (pH < 4.0) q -= (4.0 - pH) * 10;
  q -= Math.min(40, s.cdDiss * 10);
  const nacl = (m.nacl || 0) / 1000;
  if (nacl > 60) q -= Math.min(30, (nacl - 60) * 0.07);
  q -= Math.min(25, (Math.max(0, (m.nitrate || 0) - 800) / 1000) * 4);
  q -= Math.min(12, (m.h2o2 || 0) / 80);
  q -= Math.min(18, hill(m.atrazine || 0, 1.5, 1) * 18);
  q -= Math.min(10, (m.cyanide || 0) / 20);
  q -= Math.min(8, (m.ampicillin || 0) / 20);
  q -= Math.min(10, (m.lps || 0) * 6);
  q -= Math.min(6, (m.cortisol || 0) * 1.5);
  q -= Math.min(5, (m.loratadine || 0) * 2);
  q -= Math.min(5, (m.histamine || 0) * 1.5);
  q -= Math.min(8, (m.paracetamol || 0) * 0.002 + (m.nicotine || 0) * 0.06);
  q -= Math.min(22, (m.zinc || 0) * 0.05);
  q -= Math.min(22, (m.copper || 0) * 0.45);
  q -= Math.min(12, (m.selenium || 0) * 1);
  q -= Math.min(16, (m.manganese || 0) * 0.08); // избыток подвижного Mn²⁺: фитотоксичность
  q -= Math.min(14, (m.diazepam || 0) * 0.15 + (m.verapamil || 0) * 0.2 + (m.digoxin || 0) * 0.4); // стойкие психотропные и кардиотропные препараты
  q -= Math.min(12, (m.streptomycin || 0) * 0.04 + (m.metformin || 0) * 0.005 + (m.aspirin || 0) * 0.001 + (m.propranolol || 0) * 0.15 + (m.nitroglycerin || 0) * 0.02 + (m.sildenafil || 0) * 0.1 + (m.furosemide || 0) * 0.01 + (m.doxycycline || 0) * 0.03);
  q -= Math.min(20, (m.paraxon || 0) * 12); // фосфорорганический инсектицид: фито- и зоотоксичен
  q -= Math.min(22, (m.lead || 0) * 0.6); // свинец: фитотоксин, накапливается в гумусе
  q -= Math.min(25, (m.mercury || 0) * 3); // ртуть: высокотоксичный тиоловый яд
  q -= Math.min(20, (m.arsenic || 0) * 0.5); // мышьяк: угнетает дыхание корней и микробиоты
  q -= Math.min(14, (m.hydrofluoric_acid || 0) * 0.003); // фторид и кислотность почвы
  q -= Math.min(8, (m.morphine || 0) * 0.08 + (m.naloxone || 0) * 0.08);
  q -= Math.min(18, (m.strychnine || 0) * 0.6);
  q -= Math.min(12, (m.cocaine || 0) * 0.3);
  q -= Math.min(8, (m.oxalic_acid || 0) * 0.0008);
  q -= Math.min(14, (m.sulfuric_acid || 0) * 0.0012);
  q -= Math.min(14, hill(m.ammonia || 0, 800, 1) * 14);
  q -= Math.min(14, hill(m.hypochlorite || 0, 300, 1) * 14);
  q -= Math.min(16, hill(m.hydrogen_sulfide || 0, 50, 1) * 16);
  q -= Math.min(20, (m.silver || 0) * 0.5);
  q -= Math.min(22, (m.chromium || 0) * 0.6);
  return clamp(q, 0, 100);
}

export const soil = {
  id: 'soil',

  createState() {
    return {
      medium: { nitrate: 800 },
      dilution: 1,
      acidEq: 0,
      cdTotal: 0,
      cdDiss: 0,
      pH: PH0,
      kd: KD_BASE,
      fDiss: 0,
      waterContent: VW0,
      quality: 100,
    };
  },

  /** Особые способы внесения: Cd²⁺ и HCl дозируются на кг почвы. */
  onAdd(s, id, internal, displayValue) {
    if (id === 'cadmium') { s.cdTotal += displayValue; return true; }
    if (id === 'hcl') { s.acidEq += displayValue * 1000; return true; }
    if (id === 'sulfuric_acid') { s.acidEq += displayValue * 2000; return false; } // 2 H⁺ на молекулу; вещество остаётся в среде
    if (id === 'oxalic_acid') { s.acidEq += displayValue * 1000; return false; }
    if (id === 'bicarbonate') { s.acidEq -= displayValue * 1000; return false; } // известкование; вещество остаётся в среде для графика
    return false;
  },

  step(s, dt, ctx) {
    const m = s.medium;

    // pH почвенного раствора (буферная ёмкость)
    const pH = clamp(PH0 - s.acidEq / ACID_BUFFER, 2.5, 8.0);
    s.pH = pH;
    const Vw = VW0 / s.dilution;

    // Распределение Cd²⁺: Kd падает при подкислении
    const Kd = KD_BASE * Math.pow(10, 0.6 * (pH - 6.5));
    const fDiss = Vw / (Vw + Kd);
    s.waterContent = Vw;
    s.kd = Kd;
    s.fDiss = fDiss;
    s.cdDiss = s.cdTotal > 0 ? (s.cdTotal * fDiss) / Vw : 0;
    m.cadmium = s.cdDiss;
    // Вымывание растворённого металла
    if (s.cdTotal > 0) s.cdTotal = Math.max(0, s.cdTotal - 0.015 * s.cdDiss * Vw * dt);

    // Нитрификация: NO₂⁻ → NO₃⁻
    const no2 = m.nitrite || 0;
    if (no2 > 0) {
      const removed = no2 * (1 - Math.exp(-0.03 * dt));
      m.nitrite = no2 - removed;
      m.nitrate = (m.nitrate || 0) + removed;
    }

    for (const [id, k] of DECAY_LIST) decayMedium(s, id, k, dt);
    decayMedium(s, 'nitrate', 0.002, dt); // вымывание нитрата

    s.quality = soilQuality(s);

    // События
    ctx.flag('acid', pH < 5.8, `Подкисление почвы: pH ${pH.toFixed(2)}`, 'warn');
    ctx.flag('acidbad', pH < 4.6, `Сильнокислая почва (pH ${pH.toFixed(2)}): в раствор переходит Al³⁺`, 'danger');
    ctx.flag('cd', s.cdDiss > 0.5, `Подвижный Cd²⁺ ${s.cdDiss.toFixed(2)} мкМ — вымывается в грунтовые воды`, 'warn');
    ctx.flag('cdbad', s.cdDiss > 3, `Высокая подвижность Cd²⁺ (${s.cdDiss.toFixed(1)} мкМ) — токсикоз почвы`, 'danger');
    ctx.flag('n', (m.nitrate || 0) > 1500, `Нитрат ${Math.round(m.nitrate)} мкМ: избыток удобрений вымывается`, 'warn');
    ctx.flag('salt', (m.nacl || 0) / 1000 > 150, `Засоление почвы: NaCl ${Math.round((m.nacl || 0) / 1000)} мМ`, 'warn');
    ctx.flag('dn', (m.nitrate || 0) > 5000, `Нитрат ${Math.round(m.nitrate)} мкМ: риск закисления и эвтрофикации`, 'warn');
    ctx.flag('nitrite', (m.nitrite || 0) > 20, `Нитрит ${Math.round(m.nitrite)} мкМ в почве токсичен для микроорганизмов`, 'warn');
    ctx.flag('lps', (m.lps || 0) > 0.05, `ЛПС (эндотоксин) ${(m.lps || 0).toFixed(2)} мкМ в почве: бактериальное загрязнение`, 'warn');
    ctx.flag('pharma', ((m.cortisol || 0) + (m.loratadine || 0)) > 1.5, 'Следы лекарств (кортизол, лоратадин) сохраняются в почве', 'info');
    ctx.flag('pharma2', (m.paracetamol || 0) > 20 || (m.nicotine || 0) > 5, 'Фармацевтические загрязнители почвы: парацетамол, никотин', 'warn');
    ctx.flag('zn', (m.zinc || 0) > 300, `Цинк ${Math.round(m.zinc)} мкМ в почве: фитотоксичность при избытке`, 'warn');
    ctx.flag('cu', (m.copper || 0) > 25, `Медь ${Math.round(m.copper)} мкМ в почве: фитотоксичность при избытке`, 'warn');
    ctx.flag('se', (m.selenium || 0) > 5, `Селен ${(m.selenium || 0).toFixed(1)} мкМ в почве: токсичен для растений и микроорганизмов`, 'warn');
    ctx.flag('mn', (m.manganese || 0) > 100, `Марганец ${Math.round(m.manganese || 0)} мкМ в почвенном растворе: избыток угнетает корни (манганец токсичен при кислом pH)`, 'warn');
    const medsSoil = (m.propranolol || 0) + (m.verapamil || 0) + (m.digoxin || 0) * 4 + (m.diazepam || 0)
      + (m.streptomycin || 0) * 0.1 + (m.metformin || 0) * 0.001 + (m.aspirin || 0) * 0.002 + (m.nitroglycerin || 0) * 0.1
      + (m.sildenafil || 0) + (m.furosemide || 0) * 0.02 + (m.doxycycline || 0) * 0.03 + (m.morphine || 0) * 0.1 + (m.naloxone || 0) * 0.1;
    ctx.flag('meds', medsSoil > 0.25, 'Лекарственные препараты в почве: стойкие следовые загрязнители', 'warn');
    ctx.flag('paraxon', (m.paraxon || 0) > 0.2, `Параоксон ${(m.paraxon || 0).toFixed(2)} мкМ в почве: токсичен для почвенной биоты`, 'warn');
    ctx.flag('atr', (m.atrazine || 0) > 0.3, 'Атразин сохраняется в почве (t½ ≈ 3 сут в модели)', 'warn');
    ctx.flag('h2o2', (m.h2o2 || 0) > 50, 'Каталаза почвы и MnO₂ быстро разлагают H₂O₂', 'info');
    ctx.flag('pb', (m.lead || 0) > 10, `Свинец ${Math.round(m.lead || 0)} мкМ в почве: фитотоксин, накапливается в гумусе`, 'warn');
    ctx.flag('hg', (m.mercury || 0) > 1, `Ртуть ${(m.mercury || 0).toFixed(1)} мкМ в почве: высокотоксична для микробиоты`, 'danger');
    ctx.flag('as', (m.arsenic || 0) > 10, `Мышьяк ${Math.round(m.arsenic || 0)} мкМ в почве: угнетает корни и микробиоту`, 'warn');
    ctx.flag('hf', (m.hydrofluoric_acid || 0) > 300, `Плавиковая кислота ${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ в почве: подкисление и фторидная фитотоксичность`, 'warn');
    ctx.flag('stry', (m.strychnine || 0) > 0.5, `Стрихнин ${(m.strychnine || 0).toFixed(1)} мкМ в почве: стойкий судорожный яд`, 'danger');
    ctx.flag('nh', (m.ammonia || 0) > 300, `Аммиак ${Math.round(m.ammonia || 0)} мкМ в почве: нитрификация подкисляет почву и расходует O₂`, 'warn');
    ctx.flag('hypo', hill(m.hypochlorite || 0, 300, 1) > 0.3, `Гипохлорит ${Math.round(m.hypochlorite || 0)} мкМ в почве: окислитель, подавляет микробиоту`, 'warn');
    ctx.flag('h2s', (m.hydrogen_sulfide || 0) > 5, `Сероводород ${(m.hydrogen_sulfide || 0).toFixed(1)} мкМ в почве: токсичен для корней и микробиоты`, 'warn');
    ctx.flag('ag', (m.silver || 0) > 1, `Серебро ${(m.silver || 0).toFixed(1)} мкМ в почве: подавляет микробиоту`, 'warn');
    ctx.flag('cr', (m.chromium || 0) > 10, `Хромат Cr(VI) ${Math.round(m.chromium || 0)} мкМ в почве: канцероген, угнетает растения`, 'danger');
  },

  status(s) {
    const q = s.quality;
    if (q >= 80) return { label: 'Почва здорова', level: 'ok' };
    if (q >= 55) return { label: 'Умеренная деградация', level: 'warn' };
    if (q >= 30) return { label: 'Сильная деградация', level: 'danger' };
    return { label: 'Критическое состояние', level: 'danger' };
  },

  readouts(s) {
    const m = s.medium;
    const q = s.quality;
    const cdMg = s.cdTotal * 0.1124; // мг/кг
    const moisture = clamp((s.waterContent / FIELD) * 100, 0, 100);
    return [
      { key: 'quality', label: 'Качество почвы', value: q, unit: 'из 100', digits: 0, pct: q, level: q >= 80 ? 'ok' : q >= 55 ? 'warn' : 'bad' },
      { key: 'ph', label: 'pH почвенного раствора', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 3, 8),
        level: s.pH < 4.6 ? 'bad' : s.pH < 5.5 ? 'warn' : 'ok' },
      { key: 'cd', label: 'Подвижный Cd²⁺', value: s.cdDiss, unit: 'мкМ', digits: 2, pct: pctOf(s.cdDiss, 0, 6),
        level: s.cdDiss > 2 ? 'bad' : s.cdDiss > 0.4 ? 'warn' : 'ok' },
      { key: 'cdtotal', label: 'Валовый Cd', value: cdMg, unit: 'мг/кг', digits: 2, pct: pctOf(cdMg, 0, 15),
        level: cdMg > 5 ? 'bad' : cdMg > 1.5 ? 'warn' : 'ok' },
      { key: 'n', label: 'Нитрат (почвенный раствор)', value: m.nitrate || 0, unit: 'мкМ', digits: 0, pct: pctOf(m.nitrate || 0, 0, 3000),
        level: (m.nitrate || 0) > 2000 ? 'bad' : (m.nitrate || 0) > 1000 ? 'warn' : 'ok' },
      { key: 'h2o2', label: 'Перекись водорода', value: m.h2o2 || 0, unit: 'мкМ', digits: 0, pct: pctOf(m.h2o2 || 0, 0, 500),
        level: (m.h2o2 || 0) > 100 ? 'bad' : (m.h2o2 || 0) > 30 ? 'warn' : 'ok' },
      { key: 'salt', label: 'Солёность (NaCl)', value: (m.nacl || 0) / 1000, unit: 'мМ', digits: 0, pct: pctOf((m.nacl || 0) / 1000, 0, 500),
        level: (m.nacl || 0) / 1000 > 300 ? 'bad' : (m.nacl || 0) / 1000 > 100 ? 'warn' : 'ok' },
      { key: 'moisture', label: 'Влажность (от ПВ)', value: moisture, unit: '%', digits: 0, pct: moisture, level: moisture > 88 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'quality', label: 'Качество почвы', value: s.quality, unit: 'из 100', digits: 0, domain: [0, 100] },
      { key: 'ph', label: 'pH', value: s.pH, unit: '', digits: 2, domain: [3, 8] },
      { key: 'cd', label: 'Подвижный Cd²⁺', value: s.cdDiss, unit: 'мкМ', digits: 2, domain: [0, 6] },
      { key: 'n', label: 'Нитрат', value: s.medium.nitrate || 0, unit: 'мкМ', digits: 0, domain: [0, 3000] },
    ];
  },

  effects(s) {
    const out = [];
    const m = s.medium;
    out.push(`Буфер почвы: pH ${s.pH.toFixed(2)} (израсходовано ${Math.round(Math.min(100, (s.acidEq / ACID_BUFFER / 4) * 100))}% ёмкости); сорбция Cd²⁺: Kd ≈ ${Math.round(s.kd)} л/кг, связано ${Math.round((1 - s.fDiss) * 100)}%`);
    if (s.pH < 5.8) out.push('Подкисление: H⁺ вытесняет Cd²⁺ с гумуса — металл становится подвижным');
    if (s.pH < 4.6) out.push('pH < 4,6: в раствор переходит токсичный Al³⁺, гибнут корни и микробиота');
    if (s.cdDiss > 0.1) out.push(`Cd²⁺ в почвенном растворе ${s.cdDiss.toFixed(2)} мкМ — доступен растениям и вымывается`);
    if ((m.h2o2 || 0) > 1) out.push('H₂O₂ быстро разлагается каталазой почвы и MnO₂ (t½ ≈ 3 мин)');
    if ((m.nitrate || 0) > 300) out.push('Нитрат — подвижный анион: не сорбируется гумусом и вымывается');
    if ((m.atrazine || 0) > 0.02) out.push('Атразин: слабое разложение (t½ ≈ 3 сут), частично сорбируется гумусом');
    if ((m.ampicillin || 0) > 1) out.push('Ампициллин деградирует медленно (устойчивость в почве)');
    if ((m.paracetamol || 0) > 20 || (m.nicotine || 0) > 2) out.push('Парацетамол и никотин — стойкие фармацевтические загрязнители почвы');
    if ((m.bicarbonate || 0) > 50) out.push('Гидрокарбонат натрия: известкование — нейтрализует кислоту, pH растёт, Cd²⁺ прочнее связывается гумусом');
    if ((m.magnesium || 0) > 50) out.push(`Магний ${((m.magnesium || 0) / 1000).toFixed(1)} мМ — обменный катион, повышает насыщенность почвы основаниями (не загрязнитель)`);
    if ((m.calcium || 0) > 50) out.push(`Кальций ${((m.calcium || 0) / 1000).toFixed(1)} мМ — обменный катион: улучшает структуру почвы и снижает кислотность (не загрязнитель)`);
    if ((m.potassium || 0) > 200) out.push(`Калий ${((m.potassium || 0) / 1000).toFixed(1)} мМ — доступный калийный питательный элемент (не загрязнитель)`);
    if ((m.manganese || 0) > 1) out.push(`Марганец ${Math.round(m.manganese || 0)} мкМ: Mn²⁺ окисляется до MnO₂ и закрепляется в минеральной фазе; в избытке фитотоксичен`);
    if ((m.vitamin_e || 0) + (m.vitamin_a || 0) + (m.vitamin_d || 0) > 1) out.push('Жирорастворимые витамины (A, D, E) медленно разлагаются в почве и сорбируются гумусом');
    if ((m.streptomycin || 0) > 1) out.push('Стрептомицин: аминогликозидный антибиотик — медленно разлагается в почве, подавляет почвенную микробиоту');
    if ((m.diazepam || 0) > 0.5) out.push('Диазепам: стойкий психотропный микрозагрязнитель, сорбируется гумусом');
    if ((m.digoxin || 0) + (m.verapamil || 0) + (m.propranolol || 0) > 0.5) out.push('Кардиотропные препараты (β-блокатор, верапамил, дигоксин) сохраняются в почве — следовые загрязнители');
    if ((m.metformin || 0) > 50) out.push('Метформин: очень стойкое бигуанидное соединение, медленно разлагается микробами');
    if ((m.aspirin || 0) > 50) out.push('Аспирин гидролизуется до салицилата — фитогормон иммунитета растений; в почве разлагается');
    if ((m.nitroglycerin || 0) > 0.5) out.push('Нитроглицерин быстро разлагается (NO-донор)');
    if ((m.sildenafil || 0) > 0.5) out.push('Силденафил: стойкий фармацевтический микрозагрязнитель, сохраняется в почве');
    if ((m.furosemide || 0) > 5) out.push('Фуросемид: диуретик, медленно разлагается в почве и вымывается в грунтовые воды');
    if ((m.paraxon || 0) > 0.05) out.push('Параоксон: фосфорорганический инсектицид, гидролизуется в почве, токсичен для почвенной биоты');
    if ((m.methanol || 0) > 500) out.push('Метанол: быстро испаряется и разлагается микробами');
    if ((m.methylene_blue || 0) > 0.5) out.push('Метиленовый синий: стойкий краситель, сорбируется гумусом');
    if ((m.doxycycline || 0) > 1) out.push('Доксициклин: тетрациклиновый антибиотик, медленно разлагается в почве и подавляет почвенную микробиоту');
    if ((m.lead || 0) > 1) out.push(`Свинец ${Math.round(m.lead || 0)} мкМ: сорбируется гумусом, угнетает корни и почвенную биоту`);
    if ((m.mercury || 0) > 0.1) out.push(`Ртуть ${(m.mercury || 0).toFixed(2)} мкМ: связывает тиолы, крайне токсична для микробиоты и растений`);
    if ((m.arsenic || 0) > 1) out.push(`Мышьяк ${Math.round(m.arsenic || 0)} мкМ: угнетает дыхание корней и микробиоты`);
    if ((m.hydrofluoric_acid || 0) > 100) out.push(`Плавиковая кислота ${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ: фторид фитотоксичен, почвенный буфер расходуется`);
    if ((m.morphine || 0) > 1 || (m.naloxone || 0) > 0.5) out.push('Опиоиды (морфин, налоксон): стойкие фармацевтические микрозагрязнители почвы');
    if ((m.strychnine || 0) > 0.05) out.push('Стрихнин: устойчив в почве (t½ ≈ 3 сут в модели), токсичен для животных');
    if ((m.cocaine || 0) > 1) out.push('Кокаин: медленно разлагается в почве, фармацевтический микрозагрязнитель');
    if ((m.oxalic_acid || 0) > 100) out.push(`Щавелевая кислота ${((m.oxalic_acid || 0) / 1000).toFixed(1)} мМ: подкисляет почву, связывает Ca²⁺`);
    if ((m.sulfuric_acid || 0) > 100) out.push(`Серная кислота ${((m.sulfuric_acid || 0) / 1000).toFixed(1)} мМ: 2 H⁺ на молекулу — подкисление и сульфатное засоление`);
    if ((m.ammonia || 0) > 50) out.push('Аммиак: нитрифицируется микробами до нитрата (подкисление почвы, расход O₂)');
    if ((m.hypochlorite || 0) > 50) out.push('Гипохлорит: окислитель, быстро расходуется, подавляет почвенную микробиоту');
    if ((m.hydrogen_sulfide || 0) > 0.5) out.push('Сероводород: токсичен для корней и микробиоты, окисляется до сульфата');
    if ((m.silver || 0) > 0.5) out.push(`Серебро ${(m.silver || 0).toFixed(1)} мкМ: сорбируется гумусом, подавляет микробиоту`);
    if ((m.chromium || 0) > 1) out.push(`Хромат Cr(VI) ${Math.round(m.chromium || 0)} мкМ: фитотоксин и канцероген, восстанавливается гумусом`);
    if ((m.iron || 0) > 50) out.push('Железо в почве: Fe(II) окисляется до Fe(III) и закрепляется в минеральной фазе');
    if ((m.copper || 0) > 5) out.push('Медь и цинк в избытке фитотоксичны: угнетают корни и почвенную биоту');
    if ((m.selenium || 0) > 0.5) out.push('Селен: медленно разлагается и накапливается в почве (t½ ≈ 2,4 сут в модели)');
    if ((m.nacl || 0) / 1000 > 60) out.push(`Засоление: NaCl ${Math.round((m.nacl || 0) / 1000)} мМ`);
    if ((m.cyanide || 0) > 1) out.push('Цианид улетучивается и окисляется микроорганизмами');
    if ((m.ethanol || 0) > 1000) out.push('Этанол быстро испаряется и разлагается микробами');
    return out;
  },
};
