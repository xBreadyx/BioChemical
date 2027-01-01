/**
 * Кишечная палочка Escherichia coli (периодическая культура).
 * Механизмы: рост на глюкозе (Моно), синтез пептидогликана (мишень ампициллина),
 * дыхательная цепь (цианид → переключение на брожение), каталаза, солевой и кислотный стресс.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, levelBelow, oxStress, cadmiumLoad, protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock,
  heavyMetalEq, fluorideTox,
} from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';

const MU_MAX = 0.035; // мин⁻¹ (удвоение ≈ 20 мин)
const KS = 200; // мкМ глюкозы
const K_CAP = 2.0; // максимальная биомасса, OD₆₀₀
const Y_GLU = 1050; // мкМ глюкозы на 1 OD биомассы

const pHStressOf = (pH) => clamp((5.2 - pH) / 1.0, 0, 1);
const osmStressOf = (osm) => clamp((osm - 650) / 900, 0, 1);

export const bacteria = {
  id: 'bacteria',

  createState() {
    return {
      medium: { glucose: 2000 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      biomass: 0.1,
      viability: 1,
      dead: false,
      mu: 0,
      ampOcc: 0,
      strepOcc: 0,
      doxyOcc: 0,
      blac: 0, // индуцибельная β-лактамаза AmpC (0…1)
      cnBlock: 0,
      growthActivity: 0,
      growthInhib: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const glu = m.glucose || 0;
    const amp = m.ampicillin || 0;
    const cn = m.cyanide || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const eth = m.ethanol || 0;
    const nacl = m.nacl || 0;
    const occ = drugOccupancy(m); // стрептомицин ингибирует 30S-рибосомы

    const pH = cellPH(s, 15000);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    decayMedium(s, 'ampicillin', 0.002 + 0.04 * (s.blac || 0), dt); // медленный гидролиз β-лактама; AmpC ускоряет его
    // Суб-ингибирующие концентрации ампициллина индуцируют β-лактамазу (при высоких дозах индукция подавлена).
    // После индукции (blac > 0,12) экспрессия AmpC становится устойчивой (положительная обратная связь).
    const blacInd = hill(amp, 0.05, 1) * (1 - hill(amp, 1, 2));
    const blacTarget = (s.blac || 0) > 0.12 ? Math.max(0.88, 0.9 * blacInd) : 0.9 * blacInd;
    s.blac = lowPass(s.blac, blacTarget, 0.03, dt);
    const ampFree = amp / (1 + 60 * (s.blac || 0)); // β-лактамаза гидролизует ампициллин до связывания с PBP
    s.ampOcc = hill(ampFree, 3, 2);
    s.strepOcc = occ.strep;
    s.doxyOcc = occ.doxy; // доксициклин — бактериостатик (30S-рибосома)
    s.cnBlock = cyanideBlock(m);

    const pHStress = pHStressOf(pH);
    const osmS = osmStressOf(osm);
    const ethInhib = hill(eth, 400000, 1.5);
    const ox = oxStress(s.ros);
    s.growthInhib = ethInhib;

    // Энергетика: дыхание + брожение (25% мощности при блокаде цианидом)
    const gluOK = clamp(glu / 150, 0, 1);
    const capacity = (0.25 + 0.75 * (1 - s.cnBlock)) * (0.15 + 0.85 * gluOK) * (1 - 0.5 * pHStress) * (1 - 0.6 * fluorideTox(s));
    s.atp = clamp(s.atp + 0.3 * (Math.min(1, capacity) - s.atp) * dt, 0.05, 1.3);
    const atpFactor = clamp((s.atp - 0.15) / 0.55, 0, 1);

    // Рост (уравнение Моно + логистическое ограничение)
    const substrate = glu > 1 ? glu / (KS + glu) : 0;
    const mu = MU_MAX * substrate * Math.max(0, 1 - s.biomass / K_CAP)
      * atpFactor * (1 - 0.95 * ethInhib) * (1 - 0.9 * occ.strep) * (1 - 0.9 * occ.doxy) * (1 - 0.85 * osmS) * (1 - pHStress) * (1 - 0.4 * ox)
      * (1 - 0.7 * hill(m.hypochlorite || 0, 150, 1)); // гипохлорит окисляет белки и подавляет рост
    s.mu = mu;
    s.growthActivity = clamp(mu / MU_MAX, 0, 1);

    if (!s.dead) {
      // Потребление глюкозы: на прирост биомассы + поддержание
      const consumed = (mu * s.biomass * s.viability * Y_GLU + 0.6 * s.biomass) * dt;
      m.glucose = Math.max(0, glu - consumed);
      s.biomass = clamp(s.biomass + mu * s.biomass * s.viability * dt, 0, K_CAP);
    }

    // Каталаза, ROS, глутатион
    catalaseClear(s, dt, 1200, 200);
    const cdLoad = cadmiumLoad(s, dt, 0.0008, 0.0004);
    const sup = protectiveSupport(s, dt);
    const rosIn = 0.012
      + 0.0005 * h2o2 * (1.2 - 0.3 * s.gsh)
      + 0.0008 * cd * cdLoad
      + 0.02 * s.cnBlock
      + 0.03 * pHStress
      + 0.02 * osmS
      + 0.01 * ethInhib
      + proOxidantLoad(s);
    s.ros = clamp(s.ros + (rosIn - 0.32 * s.ros * (0.5 + 0.5 * s.gsh) * (1 + sup.scavenge)) * dt, 0.01, 3);

    // Лизис: β-лактам действует только на растущие клетки, аминогликозид (стрептомицин) убивает бактерии концентрационно-зависимо
    const oxNow = oxStress(s.ros);
    const ampLysis = 0.28 * s.ampOcc * s.growthActivity;
    const lysis = ampLysis
      + 0.1 * occ.strep
      + 0.07 * oxNow
      + 0.04 * clamp((4.7 - pH) / 0.8, 0, 1)
      + 0.025 * hill(eth, 700000, 2)
      + 0.03 * clamp((0.2 - s.atp) / 0.15, 0, 1)
      + 0.01 * hill(cd, 80, 2)
      + 0.05 * hill(m.hypochlorite || 0, 200, 1); // HOCl: окислительная гибель (дезинфекция)
    const heal = 0.02 * (1 - clamp(lysis / 0.02, 0, 1));
    if (!s.dead) {
      s.viability = clamp(s.viability + (-lysis * s.viability + heal * (1 - s.viability)) * dt, 0, 1);
      if (s.viability < 0.02) { s.viability = 0; s.dead = true; }
    }

    // События
    ctx.flag('amp', s.ampOcc > 0.3 && s.growthActivity > 0.15 && !s.dead, 'Ампициллин блокирует синтез пептидогликана в растущих клетках → осмотический лизис', 'danger');
    ctx.flag('persist', s.ampOcc > 0.3 && s.growthActivity <= 0.05 && !s.dead && (m.glucose || 0) < 100, 'Клетки не делятся — β-лактам не действует (персистеры)', 'info');
    ctx.flag('strep', occ.strep > 0.2 && s.viability >= 0.9 && !s.dead, 'Стрептомицин связывает 30S-рибосомы: синтез белка нарушен, рост остановлен', 'warn');
    ctx.flag('strepKill', occ.strep > 0.2 && s.viability < 0.9 && !s.dead, 'Стрептомицин действует бактерицидно: гибель клеток E. coli', 'danger');
    ctx.flag('doxy', occ.doxy > 0.25 && s.viability > 0.5 && !s.dead, 'Доксициклин связывает 30S-рибосомы: синтез белка подавлен, рост остановлен (бактериостатик)', 'info');
    ctx.flag('blac', (s.blac || 0) > 0.2 && !s.dead, `Индуцибельная β-лактамаза AmpC активна на ${Math.round((s.blac || 0) * 100)} %: ампициллин гидролизуется быстрее, устойчивость растёт`, 'warn');
    ctx.flag('blacFail', (m.ampicillin || 0) > 0.2 && (s.blac || 0) > 0.2 && s.ampOcc < 0.2 && s.growthActivity > 0.15 && !s.dead, 'β-лактамаза защищает бактерии: ампициллин не лизирует растущую культуру (устойчивость)', 'danger');
    ctx.flag('cn', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) <= (m.cyanide || 0) && !s.dead, 'Цианид блокирует дыхание: E. coli переходит на брожение (АТФ хватает лишь на поддержание)', 'warn');
    ctx.flag('h2s', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) > (m.cyanide || 0) && !s.dead, 'Сероводород блокирует дыхание: E. coli переходит на брожение', 'warn');
    ctx.flag('hypo', hill(m.hypochlorite || 0, 100, 1) > 0.3 && !s.dead, 'Гипохлорит окисляет белки и липиды бактерии: быстрая гибель (дезинфекция)', 'danger');
    ctx.flag('cn-off', s.cnBlock < 0.2 && s.atp > 0.8 && !s.dead && s._cnWas, 'Дыхание восстановлено — рост возобновился', 'good');
    ctx.flag('acid', pH < 5.0 && !s.dead, `Кислотный стресс (pH ${pH.toFixed(2)}): рост остановлен`, 'warn');
    ctx.flag('acidbad', pH < 4.2 && !s.dead, 'Сильный ацидоз: денатурация белков и гибель E. coli', 'danger');
    ctx.flag('salt', osmS > 0.3 && !s.dead, 'Солевой стресс: гиперосмос сжимает клетку, рост угнетён', 'warn');
    ctx.flag('ox', s.ros > 0.6 && !s.dead, 'Окислительный стресс: каталаза не справляется с потоком H₂O₂', 'warn');
    ctx.flag('cd', cd > 5 && !s.dead, 'Тяжёлые металлы (Cd/Pb/Hg/As) повреждают белки и мембраны бактерии', 'warn');
    ctx.flag('eth', ethInhib > 0.3 && !s.dead, 'Этанол разжижает мембрану и ингибирует рост', 'warn');
    ctx.flag('starve', (m.glucose || 0) < 30 && !s.dead, 'Глюкоза исчерпана: стационарная фаза', 'info');
    ctx.flag('dead', s.dead, 'Популяция бактерий лизирована', 'danger');
    s._cnWas = s.cnBlock > 0.6;
  },

  status(s) {
    const glu = s.medium.glucose || 0;
    if (s.dead || s.viability < 0.05) return { label: 'Популяция лизирована', level: 'dead' };
    if (0.28 * s.ampOcc * s.growthActivity > 0.05) return { label: 'Лизис под действием антибиотика', level: 'danger' };
    if (s.strepOcc > 0.3 && s.viability < 0.92) return { label: 'Гибель под действием стрептомицина', level: 'danger' };
    if (s.viability < 0.6) return { label: 'Гибель популяции', level: 'danger' };
    if (s.viability < 0.9) return { label: 'Повреждение клеток', level: 'warn' };
    if (s.doxyOcc > 0.35 && s.viability >= 0.75) return { label: 'Рост угнетён доксициклином', level: 'warn' };
    if ((s.blac || 0) > 0.18 && s.ampOcc < 0.2 && ((s.medium.ampicillin || 0) > 0.2)) return { label: 'Устойчивость к β-лактаму', level: 'warn' };
    if (s.cnBlock > 0.5) return { label: 'Дыхание заблокировано', level: 'warn' };
    if (glu < 30) return { label: 'Стационарная фаза', level: 'info' };
    if (s.atp < 0.5) return { label: 'Энергетический стресс', level: 'warn' };
    if (pHStressOf(s.pH) > 0.4) return { label: 'Кислотный стресс', level: 'warn' };
    if (osmStressOf(s.osm) > 0.3) return { label: 'Солевой стресс', level: 'warn' };
    if (s.ros > 0.6) return { label: 'Оксидативный стресс', level: 'warn' };
    if (s.growthInhib > 0.3) return { label: 'Рост угнетён этанолом', level: 'warn' };
    return { label: 'Активный рост', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const glu = (s.medium.glucose || 0) / 1000;
    const live = s.biomass * s.viability;
    return [
      { key: 'viability', label: 'Живая доля популяции', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'biomass', label: 'Биомасса (OD₆₀₀)', value: s.biomass, unit: 'ед.', digits: 2, pct: pctOf(s.biomass, 0, K_CAP), level: 'ok' },
      { key: 'live', label: 'Живая биомасса', value: live, unit: 'ед.', digits: 2, pct: pctOf(live, 0, K_CAP), level: 'ok' },
      { key: 'glucose', label: 'Глюкоза среды', value: glu, unit: 'мМ', digits: 2, pct: pctOf(glu, 0, 10), level: glu < 0.05 ? 'warn' : 'ok' },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5), level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 3, 8), level: s.pH < 4.6 ? 'bad' : s.pH < 5.4 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 1500), level: s.osm > 1000 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Живая доля', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'biomass', label: 'Биомасса', value: s.biomass * s.viability, unit: 'OD₆₀₀', digits: 2, domain: [0, 2] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'glucose', label: 'Глюкоза', value: (s.medium.glucose || 0) / 1000, unit: 'мМ', digits: 2, domain: [0, 10] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Все клетки лизированы'); return out; }
    const m = s.medium;
    if ((m.glucose || 0) > 10) out.push(`Рост на глюкозе: μ = ${s.mu.toFixed(3)} мин⁻¹ (${Math.round((s.mu / MU_MAX) * 100)}% от максимума)`);
    if (s.ampOcc > 0.05) {
      out.push(s.growthActivity > 0.1
        ? `Ампициллин связывает PBP (${Math.round(s.ampOcc * 100)}%): растущие клетки лизируются`
        : 'Ампициллин присутствует, но клетки не делятся — защита персистеров');
    }
    if (s.cnBlock > 0.05) out.push(`${(m.hydrogen_sulfide || 0) > (m.cyanide || 0) ? 'Сероводород' : 'Цианид'} блокирует цитохромоксидазу (${Math.round(s.cnBlock * 100)}%) → брожение, низкий выход АТФ`);
    if ((m.h2o2 || 0) > 1) out.push('Каталаза расщепляет H₂O₂ (защита работает до насыщения фермента)');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if (pHStressOf(s.pH) > 0.05) out.push(`Кислотный стресс (pH ${s.pH.toFixed(2)}) — pH-гомеостаз нарушен`);
    if (osmStressOf(s.osm) > 0.05) out.push(`Гиперосмос ${Math.round(s.osm)} мОсм/л: клетка обезвожена, рост замедлен`);
    if (s.growthInhib > 0.05) out.push(`Этанол ${(s.growthInhib * 100).toFixed(0)}% ингибирования роста`);
    if (hill(m.ttx || 0, 0.02, 1) > 0.5) out.push('TTX не действует: у бактерий нет потенциал-зависимых Na⁺-каналов');
    if ((m.lps || 0) > 0.05) out.push('ЛПС — компонент клеточной стенки грамотрицательных бактерий; на рост E. coli не влияет');
    if ((s.blac || 0) > 0.05) out.push(`Индуцибельная β-лактамаза AmpC: активность ${Math.round((s.blac || 0) * 100)} % — ампициллин гидролизуется, его эффективная концентрация снижена в ${(1 + 15 * (s.blac || 0)).toFixed(1)} раза`);
    out.push(...drugNotes(s, 'bacteria'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
