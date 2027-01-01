/** Общие блоки для моделей клеток: pH, осмолярность, каталаза, жизнеспособность. */
import { clamp, hill } from './kinetics.js';

/** pH буферной среды клетки. acidEq — добавленные эквиваленты кислоты (мкМ); гидрокарбонат нейтрализует H⁺. β = 12 мМ/ед. pH. Салицилат (аспирин) добавляет кислотные эквиваленты. */
export function cellPH(state, beta = 12000) {
  const m = state.medium || {};
  // Кислотные эквиваленты: HCl, салицилат, формиат, HF, щавелевая (1,2) и серная (2 H⁺ на молекулу) кислоты
  const acid = (state.acidEq || 0) + (m.hcl || 0) + 0.55 * (m.aspirin || 0) + 0.75 * (state.formate || 0) + 0.5 * (m.hydrofluoric_acid || 0)
    + 1.2 * (m.oxalic_acid || 0) + 2 * (m.sulfuric_acid || 0) - (m.bicarbonate || 0);
  return clamp(7.4 - acid / beta, 1.2, 8.6);
}

/**
 * Эквивалентная концентрация тяжёлых металлов (мкМ, в единицах Cd):
 * Cd + 0,8·Pb + 2·Hg + 0,7·As + 0,9·Ag/(1 + NaCl/2000) + 1,2·Cr(VI)/(1 + 3·витамин C).
 * DMSA (сукцимер) хелатирует металлы (÷(1 + 4·chel)); селен ослабляет токсичность ртути (Hg–Se);
 * хлорид осаждает серебро в AgCl, аскорбат восстанавливает Cr(VI) до Cr(III).
 */
export function heavyMetalEq(m = {}) {
  const chel = hill(m.dmsa || 0, 50, 1);
  const hg = (m.mercury || 0) * (1 - 0.5 * hill(m.selenium || 0, 0.5, 1));
  const ag = (m.silver || 0) / (1 + (m.nacl || 0) / 2000);
  const cr = (m.chromium || 0) / (1 + 3 * hill(m.vitamin_c || 0, 300, 1));
  return ((m.cadmium || 0) + 0.8 * (m.lead || 0) + 2.0 * hg + 0.7 * (m.arsenic || 0) + 0.9 * ag + 1.2 * cr) / (1 + 4 * chel);
}

/**
 * Токсичность фторида (плавиковая кислота HF): ингибирование енолазы гликолиза.
 * Кальций связывает F⁻ в CaF₂ и снижает эффективную концентрацию фторида.
 */
export function fluorideTox(state) {
  const m = state.medium || {};
  // Ca²⁺ осаждает фторид в CaF₂ (1,5 мМ Ca²⁺ на 1 мМ HF): свободного F⁻ становится меньше
  const freeF = (m.hydrofluoric_acid || 0) / (1 + 1.5 * ((m.calcium || 0) / 1000));
  return hill(freeF, 800, 1);
}

/**
 * Токсичность оксалата (щавелевая кислота): ингибирование гликолиза (ЛДГ) и связывание Ca²⁺.
 * Кальций осаждает оксалат в нерастворимый CaC₂O₄ (1 мМ Ca²⁺ снижает свободный оксалат в 2 раза).
 */
export function oxalateTox(state) {
  const m = state.medium || {};
  const freeOx = (m.oxalic_acid || 0) / (1 + (m.calcium || 0) / 1000);
  return hill(freeOx, 1500, 1);
}

/**
 * Блокада цитохром-c-оксидазы цианидом и сероводородом. Тиосульфат натрия (роданеза) переводит CN⁻ в тиоцианат,
 * поэтому суммарная эффективная концентрация падает в (1 + 19·thio) раз; H₂S действует как 0,6 мкМ CN⁻ на 1 мкМ.
 */
export function cyanideBlock(m = {}) {
  const thio = hill(m.sodium_thiosulfate || 0, 50, 1);
  const h2s = 0.6 * (m.hydrogen_sulfide || 0);
  return hill(((m.cyanide || 0) + h2s) / (1 + 19 * thio), 8, 1.2);
}

