/**
 * Эритроцит (модель in vitro).
 * Механизмы: конкуренция CO и O₂ за гемоглобин (эффект Холдейна), окисление Hb нитритом до MetHb
 * и восстановление метгемоглобинредуктазой, каталаза/глутатион, осмотическая стойкость (гемолиз).
 * Эритроцит не имеет митохондрий: АТФ образуется только гликолизом, поэтому цианид на него не действует.
 */
import { clamp, hill, decayMedium, lowPass, pctOf } from '../kinetics.js';
import {
  cellPH, osmolarity, catalaseClear, levelBelow, oxStress, cadmiumLoad, protectiveSupport, protectiveNotes, proOxidantLoad, cyanideBlock,
  heavyMetalEq, fluorideTox, oxalateTox,
} from '../cellKit.js';
import { drugNotes } from '../drugKit.js';
import { interactionNotes } from '../interactions.js';

const O2_DISSOLVED = 130; // мкМ O₂ при pO₂ ≈ 100 мм рт. ст.
const HALDANE = 220; // сродство Hb к CO относительно O₂

export const erythrocyte = {
  id: 'erythrocyte',

  createState() {
    return {
      medium: { glucose: 5500 },
      dilution: 1,
      acidEq: 0,
      atp: 1,
      ros: 0.05,
      gsh: 1,
      mt: 0,
      volume: 1,
      hemolysis: 0,
      fCO: 0,
      mHb: 0,
      viability: 1,
      dead: false,
      cnBlock: 0,
      pH: 7.4,
      osm: 300,
    };
  },

  step(s, dt, ctx) {
    const m = s.medium;
    const co = m.co || 0;
    const no2 = m.nitrite || 0;
    const h2o2 = m.h2o2 || 0;
    const cd = heavyMetalEq(m); // Cd + Pb + Hg + As (с учётом DMSA и Hg–Se)
    const eth = m.ethanol || 0;
    const cn = m.cyanide || 0;
    const glu = m.glucose || 0;

    const pH = cellPH(s);
    const osm = osmolarity(s);
    s.pH = pH;
    s.osm = osm;
    s.cnBlock = cyanideBlock(m);

    const pHStress = clamp((5.8 - pH) / 1.2, 0, 1);
    const gluOK = clamp(glu / 1000, 0, 1);
    decayMedium(s, 'co', 0.01, dt); // газообмен с воздухом камеры

    // АТФ только из гликолиза (митохондрий нет)
    const cap = (0.3 + 0.7 * gluOK) * (1 - 0.5 * pHStress) * (1 - 0.6 * fluorideTox(s)) * (1 - 0.7 * oxalateTox(s)); // фторид и оксалат ингибируют гликолиз
    s.atp = clamp(s.atp + 0.25 * (Math.min(1, cap) - s.atp) * dt, 0.05, 1.3);

    // Связывание CO: COHb/(O₂Hb) = M · [CO]/[O₂]
    const x = (HALDANE / O2_DISSOLVED) * co;
    const fCOeq = Math.max(0, 1 - s.mHb) * (x / (1 + x));
    s.fCO = lowPass(s.fCO, fCOeq, fCOeq > s.fCO ? 0.6 : 0.05, dt);
    s.fCO = clamp(s.fCO, 0, 1 - s.mHb);

    // Нитрит: окисление Hb (Fe²⁺ → Fe³⁺) и восстановление MetHb редуктазой
    decayMedium(s, 'nitrite', 0.008, dt);
    decayMedium(s, 'dmsa', 0.03, dt); // хелатор выводится (t½ ≈ 23 мин в камере)
    const oxPrev = oxStress(s.ros);
    const nHill = Math.pow(no2 / 300, 2);
    const ntgMet = 0.012 * hill(m.nitroglycerin || 0, 6, 2); // высокие дозы нитратов окисляют Hb до MetHb
    const oxHb = (0.05 * (nHill / (1 + nHill)) + ntgMet) * Math.max(0, 1 - s.mHb - s.fCO);
    const mb = hill(m.methylene_blue || 0, 0.5, 1); // метиленовый синий ускоряет NADPH-зависимое восстановление MetHb
    const dm = oxHb
      - 0.006 * s.mHb * (0.4 + 0.6 * clamp(s.atp, 0, 1)) * (1 + 12 * mb)
      + 0.008 * oxPrev * Math.max(0, 0.35 - s.mHb);
    s.mHb = clamp(s.mHb + dm * dt, 0, Math.max(0, 1 - s.fCO));

    // Осмотический объём (модель идеального осмометра с неосмотическим объёмом 0.15)
    const vEq = clamp(0.15 + (0.85 * 300) / Math.max(osm, 40), 0.35, 2.8);
    s.volume = lowPass(s.volume, vEq, 0.5, dt);

    // Каталаза и окислительный стресс
    catalaseClear(s, dt, 1500, 200);
    const cdLoad = cadmiumLoad(s, dt, 0.001, 0.0001);
    const sup = protectiveSupport(s, dt);
    const rosIn = 0.018
      + 0.0004 * h2o2 * (1.9 - 0.9 * s.gsh)
      + 0.0006 * cd * cdLoad
      + 0.00002 * no2
      + 0.012 * hill(eth, 250000, 2)
      + proOxidantLoad(s);
    const rosOut = 0.24 * s.ros * (0.5 + 0.5 * s.gsh) * (1 + sup.scavenge);
    s.ros = clamp(s.ros + (rosIn - rosOut) * dt, 0.01, 3);

    // Гемолиз
    const ox = oxStress(s.ros);
    const osmFrac = clamp((s.volume - 1.5) / 0.25, 0, 1.5);
    const osmLysis = 0.6 * osmFrac ** 3; // критический объём: лизис при > ~1,6 от нормы
    const oxLysis = 0.07 * ox;
    const acidLysis = 0.25 * pHStress;
    const ethLysis = 0.008 * hill(eth, 200000, 2);
    const atpStress = clamp((0.45 - s.atp) / 0.35, 0, 1);
    const atpLysis = 0.08 * atpStress;
    const cdLysis = 0.006 * hill(cd, 150, 1.5);
    const rate = osmLysis + oxLysis + acidLysis + ethLysis + atpLysis + cdLysis;
    s.hemolysis = clamp(1 - (1 - s.hemolysis) * Math.exp(-rate * dt), 0, 1);
    s.viability = 1 - s.hemolysis;
    s.dead = s.hemolysis >= 0.97;

    const delivery = (1 - s.fCO - s.mHb) * 100;

    // События
    ctx.flag('co', s.fCO > 0.12 && !s.dead, `CO связался с гемоглобином: COHb ${Math.round(s.fCO * 100)}% — кислород не переносится`, 'warn');
    ctx.flag('cobad', s.fCO > 0.4 && !s.dead, `Тяжёлая гипоксия: COHb ${Math.round(s.fCO * 100)}%`, 'danger');
    ctx.flag('met', s.mHb > 0.08 && !s.dead, `Окисление Hb²⁺ → Hb³⁺: MetHb ${Math.round(s.mHb * 100)}% (нитриты, высокие дозы нитратов) — кислород переносится хуже`, 'warn');
    ctx.flag('metbad', s.mHb > 0.35 && !s.dead, `Метгемоглобинемия: MetHb ${Math.round(s.mHb * 100)}%, кровь коричневая`, 'danger');
    ctx.flag('catalase', h2o2 > 50 && !s.dead, 'Каталаза эритроцита расщепляет H₂O₂ до H₂O и O₂', 'info');
    ctx.flag('swell', s.volume > 1.18 && !s.dead, 'Гипотония: вода входит в эритроцит, клетка набухает', 'warn');
    ctx.flag('shrink', s.volume < 0.82 && !s.dead, 'Гипертония: эритроцит сморщивается (креyация)', 'warn');
    ctx.flag('hemo', s.hemolysis > 0.03 && !s.dead, 'Гемолиз: мембрана разрушается, гемоглобин выходит в среду', 'danger');
    ctx.flag('ghost', s.hemolysis >= 0.97, 'Эритроцит разрушен (тень эритроцита)', 'danger');
    ctx.flag('ox', s.ros > 0.7 && s.hemolysis < 0.97, 'Окислительный стресс: глутатион расходуется, Hb окисляется', 'warn');
    ctx.flag('cd', cd > 5 && s.hemolysis < 0.97, 'Cd²⁺ связывает глутатион эритроцита', 'warn');
    ctx.flag('acid', pH < 5.6 && s.hemolysis < 0.97, `Сильный ацидоз (pH ${pH.toFixed(2)})`, 'warn');
    ctx.flag('cn-note', s.cnBlock > 0.6 && s.hemolysis < 0.97, 'Цианид не действует: у эритроцита нет митохондрий, АТФ даёт гликолиз', 'info');
    ctx.flag('mb', mb > 0.2 && s.mHb > 0.03 && !s.dead, 'Метиленовый синий ускоряет восстановление MetHb до Hb (антидот метгемоглобинемии)', 'good');
  },

  status(s) {
    if (s.hemolysis >= 0.97) return { label: 'Гемолиз (тень эритроцита)', level: 'dead' };
    const delivery = (1 - s.fCO - s.mHb) * 100;
    if (s.hemolysis > 0.15) return { label: 'Массивный гемолиз', level: 'danger' };
    if (delivery < 60) return { label: 'Гипоксия тканей', level: 'danger' };
    if (s.volume > 1.12) return { label: 'Набухание', level: 'warn' };
    if (s.volume < 0.8) return { label: 'Сморщивание (креyация)', level: 'warn' };
    if (delivery < 85) return { label: 'Нарушен перенос O₂', level: 'warn' };
    if (s.hemolysis > 0.03 || s.viability < 0.9) return { label: 'Повреждение мембраны', level: 'warn' };
    return { label: 'Норма', level: 'ok' };
  },

  readouts(s) {
    const v = s.viability * 100;
    const delivery = clamp((1 - s.fCO - s.mHb) * 100, 0, 100);
    const mcv = s.volume * 90;
    return [
      { key: 'viability', label: 'Целостность клетки', value: v, unit: '%', digits: 0, pct: v, level: levelBelow(v, 55, 85) },
      { key: 'delivery', label: 'Перенос O₂', value: delivery, unit: '%', digits: 0, pct: delivery, level: levelBelow(delivery, 60, 85) },
      { key: 'cohb', label: 'Карбоксигемоглобин (COHb)', value: s.fCO * 100, unit: '% Hb', digits: 1, pct: s.fCO * 100, level: s.fCO > 0.3 ? 'bad' : s.fCO > 0.1 ? 'warn' : 'ok' },
      { key: 'methb', label: 'Метгемоглобин (MetHb)', value: s.mHb * 100, unit: '% Hb', digits: 1, pct: s.mHb * 100, level: s.mHb > 0.3 ? 'bad' : s.mHb > 0.08 ? 'warn' : 'ok' },
      { key: 'mcv', label: 'Объём клетки (MCV)', value: mcv, unit: 'фл', digits: 0, pct: pctOf(mcv, 40, 220),
        level: mcv > 112 ? 'warn' : mcv < 72 ? 'warn' : 'ok' },
      { key: 'atp', label: 'АТФ (гликолиз)', value: s.atp * 100, unit: '%', digits: 0, pct: clamp(s.atp * 100, 0, 100), level: levelBelow(s.atp * 100, 40, 70) },
      { key: 'gsh', label: 'Глутатион (GSH)', value: s.gsh * 100, unit: '%', digits: 0, pct: s.gsh * 100, level: levelBelow(s.gsh * 100, 30, 60) },
      { key: 'ros', label: 'Оксидативный стресс', value: s.ros, unit: 'отн. ед.', digits: 2, pct: pctOf(s.ros, 0, 1.5), level: s.ros > 1.0 ? 'bad' : s.ros > 0.5 ? 'warn' : 'ok' },
      { key: 'ph', group: 'medium', label: 'pH среды', value: s.pH, unit: '', digits: 2, pct: pctOf(s.pH, 4, 8), level: s.pH < 5.8 ? 'bad' : s.pH < 6.6 ? 'warn' : 'ok' },
      { key: 'osm', group: 'medium', label: 'Осмолярность', value: s.osm, unit: 'мОсм/л', digits: 0, pct: pctOf(s.osm, 100, 900), level: Math.abs(s.osm - 300) > 80 ? 'warn' : 'ok' },
    ];
  },

  chartSeries(s) {
    return [
      { key: 'viability', label: 'Целостность', value: s.viability * 100, unit: '%', digits: 0, domain: [0, 100] },
      { key: 'delivery', label: 'Перенос O₂', value: clamp((1 - s.fCO - s.mHb) * 100, 0, 100), unit: '%', digits: 0, domain: [0, 100] },
      { key: 'cohb', label: 'COHb', value: s.fCO * 100, unit: '%', digits: 1, domain: [0, 100] },
      { key: 'methb', label: 'MetHb', value: s.mHb * 100, unit: '%', digits: 1, domain: [0, 100] },
    ];
  },

  effects(s) {
    const out = [];
    if (s.hemolysis >= 0.97) { out.push('Эритроцит разрушен — гемоглобин в среде'); return out; }
    const m = s.medium;
    if ((m.co || 0) > 0.005) out.push(`CO конкурирует с O₂ за Hb (сродство ×${HALDANE}): COHb ${(s.fCO * 100).toFixed(1)}%`);
    if ((m.nitrite || 0) > 1) out.push(`Нитрит окисляет Hb²⁺ → Hb³⁺ (MetHb ${(s.mHb * 100).toFixed(1)}%); редуктаза восстанавливает MetHb`);
    if ((m.h2o2 || 0) > 1) out.push('Каталаза + глутатионпероксидаза обезвреживают H₂O₂ (выделяется O₂)');
    if ((m.cadmium || 0) > 0.5 || heavyMetalEq(m) > 0.5) out.push(`Тяжёлые металлы (экв. ${heavyMetalEq(m).toFixed(1)} мкМ): глутатион ${Math.round(s.gsh * 100)}%, окислительное повреждение мембраны`);
    if (s.volume > 1.05 || s.volume < 0.95) out.push(`Осмос: объём клетки ${Math.round(s.volume * 100)}% от нормы (MCV ${Math.round(s.volume * 90)} фл)`);
    if (s.volume > 1.25) out.push('Критическое набухание: мембрана не выдерживает — гемолиз');
    if (s.volume < 0.82) out.push('Гипертоническая среда: клетка сморщивается (обратимо)');
    if ((m.cyanide || 0) > 5) out.push('Цианид не влияет: АТФ образуется гликолизом, митохондрий нет');
    if (hill(m.ethanol || 0, 200000, 2) > 0.1) out.push('Высокие концентрации этанола повреждают мембрану');
    out.push(...interactionNotes(s, 'erythrocyte'));
    out.push(...drugNotes(s, 'erythrocyte'));
    out.push(...protectiveNotes(s));
    return out;
  },
};
