/**
 * Кардиомиоцит (модель in vitro).
 * Механизмы: β₁/β₂-адренорецепторы (адреналин), M2-холинорецепторы (АХ, атропин),
 * Na⁺-каналы (TTX), дыхательная цепь (цианид), энергозатраты на ЧСС и сократимость.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, updateViability, levelBelow, osmStress, oxStress, cadmiumLoad,
  protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock, heavyMetalEq, fluorideTox, oxalateTox, etcBlockAgent,
} from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';
import { interactionMods, interactionNotes } from '../interactions.js';

const BASE_HR = 72;
const VAGAL_TONE = 0.22;

function cardiacOutput(s) {
  return clamp((s.hr / BASE_HR) * s.contractility * (1 - 0.65 * s.arrhythmia), 0, 3) * 100;
}

export const cardiomyocyte = {
  id: 'cardiomyocyte',

  createState() {
    return {
      medium: { glucose: 5500 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      hr: BASE_HR,
      contractility: 1,
      arrhythmia: 0,
      viability: 1,
      dead: false,
      occAdr: 0,
      occM2: 0,
      blockM2: 0,
      blockNa: 0,
      cnBlock: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const adr = m.adrenaline || 0;
    const ach = m.acetylcholine || 0;
    const atro = m.atropine || 0;
    const ttx = m.ttx || 0;
    const caf = m.caffeine || 0;
    const eth = m.ethanol || 0;
    const cn = m.cyanide || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const glu = m.glucose || 0;
    const his = m.histamine || 0;
    const lps = m.lps || 0;
    const nic = m.nicotine || 0;
    const mg = m.magnesium || 0;
    const ca = m.calcium || 0;
    const k = m.potassium || 0;
    const occ = drugOccupancy(m); // β-блокатор, блокатор Ca²⁺-каналов, дигоксин
    const im = interactionMods(m); // β-блокатор × верапамил, β-блокатор × дигоксин

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    // Ферментативная инактивация и выведение
    decayMedium(s, 'adrenaline', 0.1, dt); // COMT/MAO, t½ ≈ 7 мин в камере
    decayMedium(s, 'acetylcholine', 0.5, dt); // ацетилхолинэстераза
    decayMedium(s, 'nicotine', 0.004, dt);
    decayMedium(s, 'dmsa', 0.03, dt); // хелатор выводится (t½ ≈ 23 мин в камере)

    s.occAdr = hill(adr, 0.5, 1) * (1 - 0.85 * occ.bb); // пропранолол конкурентно блокирует β₁-рецепторы
    s.blockM2 = hill(atro, 0.01, 1);
    s.occM2 = hill(ach, 0.3, 1) * (1 - s.blockM2);
    s.blockNa = hill(ttx, 0.03, 1);
    s.cnBlock = cyanideBlock(m);

    const coc = hill(m.cocaine || 0, 0.5, 1); // кокаин: симпатомиметик (блокада захвата моноаминов)
    const cocHi = hill(m.cocaine || 0, 5, 2); // высокая доза — аритмогенный риск
    const S = clamp(s.occAdr + 0.15 * hill(caf, 100, 1) + 0.25 * hill(his, 2, 1) + 0.22 * hill(nic, 0.5, 1) + 0.45 * coc, 0, 1.8); // симпатический драйв + H2 гистамина + никотин + кокаин
    const mgS = hill(mg, 1500, 1); // физиологический антагонист кальция (антиаритмическое действие)
    const mgHi = hill(mg, 6000, 1); // высокие дозы — угнетение ЧСС и сократимости
    const caS = hill(ca, 1500, 1); // кальций: положительный инотропный эффект
    const caHi = hill(ca, 7000, 1); // гиперкальциемия — аритмогенный риск
    const kHi = hill(k, 12000, 3); // гиперкалиемия: брадикардия и угнетение сократимости
    const V = clamp(s.occM2 + VAGAL_TONE * (1 - s.blockM2), 0, 1.25); // вагусный тонус
    const ethSed = hill(eth, 60000, 1.3);
    const pHStress = clamp((6.7 - pH) / 0.9, 0, 1);
    const osmS = osmStress(osm);
    const fTox = fluorideTox(s); // фторид ингибирует гликолиз (енолазу); кальций осаждает F⁻
    const oxTox = oxalateTox(s); // оксалат блокирует гликолиз; кальций осаждает оксалат

    // Энергетика (спрос зависит от текущих ЧСС и сократимости)
    const gluOK = clamp(glu / 1500, 0, 1);
    const etcCap = 1 - 0.97 * s.cnBlock;
    const demand = Math.max(0.5, 1 + 0.55 * clamp((s.hr - BASE_HR) / 95, -0.3, 1.2) + 0.35 * Math.max(0, s.contractility - 1) + 0.3 * s.arrhythmia + 0.35 * occ.digTox + 0.4 * fTox + 0.3 * oxTox + 0.25 * cocHi);
    const cap = 1.75 * (0.98 * etcCap + 0.02) * (0.3 + 0.7 * gluOK) * (1 - 0.4 * pHStress) * (1 - 0.75 * fTox) * (1 - 0.75 * oxTox);
    const prod = Math.min(demand, cap);
    if (!s.dead) s.atp = clamp(s.atp + 0.3 * (prod - demand * s.atp) * dt, 0, 1.4);
    else s.atp = lowPass(s.atp, 0, 0.5, dt);
    const atpFactor = clamp(0.2 + 0.8 * clamp((s.atp - 0.12) / 0.65, 0, 1), 0.2, 1);

    // Хронотропия и инотропия
    let targetHr = BASE_HR + 95 * S * (1 - 0.5 * V) - 38 * V * (1 - 0.3 * S);
    targetHr = clamp(targetHr, 20, 200) * (1 - s.blockNa) * (1 - 0.12 * ethSed) * atpFactor;
    if (s.dead) targetHr = 0;
    targetHr *= (1 - 0.15 * mgHi) * (1 - 0.35 * kHi) * (1 - 0.12 * occ.bb) * (1 - 0.22 * occ.bbHi);
    targetHr *= (1 - 0.15 * occ.ccb - 0.35 * occ.ccbHi) * (1 - 0.14 * occ.dig) * (1 - 0.15 * occ.digTox);
    targetHr *= (1 - 0.12 * im.cardioSyn) * (1 - 0.15 * im.bbDig); // взаимодействия: β-блокатор + верапамил/дигоксин
    s.hr = lowPass(s.hr, targetHr, 0.5, dt);

    let cTarget = 1 + 0.8 * S * (1 - 0.3 * V) - 0.25 * V - 0.35 * ethSed - 0.25 * pHStress;
    cTarget = clamp(
      cTarget + 0.15 * caS * (1 - 0.7 * occ.ccb) - 0.35 * hill(lps, 0.25, 1) - 0.25 * mgHi - 0.2 * caHi - 0.3 * kHi
        - 0.08 * occ.bb - 0.1 * occ.bbHi - 0.18 * occ.ccb - 0.3 * occ.ccbHi + 0.28 * occ.dig - 0.25 * occ.digTox - 0.12 * im.cardioSyn,
      0.15, 2,
    ) * atpFactor * (1 - s.blockNa);
    if (s.dead) cTarget = 0;
    s.contractility = lowPass(s.contractility, cTarget, 0.5, dt);

    // Аритмогенный риск: высокие дозы адреналина/кофеина, гиперкальциемия, гипервитаминоз D, токсический дигоксин;
    // магний и β-блокатор снижают адренергический риск, верапамил — кальций-зависимый
    const arrBase = clamp(hill(adr, 25, 2) + 0.3 * hill(caf, 600, 2) * hill(adr, 2, 1) + 0.35 * cocHi, 0, 1) * (1 - 0.55 * mgS) * (1 - 0.65 * occ.bb);
    const arrCa = (0.3 * hill(ca, 6000, 2) + 0.45 * hill(m.vitamin_d || 0, 0.25, 1)) * (1 - 0.7 * occ.ccb);
    const arrTarget = s.dead ? 0 : clamp(arrBase + arrCa + 0.85 * occ.digTox + 0.2 * occ.ccbHi + 0.2 * occ.hypoK + 0.2 * im.cocEth, 0, 1);
    s.arrhythmia = lowPass(s.arrhythmia, arrTarget, 0.3, dt);

    catalaseClear(s, dt, 300, 200);
    const cdLoad = cadmiumLoad(s, dt, 0.0008, 0.0004);
    const sup = protectiveSupport(s, dt);
    const rosIn = 0.015
      + 0.06 * s.cnBlock
      + 0.05 * S * clamp((s.hr - 120) / 60, 0, 1)
      + 0.0003 * h2o2 * (1.15 - 0.3 * s.gsh)
      + 0.00075 * cd * cdLoad
      + 0.008 * hill(eth, 80000, 1.5)
      + proOxidantLoad(s);
    s.ros = clamp(s.ros + (rosIn - 0.3 * s.ros * (0.6 + 0.4 * s.gsh) * (1 + sup.scavenge)) * dt, 0.01, 3);

    const ox = oxStress(s.ros);
    const lowATP = clamp((0.6 - s.atp) / 0.5, 0, 1);
    const collapse = clamp((0.18 - s.atp) / 0.15, 0, 1);
    const stress = clamp(0.45 * ox + 0.55 * lowATP + 0.45 * collapse + 0.45 * pHStress + 0.3 * osmS, 0, 1);
    const justDied = updateViability(s, dt, stress, 0.02, 0.15);

    // События
    ctx.flag('adr', s.occAdr > 0.4 && !s.dead, 'Адреналин стимулирует β₁-рецепторы: ЧСС и сократимость растут', 'info');
    ctx.flag('vagal', s.occM2 > 0.5 && !s.dead, 'Ацетилхолин через M2-рецепторы тормозит сердце', 'info');
    ctx.flag('atropine', s.blockM2 > 0.7 && !s.dead, 'Атропин блокирует M2-рецепторы — вагусное торможение снято', 'info');
    ctx.flag('ttx', s.blockNa > 0.85 && !s.dead, 'Тетродотоксин заблокировал Na⁺-каналы: асистолия', 'danger');
    ctx.flag('mg', mgS > 0.3 && (s.arrhythmia > 0.08 || s.occAdr > 0.2) && !s.dead, 'Магний стабилизирует мембрану кардиомиоцита и снижает аритмогенный риск', 'info');
    ctx.flag('mgHi', mgHi > 0.4 && !s.dead, 'Высокий Mg²⁺: брадикардия и снижение сократимости', 'warn');
    ctx.flag('ca', caS > 0.4 && caHi < 0.2 && !s.dead, 'Кальций повышает сократимость миокарда (положительный инотропный эффект)', 'info');
    ctx.flag('caHi', caHi > 0.35 && !s.dead, 'Гиперкальциемия: аритмогенный риск', 'warn');
    ctx.flag('kHi', kHi > 0.4 && !s.dead, 'Гиперкалиемия: брадикардия и угнетение сократимости', 'warn');
    ctx.flag('vdTox', (m.vitamin_d || 0) > 0.25 && !s.dead, 'Гипервитаминоз D: гиперкальциемия повышает аритмогенный риск', 'warn');
    ctx.flag('bb', occ.bb > 0.3 && !s.dead, 'Пропранолол блокирует β₁-адренорецепторы: ЧСС и сократимость снижаются', 'info');
    ctx.flag('bbHi', occ.bbHi > 0.4 && !s.dead, 'Высокая доза β-блокатора: выраженная брадикардия', 'warn');
    ctx.flag('ccb', occ.ccb > 0.3 && !s.dead, 'Верапамил блокирует L-каналы Ca²⁺: отрицательные хроно- и инотропный эффекты', 'info');
    ctx.flag('ccbHi', occ.ccbHi > 0.4 && !s.dead, 'Передозировка верапамила: брадикардия и падение минутного объёма', 'danger');
    ctx.flag('dig', occ.dig > 0.2 && occ.digTox < 0.3 && !s.dead, 'Дигоксин ингибирует Na⁺/K⁺-АТФазу: сократимость растёт, ЧСС снижается', 'info');
    ctx.flag('digTox', occ.digTox > 0.35 && !s.dead, 'Токсическая доза дигоксина: задержанные деполяризации → аритмия', 'danger');
    ctx.flag('arrhythmia', s.arrhythmia > 0.35 && !s.dead, 'Аритмия: нарушение ритма сердца (адреналин, дигоксин, гиперкальциемия)', 'warn');
    ctx.flag('tachy', s.hr > 150 && !s.dead, `Тахикардия: ЧСС ${Math.round(s.hr)} уд/мин`, 'warn');
    ctx.flag('brady', s.hr < 45 && s.blockNa < 0.5 && !s.dead, `Брадикардия: ЧСС ${Math.round(s.hr)} уд/мин`, 'warn');
    ctx.flag('his', hill(his, 2, 1) > 0.4 && s.blockNa < 0.5 && s.occAdr < 0.2 && !s.dead, 'Гистамин → H2-рецепторы сердца: ЧСС и сократимость растут', 'info');
    ctx.flag('lps', lps > 0.15 && !s.dead, 'ЛПС и цитокины угнетают сократимость миокарда', 'warn');
    ctx.flag('nic', hill(nic, 0.5, 1) > 0.4 && s.blockNa < 0.5 && s.occAdr < 0.2 && !s.dead, 'Никотин стимулирует симпатические ганглии: ↑ЧСС и сократимость', 'info');
    ctx.flag('cn', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) <= (m.cyanide || 0) && !s.dead, 'Цианид остановил дыхательную цепь: АТФ падает, сократимость угнетается', 'danger');
    ctx.flag('h2s', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) > (m.cyanide || 0) && !s.dead, 'Сероводород остановил дыхательную цепь: АТФ падает, сократимость угнетается', 'danger');
    ctx.flag('coc', coc > 0.3 && !s.dead, cocHi > 0.4 ? 'Высокая доза кокаина: тахикардия, аритмогенный риск и коронароспазм' : 'Кокаин: симпатомиметик — тахикардия и ↑сократимость', cocHi > 0.4 ? 'danger' : 'info');
    ctx.flag('oxal', oxTox > 0.3 && !s.dead, `Оксалат блокирует гликолиз (${Math.round(oxTox * 100)} %): АТФ кардиомиоцита падает${(m.calcium || 0) > 500 ? '; кальций осаждает оксалат' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'warn');
    ctx.flag('hf', fTox > 0.3 && !s.dead, `Фторид ингибирует енолазу гликолиза (${Math.round(fTox * 100)} %): АТФ кардиомиоцита падает${(m.calcium || 0) > 500 ? '; кальций связывает F⁻' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'danger');
    ctx.flag('collapse', cardiacOutput(s) < 35 && !s.dead, 'Минутный объём крови критически снижен', 'danger');
    ctx.flag('lowatp', s.atp < 0.35 && !s.dead, 'Дефицит АТФ в кардиомиоците', 'danger');
    ctx.flag('ox', s.ros > 0.7 && !s.dead, 'Окислительный стресс в кардиомиоците', 'warn');
    ctx.flag('acid', pH < 6.4 && !s.dead, `Ацидоз среды (pH ${pH.toFixed(2)})`, 'warn');
    ctx.flag('dead', justDied, 'Кардиомиоцит погиб', 'danger');
  },

  status(s) {
    if (s.dead) return { label: 'Гибель клетки', level: 'dead' };
    if (s.blockNa > 0.85) return { label: 'Асистолия', level: 'danger' };
    if (s.hr < 30) return { label: 'Остановка сердца', level: 'danger' };
    if (cardiacOutput(s) < 45) return { label: 'Недостаточность кровообращения', level: 'danger' };
    if (s.viability < 0.6) return { label: 'Тяжёлое повреждение', level: 'danger' };
    if (s.arrhythmia > 0.3) return { label: 'Аритмия', level: 'warn' };
    if (s.hr > 150) return { label: 'Тахикардия', level: 'warn' };
    if (s.hr < 50) return { label: 'Брадикардия', level: 'warn' };
    if (s.viability < 0.88 || s.atp < 0.6 || s.ros > 0.6) return { label: 'Стресс', level: 'warn' };
    return { label: 'Норма', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const co = cardiacOutput(s);
    const c = s.contractility * 100;
    return [
      { key: 'viability', label: 'Жизнеспособность', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'hr', label: 'ЧСС', value: s.hr, unit: 'уд/мин', digits: 0, pct: pctOf(s.hr, 0, 200),
        level: s.hr < 45 || s.hr > 155 ? 'bad' : s.hr > 120 || s.hr < 55 ? 'warn' : 'ok' },
      { key: 'contractility', label: 'Сократимость', value: c, unit: '%', digits: 0, pct: pctOf(c, 0, 200), level: levelBelow(c, 50, 80) },
      { key: 'co', label: 'Минутный объём крови', value: co, unit: '% от нормы', digits: 0, pct: pctOf(co, 0, 250), level: levelBelow(co, 45, 75) },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5),
        level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 4, 8), level: s.pH < 6.2 ? 'bad' : s.pH < 6.8 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 700), level: Math.abs(s.osm - 300) > 120 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Жизнеспособность', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'hr', label: 'ЧСС', value: s.hr, unit: 'уд/мин', digits: 0, domain: [0, 200] },
      { key: 'co', label: 'Минутный объём', value: cardiacOutput(s), unit: '%', digits: 0, domain: [0, 250] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Кардиомиоцит погиб'); return out; }
    const m = s.medium;
    const mg = m.magnesium || 0;
    const mgS = hill(mg, 1500, 1);
    const mgHi = hill(mg, 6000, 1);
    if (s.occAdr > 0.05) out.push(`Адреналин → β₁-рецепторы (${Math.round(s.occAdr * 100)}%): ↑ЧСС, ↑сократимость, ↑потребление АТФ`);
    if ((m.adrenaline || 0) > 0.05 && s.occAdr > 0.05) out.push('Адреналин инактивируется COMT/MAO (t½ ≈ 5 мин)');
    if (s.blockM2 > 0.05) out.push(`Атропин блокирует M2-рецепторы (${Math.round(s.blockM2 * 100)}%) — вагусный тонус снят`);
    if (s.occM2 > 0.05) out.push(`Ацетилхолин → M2-рецепторы (${Math.round(s.occM2 * 100)}%): брадикардия`);
    if (s.blockNa > 0.05) out.push(`Тетродотоксин блокирует Na⁺-каналы (${Math.round(s.blockNa * 100)}%) — проведение импульса нарушено`);
    if (s.arrhythmia > 0.05) out.push(`Аритмогенный риск (${Math.round(s.arrhythmia * 100)}%): страдает минутный объём`);
    if (s.cnBlock > 0.05) out.push(`${etcBlockAgent(m)} ингибирует комплекс IV (${Math.round(s.cnBlock * 100)}%) — энергодефицит`);
    if (hill(s.medium.caffeine || 0, 100, 1) > 0.1 && s.occAdr < 0.05) out.push('Кофеин (ингибитор фосфодиэстеразы) умеренно повышает ЧСС');
    if (hill(s.medium.ethanol || 0, 60000, 1.3) > 0.05) out.push('Этанол угнетает сократимость миокарда');
    if ((m.h2o2 || 0) > 1) out.push('H₂O₂: слабая каталаза → окислительный стресс');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if ((m.hydrofluoric_acid || 0) > 50) out.push(`Фторид ингибирует енолазу гликолиза (${Math.round(fluorideTox(s) * 100)} %): АТФ падает${(m.calcium || 0) > 500 ? '; кальций осаждает F⁻ в CaF₂' : ''}`);
    if (hill(m.histamine || 0, 2, 1) > 0.05) out.push(`Гистамин → H2-рецепторы сердца (${Math.round(hill(m.histamine || 0, 2, 1) * 100)}%): ↑ЧСС, ↑сократимость`);
    if (hill(m.lps || 0, 0.25, 1) > 0.05) out.push(`ЛПС и цитокины угнетают миокард (${Math.round(hill(m.lps || 0, 0.25, 1) * 100)}%)`);
    if ((m.cortisol || 0) > 1) out.push('Кортизол: повышенная чувствительность миокарда к катехоламинам (в модели не выражена)');
    if ((m.nicotine || 0) > 0.01) out.push('Никотин стимулирует н-холинорецепторы симпатических ганглиев: ↑ЧСС и сократимость');
    if (mgS > 0.05) out.push(`Магний (${(mg / 1000).toFixed(1)} мМ): антиаритмическое действие (аритмогенный риск −${Math.round(mgS * 55)}%)`);
    if (mgHi > 0.05) out.push('Высокий Mg²⁺: угнетение ЧСС и сократимости');
    out.push(...interactionNotes(s, 'cardiomyocyte'));
    out.push(...drugNotes(s, 'cardiomyocyte'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