/** Какой газ блокирует цитохром-c-оксидазу (для подписей): цианид или сероводород. */
export function etcBlockAgent(m = {}) {
  return (m.hydrogen_sulfide || 0) > (m.cyanide || 0) ? 'Сероводород' : 'Цианид';
}

/** Осмолярность среды, мОсм/л: базовые соли 300 мОсм/л + NaCl (2 осмоля на молекулу). */
export function osmolarity(state) {
  return 300 * state.dilution + (2 * (state.medium.nacl || 0)) / 1000;
}

/**
 * Каталаза/пероксидаза расщепляет H₂O₂ по Михаэлису — Ментену.
 * Возвращает, сколько мкМ H₂O₂ расщеплено за шаг dt.
 */
export function catalaseClear(state, dt, vmax, km) {
  const c = state.medium.h2o2 || 0;
  if (c <= 1e-6) return 0;
  const m = state.medium;
  // Прямое восстановление H₂O₂ антиоксидантами: NAC, аскорбат (витамин C) и селенопротеины (глутатионпероксидаза)
  const nacDrive = hill(m.nac || 0, 80, 1);
  const vitDrive = hill(m.vitamin_c || 0, 300, 1) * (1 - 0.5 * hill(m.vitamin_c || 0, 5000, 1));
  const seDrive = hill(m.selenium || 0, 0.5, 1) * (1 - hill(m.selenium || 0, 15, 2));
  const extra = 250 * (0.6 * nacDrive + 0.7 * vitDrive) + 240 * seDrive;
  const removed = Math.min(c, (((vmax + extra) * c) / (km + c)) * dt);
  state.medium.h2o2 = c - removed;
  return removed;
}

/**
 * Повреждение/восстановление клетки.
 * stress ∈ [0,1]: 0 — норма, 1 — максимальное повреждение.
 * Возвращает true, если клетка только что погибла.
 */
export function updateViability(state, dt, stress, recovery = 0.02, damage = 0.15) {
  if (state.dead) {
    state.viability = 0;
    return false;
  }
  const st = clamp(stress, 0, 1);
  const net = -damage * st + recovery * (1 - st);
  state.viability = clamp(state.viability + net * state.viability * dt, 0, 1);
  if (state.viability < 0.02) {
    state.viability = 0;
    state.dead = true;
    return true;
  }
  return false;
}

/** Уровень показателя: ниже bad — 'bad', ниже warn — 'warn', иначе 'ok'. */
export function levelBelow(value, bad, warn) {
  return value < bad ? 'bad' : value < warn ? 'warn' : 'ok';
}

/** Стресс по осмолярности: и гипер-, и гипотоническая среда. */
export function osmStress(osm) {
  return clamp((Math.abs(osm - 300) - 40) / 220, 0, 1);
}

/** Окислительная нагрузка: 0 при ROS ≤ 0,2; 1 при ROS ≥ 1,0. */
export function oxStress(ros) {
  return clamp((ros - 0.2) / 0.8, 0, 1);
}

/** Вклад тяжёлых металлов (Cd, Pb, Hg, As): глутатион и металлотионеин. */
export function cadmiumLoad(state, dt, kBind = 0.0009, kInd = 0.0004) {
  const cd = heavyMetalEq(state.medium || {});
  state.mt = clamp(state.mt + (kInd * cd * (1 - state.mt) - 0.01 * state.mt) * dt, 0, 1);
  state.gsh = clamp(
    state.gsh + (-kBind * cd * state.gsh - 0.02 * Math.max(0, state.ros - 0.15) * state.gsh + 0.03 * (1 - state.gsh)) * dt,
    0,
    1,
  );
  return (1 - 0.6 * state.mt) * (1 + 1.2 * (1 - state.gsh));
}

/**
 * Защитная поддержка клетки: NAC (предшественник GSH, прямая ловушка ROS) и витамин C (аскорбат).
 * Мутирует state.gsh (синтез глутатиона). Возвращает { nacDrive, vitCDrive, scavenge } — долю усиления клиренса ROS.
 * При отсутствии веществ в среде все коэффициенты равны нулю и модель не меняется.
 */
