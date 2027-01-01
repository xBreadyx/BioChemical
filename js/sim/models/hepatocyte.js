/**
 * Гепатоцит (модель in vitro).
 * Механизмы: метаболизм этанола (АДГ → ацетальдегид → АЛДГ → ацетат), инсулин (гликогенез),
 * адреналин (гликогенолиз), каталаза, CYP2E1, глутатион, дыхательная цепь.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, updateViability, levelBelow, osmStress, oxStress, cadmiumLoad,
  protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock, heavyMetalEq, fluorideTox, oxalateTox, etcBlockAgent,
} from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';
import { interactionMods, interactionNotes } from '../interactions.js';

const GLYCOGEN_CAP = 10000; // мкМ глюкозных эквивалентов

export const hepatocyte = {
  id: 'hepatocyte',

  createState() {
    return {
      medium: { glucose: 5500, acetate: 0 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      glycogen: 0.6,
      acetaldehyde: 0,
      apapInjury: 0,
      formate: 0, // формиат — токсический метаболит метанола
      steatosis: 0.05,
      cyp: 0.3,
      cypBase: 0.3, // базальная активность CYP2E1 (пресет цирроза снижает её)
      viability: 1,
      dead: false,
      insOcc: 0,
      adrOcc: 0,
      cnBlock: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const eth = m.ethanol || 0;
    const ins = m.insulin || 0;
    const adr = m.adrenaline || 0;
    const cn = m.cyanide || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const cort = m.cortisol || 0;
    const lps = m.lps || 0;
    const apap = m.paracetamol || 0;
    const meth = m.methanol || 0;
    const occ = drugOccupancy(m); // метформин (AMPK), аспирин (ЦОГ и разобщение дыхательной цепи)

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    // Гормоны
    decayMedium(s, 'insulin', 0.08, dt);
    decayMedium(s, 'adrenaline', 0.14, dt);
    decayMedium(s, 'dmsa', 0.03, dt); // хелатор выводится (t½ ≈ 23 мин в камере)
    decayMedium(s, 'ammonia', 0.05, dt); // цикл мочевины: печень быстро обезвреживает аммиак (t½ ≈ 14 мин)
    s.insOcc = hill(ins, 0.01, 1);
    s.adrOcc = hill(adr, 0.5, 1);
    s.cnBlock = cyanideBlock(m);
    const cortOcc = hill(cort, 0.03, 1);

    // --- Метаболизм этанола и метанола ---
    // АДГ окисляет этанол до ацетальдегида, а метанол — до формальдегида; этанол конкурирует за фермент (Km ниже)
    const vAdh = (2000 * eth) / (15000 + eth + 0.05 * meth); // АДГ, насыщаемая (Km ≈ 15 мМ); метанол почти не мешает этанолу
    const ethUsed = Math.min(eth, vAdh * dt);
    m.ethanol = Math.max(0, eth - ethUsed);
    let ac = s.acetaldehyde + ethUsed;
    const vAldh = ((1700 * ac) / (2 + ac)) * (1 - 0.88 * occ.dsf); // АЛДГ: низкий Km; дисульфирам блокирует фермент на 88 %
    const acUsed = Math.min(ac, vAldh * dt);
    s.acetaldehyde = Math.max(0, ac - acUsed);
    m.acetate = (m.acetate || 0) + acUsed;
    decayMedium(s, 'acetate', 0.01, dt); // выведение ацетата
    // Метанол: АДГ → формальдегид → АЛДГ → формиат (муравьиная кислота); этанол сильно конкурирует за АДГ
    let methUsed = 0;
    if (meth > 0) {
      const vAdhM = (0.35 * 2000 * meth) / (15000 + 2 * meth + 40 * eth);
      methUsed = Math.min(meth, vAdhM * dt);
      m.methanol = Math.max(0, meth - methUsed);
    }
    s.formate = clamp((s.formate || 0) + 0.9 * methUsed - 0.004 * s.formate * dt, 0, 60000);

    // Индукция CYP2E1 высокими концентрациями этанола; базальная активность задаётся cypBase (пресет цирроза)
    const cypTarget = (s.cypBase ?? 0.3) + 0.7 * hill(eth, 15000, 1);
    s.cyp = lowPass(s.cyp, cypTarget, 0.03, dt);
    // Стеатоз (жировая дистрофия) при хронической нагрузке; метформин (AMPK) уменьшает накопление липидов
    const steaTarget = clamp(0.05 + 0.5 * hill(eth, 25000, 1) + 0.25 * hill(m.glucose || 0, 12000, 1) - 0.1 * occ.met, 0, 1);
    s.steatosis = lowPass(s.steatosis, steaTarget, 0.012, dt);

    // --- Углеводный обмен ---
    let glu = m.glucose || 0;
    let gly = s.glycogen;
    const gluAvail = glu / (1000 + glu);
    // Метформин повышает чувствительность к инсулину (AMPK), подавляет глюконеогенез и усиливает захват глюкозы
    const insEff = s.insOcc * (1 - 0.5 * cortOcc) + 0.15 * occ.met * (1 - s.insOcc);
    const uptake = (15 + 265 * insEff + 60 * occ.met) * gluAvail; // захват глюкозы, мкМ/мин
    const glycSynth = 500 * insEff * gluAvail * (1 - gly) + 8 * gluAvail;
    const glycogenolysis = 380 * s.adrOcc * gly + 5;
    const gluconeogenesis = (12 * (1 - 0.85 * insEff) + 70 * cortOcc) * (1 - 0.65 * occ.met); // кортизол усиливает глюконеогенез, метформин подавляет
    gly = clamp(gly + ((glycSynth - glycogenolysis) / GLYCOGEN_CAP) * dt, 0, 1);
    glu = Math.max(0, glu + (-uptake + glycogenolysis + gluconeogenesis) * dt);
    s.glycogen = gly;
    m.glucose = glu;

    // --- Энергетика ---
    const pHStress = clamp((6.7 - pH) / 0.9, 0, 1);
    const osmS = osmStress(osm);
    const gluOK = clamp(glu / 1200, 0, 1);
    const forTox = hill(s.formate || 0, 1500, 1); // формиат тормозит цитохром-c-оксидазу
    const oxTox = oxalateTox(s); // оксалат блокирует гликолиз (ослабляется кальцием)
    const amTox = hill(m.ammonia || 0, 4000, 1); // аммиак токсичен только при перегрузке цикла мочевины
    const im = interactionMods(m); // аммиак × гипохлорит → хлорамины
    const etcCap = (1 - 0.97 * s.cnBlock) * (1 - 0.55 * forTox);
    const fTox = fluorideTox(s); // фторид ингибирует енолазу гликолиза; кальций осаждает F⁻
    // Салицилат (высокие дозы аспирина) разобщает дыхательную цепь: спрос на АТФ растёт, сопряжение падает; метформин в высоких дозах тормозит комплекс I
    const demand = 1 + 0.25 * hill(s.acetaldehyde, 300, 1) + 0.15 * s.adrOcc + 0.4 * forTox + 0.4 * fTox + 0.3 * oxTox + 0.3 * amTox + 0.3 * im.chloram + 2.0 * occ.asaTox + 0.5 * occ.metHi;
    const cap = 1.5 * (0.98 * etcCap + 0.02) * (0.35 + 0.65 * gluOK) * (1 - 0.5 * pHStress)
      * (1 - 0.35 * occ.asaTox - 0.5 * occ.metHi) * (1 - 0.25 * forTox) * (1 - 0.6 * fTox) * (1 - 0.75 * oxTox) * (1 - 0.35 * amTox);
    const prod = Math.min(demand, cap);
    if (!s.dead) s.atp = clamp(s.atp + 0.3 * (prod - demand * s.atp) * dt, 0, 1.4);
    else s.atp = lowPass(s.atp, 0, 0.5, dt);

    // --- Каталаза, глутатион, парацетамол и ROS ---
    catalaseClear(s, dt, 3000, 300);
    const cdLoad = cadmiumLoad(s, dt, 0.0006, 0.0005);
    // Парацетамол: насыщаемый безопасный путь (глюкуронидация/сульфатирование) + CYP2E1 → NAPQI
    let vCyp = 0;
    if (apap > 0) {
      const vSafe = (150 * apap) / (400 + apap);
      vCyp = 0.0077 * apap * (0.4 + s.cyp * (1 - 0.5 * occ.dsf)); // дисульфирам ингибирует CYP2E1
      m.paracetamol = Math.max(0, apap - (vSafe + vCyp) * dt);
    }
    const sup = protectiveSupport(s, dt);
    if ((vCyp > 0 || s.apapInjury > 0) && !s.dead) {
      s.gsh = clamp(s.gsh - (vCyp / 180) * s.gsh * (1 - 0.7 * sup.nacDrive) * dt, 0, 1); // NAPQI связывается с GSH (NAC ускоряет обезвреживание)
    }
    const apapActive = apap > 0.5 || s.apapInjury > 0.001;
    const apapCrit = apapActive ? clamp((0.35 - s.gsh) / 0.35, 0, 1) : 0;
    if (!s.dead) s.apapInjury = clamp(s.apapInjury + (0.3 * apapCrit * (1 - s.apapInjury) - 0.01 * s.apapInjury) * dt, 0, 1);

    const rosIn = 0.012
      + 0.0009 * s.acetaldehyde * (1.1 - 0.3 * s.gsh)
      + 0.0000015 * eth * (0.4 + s.cyp) * (1.2 - 0.4 * s.gsh)
      + 0.0006 * h2o2 * (1.15 - 0.3 * s.gsh)
      + 0.0007 * cd * cdLoad
      + 0.05 * s.cnBlock
      + 0.01 * hill(eth, 120000, 2)
      + 0.02 * hill(lps, 0.3, 1)
      + 0.2 * s.apapInjury
      + 0.2 * forTox
      + 0.3 * occ.asaTox
      + 0.15 * im.chloram // аммиак + гипохлорит → хлорамины
      + proOxidantLoad(s);
    s.ros = clamp(s.ros + (rosIn - 0.3 * s.ros * (0.55 + 0.45 * s.gsh) * (1 + sup.scavenge)) * dt, 0.01, 3);

    // --- Повреждение ---
    const ox = oxStress(s.ros);
    const lowATP = clamp((0.6 - s.atp) / 0.5, 0, 1);
    const collapse = clamp((0.18 - s.atp) / 0.15, 0, 1);
    const acTox = 0.25 * clamp((s.acetaldehyde - 800) / 1500, 0, 1);
    const stress = clamp(0.45 * ox + 0.55 * lowATP + 0.45 * collapse + 0.45 * pHStress + 0.3 * osmS + acTox + 0.9 * s.apapInjury, 0, 1);
    const justDied = updateViability(s, dt, stress, 0.02, 0.15);

    // События
    ctx.flag('eth', (m.ethanol || 0) > 1000 && !s.dead, 'Гепатоцит окисляет этанол: АДГ → ацетальдегид → АЛДГ → ацетат', 'info');
    ctx.flag('ac', s.acetaldehyde > 300 && !s.dead, 'Ацетальдегид накапливается — гепатотоксичность', 'warn');
    ctx.flag('acbad', s.acetaldehyde > 900 && !s.dead, 'Высокий ацетальдегид: повреждение белков и мембран', 'danger');
    ctx.flag('ins', s.insOcc > 0.4 && (m.insulin || 0) > 0.002 && !s.dead, 'Инсулин: захват глюкозы и синтез гликогена', 'info');
    ctx.flag('hypo', glu < 2200 && !s.dead, 'Гипогликемия: глюкоза среды ниже 2,2 мМ', 'warn');
    ctx.flag('adr', s.adrOcc > 0.4 && !s.dead, 'Адреналин запускает гликогенолиз: глюкоза выходит в среду', 'info');
    ctx.flag('catalase', h2o2 > 50 && !s.dead, 'Каталаза гепатоцита расщепляет H₂O₂ до H₂O и O₂', 'info');
    ctx.flag('cort', cortOcc > 0.3 && !s.dead, 'Кортизол: глюконеогенез усилен, чувствительность к инсулину снижена', 'info');
    ctx.flag('lps', lps > 0.15 && !s.dead, 'ЛПС активирует клетки Купфера: умеренный воспалительный ответ', 'warn');
    ctx.flag('apap', (apap > 50 || s.apapInjury > 0.01) && !s.dead && vCyp > 0.2, 'Парацетамол: CYP2E1 образует NAPQI, глутатион расходуется', 'info');
    ctx.flag('apapbad', s.apapInjury > 0.12 && !s.dead, `Отравление парацетамолом: глутатион ${Math.round(s.gsh * 100)}%, NAPQI повреждает митохондрии`, 'danger');
    ctx.flag('nac', (m.nac || 0) > 20 && !s.dead && (apap > 1 || s.apapInjury > 0.02 || s.gsh < 0.9), 'N-ацетилцистеин: синтез глутатиона растёт, NAPQI и ROS обезвреживаются', 'good');
    ctx.flag('met', occ.met > 0.3 && !s.dead, 'Метформин активирует AMPK: глюконеогенез подавлен, захват глюкозы и чувствительность к инсулину растут', 'info');
    ctx.flag('metHi', occ.metHi > 0.4 && !s.dead, 'Высокие дозы метформина ингибируют комплекс I: АТФ падает, в кровотоке растёт лактат', 'warn');
    ctx.flag('asa', occ.asa > 0.2 && !s.dead, 'Аспирин ингибирует ЦОГ; в высоких дозах салицилат разобщает дыхательную цепь', 'info');
    ctx.flag('asaTox', occ.asaTox > 0.3 && !s.dead, 'Салицилатное отравление: разобщение окислительного фосфорилирования, АТФ падает, ROS и ацидоз растут', 'warn');
    ctx.flag('meth', meth > 500 && !s.dead, 'Метанол окисляется АДГ до формальдегида и формиата — метаболическая интоксикация', 'warn');
    ctx.flag('methTox', (s.formate || 0) > 1500 && !s.dead, `Формиат ${Math.round(s.formate || 0)} мкМ угнетает цитохром-c-оксидазу и подкисляет среду (метанольное отравление)`, 'danger');
    ctx.flag('ethAnti', meth > 500 && eth > 5000 && (s.formate || 0) < 600 && !s.dead, 'Этанол конкурирует за алкогольдегидрогеназу и блокирует окисление метанола — антидотное действие', 'good');
    ctx.flag('cn', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) <= (m.cyanide || 0) && !s.dead, 'Цианид ингибирует комплекс IV: печень теряет АТФ', 'danger');
    ctx.flag('h2s', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) > (m.cyanide || 0) && !s.dead, 'Сероводород ингибирует комплекс IV: печень теряет АТФ', 'danger');
    ctx.flag('dsf', occ.dsf > 0.25 && !s.dead, `Дисульфирам блокирует альдегиддегидрогеназу (${Math.round(occ.dsf * 100)} %): ацетальдегид не окисляется до ацетата`, 'warn');
    ctx.flag('oxal', oxTox > 0.3 && !s.dead, `Оксалат блокирует гликолиз (${Math.round(oxTox * 100)} %): АТФ гепатоцита падает${(m.calcium || 0) > 500 ? '; кальций осаждает оксалат' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'warn');
    ctx.flag('amm', amTox > 0.4 && !s.dead, `Аммиак ${Math.round(m.ammonia || 0)} мкМ перегружает цикл мочевины: гепатоцит теряет АТФ`, 'warn');
    ctx.flag('ox', s.ros > 0.7 && !s.dead, 'Окислительный стресс: глутатион расходуется', 'warn');
    ctx.flag('cd', cd > 5 && !s.dead, 'Тяжёлые металлы (Cd/Pb/Hg/As) связывают глутатион; индуцируется металлотионеин', 'warn');
    ctx.flag('hf', fTox > 0.3 && !s.dead, `Фторид ингибирует енолазу гликолиза (${Math.round(fTox * 100)} %): синтез АТФ в гепатоците падает${(m.calcium || 0) > 500 ? '; кальций связывает F⁻' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'danger');
    ctx.flag('acid', pH < 6.4 && !s.dead, `Ацидоз среды (pH ${pH.toFixed(2)})`, 'warn');
    ctx.flag('dead', justDied, 'Гепатоцит погиб', 'danger');
  },

  status(s) {
    if (s.dead) return { label: 'Гибель клетки', level: 'dead' };
    if (s.viability < 0.6) return { label: 'Тяжёлое повреждение', level: 'danger' };
    if (s.apapInjury > 0.1) return { label: 'Отравление парацетамолом', level: 'danger' };
    if (s.acetaldehyde > 900) return { label: 'Ацетальдегидная интоксикация', level: 'danger' };
    if ((s.formate || 0) > 1500) return { label: 'Метанольное отравление', level: 'danger' };
    if ((s.medium.hydrofluoric_acid || 0) > 500 && s.atp < 0.62) return { label: 'Отравление фторидом', level: 'warn' };
    if (s.atp < 0.4) return { label: 'Энергодефицит', level: 'danger' };
    if ((s.medium.aspirin || 0) > 3000 && s.atp < 0.62) return { label: 'Салицилатное отравление', level: 'warn' };
    if (s.viability < 0.88 || s.ros > 0.6 || s.acetaldehyde > 300 || s.atp < 0.65) return { label: 'Стресс', level: 'warn' };
    if ((s.medium.glucose || 0) < 2200) return { label: 'Гипогликемия', level: 'warn' };
    if (s.steatosis > 0.35) return { label: 'Стеатоз', level: 'warn' };
    return { label: 'Норма', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const glu = (s.medium.glucose || 0) / 1000;
    return [
      { key: 'viability', label: 'Жизнеспособность', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'glycogen', label: 'Гликоген', value: s.glycogen * 100, unit: '% запаса', digits: 0, pct: s.glycogen * 100, level: levelBelow(s.glycogen * 100, 15, 35) },
      { key: 'glucose', label: 'Глюкоза среды', value: glu, unit: 'мМ', digits: 2, pct: pctOf(glu, 0, 15), level: glu < 2.2 ? 'bad' : glu < 3.3 ? 'warn' : glu > 11 ? 'warn' : 'ok' },
      { key: 'acetaldehyde', label: 'Ацетальдегид (внутри клетки)', value: s.acetaldehyde, unit: 'мкМ', digits: 0, pct: pctOf(s.acetaldehyde, 0, 1500),
        level: s.acetaldehyde > 800 ? 'bad' : s.acetaldehyde > 250 ? 'warn' : 'ok' },
      { key: 'steatosis', label: 'Стеатоз (липидные капли)', value: s.steatosis * 100, unit: '%', digits: 0, pct: s.steatosis * 100, level: s.steatosis > 0.5 ? 'bad' : s.steatosis > 0.3 ? 'warn' : 'ok' },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5), level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'gsh', label: 'Глутатион (GSH)', value: s.gsh * 100, unit: '%', digits: 0, pct: s.gsh * 100, level: levelBelow(s.gsh * 100, 30, 60) },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 4, 8), level: s.pH < 6.2 ? 'bad' : s.pH < 6.8 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 700), level: Math.abs(s.osm - 300) > 120 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Жизнеспособность', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'glycogen', label: 'Гликоген', value: s.glycogen * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'glucose', label: 'Глюкоза среды', value: (s.medium.glucose || 0) / 1000, unit: 'мМ', digits: 2, domain: [0, 15] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Гепатоцит погиб'); return out; }
    const m = s.medium;
    const eth = m.ethanol || 0;
    if (eth > 50) out.push('АДГ окисляет этанол → ацетальдегид (скорость насыщается при высоких дозах)');
    if (s.acetaldehyde > 5) out.push(`АЛДГ окисляет ацетальдегид → ацетат; внутри клетки ${Math.round(s.acetaldehyde)} мкМ`);
    if (s.acetaldehyde > 250) out.push('Ацетальдегид токсичен: связывает белки, усиливает ROS');
    if (hill(eth, 15000, 1) > 0.2) out.push(`Индукция CYP2E1 (${Math.round(s.cyp * 100)}%): дополнительный источник ROS`);
    if (s.steatosis > 0.12) out.push(`Стеатоз ${Math.round(s.steatosis * 100)}%: липидные капли в цитоплазме`);
    if (s.insOcc > 0.05) out.push(`Инсулин → инсулиновый рецептор (${Math.round(s.insOcc * 100)}%): ↑захват глюкозы, ↑гликогенез`);
    if (s.adrOcc > 0.05) out.push(`Адреналин → β₂-рецепторы (${Math.round(s.adrOcc * 100)}%): гликогенолиз, выход глюкозы`);
    if ((m.h2o2 || 0) > 1) out.push('Каталаза расщепляет H₂O₂ (высокая мощность) → O₂');
    if (s.cnBlock > 0.05) out.push(`${etcBlockAgent(m)} ингибирует комплекс IV (${Math.round(s.cnBlock * 100)}%)`);
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if ((m.hydrofluoric_acid || 0) > 50) out.push(`Фторид ингибирует енолазу гликолиза (${Math.round(fluorideTox(s) * 100)} %): АТФ падает${(m.calcium || 0) > 500 ? '; кальций осаждает F⁻ в CaF₂' : ''}`);
    if (hill(m.cortisol || 0, 0.03, 1) > 0.05) out.push(`Кортизол → глюкокортикоидный рецептор (${Math.round(hill(m.cortisol || 0, 0.03, 1) * 100)}%): ↑глюконеогенез, инсулинорезистентность`);
    if ((m.lps || 0) > 0.15) out.push('ЛПС: клетки Купфера выделяют цитокины, умеренный окислительный стресс');
    if ((m.paracetamol || 0) > 20 || s.apapInjury > 0.01) {
      out.push(`Парацетамол: глюкуронидация/сульфатирование + CYP2E1 (${s.cyp.toFixed(2)}) → NAPQI; глутатион ${Math.round(s.gsh * 100)}%`);
    }
    if (s.apapInjury > 0.02) out.push(`Повреждение митохондрий метаболитом NAPQI (${Math.round(s.apapInjury * 100)}%) — заживает медленно`);
    out.push(...interactionNotes(s, 'hepatocyte'));
    out.push(...drugNotes(s, 'hepatocyte'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
