/**
 * Нейрон (модель in vitro).
 * Ключевые механизмы: н-холинорецепторы (АХ), Na⁺-каналы (TTX), аденозиновые A₁-рецепторы (кофеин),
 * ацетилхолинэстераза, цитохром-c-оксидаза (цианид), окислительный стресс.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, updateViability, levelBelow, osmStress, oxStress, cadmiumLoad,
  protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock, heavyMetalEq, fluorideTox, oxalateTox, etcBlockAgent,
} from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';
import { interactionMods, interactionNotes } from '../interactions.js';

export const neuron = {
  id: 'neuron',

  createState() {
    return {
      medium: { glucose: 5500 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      activity: 0.08,
      excitotox: 0,
      viability: 1,
      dead: false,
      wasBlocked: false,
      occACh: 0,
      blockNa: 0,
      cafOcc: 0,
      cnBlock: 0,
      morOcc: 0, // агонизм μ-опиоидных рецепторов (после вытеснения налоксоном)
      morSed: 0, // глубокое опиоидное угнетение (передозировка)
      strOcc: 0, // блокада глициновых рецепторов стрихнином
      ammOcc: 0, // аммиачная нагрузка (истощение α-кетоглутарата)
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const ach = m.acetylcholine || 0;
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
    const occ = drugOccupancy(m); // диазепам (GABA_A), верапамил (Ca²⁺-каналы), аспирин (разобщение дыхательной цепи)
    const im = interactionMods(m); // этанол × диазепам, кофеин × диазепам

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;

    // Ацетилхолинэстераза гидролизует АХ (t½ ≈ 1,5 мин); никотин АХЭ не разрушает;
    // параоксон фосфорилирует АХЭ, пралидоксим реактивирует фермент
    decayMedium(s, 'acetylcholine', 0.45 * (1 - 0.97 * occ.acheBlock), dt);
    decayMedium(s, 'nicotine', 0.004, dt);
    decayMedium(s, 'dmsa', 0.05, dt); // DMSA выводится почками (t½ ≈ 14 мин в камере)
    decayMedium(s, 'hypochlorite', 0.012, dt); // HOCl расходуется на окисление тиолов
    decayMedium(s, 'hydrogen_sulfide', 0.005, dt); // H₂S улетучивается и окисляется
    s.occACh = hill(ach, 2.0, 1.5);
    s.blockNa = hill(ttx, 0.02, 1);
    s.cafOcc = hill(caf, 25, 1);
    s.cnBlock = cyanideBlock(m);
    const ethSed = hill(eth, 30000, 1.2);
    const nicOcc = hill(nic, 0.3, 1);
    const mgS = hill(mg, 1500, 1); // > 1.5 мМ — блокада NMDA- и кальциевых каналов
    const mgSed = hill(mg, 6000, 1); // высокие дозы — угнетение возбудимости
    const caS = hill(ca, 1500, 1); // кальций: ↑выброс медиатора, ↑эксцитотоксичность
    const kAct = hill(k, 1500, 1); // умеренная гиперкалиемия: деполяризация → ↑возбудимость
    const kBlk = hill(k, 11000, 2); // выраженная гиперкалиемия: деполяризационный блок

    const pHStress = clamp((6.7 - pH) / 0.9, 0, 1);
    const osmS = osmStress(osm);
    const fTox = fluorideTox(s); // фторид ингибирует енолазу гликолиза (ослабляется кальцием)
    const oxTox = oxalateTox(s); // оксалат блокирует гликолиз (ослабляется кальцием)
    const amm = hill(m.ammonia || 0, 800, 1); // аммиак: истощение α-кетоглутарата и энергодефицит
    s.morOcc = occ.mor;
    s.morSed = occ.morHi;
    s.strOcc = occ.str;
    s.ammOcc = amm;

    // Возбудимость: драйв от рецепторов, угнетение этанолом, блокада Na⁺-каналов
    let drive = 0;
    if (!s.dead) {
      drive = (0.08 + 0.9 * s.occACh + 0.25 * s.cafOcc + 0.15 * hill(caf, 250, 1) + 0.14 * hill(his, 1, 1) + 0.95 * nicOcc + 0.1 * caS * (1 - 0.6 * occ.ccb) + 1.1 * occ.acheBlock
        + 1.8 * occ.str + 0.5 * occ.coc + 0.8 * occ.cocHi) // стрихнин снимает глициновое торможение; кокаин блокирует захват моноаминов
        * (1 - 0.85 * ethSed) * (1 - s.blockNa) * (1 - 0.3 * mgSed) * (1 + 0.2 * kAct) * (1 - 0.85 * kBlk)
        * (1 - 0.45 * occ.dz * (1 - im.dzCaf)) * (1 - 0.3 * occ.dzHi) * (1 - 0.5 * im.cnsSyn) // кофеин ослабляет диазепам; этанол + диазепам — аддитивная седация
        * (1 - 0.45 * occ.mor) * (1 - 0.35 * occ.morHi) // морфин: μ-опиоидное торможение (налоксон снимает)
        * (1 - 0.5 * im.morEth) * (1 - 0.55 * im.morDz); // этанол/диазепам + опиоид — аддитивное угнетение ЦНС
    }
    s.activity = lowPass(s.activity, drive, 1.6, dt);

    // Эксцитотоксичность при стойком гипервозбуждении; Mg²⁺ и верапамил блокируют Ca²⁺-зависимое звено, диазепам усиливает торможение
    const exDrive = Math.max(0, s.activity - 0.85) * (1 - 0.65 * mgS) * (1 + 0.35 * caS * (1 - 0.7 * occ.ccb)) * (1 - 0.6 * occ.dz);
    s.excitotox = clamp(
      s.excitotox + (0.3 * exDrive * (1 - s.excitotox) - 0.06 * s.excitotox) * dt * (s.dead ? 0 : 1),
      0, 1,
    );

    // Энергетика: АТФ = ёмкость (дыхательная цепь + гликолиз) против спроса
    const gluOK = clamp(glu / 2000, 0, 1);
    const etcCap = 1 - 0.97 * s.cnBlock;
    const demand = 1 + 0.9 * s.activity + 2.0 * s.excitotox + 1.3 * occ.asaTox + 0.3 * amm + 0.2 * oxTox; // салицилат разобщает дыхательную цепь
    const cap = 1.45 * (0.98 * etcCap + 0.02) * (0.3 + 0.7 * gluOK) * (1 - 0.5 * pHStress) * (1 - 0.35 * occ.asaTox) * (1 - 0.65 * fTox)
      * (1 - 0.75 * oxTox) * (1 - 0.45 * amm);
    const prod = Math.min(demand, cap);
    if (!s.dead) s.atp = clamp(s.atp + 0.3 * (prod - demand * s.atp) * dt, 0, 1.4);
    else s.atp = lowPass(s.atp, 0, 0.5, dt);

    // Каталаза нейрона слабая; H₂O₂ расщепляется медленно
    catalaseClear(s, dt, 20, 300);
    const cdLoad = cadmiumLoad(s, dt);
    const sup = protectiveSupport(s, dt);

    const rosIn = 0.012
      + 0.06 * s.cnBlock
      + 0.05 * Math.max(0, s.activity - 0.7)
      + 0.09 * s.excitotox
      + 0.0006 * h2o2 * (1.2 - 0.4 * s.gsh)
      + 0.00085 * cd * cdLoad
      + 0.006 * hill(eth, 60000, 1.5)
      + 0.03 * hill(lps, 0.2, 1)
      + 0.12 * occ.asaTox
      + 0.06 * amm
      + 0.15 * im.chloram // аммиак + гипохлорит → хлорамины
      + proOxidantLoad(s);
    const rosOut = 0.28 * s.ros * (0.6 + 0.4 * s.gsh) * (1 + sup.scavenge);
    s.ros = clamp(s.ros + (rosIn - rosOut) * dt, 0.01, 3);

    // Повреждение
    const ox = oxStress(s.ros);
    const lowATP = clamp((0.6 - s.atp) / 0.5, 0, 1);
    const collapse = clamp((0.18 - s.atp) / 0.15, 0, 1);
    const stress = clamp(0.45 * ox + 0.55 * lowATP + 0.45 * collapse + 0.45 * pHStress + 0.3 * osmS + 0.65 * s.excitotox, 0, 1);
    const justDied = updateViability(s, dt, stress, 0.02, 0.15);

    // События (по фронтам)
    ctx.flag('ach', s.occACh > 0.4 && s.blockNa < 0.5 && !s.dead, 'Ацетилхолин активирует н-холинорецепторы — нейрон возбуждается', 'info');
    ctx.flag('ttx', s.blockNa > 0.85 && !s.dead, 'Тетродотоксин заблокировал Na⁺-каналы: импульсы не генерируются', 'warn');
    ctx.flag('ttx-off', s.wasBlocked && s.blockNa < 0.3 && s.occACh < 0.1 && !s.dead, 'Блокада Na⁺-каналов снята — возбудимость восстановилась', 'good');
    if (s.blockNa > 0.85 && !s.dead) s.wasBlocked = true;
    else if (s.wasBlocked && s.blockNa < 0.3) s.wasBlocked = false;
    ctx.flag('nic', nicOcc > 0.4 && s.blockNa < 0.5 && !s.dead, 'Никотин стойко активирует н-холинорецепторы (не разрушается АХЭ): нейрон возбуждён', 'info');
    ctx.flag('caf', s.cafOcc > 0.6 && !s.dead, 'Кофеин блокирует аденозиновые A₁-рецепторы — тормозной тонус снят', 'info');
    ctx.flag('mg', mgS > 0.3 && !s.dead, 'Магний блокирует NMDA-рецепторы и кальциевые каналы: снижение возбудимости, нейропротекция', 'info');
    ctx.flag('mgHi', mgSed > 0.4 && !s.dead, 'Высокий Mg²⁺ угнетает нейрон (седативное действие)', 'warn');
    ctx.flag('ca', caS > 0.4 && !s.dead, 'Кальций усиливает выброс медиатора и эксцитотоксичность', 'info');
    ctx.flag('k', kAct > 0.4 && kBlk < 0.3 && !s.dead, 'Калий деполяризует мембрану: возбудимость нейрона растёт', 'info');
    ctx.flag('kHi', kBlk > 0.4 && !s.dead, 'Гиперкалиемия: деполяризационный блок, нейрон теряет возбудимость', 'warn');
    ctx.flag('dz', occ.dz > 0.3 && s.blockNa < 0.5 && !s.dead, 'Диазепам — положительный модулятор GABA_A: тормозное действие растёт, нейрон успокаивается', 'info');
    ctx.flag('dzHi', occ.dzHi > 0.4 && !s.dead, 'Высокая доза диазепама: глубокое угнетение нейрона (седация)', 'warn');
    ctx.flag('ccb', occ.ccb > 0.3 && caS > 0.2 && !s.dead, 'Верапамил блокирует Ca²⁺-каналы: кальций-зависимая эксцитотоксичность ослаблена', 'info');
    ctx.flag('paraxon', occ.acheBlock > 0.25 && !s.dead, `Фосфорорганика ингибирует ацетилхолинэстеразу (${Math.round(occ.acheBlock * 100)} %): ацетилхолин накапливается — холинергический криз`, 'danger');
    ctx.flag('pam', (m.pralidoxime || 0) > 0.5 && (m.paraxon || 0) > 0.001 && occ.acheBlock < 0.3 && !s.dead, 'Пралидоксим реактивировал ацетилхолинэстеразу: холинергический криз снят', 'good');
    ctx.flag('flum', occ.flum > 0.3 && (m.diazepam || 0) > 0.005 && !s.dead, 'Флумазенил вытесняет диазепам из бензодиазепиновых рецепторов GABA_A', 'good');
    ctx.flag('mor', occ.mor > 0.3 && (m.morphine || 0) > 0.002 && !s.dead, `Морфин активирует μ-опиоидные рецепторы (${Math.round(occ.mor * 100)} %): торможение нейрона, анальгезия`, 'info');
    ctx.flag('morHi', occ.morHi > 0.4 && !s.dead, 'Высокая доза опиоида: глубокое угнетение ЦНС (в организме — риск остановки дыхания)', 'warn');
    ctx.flag('nal', occ.nal > 0.3 && (m.morphine || 0) > 0.005 && occ.mor < 0.3 && !s.dead, 'Налоксон вытесняет морфин из μ-опиоидных рецепторов: угнетение ЦНС снято', 'good');
    ctx.flag('hf', fTox > 0.3 && !s.dead, `Фторид ингибирует енолазу гликолиза (${Math.round(fTox * 100)} %): синтез АТФ падает${(m.calcium || 0) > 500 ? '; кальций связывает F⁻ (CaF₂)' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'danger');
    ctx.flag('metal', cd > 5 && !s.dead, `Тяжёлые металлы (Cd/Pb/Hg/As, экв. ${cd.toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)} %, металлотионеин ${Math.round(s.mt * 100)} %${(m.dmsa || 0) > 5 ? '; DMSA хелатирует металлы' : ''}`, (m.dmsa || 0) > 5 ? 'info' : 'warn');
    ctx.flag('asa', occ.asaTox > 0.3 && !s.dead, 'Салицилат разобщает окислительное фосфорилирование: АТФ падает, ROS и кислотность растут', 'warn');
    ctx.flag('ex', s.excitotox > 0.25 && !s.dead, 'Эксцитотоксичность: стойкое гипервозбуждение истощает нейрон', 'warn');
    ctx.flag('str', occ.str > 0.3 && !s.dead, `Стрихнин блокирует глициновые рецепторы (${Math.round(occ.str * 100)} %): тормозное звено выпадает — гипервозбуждение и судороги`, 'danger');
    ctx.flag('strDz', occ.str > 0.3 && occ.dz > 0.3 && s.activity < 0.9 && !s.dead, 'Диазепам усилил GABA-торможение и подавил судороги от стрихнина', 'good');
    ctx.flag('coc', occ.coc > 0.3 && occ.cocHi < 0.4 && !s.dead, `Кокаин блокирует обратный захват моноаминов (${Math.round(occ.coc * 100)} %): возбуждение ЦНС`, 'info');
    ctx.flag('cocHi', occ.cocHi > 0.4 && !s.dead, 'Высокая доза кокаина: судорожный порог снижен, риск эксцитотоксичности', 'danger');
    ctx.flag('oxal', oxTox > 0.3 && !s.dead, `Щавелевая кислота (оксалат) блокирует гликолиз (${Math.round(oxTox * 100)} %): АТФ падает${(m.calcium || 0) > 500 ? '; кальций осаждает оксалат (CaC₂O₄)' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'warn');
    ctx.flag('amm', amm > 0.4 && !s.dead, `Аммиак ${Math.round(m.ammonia || 0)} мкМ: истощение α-кетоглутарата и энергодефицит нейрона`, 'warn');
    ctx.flag('cn', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) <= (m.cyanide || 0) && !s.dead, 'Цианид ингибирует цитохром-c-оксидазу: синтез АТФ падает', 'danger');
    ctx.flag('h2s', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) > (m.cyanide || 0) && !s.dead, 'Сероводород блокирует цитохром-c-оксидазу (как цианид): синтез АТФ падает', 'danger');
    ctx.flag('lowatp', s.atp < 0.35 && !s.dead, 'Дефицит АТФ: Na⁺/K⁺-насос не справляется с нагрузкой', 'danger');
    ctx.flag('ox', s.ros > 0.7 && !s.dead, 'Окислительный стресс: ROS повреждают мембраны и белки', 'warn');
    ctx.flag('acid', pH < 6.4 && !s.dead, `Ацидоз среды (pH ${pH.toFixed(2)}): белки денатурируют`, 'warn');
    ctx.flag('hypo', glu < 1500 && !s.dead, 'Гипогликемия: нейрон остаётся без основного топлива', 'warn');
    ctx.flag('dead', justDied, 'Нейрон погиб', 'danger');
  },

  status(s) {
    if (s.dead) return { label: 'Гибель клетки', level: 'dead' };
    if (s.blockNa > 0.85) return { label: 'Паралич Na⁺-каналов', level: 'danger' };
    if (s.viability < 0.6) return { label: 'Тяжёлое повреждение', level: 'danger' };
    if (s.activity > 1.5 && s.strOcc > 0.3) return { label: 'Судороги', level: 'danger' };
    if (s.viability < 0.88 || s.atp < 0.6 || s.ros > 0.6) return { label: 'Стресс', level: 'warn' };
    if (s.activity > 0.95) return { label: 'Гипервозбуждение', level: 'warn' };
    if (s.activity < 0.04 && s.morSed > 0.4) return { label: 'Опиоидное угнетение', level: 'warn' };
    if (s.activity < 0.04) return { label: 'Угнетение', level: 'warn' };
    if (s.ammOcc > 0.5 && s.atp < 0.7) return { label: 'Аммиачная интоксикация', level: 'warn' };
    return { label: 'Норма', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const hr = s.activity * 30;
    return [
      { key: 'viability', label: 'Жизнеспособность', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'activity', label: 'Частота разрядов', value: hr, unit: 'Гц', digits: 1, pct: pctOf(hr, 0, 40),
        level: s.blockNa > 0.8 ? 'bad' : hr > 29 ? 'warn' : hr < 1.2 ? 'warn' : 'ok' },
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
      { key: 'activity', label: 'Частота разрядов', value: s.activity * 30, unit: 'Гц', digits: 1, domain: [0, 40] },
      { key: 'atp', label: 'АТФ', value: s.atp * 100, unit: '%', digits: 0, domain: [0, 100] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.dead) { out.push('Клетка погибла — метаболизм остановлен'); return out; }
    const m = s.medium;
    const mg = m.magnesium || 0;
    const mgS = hill(mg, 1500, 1);
    const mgSed = hill(mg, 6000, 1);
    if (s.occACh > 0.05) out.push(`Ацетилхолин активирует н-холинорецепторы (занято ${Math.round(s.occACh * 100)}%)`);
    if ((m.acetylcholine || 0) > 1) out.push('Ацетилхолинэстераза гидролизует АХ (t½ ≈ 1,5 мин)');
    if (s.blockNa > 0.05) out.push(`Тетродотоксин блокирует Na⁺-каналы (${Math.round(s.blockNa * 100)}%) — импульсы не проводятся`);
    if (s.cafOcc > 0.05) out.push(`Кофеин блокирует A₁-рецепторы аденозина (${Math.round(s.cafOcc * 100)}%)`);
    if (hill(s.medium.ethanol || 0, 30000, 1.2) > 0.05) out.push('Этанол угнетает возбудимость нейрона');
    if (s.cnBlock > 0.05) out.push(`${etcBlockAgent(m)} ингибирует комплекс IV (${Math.round(s.cnBlock * 100)}%) — АТФ падает`);
    if (s.excitotox > 0.05) out.push('Эксцитотоксичность: избыточное возбуждение истощает клетку');
    if ((m.h2o2 || 0) > 1) out.push('H₂O₂ преодолевает слабую каталазную защиту → ROS');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, металлотионеин ${Math.round(s.mt * 100)}%`);
    if ((m.hydrofluoric_acid || 0) > 50) out.push(`Фторид ингибирует енолазу гликолиза (${Math.round(fluorideTox(s) * 100)} %): АТФ падает${(m.calcium || 0) > 500 ? '; кальций осаждает F⁻ в CaF₂' : ''}`);
    if ((m.caffeine || 0) > 5 && s.cafOcc <= 0.05) out.push('Кофеин присутствует, но рецепторы заняты слабо');
    if ((m.histamine || 0) > 0.5) out.push('Гистамин (H1/H2 ЦНС): лёгкое повышение возбудимости нейрона');
    if ((m.lps || 0) > 0.05) out.push('ЛПС активирует микроглию: умеренный окислительный стресс');
    if ((m.cortisol || 0) > 1) out.push('Кортизол в высоких концентрациях: стресс-ответ нейрона (в модели слабо выражен)');
    if ((m.nicotine || 0) > 0.02) out.push(`Никотин активирует н-холинорецепторы (${Math.round(hill(m.nicotine || 0, 0.3, 1) * 100)}%) и не разрушается ацетилхолинэстеразой`);
    if (mgS > 0.05) out.push(`Магний (${(mg / 1000).toFixed(1)} мМ): блокада NMDA-рецепторов снижает эксцитотоксичность (эффект ${Math.round(mgS * 65)}%)`);
    if (mgSed > 0.05) out.push('Высокий Mg²⁺: угнетение возбудимости нейрона (седация)');
    out.push(...interactionNotes(s, 'neuron'));
    out.push(...drugNotes(s, 'neuron'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
