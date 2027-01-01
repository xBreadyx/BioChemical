/**
 * Кровоток и давление (системная гемодинамика, «организм» в одной камере).
 * Давление = минутный объём крови × ОПСС. Тонус артериол задают α₁/β₂-адренорецепторы (адреналин),
 * M3-рецепторы эндотелия (АХ → NO), H1-рецепторы (гистамин), iNOS (индукция ЛПС, подавляется кортизолом),
 * барорефлекс, ацидоз и тканевая гипоксия. Проницаемость капилляров управляет ОЦК (отёк → гиповолемия).
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import { cellPH, proOxidantLoad, cyanideBlock, heavyMetalEq, fluorideTox, oxalateTox, etcBlockAgent } from '../cellKit.js';
import { drugOccupancy, drugNotes } from '../drugKit.js';
import { interactionMods, interactionNotes } from '../interactions.js';

const BASE_TPR = 18.6; // мм рт. ст.·мин/л (≈ 1490 дин·с·см⁻⁵)
const BASE_SV = 70; // мл
const O2_NORM = 5; // л/мин — минутный объём для индекса доставки O₂

function bpLevel(s) {
  if (s.sbp >= 160 || s.dbp >= 100) return 'bad';
  if (s.sbp >= 140 || s.dbp >= 90 || s.sbp < 90) return 'warn';
  return 'ok';
}

function do2Of(s) {
  return clamp(((s.co * s.o2del) / O2_NORM) * 100, 0, 140);
}

export const hemodynamics = {
  id: 'hemodynamics',

  createState() {
    return {
      medium: { glucose: 5000 },
      dilution: 1,
      acidEq: 0,
      map: 90,
      sbp: 116,
      dbp: 77,
      pp: 38,
      co: 4.872,
      tpr: BASE_TPR,
      hr: 69.6,
      sv: BASE_SV,
      tone: 1,
      contractility: 1,
      vol: 1,
      perm: 1,
      iNos: 0,
      no: 0.15,
      lactate: 0.18,
      o2del: 1,
      pH: 7.4,
      osm: 300,
      a1: 0,
      b2: 0,
      b1: 0,
      m3: 0,
      h1: 0,
      h2: 0,
      blockH1: 0,
      blockM2: 0,
      cortOcc: 0,
      cnBlock: 0,
      ethDep: 0,
      lpsDep: 0,
      renalClear: 1, // почечный клиренс (пресет ХБП снижает его)
      hepaticClear: 1, // печёночный клиренс (пресет цирроза снижает его)
    };
  },

  /** Солевая нагрузка (NaCl, мМ) увеличивает объём циркулирующей крови. */
  onAdd(s, id, internal, displayValue) {
    if (id === 'nacl') s.vol = clamp(s.vol + 0.0009 * displayValue, 0.5, 1.75);
    return false;
  },

  /** Разведение плазмы (дистиллированная вода, %) снижает эффективный ОЦК. */
  onWater(s, pct, factor) {
    s.vol = clamp(s.vol * Math.pow(factor, 0.75), 0.45, 1.7);
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const adr = m.adrenaline || 0;
    const ach = m.acetylcholine || 0;
    const his = m.histamine || 0;
    const lor = m.loratadine || 0;
    const cort = m.cortisol || 0;
    const lps = m.lps || 0;
    const eth = m.ethanol || 0;
    const caf = m.caffeine || 0;
    const atro = m.atropine || 0;
    const cn = m.cyanide || 0;
    const co = m.co || 0;
    const no2 = m.nitrite || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const glu = m.glucose || 0;
    const nic = m.nicotine || 0;
    const mg = m.magnesium || 0;
    const ca = m.calcium || 0;
    const k = m.potassium || 0;
    const vd = m.vitamin_d || 0;
    const occ = drugOccupancy(m); // β-блокатор, верапамил, дигоксин, нитроглицерин, аспирин, метформин, фуросемид, силденафил
    const im = interactionMods(m); // β-блокатор × верапамил, β-блокатор × дигоксин

    const pH = cellPH(s, 25000);
    const osm = 300 * s.dilution + (2 * (m.nacl || 0)) / 1000;
    s.pH = pH;
    s.osm = osm;

    // Инактивация и выведение
    decayMedium(s, 'adrenaline', 0.1, dt); // COMT/MAO
    decayMedium(s, 'acetylcholine', 0.5, dt); // ацетилхолинэстераза
    decayMedium(s, 'histamine', 0.08, dt); // гистаминаза, t½ ≈ 9 мин
    decayMedium(s, 'cortisol', 0.005, dt);
    decayMedium(s, 'loratadine', 0.002, dt);
    decayMedium(s, 'atropine', 0.002, dt);
    decayMedium(s, 'lps', 0.003, dt);
    decayMedium(s, 'glucose', 0.0015, dt);
    decayMedium(s, 'co', 0.01, dt);
    decayMedium(s, 'nicotine', 0.004, dt);
    // Лекарственные вещества: печёночный/почечный клиренс и быстрый метаболизм нитратов
    const renal = s.renalClear ?? 1;
    const hepatic = s.hepaticClear ?? 1;
    decayMedium(s, 'propranolol', 0.01 * hepatic, dt);
    decayMedium(s, 'verapamil', 0.012 * hepatic, dt);
    decayMedium(s, 'digoxin', 0.0008 * renal, dt);
    decayMedium(s, 'nitroglycerin', 0.03, dt);
    decayMedium(s, 'aspirin', 0.008 * hepatic, dt);
    decayMedium(s, 'metformin', 0.0005 * renal, dt);
    decayMedium(s, 'diazepam', 0.0005 * hepatic, dt);
    decayMedium(s, 'streptomycin', 0.001 * renal, dt);
    decayMedium(s, 'sildenafil', 0.008 * hepatic, dt);
    decayMedium(s, 'furosemide', 0.008 * renal, dt);
    decayMedium(s, 'morphine', 0.004 * hepatic, dt);
    decayMedium(s, 'naloxone', 0.02 * hepatic, dt);
    decayMedium(s, 'dmsa', 0.03 * renal, dt);
    decayMedium(s, 'cocaine', 0.012 * hepatic, dt);
    decayMedium(s, 'disulfiram', 0.004 * hepatic, dt);
    decayMedium(s, 'hydrogen_sulfide', 0.004, dt);

    // Рецепторы и мишени: β-блокатор конкурентно снижает занятость β₁/β₂-рецепторов адреналином
    s.a1 = hill(adr, 0.3, 1);
    s.b2 = hill(adr, 0.15, 2) * (1 - 0.85 * occ.bb);
    s.b1 = hill(adr, 0.4, 1) * (1 - 0.85 * occ.bb);
    s.m3 = hill(ach, 0.04, 1);
    s.blockM2 = hill(atro, 0.01, 1);
    const m2 = hill(ach, 0.3, 1) * (1 - s.blockM2);
    s.blockH1 = hill(lor, 0.02, 1);
    const h1raw = hill(his, 0.5, 1);
    s.h1 = h1raw * (1 - s.blockH1);
    s.h2 = h1raw * 0.6;
    s.cortOcc = hill(cort, 0.03, 1);
    s.cnBlock = cyanideBlock(m);
    s.ethDep = hill(eth, 30000, 1.2);
    s.lpsDep = hill(lps, 0.25, 1);
    const nicOcc = hill(nic, 0.3, 1);
    const mgS = hill(mg, 1000, 1); // магний: антагонист кальция (вазодилатация)
    const mgHi = hill(mg, 5000, 1); // гипермагнезиемия
    const caS = hill(ca, 1200, 1); // кальций: вазоконстрикция и ↑сократимость
    const caHi = hill(ca, 6500, 1); // гиперкальциемия
    const kHi = hill(k, 12000, 3); // гиперкалиемия: брадикардия и угнетение сократимости
    const vdDrive = hill(vd, 0.01, 1) * (1 - hill(vd, 0.2, 2)); // витамин D: эндотелиопротекция
    const vdTox = hill(vd, 0.25, 1); // гипервитаминоз D → гиперкальциемия
    // Антиоксидантная защита эндотелия: NAC, витамин C, витамин E, Zn, Mn, Cu (СОД), Se (глутатионпероксидаза)
    const antiOx = clamp(
      0.6 * hill(m.nac || 0, 80, 1) + 0.4 * hill(m.vitamin_c || 0, 300, 1) * (1 - 0.5 * hill(m.vitamin_c || 0, 5000, 1))
        + 0.25 * hill(m.zinc || 0, 30, 1) * (1 - hill(m.zinc || 0, 400, 2))
        + 0.3 * hill(m.selenium || 0, 0.5, 1) * (1 - hill(m.selenium || 0, 15, 2))
        + 0.15 * hill(m.copper || 0, 1, 1) * (1 - hill(m.copper || 0, 30, 2))
        + 0.3 * hill(m.vitamin_e || 0, 8, 1) * (1 - 0.35 * hill(m.vitamin_e || 0, 200, 1))
        + 0.2 * hill(m.manganese || 0, 2, 1) * (1 - hill(m.manganese || 0, 30, 2)),
      0, 1,
    );
    const metalOx = clamp(proOxidantLoad(s) * 2.2, 0, 1.5); // Fe/Cu, селеноз, цинкоз
    const endoStress = clamp(hill(h2o2, 100, 1) * (1 - 0.7 * antiOx) + metalOx, 0, 2);
    const cdEndo = hill(cd, 40, 1);
    const fTox = fluorideTox(s); // фторид угнетает гликолиз и сократимость миокарда (ослабляется кальцием)
    const oxTox = oxalateTox(s); // оксалат блокирует гликолиз (ослабляется кальцием)
    const coc = hill(m.cocaine || 0, 0.5, 1); // кокаин: симпатомиметик (вазоконстрикция, тахикардия)
    const cocHi = hill(m.cocaine || 0, 5, 2); // высокая доза — кардиотоксичность

    // iNOS: медленная индукция ЛПС, подавляется кортизолом
    const iNosDrive = 0.035 * hill(lps, 0.08, 1.5) * (1 - 0.85 * s.cortOcc);
    s.iNos = clamp(s.iNos + (iNosDrive * (1 - s.iNos) - (0.02 + 0.03 * s.cortOcc) * s.iNos) * dt, 0, 1);

    // NO: eNOS (быстро, M3 и H1) + iNOS (медленно) + нитроглицерин как NO-донор; ингибитор ФДЭ5 (силденафил) усиливает сигнал цГМФ
    const noTarget = clamp(0.15 + 0.55 * s.m3 + 0.45 * s.h1 + 1.25 * s.iNos + 0.55 * occ.ntg * (1 + 3.0 * occ.sil) - 0.12 * endoStress - 0.1 * cdEndo, 0.02, 1.9);
    s.no = lowPass(s.no, noTarget, 1.2, dt);

    // Кислородтранспортная функция крови
    const coLoad = (1.692 * co) / (1 + 1.692 * co);
    const metHb = 0.9 * hill(no2, 400, 2);
    const hypoxemia = clamp(coLoad + metHb + 0.85 * s.cnBlock, 0, 1.3);

    // Барорефлекс и ацидоз
    const baro = clamp((90 - s.map) / 40, -0.6, 1.2);
    const symp = clamp(1 + 0.9 * baro, 0.35, 2.3);
    const acidPH = clamp((7.25 - pH) / 0.5, 0, 1);
    const acidosis = clamp(0.9 * acidPH + clamp((s.lactate - 1) / 4, 0, 1), 0, 1.4);
    const alk = clamp((pH - 7.55) / 0.3, 0, 1); // алкалоз (избыток гидрокарбоната)

    // Тонус артериол
    const toneTarget = clamp(
      1
        + 0.55 * s.a1 * (1 + 0.25 * s.cortOcc)
        - 0.16 * s.b2
        + 0.3 * (symp - 1)
        + 0.2 * hill(caf, 50, 1)
        + 0.4 * nicOcc
        - 0.22 * mgS
        + 0.22 * caS * (1 - 0.7 * occ.ccb)
        - 0.12 * vdDrive
        + 0.5 * vdTox
        - 0.3 * occ.ntg
        - 0.1 * occ.sil
        - 1.8 * occ.ntg * occ.sil
        - 0.22 * occ.ccb
        - 0.1 * occ.ccbHi
        - 0.55 * (s.no - 0.15)
        - 0.1 * s.h2
        - 0.25 * s.ethDep
        - 0.22 * occ.morHi
        + 0.42 * coc + 0.6 * im.bbCoc
        - 0.2 * hill(m.hydrogen_sulfide || 0, 0.3, 1)
        - 0.3 * hypoxemia
        - 0.3 * acidosis
        + 0.12 * endoStress
        + 0.12 * cdEndo,
      0.25,
      2.4,
    );
    s.tone = lowPass(s.tone, toneTarget, 0.8, dt);
    s.tpr = BASE_TPR * s.tone;

    // Сердце
    const V = clamp(m2 + 0.2 * (1 - s.blockM2), 0, 1.3);
    const sympDrive = (symp - 1) + 0.8 * s.b1 + 0.2 * hill(his, 2, 1) + 0.12 * hill(caf, 100, 1) + 0.35 * hypoxemia + 0.35 * nicOcc - 0.25 * mgHi;
    const gluOK = clamp(glu / 2000, 0, 1);
    const hrTarget = clamp(74 + 26 * sympDrive - 22 * V + 7 * (1 - gluOK) - 16 * mgHi - 18 * kHi - 10 * vdTox
      - 6 * occ.bb - 20 * occ.bbHi - 6 * occ.ccb - 18 * occ.ccbHi - 8 * occ.dig - 12 * occ.digTox - 16 * occ.morHi + 14 * coc
      - 10 * im.cardioSyn - 6 * im.bbDig, 30, 200);
    s.hr = lowPass(s.hr, hrTarget, 0.5, dt);

    const myoDep = clamp(0.6 * s.lpsDep + 0.35 * hypoxemia + 0.4 * acidosis + 0.25 * s.ethDep + 0.3 * (1 - gluOK) + 0.2 * alk
      + 0.35 * mgHi + 0.45 * kHi + 0.25 * caHi + 0.12 * vdTox + 0.5 * occ.digTox + 0.25 * occ.ccbHi
      + 0.15 * im.cardioSyn + 0.1 * occ.hypoK + 0.15 * occ.morHi + 0.25 * fTox + 0.2 * oxTox + 0.12 * cocHi + 0.2 * im.cocEth, 0, 1.3);
    const cTarget = clamp(1 + 0.4 * s.b1 + 0.15 * (symp - 1) + 0.12 * caS * (1 - 0.7 * occ.ccb) - myoDep
      - 0.05 * occ.bb - 0.08 * occ.bbHi - 0.08 * occ.ccb + 0.2 * occ.dig, 0.12, 1.8);
    s.contractility = lowPass(s.contractility, cTarget, 0.4, dt);

    // Нитроглицерин снижает венозный возврат (преднагрузку), поэтому ударный объём меньше; фуросемид (диурез) — тоже
    s.sv = BASE_SV * clamp(s.vol, 0.35, 1.6) * (1 - 0.15 * occ.ntg) * (1 - 0.18 * occ.diur) * s.contractility;
    s.co = (s.hr * s.sv) / 1000;
    s.map = clamp(lowPass(s.map, s.co * s.tpr, 0.6, dt), 20, 210);
    s.pp = clamp(0.55 * s.sv * (1 + 0.3 * (s.tone - 1) + 0.25 * clamp((s.map - 90) / 60, -0.5, 1)), 16, 120);
    s.sbp = s.map + 0.66 * s.pp;
    s.dbp = s.map - 0.34 * s.pp;

    // Проницаемость капилляров и объём циркулирующей крови
    const permTarget = clamp(
      1 + 0.85 * s.h1 + 0.55 * s.lpsDep * (0.35 + 0.65 * s.iNos) + 0.2 * clamp(acidosis, 0, 1) - 0.2 * s.cortOcc,
      0.7,
      2.3,
    );
    s.perm = lowPass(s.perm, permTarget, 0.35, dt);
    const leak = 0.03 * Math.max(0, s.perm - 1);
    // Диурез (фуросемид): ОЦК падает; аспирин ослабляет диуретический эффект (учтено в occ.diur)
    s.vol = clamp(s.vol + (-leak * s.vol - 0.006 * occ.diur * s.vol + 0.012 * (1 - s.vol)) * dt, 0.3, 1.8);

    // Лактат: гипоксия + гипоперфузия; печень утилизирует
    const hypoperf = clamp((62 - s.map) / 30, 0, 1);
    const lacProd = 0.008 + 0.14 * hypoxemia + 0.12 * hypoperf + 0.2 * occ.metHi; // высокие дозы метформина → лактат
    s.lactate = clamp(s.lactate + (lacProd - 0.045 * s.lactate) * dt, 0, 15);
    s.o2del = clamp(1 - coLoad - metHb, 0.02, 1);

    // События
    ctx.flag('adr', s.a1 > 0.35 && s.h1 < 0.2, 'Адреналин → α₁-рецепторы сосудов: вазоконстрикция, ОПСС и АД растут', 'info');
    ctx.flag('ach', s.m3 > 0.25 && s.h1 < 0.2, 'Ацетилхолин → M3-рецепторы эндотелия: NO → вазодилатация (АХЭ быстро разрушает АХ)', 'info');
    ctx.flag('atro', s.blockM2 > 0.5, 'Атропин блокирует M2-рецепторы сердца: вагусное торможение снято, ЧСС растёт', 'info');
    ctx.flag('his', s.h1 > 0.3, `Гистамин → H1-рецепторы эндотелия (${Math.round(s.h1 * 100)}%): NO, вазодилатация и ↑ проницаемость`, 'warn');
    ctx.flag('perm', s.perm > 1.25, `Проницаемость капилляров ${Math.round(s.perm * 100)}%: плазма уходит в интерстиций (отёк), ОЦК падает`, 'warn');
    ctx.flag('anaph', s.perm > 1.45 && s.map < 82, 'Анафилактоидная реакция: массивный отёк и гипотензия', 'danger');
    ctx.flag('lor', s.blockH1 > 0.5 && (m.histamine || 0) > 0.3, 'Лоратадин блокирует H1-рецепторы: вазодилатация и отёк, вызванные гистамином, ослабевают', 'good');
    ctx.flag('inos', s.iNos > 0.3, `ЛПС индуцировал iNOS (${Math.round(s.iNos * 100)}%): избыток NO расширяет сосуды`, 'danger');
    ctx.flag('sepsis', s.iNos > 0.45 && s.map < 72, 'Септическая вазоплегия: сосуды теряют тонус, давление падает', 'danger');
    ctx.flag('cort', s.cortOcc > 0.3 && lps > 0.03, `Кортизол (${Math.round(s.cortOcc * 100)}% рецепторов): подавляет индукцию iNOS и снижает проницаемость`, 'info');
    ctx.flag('eth', s.ethDep > 0.2 && s.h1 < 0.2, 'Этанол: вазодилатация и угнетение сократимости миокарда', 'info');
    ctx.flag('caf', hill(caf, 50, 1) > 0.4 && s.a1 < 0.2 && s.h1 < 0.2, 'Кофеин блокирует аденозиновые рецепторы сосудов: умеренная вазоконстрикция и ↑ЧСС', 'info');
    ctx.flag('nic', nicOcc > 0.4 && s.a1 < 0.2 && s.h1 < 0.2, 'Никотин стимулирует симпатические ганглии: вазоконстрикция, ↑ЧСС и АД', 'info');
    ctx.flag('alk', alk > 0.15, `Алкалоз (pH ${pH.toFixed(2)}): избыток гидрокарбоната`, 'warn');
    ctx.flag('antiox', (m.h2o2 || 0) > 100 && antiOx > 0.2, 'NAC, витамин C и микроэлементы защищают эндотелий от окислительного стресса', 'good');
    ctx.flag('mg', mgS > 0.3, 'Магний — антагонист кальция: вазодилатация, ↓ОПСС и АД', 'info');
    ctx.flag('mgHi', mgHi > 0.4, 'Гипермагнезиемия: брадикардия, угнетение сократимости и гипотензия', 'warn');
    ctx.flag('ca', caS > 0.3, 'Кальций: ↑тонус сосудов и сократимость миокарда (↑АД)', 'info');
    ctx.flag('caHi', caHi > 0.4, 'Гиперкальциемия: вазоконстрикция, ↑АД и аритмогенный риск', 'warn');
    ctx.flag('kHi', kHi > 0.4, 'Гиперкалиемия: брадикардия, угнетение сократимости и гипотензия', 'warn');
    ctx.flag('vd', vdDrive > 0.3 && vdTox < 0.1, 'Витамин D: эндотелиопротекция и мягкая вазодилатация через NO', 'info');
    ctx.flag('vdTox', vdTox > 0.3, 'Гипервитаминоз D: гиперкальциемия — вазоконстрикция и аритмогенный риск', 'warn');
    ctx.flag('bb', occ.bb > 0.3, 'Пропранолол блокирует β₁/β₂-адренорецепторы: ЧСС и сократимость снижаются', 'info');
    ctx.flag('bbHi', occ.bbHi > 0.4, 'Высокая доза β-блокатора: выраженная брадикардия', 'warn');
    ctx.flag('bbUnopposed', occ.bb > 0.4 && adr > 1 && s.a1 > 0.3 && s.b2 < 0.5 * s.a1, 'β₂-блокада снимает вазодилатацию адреналина — преобладает α₁-вазоконстрикция', 'info');
    ctx.flag('ccb', occ.ccb > 0.3, 'Верапамил блокирует Ca²⁺-каналы: вазодилатация, ↓АД, ↓ЧСС и сократимости', 'info');
    ctx.flag('ccbHi', occ.ccbHi > 0.4, 'Передозировка верапамила: брадикардия, гипотензия, угнетение сократимости', 'danger');
    ctx.flag('dig', occ.dig > 0.2 && occ.digTox < 0.3, 'Дигоксин: положительный инотропный эффект и ↓ЧСС', 'info');
    ctx.flag('digTox', occ.digTox > 0.35, 'Токсическая доза дигоксина: аритмогенный риск и угнетение сократимости', 'danger');
    ctx.flag('ntg', occ.ntg > 0.08, 'Нитроглицерин → NO: вазодилатация, ↓ОПСС и венозного возврата (преднагрузки)', 'info');
    ctx.flag('ntgHi', occ.ntg > 0.8 && s.map < 72, 'Передозировка нитроглицерина: выраженная гипотензия и рефлекторная тахикардия', 'warn');
    ctx.flag('asa', occ.asa > 0.2, 'Аспирин ингибирует ЦОГ: антиагрегантное и противовоспалительное действие', 'info');
    ctx.flag('asaTox', occ.asaTox > 0.3, 'Салицилатное отравление: разобщение дыхательной цепи, метаболический ацидоз', 'danger');
    ctx.flag('metHi', occ.metHi > 0.3, 'Высокие дозы метформина: ингибирование комплекса I → лактат-ацидоз', 'warn');
    ctx.flag('hyper', s.map > 105, `Гипертензия: среднее АД ${Math.round(s.map)} мм рт. ст.`, s.map > 130 ? 'danger' : 'warn');
    ctx.flag('hypo', s.map < 68, `Гипотензия: среднее АД ${Math.round(s.map)} мм рт. ст.`, 'warn');
    ctx.flag('shock', s.map < 55 || (s.map < 70 && s.lactate > 3), `Шок: гипоперфузия тканей, лактат ${s.lactate.toFixed(1)} мМ`, 'danger');
    ctx.flag('tachy', s.hr > 115, `Тахикардия: ЧСС ${Math.round(s.hr)} уд/мин`, 'warn');
    ctx.flag('brady', s.hr < 50, `Брадикардия: ЧСС ${Math.round(s.hr)} уд/мин`, 'warn');
    ctx.flag('cn', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) <= (m.cyanide || 0), 'Цианид блокирует тканевое дыхание: гипоксия и лактат-ацидоз', 'danger');
    ctx.flag('h2s', s.cnBlock > 0.6 && (m.hydrogen_sulfide || 0) > (m.cyanide || 0), 'Сероводород блокирует тканевое дыхание: гипоксия и лактат-ацидоз', 'danger');
    ctx.flag('coc', coc > 0.3, cocHi > 0.4 ? 'Кокаин: гипертензия, тахикардия и кардиотоксичность' : 'Кокаин: вазоконстрикция, тахикардия и рост АД', cocHi > 0.4 ? 'danger' : 'info');
    ctx.flag('cocBb', im.bbCoc > 0.2, 'Кокаин + β-блокатор: α₁-вазоконстрикция неоппонирована — АД растёт (риск гипертонического криза)', 'danger');
    ctx.flag('oxal', oxTox > 0.3, `Оксалат блокирует гликолиз миокарда (${Math.round(oxTox * 100)} %)${(m.calcium || 0) > 500 ? '; кальций осаждает оксалат' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'warn');
    ctx.flag('co', coLoad > 0.15, `CO связывается с гемоглобином (≈${Math.round(coLoad * 100)}%): доставка O₂ падает`, 'warn');
    ctx.flag('no2', metHb > 0.15, `Нитрит окисляет Hb до MetHb (≈${Math.round(metHb * 100)}%): гипоксия`, 'warn');
    ctx.flag('lac', s.lactate > 2, `Лактат ${s.lactate.toFixed(1)} мМ: тканевая гипоксия и ацидоз`, 'warn');
    ctx.flag('vol', s.vol < 0.85, `ОЦК ${Math.round(s.vol * 100)}% от нормы: гиповолемия`, 'warn');
    ctx.flag('acid', pH < 7.2, `Ацидоз крови (pH ${pH.toFixed(2)}): угнетает миокард и расширяет сосуды`, 'warn');
    ctx.flag('epi', s.vol > 1.08, `Волемическая нагрузка: ОЦК ${Math.round(s.vol * 100)}% — минутный объём и АД растут`, 'info');
    ctx.flag('ox', endoStress > 0.2 && coLoad < 0.1, 'Окислительный стресс эндотелия: биодоступность NO снижается', 'warn');
    ctx.flag('cd', cdEndo > 0.15 || cd > 5, `Тяжёлые металлы (Cd/Pb/Hg/As, экв. ${cd.toFixed(1)} мкМ) повреждают эндотелий и повышают тонус сосудов${(m.dmsa || 0) > 5 ? '; DMSA хелатирует металлы' : ''}`, (m.dmsa || 0) > 5 ? 'info' : 'warn');
    ctx.flag('morHi', occ.morHi > 0.4, 'Передозировка опиоида: брадикардия, вазодилатация и гипотензия (угнетение сосудодвигательного центра)', 'danger');
    ctx.flag('nal', occ.nal > 0.3 && (m.morphine || 0) > 0.05 && occ.morHi < 0.2, 'Налоксон вытесняет морфин из опиоидных рецепторов: ЧСС и АД восстанавливаются', 'good');
    ctx.flag('hf', fTox > 0.3, `Фторид угнетает гликолиз и сократимость миокарда (${Math.round(fTox * 100)} %)${(m.calcium || 0) > 500 ? '; кальций связывает F⁻' : ''}`, (m.calcium || 0) > 500 ? 'info' : 'warn');
  },

  status(s) {
    if (s.map < 40 || (s.map < 50 && s.lactate > 6)) return { label: 'Терминальное состояние', level: 'danger' };
    if (s.map < 55 || (s.map < 70 && s.lactate > 3)) return { label: 'Шок', level: 'danger' };
    if (s.map > 135) return { label: 'Гипертензивный криз', level: 'danger' };
    if (s.perm > 1.45 && s.map < 82) return { label: 'Анафилактоидная реакция', level: 'danger' };
    if ((s.medium.morphine || 0) > 1 && s.hr < 67 && s.map < 78) return { label: 'Опиоидная интоксикация', level: 'danger' };
    if (s.map < 68) return { label: 'Гипотензия', level: 'warn' };
    if (s.map > 105) return { label: (s.medium.cocaine || 0) > 5 ? 'Кокаиновая гипертензия' : 'Гипертензия', level: (s.medium.cocaine || 0) > 5 ? 'danger' : 'warn' };
    if (hill(s.medium.potassium || 0, 7000, 1) > 0.5) return { label: 'Гиперкалиемия', level: 'warn' };
    if (hill(s.medium.calcium || 0, 6500, 1) > 0.5) return { label: 'Гиперкальциемия', level: 'warn' };
    if (hill(s.medium.vitamin_d || 0, 0.25, 1) > 0.5) return { label: 'Гипервитаминоз D', level: 'warn' };
    if (hill(s.medium.digoxin || 0, 0.3, 2) > 0.5) return { label: 'Дигиталисная интоксикация', level: 'warn' };
    if (s.hr > 115) return { label: 'Тахикардия', level: 'warn' };
    if (s.hr < 50) return { label: 'Брадикардия', level: 'warn' };
    if (hill(s.medium.magnesium || 0, 6000, 1) > 0.5) return { label: 'Гипермагнезиемия', level: 'warn' };
    if (s.pH > 7.6) return { label: 'Алкалоз', level: 'warn' };
    if (s.lactate > 2 || do2Of(s) < 75) return { label: 'Нарушение доставки O₂', level: 'warn' };
    if (s.vol < 0.82) return { label: 'Гиповолемия', level: 'warn' };
    if (s.iNos > 0.4) return { label: 'Септическая вазодилатация', level: 'warn' };
    if (s.perm > 1.2) return { label: 'Повышенная проницаемость', level: 'warn' };
    return { label: 'Норма', level: 'ok' };
  },

  readouts(s) {
    const do2 = clamp(do2Of(s), 0, 140);
    return [
      { key: 'map', label: 'Среднее АД', value: s.map, unit: 'мм рт. ст.', digits: 0, pct: pctOf(s.map, 40, 160),
        level: s.map < 50 || s.map > 135 ? 'bad' : s.map < 68 || s.map > 105 ? 'warn' : 'ok' },
      { key: 'bp', label: 'АД сист./диаст.', value: s.sbp, text: `${Math.round(s.sbp)}/${Math.round(s.dbp)} мм рт. ст.`, unit: '', digits: 0, pct: pctOf(s.sbp, 70, 200), level: bpLevel(s) },
      { key: 'hr', label: 'ЧСС', value: s.hr, unit: 'уд/мин', digits: 0, pct: pctOf(s.hr, 30, 200),
        level: s.hr < 45 || s.hr > 150 ? 'bad' : s.hr < 50 || s.hr > 115 ? 'warn' : 'ok' },
      { key: 'co', label: 'Минутный объём крови', value: s.co, unit: 'л/мин', digits: 1, pct: pctOf(s.co, 0.5, 12),
        level: s.co < 2.5 ? 'bad' : s.co < 3.6 || s.co > 9 ? 'warn' : 'ok' },
      { key: 'tpr', label: 'ОПСС', value: s.tpr, unit: 'мм рт. ст.·мин/л', digits: 1, pct: pctOf(s.tpr, 5, 40),
        level: s.tpr < 10 || s.tpr > 30 ? 'warn' : 'ok' },
      { key: 'tone', label: 'Тонус артериол', value: s.tone * 100, unit: '%', digits: 0, pct: pctOf(s.tone, 0.3, 2.0),
        level: s.tone < 0.65 || s.tone > 1.7 ? 'warn' : 'ok' },
      { key: 'perm', label: 'Проницаемость капилляров', value: s.perm * 100, unit: '%', digits: 0, pct: pctOf(s.perm, 0.7, 2.2),
        level: s.perm > 1.5 ? 'bad' : s.perm > 1.15 ? 'warn' : 'ok' },
      { key: 'vol', label: 'Объём циркулирующей крови', value: s.vol * 100, unit: '%', digits: 0, pct: pctOf(s.vol, 0.4, 1.5),
        level: s.vol < 0.7 ? 'bad' : s.vol < 0.88 || s.vol > 1.18 ? 'warn' : 'ok' },
      { key: 'do2', label: 'Доставка O₂ тканям', value: do2, unit: '%', digits: 0, pct: clamp(do2, 0, 100),
        level: do2 < 55 ? 'bad' : do2 < 80 ? 'warn' : 'ok' },
      { key: 'lactate', label: 'Лактат', value: s.lactate, unit: 'мМ', digits: 2, pct: pctOf(s.lactate, 0, 8),
        level: s.lactate > 4 ? 'bad' : s.lactate > 2 ? 'warn' : 'ok' },
      { key: 'inos', label: 'Индукция iNOS', value: s.iNos * 100, unit: '%', digits: 0, pct: s.iNos * 100, level: s.iNos > 0.45 ? 'warn' : 'ok' },
      { key: 'ph', group: 'medium', label: 'pH крови', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 6.8, 7.6),
        level: s.pH < 7.1 ? 'bad' : s.pH < 7.3 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'map', label: 'Среднее АД', value: s.map, unit: 'мм рт. ст.', digits: 0, domain: [40, 160] },
      { key: 'hr', label: 'ЧСС', value: s.hr, unit: 'уд/мин', digits: 0, domain: [30, 200] },
      { key: 'co', label: 'Минутный объём', value: s.co, unit: 'л/мин', digits: 1, domain: [0.5, 12] },
      { key: 'lactate', label: 'Лактат', value: s.lactate, unit: 'мМ', digits: 2, domain: [0, 10] },
    ];
  },

  effects(s) {
    const out = [];
    const m = s.medium;
    const mg = m.magnesium || 0;
    const mgS = hill(mg, 1000, 1);
    const mgHi = hill(mg, 5000, 1);
    const ca = m.calcium || 0;
    const caS = hill(ca, 1200, 1);
    const caHi = hill(ca, 6500, 1);
    const k = m.potassium || 0;
    const kHi = hill(k, 7000, 1);
    const vd = m.vitamin_d || 0;
    const vdDrive = hill(vd, 0.01, 1) * (1 - hill(vd, 0.2, 2));
    const vdTox = hill(vd, 0.25, 1);
    if (s.a1 > 0.03) out.push(`Адреналин → α₁-рецепторы сосудов (${Math.round(s.a1 * 100)}%): вазоконстрикция, ↑ОПСС`);
    if (s.b1 > 0.03) out.push(`Адреналин → β₁-рецепторы сердца (${Math.round(s.b1 * 100)}%): ↑ЧСС и сократимость`);
    if (s.m3 > 0.03) out.push(`Ацетилхолин → M3-рецепторы эндотелия (${Math.round(s.m3 * 100)}%): NO → вазодилатация`);
    if (s.blockM2 > 0.05) out.push(`Атропин блокирует M2-рецепторы сердца (${Math.round(s.blockM2 * 100)}%): вагусный тонус снят`);
    if (s.h1 > 0.03) out.push(`Гистамин → H1-рецепторы (${Math.round(s.h1 * 100)}%): NO, вазодилатация и ↑ проницаемость`);
    if (s.h2 > 0.03) out.push('Гистамин → H2-рецепторы сердца: ↑ЧСС и сократимость');
    if (s.blockH1 > 0.05) out.push(`Лоратадин блокирует H1-рецепторы (${Math.round(s.blockH1 * 100)}%) — эффекты гистамина ослаблены`);
    if ((m.histamine || 0) > 0.5) out.push('Гистамин инактивируется гистаминазой (t½ ≈ 9 мин)');
    if (s.cortOcc > 0.03) out.push(`Кортизол → глюкокортикоидный рецептор (${Math.round(s.cortOcc * 100)}%): ↓ проницаемость, подавление iNOS`);
    if (s.iNos > 0.03) out.push(`iNOS индуцирован ЛПС (${Math.round(s.iNos * 100)}%): избыток NO → вазодилатация, ослабление ответа на адреналин`);
    if (s.iNos > 0.03 || s.h1 > 0.05 || s.perm > 1.05) {
      out.push(`Проницаемость капилляров ${Math.round(s.perm * 100)}%${s.perm > 1.05 ? ': плазма уходит в интерстиций (отёк)' : ' — норма'}`);
    }
    if (s.no > 0.2) out.push(`NO ${s.no.toFixed(2)} отн. ед. (базальный уровень 0,15): расширяет артериолы`);
    if (s.cnBlock > 0.03) out.push(`${etcBlockAgent(m)} ингибирует цитохром-c-оксидазу (${Math.round(s.cnBlock * 100)}%): тканевая гипоксия`);
    if ((m.hydrogen_sulfide || 0) > 0.01) out.push(`Сероводород H₂S ${(m.hydrogen_sulfide || 0) < 10 ? (m.hydrogen_sulfide || 0).toFixed(1) : Math.round(m.hydrogen_sulfide || 0)} мкМ: в микродозах открывает K_ATP-каналы (вазодилатация)${(m.hydrogen_sulfide || 0) > 1 ? '; в высоких — блокирует цитохром-c-оксидазу' : ''}`);
    if ((m.oxalic_acid || 0) > 100 || (m.sulfuric_acid || 0) > 100) out.push('Оксалат/серная кислота: ацидоз и угнетение гликолиза миокарда (кальций и гидрокарбонат — коррекция)');
    if ((m.co || 0) > 0.02) out.push('CO конкурирует с O₂ за гемоглобин: падает доставка кислорода тканям');
    if ((m.nitrite || 0) > 5) out.push('Нитрит окисляет Hb до MetHb: кислород не переносится');
    if (s.lactate > 0.8) out.push(`Лактат ${s.lactate.toFixed(2)} мМ (норма < 2): маркер тканевой гипоперфузии`);
    if (s.pH < 7.3) out.push(`Ацидоз (pH ${s.pH.toFixed(2)}): угнетает миокард и снижает тонус сосудов`);
    if ((m.ethanol || 0) > 100) out.push('Этанол: вазодилатация и угнетение сократимости');
    if ((m.caffeine || 0) > 5) out.push('Кофеин: блокада аденозиновых рецепторов → умеренная вазоконстрикция, ↑ЧСС');
    if (s.vol > 1.05) out.push(`ОЦК ${Math.round(s.vol * 100)}%: волемическая нагрузка (↑ ударный объём)`);
    else if (s.vol < 0.95) out.push(`ОЦК ${Math.round(s.vol * 100)}%: гиповолемия (↓ венозный возврат и ударный объём)`);
    if ((m.h2o2 || 0) > 20) out.push('Окислительный стресс эндотелия: снижается биодоступность NO');
    if ((m.cadmium || 0) > 2 || heavyMetalEq(m) > 5) out.push(`Тяжёлые металлы (Cd/Pb/Hg/As, экв. ${heavyMetalEq(m).toFixed(1)} мкМ) повреждают эндотелий и повышают тонус сосудов${(m.dmsa || 0) > 5 ? '; DMSA хелатирует металлы' : ''}`);
    if ((m.hydrofluoric_acid || 0) > 200) out.push(`Плавиковая кислота HF ${((m.hydrofluoric_acid || 0) / 1000).toFixed(1)} мМ: фторид угнетает гликолиз миокарда (${Math.round(fluorideTox(s) * 100)} %), H⁺ подкисляет кровь${(m.calcium || 0) > 500 ? '; кальций связывает F⁻ (CaF₂)' : ''}`);
    if ((m.morphine || 0) > 0.5) out.push(`Опиоид (морфин ${(m.morphine || 0) < 10 ? (m.morphine || 0).toFixed(2) : Math.round(m.morphine || 0)} мкМ): вазодилатация и брадикардия${(m.naloxone || 0) > 0.003 ? '; налоксон — антагонист' : ''}`);
    if ((m.glucose || 0) < 2000) out.push('Гипогликемия: падает сократимость миокарда');
    if ((m.lps || 0) > 0.02 && s.iNos < 0.05) out.push('ЛПС: iNOS ещё не индуцирован — сосуды пока реагируют обычно');
    if (hill(m.nicotine || 0, 0.3, 1) > 0.03) out.push('Никотин → н-холинорецепторы симпатических ганглиев: вазоконстрикция, ↑ЧСС и АД');
    if ((m.bicarbonate || 0) > 50) out.push(`NaHCO₃ ${((m.bicarbonate || 0) / 1000).toFixed(1)} мМ: связывает H⁺ (бикарбонатный буфер)${s.pH > 7.5 ? ' — алкалоз' : ''}`);
    if ((m.nac || 0) > 20 || (m.vitamin_c || 0) > 50) out.push('NAC / витамин C: антиоксидантная поддержка эндотелия, ↑ биодоступность NO');
    if (mgS > 0.03) out.push(`Магний (${(mg / 1000).toFixed(1)} мМ): блокада кальциевых каналов → вазодилатация, ↓ОПСС${mgHi > 0.1 ? '; высокие дозы угнетают ЧСС и сократимость' : ''}`);
    if ((m.iron || 0) > 1) out.push('Железо: кофактор гемоглобина и цитохромов; избыток Fe²⁺ усиливает окислительный стресс эндотелия (реакция Фентона)');
    if ((m.zinc || 0) > 1) out.push('Цинк: кофактор Cu/Zn-СОД эндотелия — поддержка биодоступности NO');
    if ((m.copper || 0) > 0.2) out.push('Медь: кофактор Cu/Zn-СОД и цитохром-c-оксидазы; в избытке — прооксидант (повреждение эндотелия)');
    if ((m.selenium || 0) > 0.05) out.push('Селен: глутатионпероксидаза эндотелия защищает NO от окисления');
    if (caS > 0.03) out.push(`Кальций (${(ca / 1000).toFixed(1)} мМ): ↑тонус сосудов и сократимость миокарда${caHi > 0.1 ? '; избыток — гиперкальциемия (↑АД, аритмогенный риск)' : ''}`);
    if (k > 200) out.push(`Калий (${(k / 1000).toFixed(1)} мМ): влияние на мембранный потенциал${kHi > 0.1 ? '; гиперкалиемия — брадикардия и угнетение сократимости' : ''}`);
    if (vdDrive > 0.03) out.push('Витамин D: поддержка эндотелия, мягкая вазодилатация через NO');
    if (vdTox > 0.05) out.push(`Гипервитаминоз D (${(vd * 1000).toFixed(0)} нМ): гиперкальциемия — вазоконстрикция и аритмогенный риск`);
    if ((m.vitamin_e || 0) > 1) out.push('Витамин E: мембранный антиоксидант, защищает липиды эндотелия');
    if ((m.vitamin_a || 0) > 0.5) out.push('Витамин A: поддержка эндотелиального барьера');
    if ((m.manganese || 0) > 0.05) out.push(`Марганец: кофактор Mn-SOD эндотелия${(m.manganese || 0) > 30 ? '; в избытке — прооксидант' : ''}`);
    out.push(...interactionNotes(s, 'hemodynamics'));
    out.push(...drugNotes(s, 'hemodynamics'));
    return out;
  },
};
