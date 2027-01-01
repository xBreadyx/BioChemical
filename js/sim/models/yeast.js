/**
 * Дрожжи Saccharomyces cerevisiae (периодическая культура).
 * Механизмы: глюкоза → брожение (2 этанола + 2 CO₂ на глюкозу, доля ~90%) → этанол накапливается
 * и при высоких концентрациях ингибирует рост и убивает клетки. Дыхание (цианид → брожение).
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, levelBelow, oxStress, cadmiumLoad, protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock,
  heavyMetalEq, fluorideTox,
} from '../cellKit.js';

const MU_MAX = 0.02; // мин⁻¹ (удвоение ≈ 35 мин)
const KS = 500; // мкМ глюкозы
const X_MAX = 25; // г/л биомассы
const Y_GLU = 55500; // мкМ глюкозы на 1 г/л биомассы (выход 0.1 г/г)
const ETH_YIELD = 1.8; // мкМ этанола на 1 мкМ глюкозы (2 · 0.9)

const pHStressOf = (pH) => clamp((3.9 - pH) / 1.1, 0, 1);
const osmStressOf = (osm) => clamp((osm - 1500) / 1200, 0, 1);
const ethInhibOf = (eth) => hill(eth, 700000, 2);

export const yeast = {
  id: 'yeast',

  createState() {
    return {
      medium: { glucose: 20000, ethanol: 0 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      biomass: 0.3,
      viability: 1,
      dead: false,
      mu: 0,
      cnBlock: 0,
      ethanolInhib: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const glu = m.glucose || 0;
    const eth = m.ethanol || 0;
    const cn = m.cyanide || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const amp = m.ampicillin || 0;

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    decayMedium(s, 'ethanol', 0.0005, dt); // медленное испарение
    decayMedium(s, 'ampicillin', 0.0015, dt);
    s.cnBlock = cyanideBlock(m);

    const pHStress = pHStressOf(pH);
    const osmS = osmStressOf(osm);
    const ethInhib = ethInhibOf(eth);
    const gluOK = clamp(glu / 150, 0, 1);
    const ox = oxStress(s.ros);
    s.ethanolInhib = ethInhib;

    // Энергетика: дыхание (65% АТФ) + брожение (35%); при цианиде остаётся брожение
    const capacity = (0.35 + 0.65 * (1 - s.cnBlock)) * (0.15 + 0.85 * gluOK) * (1 - 0.5 * pHStress) * (1 - 0.6 * fluorideTox(s));
    s.atp = clamp(s.atp + 0.3 * (Math.min(1, capacity) - s.atp) * dt, 0.05, 1.3);
    const atpFactor = clamp((s.atp - 0.1) / 0.6, 0, 1);

    // Рост на глюкозе; этанол тормозит рост (продуктное ингибирование)
    const substrate = glu > 1 ? glu / (KS + glu) : 0;
    const mu = MU_MAX * substrate * Math.max(0, 1 - s.biomass / X_MAX)
      * atpFactor * (1 - 0.95 * ethInhib) * (1 - 0.9 * osmS) * (1 - pHStress) * (1 - 0.4 * ox);
    s.mu = mu;

    if (!s.dead) {
      const consumed = (mu * s.biomass * s.viability * Y_GLU + 2 * s.biomass) * dt;
      const real = Math.min(glu, consumed);
      m.glucose = Math.max(0, glu - real);
      m.ethanol = eth + ETH_YIELD * real;
      s.biomass = clamp(s.biomass + mu * s.biomass * s.viability * dt, 0, X_MAX);
    }

    // Каталаза, ROS, глутатион
    catalaseClear(s, dt, 800, 300);
    const cdLoad = cadmiumLoad(s, dt, 0.0007, 0.0004);
    const sup = protectiveSupport(s, dt);
    const rosIn = 0.012
      + 0.0006 * h2o2 * (1.2 - 0.3 * s.gsh)
      + 0.00075 * cd * cdLoad
      + 0.02 * s.cnBlock
      + 0.03 * pHStress
      + 0.02 * osmS
      + 0.015 * ethInhib
      + proOxidantLoad(s);
    s.ros = clamp(s.ros + (rosIn - 0.28 * s.ros * (0.5 + 0.5 * s.gsh) * (1 + sup.scavenge)) * dt, 0.01, 3);

    // Гибель: этанол > 1 М, окислительный стресс, сильная кислота, гиперосмос
    const oxNow = oxStress(s.ros);
    const lysis = 0.03 * hill(eth, 1100000, 4)
      + 0.06 * oxNow
      + 0.022 * clamp((2.4 - pH) / 0.8, 0, 1)
      + 0.02 * clamp((0.1 - s.atp) / 0.08, 0, 1)
      + 0.02 * osmS
      + 0.01 * hill(cd, 100, 2);
    const heal = 0.02 * (1 - clamp(lysis / 0.02, 0, 1));
    if (!s.dead) {
      s.viability = clamp(s.viability + (-lysis * s.viability + heal * (1 - s.viability)) * dt, 0, 1);
      if (s.viability < 0.02) { s.viability = 0; s.dead = true; }
    }

    // События
    ctx.flag('ferm', (m.glucose || 0) > 300 && mu > 0.003 && !s.dead, 'Брожение: глюкоза → 2 этанол + 2 CO₂; этанол накапливается в среде', 'info');
    ctx.flag('eth', eth > 250000 && ethInhib > 0.12 && !s.dead, `Этанол ${(eth / 1000).toFixed(0)} мМ угнетает рост дрожжей (продуктное ингибирование)`, 'warn');
    ctx.flag('ethbad', eth > 900000 && !s.dead, `Высокая концентрация этанола (${(eth / 1000).toFixed(0)} мМ): мембраны разрушаются, клетки гибнут`, 'danger');
    ctx.flag('cn', s.cnBlock > 0.6 && !s.dead, 'Цианид блокирует дыхание, но брожение поддерживает АТФ — дрожжи продолжают расти', 'info');
    ctx.flag('amp', amp > 1 && !s.dead, 'Ампициллин не действует на дрожжи: их стенка из хитина и глюкана, а не пептидогликана', 'info');
    ctx.flag('acid', pHStress > 0.3 && !s.dead, `Кислотный стресс (pH ${pH.toFixed(2)}): дрожжи кислотоустойчивы, но рост падает`, 'warn');
    ctx.flag('salt', osmS > 0.2 && !s.dead, 'Гиперосмос: дрожжи осмотолерантны, но рост замедлен', 'warn');
    ctx.flag('ox', s.ros > 0.6 && !s.dead, 'Окислительный стресс: каталаза не справляется', 'warn');
    ctx.flag('starve', (m.glucose || 0) < 30 && !s.dead, 'Глюкоза исчерпана — брожение прекращается', 'info');
    ctx.flag('dead', s.dead, 'Популяция дрожжей погибла', 'danger');
  },

  status(s) {
    const glu = s.medium.glucose || 0;
    const eth = s.medium.ethanol || 0;
    if (s.dead || s.viability < 0.05) return { label: 'Популяция погибла', level: 'dead' };
    if (s.viability < 0.6) return { label: 'Гибель популяции', level: 'danger' };
    if (eth > 900000) return { label: 'Этанольная интоксикация', level: 'danger' };
    if (s.viability < 0.9) return { label: 'Повреждение клеток', level: 'warn' };
    if (s.ros > 0.6) return { label: 'Оксидативный стресс', level: 'warn' };
    if (pHStressOf(s.pH) > 0.3) return { label: 'Кислотный стресс', level: 'warn' };
    if (osmStressOf(s.osm) > 0.25) return { label: 'Гиперосмос', level: 'warn' };
    if (glu < 30) return { label: 'Стационарная фаза', level: 'info' };
    if (s.ethanolInhib > 0.3) return { label: 'Рост угнетён этанолом', level: 'warn' };
    if (s.cnBlock > 0.6) return { label: 'Брожение (дыхание заблокировано)', level: 'info' };
    return { label: 'Активное брожение', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const glu = (s.medium.glucose || 0) / 1000;
    const eth = (s.medium.ethanol || 0) / 1000;
    return [
      { key: 'viability', label: 'Живая доля популяции', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'biomass', label: 'Биомасса', value: s.biomass, unit: 'г/л', digits: 2, pct: pctOf(s.biomass, 0, X_MAX), level: 'ok' },
      { key: 'glucose', label: 'Глюкоза среды', value: glu, unit: 'мМ', digits: 1, pct: pctOf(glu, 0, 60), level: glu < 0.1 ? 'warn' : 'ok' },
      { key: 'ethanol', label: 'Этанол (продукт брожения)', value: eth, unit: 'мМ', digits: 0, pct: pctOf(eth, 0, 1500),
        level: eth > 900 ? 'bad' : eth > 250 ? 'warn' : 'ok' },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5), level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 2, 8), level: s.pH < 3.0 ? 'bad' : s.pH < 4.0 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 3000), level: s.osm > 2000 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Живая доля', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'biomass', label: 'Биомасса', value: s.biomass * s.viability, unit: 'г/л', digits: 2, domain: [0, X_MAX] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'ethanol', label: 'Этанол', value: (s.medium.ethanol || 0) / 1000, unit: 'мМ', digits: 0, domain: [0, 1500] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Все дрожжевые клетки погибли'); return out; }
    const m = s.medium;
    if (s.mu > 0.001 && (m.glucose || 0) > 10) out.push(`Брожение (эффект Кребтри): μ = ${s.mu.toFixed(4)} мин⁻¹, этанол синтезируется из глюкозы`);
    if (s.ethanolInhib > 0.03) out.push(`Этанол ${((m.ethanol || 0) / 1000).toFixed(0)} мМ ингибирует рост на ${Math.round(s.ethanolInhib * 100)}%`);
    if ((m.ethanol || 0) > 900000) out.push('Этанол > 0,9 М: повреждает мембраны, гибель клеток');
    if (s.cnBlock > 0.05) out.push('Цианид: дыхание заблокировано, АТФ даёт брожение');
    if ((m.h2o2 || 0) > 1) out.push('Каталаза расщепляет H₂O₂ (умеренная мощность)');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if ((m.ampicillin || 0) > 1) out.push('Ампициллин: мишени нет (хитиновая стенка) — избирательная токсичность');
    if ((m.streptomycin || 0) > 1) out.push('Стрептомицин не действует на 80S-рибосомы эукариот — избирательная токсичность аминогликозидов');
    if (pHStressOf(s.pH) > 0.05) out.push(`Кислотный стресс (pH ${s.pH.toFixed(2)})`);
    if (osmStressOf(s.osm) > 0.05) out.push(`Гиперосмос ${Math.round(s.osm)} мОсм/л`);
    out.push(...protectiveNotes(s));
    return out;
  },
};
