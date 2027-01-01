/**
 * Иммунная клетка — макрофаг (врождённый иммунитет).
 * ЛПС → TLR4 → NF-κB: активация, провоспалительные цитокины (TNF-α, IL-6, IL-1β), респираторный взрыв (ROS),
 * фагоцитоз и деградация ЛПС. Кортизол (глюкокортикоидный рецептор) и этанол подавляют NF-κB;
 * высокая концентрация кортизола запускает апоптоз. Цианид и H₂O₂ действуют на энергетику и ROS.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, updateViability, levelBelow, osmStress, oxStress, cadmiumLoad,
  protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock, heavyMetalEq, fluorideTox,
} from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';

export const immune = {
  id: 'immune',

  createState() {
    return {
      medium: { glucose: 2000 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      viability: 1,
      dead: false,
      activation: 0,
      cytokines: 0,
      phagocytosis: 0.12,
      apoptosis: 0,
      pH: 7.4,
      osm: 300,
      lpsOcc: 0,
      cortOcc: 0,
      ethSupp: 0,
      cnBlock: 0,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const lps = m.lps || 0;
    const cort = m.cortisol || 0;
    const eth = m.ethanol || 0;
    const his = m.histamine || 0;
    const lor = m.loratadine || 0;
    const nic = m.nicotine || 0;
    const zn = m.zinc || 0;
    const fe = m.iron || 0;
    const va = m.vitamin_a || 0;
    const vd = m.vitamin_d || 0;
    const cn = m.cyanide || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const glu = m.glucose || 0;
    const occ = drugOccupancy(m); // аспирин ингибирует ЦОГ

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    // Стабильность и инактивация медиаторов
    decayMedium(s, 'lps', 0.004, dt);
    decayMedium(s, 'histamine', 0.06, dt);
    decayMedium(s, 'cortisol', 0.004, dt);
    decayMedium(s, 'loratadine', 0.002, dt);
    decayMedium(s, 'nicotine', 0.004, dt);

    s.lpsOcc = hill(lps, 0.03, 1.3);
    s.cortOcc = hill(cort, 0.03, 1);
    s.ethSupp = hill(eth, 40000, 1.2);
    s.cnBlock = cyanideBlock(m);
    const nicOcc = hill(nic, 0.3, 1);
    const znDrive = hill(zn, 30, 1) * (1 - hill(zn, 400, 2)); // цинк: поддержка функций макрофага
    const feDrive = hill(fe, 20, 1) * (1 - hill(fe, 300, 2)); // железо: кофактор для респираторного взрыва
    const vaDrive = hill(va, 3, 1) * (1 - hill(va, 60, 2)); // витамин A: барьер и фагоцитоз
    const vdDrive = hill(vd, 0.01, 1) * (1 - hill(vd, 0.2, 2)); // витамин D: VDR, антимикробная защита

    const pHStress = clamp((6.3 - pH) / 0.9, 0, 1);
    const acidSupp = clamp((7.15 - pH) / 0.6, 0, 1);
    const osmS = osmStress(osm);

    // Активация TLR4 → NF-κB; кортизол, этанол, ацидоз и никотин (α7-рецепторы) подавляют
    const actTarget = clamp(s.lpsOcc * (1 - 0.75 * s.cortOcc) * (1 - 0.5 * s.ethSupp) * (1 - 0.4 * acidSupp) * (1 - 0.45 * nicOcc) * (1 + 0.2 * znDrive) * (1 + 0.15 * vaDrive) * (1 + 0.1 * vdDrive), 0, 1);
    s.activation = lowPass(s.activation, actTarget, 0.35, dt);

    // Фагоцитоз: базальный + активация + хемотаксис под действием гистамина + поддержка цинка и витаминов A/D
    const phagTarget = clamp(0.12 + 0.75 * s.activation + 0.06 * hill(his, 1, 1) * (1 - 0.5 * s.cortOcc) + 0.1 * znDrive + 0.08 * vaDrive + 0.08 * vdDrive, 0, 1);
    s.phagocytosis = lowPass(s.phagocytosis, phagTarget, 0.25, dt);
    if (!s.dead) decayMedium(s, 'lps', 0.004 + 0.03 * s.phagocytosis, dt); // поглощение и деградация ЛПС

    // Провоспалительные цитокины; аспирин (блокада ЦОГ) ослабляет простагландиновое усиление воспаления
    const cytoProd = 5 * s.activation * (1 - 0.78 * s.cortOcc) * (1 - 0.5 * s.ethSupp) * (1 - 0.35 * occ.asa);
    if (!s.dead) s.cytokines = clamp(s.cytokines + (cytoProd - 0.05 * s.cytokines) * dt, 0, 150);
    else s.cytokines = lowPass(s.cytokines, 0, 0.02, dt);

    // Апоптоз при высокой концентрации глюкокортикоида
    const apopDrive = clamp((cort - 1) / 9, 0, 1);
    s.apoptosis = lowPass(s.apoptosis, apopDrive, 0.05, dt);

    // Энергетика
    const gluOK = clamp(glu / 500, 0, 1);
    const demand = 1 + 0.5 * s.activation + 1.5 * s.apoptosis;
    const etcCap = 1 - 0.97 * s.cnBlock;
    const cap = 1.5 * (0.98 * etcCap + 0.02) * (0.3 + 0.7 * gluOK) * (1 - 0.4 * pHStress) * (1 - 0.5 * s.apoptosis) * (1 - 0.5 * fluorideTox(s));
    const prod = Math.min(demand, cap);
    if (!s.dead) s.atp = clamp(s.atp + 0.3 * (prod - demand * s.atp) * dt, 0, 1.4);
    else s.atp = lowPass(s.atp, 0, 0.5, dt);

    // Каталаза, ROS (респираторный взрыв), глутатион
    catalaseClear(s, dt, 500, 200);
    const cdLoad = cadmiumLoad(s, dt, 0.0008, 0.0004);
    const sup = protectiveSupport(s, dt);
    const burst = 0.26 * s.activation * (1 - 0.45 * s.cortOcc) * (1 - 0.35 * s.ethSupp) * (1 - 0.6 * s.apoptosis) * (1 + 0.25 * znDrive + 0.25 * feDrive + 0.2 * vdDrive);
    const rosIn = 0.02
      + burst
      + 0.0005 * h2o2 * (1.2 - 0.3 * s.gsh)
      + 0.0008 * cd * cdLoad
      + 0.03 * s.cnBlock
      + proOxidantLoad(s);
    const rosOut = 0.45 * s.ros * (0.65 + 0.35 * s.gsh + 0.6 * s.activation) * (1 + sup.scavenge);
    s.ros = clamp(s.ros + (rosIn - rosOut) * dt, 0.01, 3);

    // Повреждение и гибель
    const ox = oxStress(s.ros);
    const lowATP = clamp((0.6 - s.atp) / 0.5, 0, 1);
    const collapse = clamp((0.18 - s.atp) / 0.15, 0, 1);
    const stress = clamp(0.45 * ox + 0.55 * lowATP + 0.45 * collapse + 0.4 * pHStress + 0.3 * osmS + 0.6 * s.apoptosis, 0, 1);
    const justDied = updateViability(s, dt, stress, 0.02, 0.15);

    // События
    ctx.flag('lps', s.lpsOcc > 0.3 && s.cortOcc < 0.3 && !s.dead, 'ЛПС распознан TLR4 → NF-κB: макрофаг активируется', 'info');
    ctx.flag('phag', s.phagocytosis > 0.6 && !s.dead, 'Фагоцитоз активирован: ЛПС поглощается и деградирует в лизосомах', 'info');
    ctx.flag('cyto', s.cytokines > 40 && s.cytokines <= 75 && !s.dead, 'Секреция провоспалительных цитокинов: TNF-α, IL-6, IL-1β', 'warn');
    ctx.flag('storm', s.cytokines > 75 && !s.dead, 'Цитокиновый шторм: избыток цитокинов повреждает эндотелий и ткани', 'danger');
    ctx.flag('cort', s.cortOcc > 0.3 && (s.activation > 0.08 || s.lpsOcc > 0.05) && !s.dead, 'Кортизол подавляет NF-κB: синтез цитокинов и респираторный взрыв снижаются', 'info');
    ctx.flag('asa', occ.asa > 0.15 && (s.lpsOcc > 0.05 || s.cytokines > 5) && !s.dead, 'Аспирин ингибирует циклооксигеназу: синтез простагландинов и цитокинов снижается', 'info');
    ctx.flag('apop', s.apoptosis > 0.25 && !s.dead, 'Глюкокортикоид-индуцированный апоптоз иммунной клетки', 'danger');
    ctx.flag('eth', s.ethSupp > 0.3 && s.lpsOcc > 0.05 && !s.dead, 'Этанол подавляет активацию макрофага — иммуносупрессия', 'warn');
    ctx.flag('zn', znDrive > 0.3 && (s.lpsOcc > 0.05 || s.activation > 0.1) && !s.dead, 'Цинк поддерживает активацию, фагоцитоз и респираторный взрыв макрофага', 'info');
    ctx.flag('nic', nicOcc > 0.4 && (s.lpsOcc > 0.05 || s.activation > 0.1) && !s.dead, 'Никотин через α7-н-холинорецепторы подавляет воспалительный ответ макрофага', 'info');
    ctx.flag('acid', acidSupp > 0.2 && !s.dead, 'Ацидоз угнетает функции макрофага', 'warn');
    ctx.flag('cn', s.cnBlock > 0.6 && !s.dead, 'Цианид блокирует дыхательную цепь макрофага: АТФ падает', 'danger');
    ctx.flag('ox', s.ros > 0.6 && !s.dead, 'Окислительный стресс: ROS повреждают мембраны макрофага', 'warn');
    ctx.flag('h2o2', h2o2 > 50 && !s.dead, 'Каталаза макрофага расщепляет H₂O₂', 'info');
    ctx.flag('cd', cd > 5 && !s.dead, 'Cd²⁺ связывает глутатион; индуцируется металлотионеин', 'warn');
    ctx.flag('dead', justDied, 'Иммунная клетка погибла (апоптоз / некроз)', 'danger');
  },

  status(s) {
    if (s.dead) return { label: 'Гибель клетки', level: 'dead' };
    if (s.apoptosis > 0.3) return { label: 'Апоптоз', level: 'danger' };
    if (s.viability < 0.6) return { label: 'Тяжёлое повреждение', level: 'danger' };
    if (s.atp < 0.4) return { label: 'Энергодефицит', level: 'danger' };
    if (s.cytokines > 75) return { label: 'Цитокиновый шторм', level: 'danger' };
    if (s.viability < 0.88 || s.atp < 0.65) return { label: 'Стресс', level: 'warn' };
    if (s.activation > 0.5 && (s.cortOcc > 0.3 || s.ethSupp > 0.3)) return { label: 'Активация подавлена', level: 'info' };
    if (s.activation > 0.45) return { label: 'Активирован (M1)', level: 'info' };
    if (s.cytokines > 15) return { label: 'Секреция цитокинов', level: 'info' };
    return { label: 'Покой', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    return [
      { key: 'viability', label: 'Жизнеспособность', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'cytokines', label: 'Провоспалительные цитокины', value: s.cytokines, unit: 'отн. ед.', digits: 0, pct: pctOf(s.cytokines, 0, 120),
        level: s.cytokines > 75 ? 'bad' : s.cytokines > 40 ? 'warn' : 'ok' },
      { key: 'activation', label: 'Активация (TLR4 → NF-κB)', value: s.activation * 100, unit: '%', digits: 0, pct: s.activation * 100, level: 'ok' },
      { key: 'phagocytosis', label: 'Фагоцитарная активность', value: s.phagocytosis * 100, unit: '%', digits: 0, pct: s.phagocytosis * 100, level: 'ok' },
      { key: 'ros', label: 'ROS (респираторный взрыв)', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.2),
        level: s.ros > 0.8 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'apoptosis', label: 'Апоптоз', value: s.apoptosis * 100, unit: '%', digits: 0, pct: pctOf(s.apoptosis, 0, 1),
        level: s.apoptosis > 0.3 ? 'bad' : s.apoptosis > 0.1 ? 'warn' : 'ok' },
      { key: 'gsh', label: 'Глутатион (GSH)', value: s.gsh * 100, unit: '%', digits: 0, pct: s.gsh * 100, level: levelBelow(s.gsh * 100, 30, 60) },
      { key: 'lps', label: 'ЛПС в среде', value: (s.medium.lps || 0), unit: 'мкМ', digits: 3, pct: pctOf((s.medium.lps || 0), 0, 1.5), level: 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 5, 8), level: s.pH < 6.5 ? 'bad' : s.pH < 7.0 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 150, 700), level: Math.abs(s.osm - 300) > 120 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Жизнеспособность', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'cytokines', label: 'Цитокины', value: s.cytokines, unit: 'отн. ед.', digits: 0, domain: [0, 120] },
      { key: 'activation', label: 'Активация', value: s.activation * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'ros', label: 'ROS', value: s.ros, unit: 'отн. ед.', digits: 2, domain: [0, 1.2] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Иммунная клетка погибла — иммунный ответ прекращён'); return out; }
    const m = s.medium;
    const znDrive = hill(m.zinc || 0, 30, 1) * (1 - hill(m.zinc || 0, 400, 2));
    const feDrive = hill(m.iron || 0, 20, 1) * (1 - hill(m.iron || 0, 300, 2));
    const vaDrive = hill(m.vitamin_a || 0, 3, 1) * (1 - hill(m.vitamin_a || 0, 60, 2));
    const vdDrive = hill(m.vitamin_d || 0, 0.01, 1) * (1 - hill(m.vitamin_d || 0, 0.2, 2));
    if (s.lpsOcc > 0.03) out.push(`ЛПС → TLR4 (${Math.round(s.lpsOcc * 100)}%): NF-κB запускает транскрипцию цитокинов`);
    if (s.activation > 0.05) out.push(`Активация макрофага ${Math.round(s.activation * 100)}%: фагоцитоз ${Math.round(s.phagocytosis * 100)}%`);
    if ((m.lps || 0) > 0.0005) out.push('Фагоцитоз: ЛПС поглощается и деградирует в лизосомах');
    if (s.cytokines > 2) out.push(`Секреция TNF-α, IL-6, IL-1β (${Math.round(s.cytokines)} отн. ед.)`);
    if (s.cytokines > 75) out.push('Цитокиновый шторм: избыток цитокинов повреждает эндотелий и ткани');
    if (s.ros > 0.25) out.push(`NADPH-оксидаза: респираторный взрыв (ROS ${s.ros.toFixed(2)} отн. ед.)`);
    if (s.cortOcc > 0.05) out.push(`Кортизол → глюкокортикоидный рецептор (${Math.round(s.cortOcc * 100)}%): подавление NF-κB, ↓ цитокины на ~${Math.round(78 * s.cortOcc)}%`);
    if (s.apoptosis > 0.05) out.push(`Глюкокортикоид-индуцированный апоптоз (${Math.round(s.apoptosis * 100)}%)`);
    if (s.ethSupp > 0.05) out.push(`Этанол подавляет активацию макрофага и продукцию цитокинов (${Math.round(s.ethSupp * 100)}%)`);
    if (s.cnBlock > 0.05) out.push(`Цианид ингибирует дыхательную цепь (${Math.round(s.cnBlock * 100)}%) — АТФ падает`);
    if ((m.h2o2 || 0) > 1) out.push('Каталаза макрофага расщепляет H₂O₂ (умеренная мощность)');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if (hill(m.histamine || 0, 1, 1) > 0.05) out.push('Гистамин: хемотаксис макрофага к очагу воспаления');
    if ((m.loratadine || 0) > 0.05) out.push('Лоратадин (блокатор H1): на TLR4-путь и активацию макрофага не действует');
    if (clamp((7.15 - s.pH) / 0.6, 0, 1) > 0.15) out.push('Ацидоз угнетает активацию макрофага');
    if (hill(m.nicotine || 0, 0.3, 1) > 0.03) out.push(`Никотин → α7-н-холинорецепторы (${Math.round(hill(m.nicotine || 0, 0.3, 1) * 100)}%): холинергическое подавление воспаления`);
    if (znDrive > 0.05) out.push(`Цинк: поддержка Cu/Zn-СОД, активации и фагоцитоза (эффект ${Math.round(znDrive * 100)}%)`);
    if (feDrive > 0.05) out.push(`Железо: необходимо для респираторного взрыва (эффект ${Math.round(feDrive * 100)}%)`);
    if (vaDrive > 0.05) out.push(`Витамин A: поддержка барьера, фагоцитоза и активации макрофага (эффект ${Math.round(vaDrive * 100)}%)`);
    if (vdDrive > 0.05) out.push(`Витамин D (VDR): поддержка фагоцитоза и респираторного взрыва (эффект ${Math.round(vdDrive * 100)}%)`);
    out.push(...drugNotes(s, 'immune'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