export function protectiveSupport(state, dt) {
  const m = state.medium || {};
  // Антиоксиданты постепенно окисляются и расходуются в культуральной среде
  if ((m.nac || 0) > 1e-3) m.nac *= Math.exp(-0.004 * dt);
  if ((m.vitamin_c || 0) > 1e-3) m.vitamin_c *= Math.exp(-0.003 * dt);
  const nacDrive = hill(m.nac || 0, 80, 1); // 80 мкМ — половина эффекта
  const vitCDrive = hill(m.vitamin_c || 0, 300, 1); // 0.3 мМ
  const vitCpro = hill(m.vitamin_c || 0, 5000, 1); // > 5 мМ — прооксидантное ослабление
  // Микроэлементы: Zn и Cu — кофакторы Cu/Zn-СОД, Se — глутатионпероксидаза (польза при низких дозах, токсичность при высоких)
  const znDrive = hill(m.zinc || 0, 30, 1) * (1 - hill(m.zinc || 0, 400, 2));
  const cuDrive = hill(m.copper || 0, 1, 1) * (1 - hill(m.copper || 0, 30, 2));
  const seDrive = hill(m.selenium || 0, 0.5, 1) * (1 - hill(m.selenium || 0, 15, 2));
  const seTox = hill(m.selenium || 0, 15, 2);
  // Витамины E и A, марганец: мембранные антиоксиданты и кофактор Mn-SOD (польза при физиологических дозах)
  const vitE = hill(m.vitamin_e || 0, 8, 1) * (1 - 0.35 * hill(m.vitamin_e || 0, 200, 1));
  const vaDrive = hill(m.vitamin_a || 0, 3, 1) * (1 - hill(m.vitamin_a || 0, 60, 2));
  const mnDrive = hill(m.manganese || 0, 2, 1) * (1 - hill(m.manganese || 0, 30, 2));
  if ((nacDrive > 0 || vitCDrive > 0 || seDrive > 0) && state.gsh !== undefined) {
    state.gsh = clamp(state.gsh + (0.2 * nacDrive + 0.04 * vitCDrive + 0.03 * seDrive) * (1 - state.gsh) * dt, 0, 1);
  }
  const scavenge = Math.min(
    1.8,
    0.6 * nacDrive + 0.5 * vitCDrive * (1 - 0.5 * vitCpro) + 0.25 * znDrive + 0.1 * cuDrive + 0.3 * seDrive - 0.12 * seTox
      + 0.3 * vitE + 0.1 * vaDrive + 0.2 * mnDrive,
  );
  return { nacDrive, vitCDrive, znDrive, cuDrive, seDrive, vitE, vaDrive, mnDrive, scavenge };
}

/**
 * Прооксидантная нагрузка микроэлементов (добавка к продукции ROS):
 * свободные Fe²⁺/Cu²⁺ — реакция Фентона (усиливается H₂O₂; витамин C восстанавливает Fe³⁺ → Fe²⁺),
 * селеноз (Se > 15 мкМ) и цинкоз (Zn > 400 мкМ).
 */
export function proOxidantLoad(state) {
  const m = state.medium || {};
  const redox = Math.min(6, (m.iron || 0) / 100 + 1.3 * ((m.copper || 0) / 25));
  const peroxide = hill(m.h2o2 || 0, 150, 1);
  const vitC = hill(m.vitamin_c || 0, 300, 1) * (1 - 0.5 * hill(m.vitamin_c || 0, 5000, 1));
  const seTox = hill(m.selenium || 0, 15, 2);
  const znTox = hill(m.zinc || 0, 400, 2);
  const vaTox = hill(m.vitamin_a || 0, 60, 2); // гипервитаминоз A
  const mnTox = hill(m.manganese || 0, 40, 2); // манганизм
  const hypo = hill(m.hypochlorite || 0, 300, 1); // гипохлорит (HOCl): окислитель, расходует тиолы
  return redox * (0.04 + 0.22 * peroxide) * (1 + 1.6 * vitC) + 0.16 * seTox + 0.16 * znTox + 0.16 * vaTox + 0.2 * mnTox + 0.3 * hypo;
}

