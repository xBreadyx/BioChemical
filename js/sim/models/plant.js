/**
 * Клетка листа растения (мезофилл, модель in vitro при постоянном освещении).
 * Механизмы: фотосистема II (мишень атразина), нитрат как источник азота, солевой и кислотный стресс,
 * кадмий, окислительный стресс и обесцвечивание хлорофилла, запас сахаров.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, updateViability, levelBelow, oxStress, cadmiumLoad, protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock,
  heavyMetalEq,
} from '../cellKit.js';
import { drugNotes } from '../drugKit.js';

const LIGHT = 1.0;

export const plant = {
  id: 'plant',

  createState() {
    return {
      medium: { glucose: 0, nitrate: 1200 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      sugar: 1.0,
      ps: 1.0,
      chlorophyll: 1.0,
      viability: 1,
      dead: false,
      atrOcc: 0,
      cnBlock: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const atr = m.atrazine || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const nacl = m.nacl || 0;
    const nitrate = m.nitrate || 0;
    const eth = m.ethanol || 0;
    const h2o2 = m.h2o2 || 0;
    const cn = m.cyanide || 0;
    const lps = m.lps || 0;
    // Салицилат (аспирин) — гормон иммунитета растений: прайминг защитных реакций, ослабляет окислительный стресс
    const saPrime = hill(m.aspirin || 0, 100, 1) * (1 - hill(m.aspirin || 0, 5000, 2));
    const saProt = 1 - 0.3 * saPrime;

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    // Атразин устойчив: медленный фотолиз/гидролиз
    decayMedium(s, 'atrazine', 0.0002, dt);
    s.atrOcc = hill(atr, 0.15, 1.2);
    s.cnBlock = cyanideBlock(m);

    const pHStress = clamp((5.6 - pH) / 1.4, 0, 1);
    // Кальций и калий — антагонисты натрия: смягчают солевой стресс
    const saltBase = clamp(((nacl / 1000) - 80) / 220, 0, 1);
    const saltS = saltBase * (1 - 0.45 * hill(m.calcium || 0, 1500, 1)) * (1 - 0.2 * hill(m.potassium || 0, 5000, 1));
    const cdOcc = hill(cd, 20, 1);
    const cdInhib = 0.55 * cdOcc;
    const ethInhib = hill(eth, 200000, 1);
    const nFactor = 0.7 + 0.6 * hill(nitrate, 1500, 1);
    const oxPrev = oxStress(s.ros);

    // Фотосинтез: свет × целостность ФС II × стрессовые факторы
    const f = (1 - s.atrOcc) * (1 - cdInhib) * (1 - 0.7 * saltS) * (1 - 0.7 * pHStress)
      * (1 - 0.4 * ethInhib) * (0.55 + 0.45 * s.chlorophyll);
    const psTarget = s.dead ? 0 : clamp(LIGHT * f * nFactor * (1 - 0.35 * oxPrev), 0, 1.3);
    s.ps = lowPass(s.ps, psTarget, 0.5, dt);

    // Запас сахаров: фотосинтез — приход, дыхание и рост — расход
    let sugar = s.sugar + (0.22 * s.ps - 0.12) * dt;
    s.sugar = clamp(sugar, 0, 1.4);

    // АТФ из сахаров (дыхание) + фотофосфорилирование
    const atpTarget = clamp(0.15 + 0.85 * clamp(s.sugar / 0.6, 0, 1), 0, 1.15);
    s.atp = lowPass(s.atp, s.dead ? 0 : atpTarget, 0.4, dt);

    // Каталаза/аскорбатпероксидаза, ROS, глутатион
    catalaseClear(s, dt, 250, 200);
    const cdLoad = cadmiumLoad(s, dt, 0.0007, 0.0003);
    const sup = protectiveSupport(s, dt);
    const rosIn = 0.014
      + 0.25 * s.atrOcc * saProt // избыток энергии возбуждения при блоке ФС II; салицилат ослабляет окислительный стресс
      + 0.0007 * h2o2 * (1.3 - 0.3 * s.gsh)
      + 0.0007 * cd * cdLoad * saProt
      + 0.03 * saltS * saProt
      + 0.03 * pHStress
      + 0.02 * ethInhib
      + 0.04 * hill(lps, 0.5, 1) * saProt
      + proOxidantLoad(s);
    s.ros = clamp(s.ros + (rosIn - 0.3 * s.ros * (0.5 + 0.5 * s.gsh) * (1 + sup.scavenge)) * dt, 0.01, 3);

    // Хлорофилл: разрушается при блоке ФС II, окислительном стрессе, кадмии; медленно восстанавливается
    const chlLoss = 0.03 * s.atrOcc + 0.015 * oxStress(s.ros) + 0.008 * cdOcc;
    const chlGain = 0.003 * (1 - s.chlorophyll) * Math.max(0, 1 - s.atrOcc - oxStress(s.ros));
    s.chlorophyll = clamp(s.chlorophyll + (-chlLoss * s.chlorophyll + chlGain) * dt, 0, 1);

    // Повреждение и гибель
    const ox = oxStress(s.ros);
    const lowATP = clamp((0.6 - s.atp) / 0.5, 0, 1);
    const starve = clamp((0.15 - s.sugar) / 0.15, 0, 1);
    const stress = clamp(0.5 * ox + 0.4 * lowATP + 0.35 * starve + 0.45 * pHStress + 0.3 * saltS + 0.12 * ethInhib, 0, 1);
    const justDied = updateViability(s, dt, stress, 0.02, 0.15);

    // События
    ctx.flag('atr', s.atrOcc > 0.3 && !s.dead, 'Атразин блокирует фотосистему II: перенос электронов остановлен', 'danger');
    ctx.flag('atr-ox', s.atrOcc > 0.3 && s.ros > 0.45 && !s.dead, 'Избыток энергии возбуждения → синглетный кислород; хлорофилл обесцвечивается', 'warn');
    ctx.flag('chlor', s.chlorophyll < 0.65 && !s.dead, `Хлороз: хлорофилл ${Math.round(s.chlorophyll * 100)}% от нормы`, 'warn');
    ctx.flag('n', nitrate > 4000 && !s.dead, 'Нитрат в избытке: азотное питание с запасом (риск эвтрофикации водоёмов)', 'info');
    ctx.flag('cd', cd > 1 && !s.dead, 'Тяжёлые металлы (Cd/Pb/Hg/As) ингибируют фотосинтез и повреждают тилакоиды', 'warn');
    ctx.flag('salt', saltS > 0.15 && !s.dead, `Солевой стресс (NaCl ${(nacl / 1000).toFixed(0)} мМ): фотосинтез угнетён`, 'warn');
    ctx.flag('acid', pH < 5.2 && !s.dead, `Кислая среда (pH ${pH.toFixed(2)}) повреждает тилакоиды`, 'warn');
    ctx.flag('cn', s.cnBlock > 0.6 && !s.dead, 'Цианид слабо действует на растение: фотосинтез продолжает давать АТФ и сахара', 'info');
    ctx.flag('starve', s.sugar < 0.12 && !s.dead, 'Запас сахаров истощён — энергетическое голодание', 'warn');
    ctx.flag('ox', s.ros > 0.6 && !s.dead, 'Окислительный стресс: перекисное окисление липидов тилакоидов', 'warn');
    ctx.flag('sa', saPrime > 0.3 && !s.dead, 'Салицилат (аспирин) — гормон иммунитета растений: прайминг защитных реакций, окислительный стресс ослаблен', 'info');
    ctx.flag('saHi', hill(m.aspirin || 0, 5000, 2) > 0.4 && !s.dead, 'Очень высокие дозы салицилата: прайминг ослабевает, среда подкисляется', 'warn');
    ctx.flag('dead', justDied, 'Клетка листа погибла', 'danger');
  },

  status(s) {
    if (s.dead) return { label: 'Гибель клетки', level: 'dead' };
    if (s.viability < 0.6) return { label: 'Тяжёлое повреждение', level: 'danger' };
    if (s.ps < 0.08) return { label: 'Фотосинтез остановлен', level: 'danger' };
    if (s.viability < 0.88 && (s.atrOcc > 0.3 || s.ros > 0.5)) return { label: 'Повреждение хлоропластов', level: 'warn' };
    if (s.chlorophyll < 0.65) return { label: 'Хлороз', level: 'warn' };
    if (s.ps < 0.6 * 0.97) return { label: 'Угнетение фотосинтеза', level: 'warn' };
    return { label: 'Активный фотосинтез', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const psPct = clamp((s.ps / 1.3) * 100, 0, 100);
    const chl = s.chlorophyll * 100;
    const nitrate = s.medium.nitrate || 0;
    return [
      { key: 'viability', label: 'Жизнеспособность', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'ps', label: 'Фотосинтез (ФС II)', value: psPct, unit: '% потенциала', digits: 0, pct: psPct, level: levelBelow(psPct, 30, 60) },
      { key: 'chlorophyll', label: 'Хлорофилл', value: chl, unit: '% от нормы', digits: 0, pct: chl, level: levelBelow(chl, 50, 75) },
      { key: 'sugar', label: 'Запас сахаров', value: s.sugar, unit: 'отн. ед.', digits: 2, pct: pctOf(s.sugar, 0, 1.4), level: s.sugar < 0.15 ? 'bad' : s.sugar < 0.35 ? 'warn' : 'ok' },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5), level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'nitrate', label: 'Нитрат в среде', value: nitrate, unit: 'мкМ', digits: 0, pct: pctOf(nitrate, 0, 5000), level: 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 3, 8), level: s.pH < 4.8 ? 'bad' : s.pH < 5.6 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 1500), level: 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Жизнеспособность', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'ps', label: 'Фотосинтез', value: clamp((s.ps / 1.3) * 100, 0, 100), unit: '%', digits: 0, domain: [0, 100] },
      { key: 'chlorophyll', label: 'Хлорофилл', value: s.chlorophyll * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Клетка листа погибла'); return out; }
    const m = s.medium;
    if (s.ps > 0.05) out.push(`Световая фаза идёт: фотосинтез ${Math.round((s.ps / 1.3) * 100)}% потенциала, сахар синтезируется`);
    if (s.atrOcc > 0.03) out.push(`Атразин связан с D1-белком ФС II (${Math.round(s.atrOcc * 100)}%) — электроны не переносятся на пластохинон`);
    if (s.atrOcc > 0.1 && s.ros > 0.3) out.push('Избыток возбуждения → ROS; хлорофилл разрушается (обесцвечивание)');
    if ((m.nitrate || 0) > 200) out.push(`Нитрат ${Math.round(m.nitrate)} мкМ — источник азота для аминокислот и хлорофилла`);
    if (hill(heavyMetalEq(m), 20, 1) > 0.05) out.push(`Тяжёлые металлы (Cd/Pb/Hg/As, экв. ${heavyMetalEq(m).toFixed(1)} мкМ) ингибируют фотосинтез (${Math.round(hill(heavyMetalEq(m), 20, 1) * 100)}%), глутатион ${Math.round(s.gsh * 100)}%`);
    if (hill((m.nacl || 0) / 1000, 80, 1) > 0.05) out.push(`Солевой стресс (NaCl ${((m.nacl || 0) / 1000).toFixed(0)} мМ): осмотическое угнетение фотосинтеза`);
    if ((m.atrazine || 0) > 0.005) out.push('Атразин устойчив: в среде сохраняется (t½ — сутки)');
    if ((m.h2o2 || 0) > 1) out.push('H₂O₂: аскорбатпероксидаза и каталаза обезвреживают пероксид');
    if ((m.cyanide || 0) > 5) out.push('Цианид подавляет дыхание, но не фотосинтез');
    if ((m.ethanol || 0) > 50000) out.push('Этанол повреждает мембраны хлоропластов');
    if ((m.lps || 0) > 0.1) out.push('ЛПС распознаётся иммунной системой растения: слабый окислительный всплеск');
    if (clamp(((m.nacl || 0) / 1000 - 80) / 220, 0, 1) > 0.15 && ((m.calcium || 0) > 100 || (m.potassium || 0) > 500)) {
      out.push('Кальций и калий — антагонисты натрия: солевой стресс ослаблен');
    }
    out.push(...drugNotes(s, 'plant'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