/** Текстовые пояснения к защитным веществам для списка активных механизмов. */
export function protectiveNotes(state) {
  const out = [];
  const m = state.medium || {};
  if ((m.nac || 0) > 5 && !state.dead) {
    out.push(`N-ацетилцистеин → цистеин → глутатион (GSH ${Math.round((state.gsh ?? 0) * 100)}%) и прямое обезвреживание ROS`);
  }
  if ((m.vitamin_c || 0) > 5) out.push('Витамин C (аскорбат): ловушка свободных радикалов, поддержка восстановленного глутатиона');
  if ((m.bicarbonate || 0) > 50) out.push('Гидрокарбонат натрия связывает H⁺ — pH среды растёт (бикарбонатный буфер)');
  if ((m.iron || 0) > 0.5) out.push(`Железо ${Math.round(m.iron)} мкМ: кофактор гемовых белков; в избытке Fe²⁺ запускает реакцию Фентона (•OH)`);
  if ((m.copper || 0) > 0.05) out.push(`Медь ${m.copper < 10 ? m.copper.toFixed(1) : Math.round(m.copper)} мкМ: кофактор цитохром-c-оксидазы и Cu/Zn-СОД; свободные ионы Cu — редокс-активный металл`);
  if ((m.zinc || 0) > 0.5) out.push(`Цинк ${Math.round(m.zinc)} мкМ: поддержка Cu/Zn-супероксиддисмутазы${m.zinc > 300 ? '; в избытке угнетает дыхание и становится прооксидантом' : ''}`);
  if ((m.selenium || 0) > 0.02) out.push(`Селен ${m.selenium < 10 ? m.selenium.toFixed(2) : Math.round(m.selenium)} мкМ: глутатионпероксидаза восстанавливает H₂O₂${m.selenium > 10 ? '; избыток — селеноз (прооксидантное действие)' : ''}`);
  if ((m.magnesium || 0) > 50) out.push('Магний: кофактор АТФ и антагонист кальция (стабилизация мембран и энергетики клетки)');
  if ((m.vitamin_e || 0) > 0.5) out.push(`Витамин E ${m.vitamin_e < 10 ? m.vitamin_e.toFixed(1) : Math.round(m.vitamin_e)} мкМ: мембранный антиоксидант, обрывает перекисное окисление липидов`);
  if ((m.vitamin_a || 0) > 0.05) out.push(`Витамин A ${m.vitamin_a < 10 ? m.vitamin_a.toFixed(1) : Math.round(m.vitamin_a)} мкМ: поддержка мембран и барьерных функций${m.vitamin_a > 100 ? '; избыток — гипервитаминоз A (повреждение мембран и лизосом)' : ''}`);
  if ((m.vitamin_d || 0) > 0.0005) out.push(`Витамин D ${(m.vitamin_d * 1000).toFixed(0)} нМ: VDR-сигналинг (врождённый иммунитет, обмен кальция)${m.vitamin_d > 0.2 ? '; избыток — гипервитаминоз D (гиперкальциемия)' : ''}`);
  if ((m.manganese || 0) > 0.05) out.push(`Марганец ${m.manganese < 10 ? m.manganese.toFixed(1) : Math.round(m.manganese)} мкМ: кофактор Mn-SOD${m.manganese > 30 ? '; избыток — прооксидант (манганизм)' : ''}`);
  if ((m.calcium || 0) > 50) out.push(`Кальций ${((m.calcium || 0) / 1000).toFixed(1)} мМ: мессенджер и структурный катион (кости, клеточная стенка)${m.calcium > 6000 ? '; избыток — гиперкальциемия' : ''}`);
  if ((m.potassium || 0) > 200) out.push(`Калий ${((m.potassium || 0) / 1000).toFixed(1)} мМ: главный внутриклеточный катион, определяет мембранный потенциал${m.potassium > 8000 ? '; избыток деполяризует мембрану' : ''}`);
  if ((m.lead || 0) > 0.5) out.push(`Свинец ${Math.round(m.lead)} мкМ: связывает тиоловые группы глутатиона и ферментов, конкурирует с Ca²⁺ и Zn²⁺${(m.dmsa || 0) > 5 ? '; DMSA хелатирует Pb²⁺' : ''}`);
  if ((m.mercury || 0) > 0.05) out.push(`Ртуть ${m.mercury < 10 ? m.mercury.toFixed(1) : Math.round(m.mercury)} мкМ: высокотоксичный тиоловый яд${(m.selenium || 0) > 0.3 ? '; селен ослабляет токсичность (Hg–Se антагонизм)' : ''}${(m.dmsa || 0) > 5 ? '; DMSA хелатирует Hg²⁺' : ''}`);
  if ((m.arsenic || 0) > 0.2) out.push(`Мышьяк ${Math.round(m.arsenic)} мкМ: связывает тиолы, угнетает пируватдегидрогеназу и тканевое дыхание${(m.dmsa || 0) > 5 ? '; DMSA хелатирует As³⁺' : ''}`);
  if ((m.dmsa || 0) > 5 && ((m.lead || 0) + (m.mercury || 0) + (m.arsenic || 0)) > 0.01) {
    out.push(`DMSA (сукцимер) ${Math.round(m.dmsa)} мкМ: хелатирует тяжёлые металлы — свободная концентрация снижена в ${(1 + 4 * hill(m.dmsa, 50, 1)).toFixed(1)} раза`);
  }
  if ((m.hydrofluoric_acid || 0) > 50) {
    out.push(`Плавиковая кислота HF (${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ): H⁺ подкисляет среду, фторид ингибирует енолазу гликолиза${(m.calcium || 0) > 500 ? '; кальций связывает F⁻ (CaF₂) и снижает токсичность' : ''}`);
  }
  if ((m.silver || 0) > 0.2) out.push(`Серебро Ag⁺ ${m.silver < 10 ? m.silver.toFixed(1) : Math.round(m.silver)} мкМ: связывает тиоловые группы ферментов${(m.nacl || 0) > 20000 ? '; хлорид осаждает AgCl (токсичность снижена)' : ''}${(m.dmsa || 0) > 5 ? '; DMSA хелатирует Ag⁺' : ''}`);
  if ((m.chromium || 0) > 0.5) out.push(`Хромат Cr(VI) ${m.chromium < 10 ? m.chromium.toFixed(1) : Math.round(m.chromium)} мкМ: сильный окислитель, повреждает белки и ДНК${(m.vitamin_c || 0) > 30 ? '; аскорбат восстанавливает Cr(VI) до Cr(III)' : ''}${(m.dmsa || 0) > 5 ? '; DMSA хелатирует Cr' : ''}`);
  if ((m.oxalic_acid || 0) > 100) out.push(`Щавелевая кислота (${((m.oxalic_acid || 0) / 1000).toFixed(1)} мМ): хелатирует Ca²⁺ и блокирует гликолиз${(m.calcium || 0) > 500 ? '; кальций осаждает оксалат в CaC₂O₄' : ''}`);
  if ((m.sulfuric_acid || 0) > 100) out.push(`Серная кислота (${((m.sulfuric_acid || 0) / 1000).toFixed(1)} мМ): 2 H⁺ на молекулу — сильный ацидоз${(m.bicarbonate || 0) > 1000 ? '; гидрокарбонат нейтрализует кислоту' : ''}`);
  if ((m.hypochlorite || 0) > 50) out.push(`Гипохлорит ${Math.round(m.hypochlorite)} мкМ: окислитель (HOCl) — расходует глутатион и генерирует ROS${(m.ammonia || 0) > 200 ? '; с аммиаком образует токсичные хлорамины' : ''}`);
  if ((m.ammonia || 0) > 200) out.push(`Аммиак ${Math.round(m.ammonia)} мкМ: нейротоксин (истощение α-кетоглутарата, энергодефицит); печень обезвреживает его в цикле мочевины`);
  if ((m.hydrogen_sulfide || 0) > 0.5) out.push(`Сероводород H₂S ${m.hydrogen_sulfide < 10 ? m.hydrogen_sulfide.toFixed(1) : Math.round(m.hydrogen_sulfide)} мкМ: газотрансмиттер (K_ATP-каналы) и яд дыхательной цепи${(m.cyanide || 0) > 1 ? '; с цианидом — суммирование блокады' : ''}`);
  return out;
}

export const fmt = (x, digits = 1) => (Number.isFinite(x) ? x.toFixed(digits) : '—');
