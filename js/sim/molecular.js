/**
 * Молекулярный профиль камеры для анимации: целостность мембраны и клеточной стенки,
 * повреждение ДНК, занятость рецепторов/ферментов/каналов и короткие молекулярные события.
 * Чистый модуль без DOM — используется рендером «Молекулярного уровня» и тестами.
 */
import { clamp, hill } from './kinetics.js';
import { heavyMetalEq, oxStress } from './cellKit.js';
import { drugOccupancy } from './drugKit.js';
import { CHEMICALS, chemColor, chemShort } from '../data/chemicals.js';

const pct = (x) => Math.round(clamp(x, 0, 1) * 100);
const ENV = new Set(['water', 'soil']);
const CELL_KINDS = {
  neuron: 'cell', cardiomyocyte: 'cell', hepatocyte: 'cell', immune: 'cell',
  erythrocyte: 'erythrocyte', bacteria: 'bacteria', yeast: 'yeast', plant: 'plant', hemodynamics: 'vessel',
};
const NO_DNA = new Set(['erythrocyte', 'water', 'soil']);

const lig = (id) => ({ label: chemShort(id), color: chemColor(id) });
const has = (m, id, th = 1e-4) => (m[id] || 0) > th;

/**
 * Целостность мембраны (для абиотических сред — null).
 * integrity — доля сохранившейся мембраны/стенки (0…1); stress — молекулярный стресс (0…1);
 * wall/wallDamage — клеточная стенка (бактерии, дрожжи, растение); kind — тип сцены для рендера.
 */
export function membraneState(objId, s) {
  if (ENV.has(objId)) return null;
  const m = s.medium || {};
  const ox = oxStress(s.ros || 0);
  const dead = Boolean(s.dead);
  if (objId === 'erythrocyte') {
    const hem = clamp(s.hemolysis || 0, 0, 1);
    const vol = s.volume ?? 1;
    const swell = clamp((vol - 1.05) / 0.3, 0, 1);
    const shrink = clamp((0.95 - vol) / 0.2, 0, 1);
    const stress = clamp(Math.max(ox, swell, shrink) + 0.25 * hem, 0, 1);
    const integrity = clamp(1 - hem, 0, 1);
    const label = dead || hem > 0.6 ? 'Гемолиз: мембрана разрушена'
      : hem > 0.12 ? `Гемолиз ${pct(hem)} %`
        : hem > 0.02 ? `Повреждение мембраны ${pct(hem)} %`
          : swell > 0.35 ? 'Набухание: гипотонический осмос'
            : shrink > 0.35 ? 'Сморщивание: гипертонический осмос'
              : 'Мембрана цела';
    return { kind: 'erythrocyte', integrity, stress, wall: 0, wallDamage: 0, label };
  }
  if (objId === 'hemodynamics') {
    const perm = s.perm ?? 1;
    const integrity = clamp(1 / Math.max(1, perm) - 0.15 * ox, 0.15, 1);
    const stress = clamp((perm - 1) / 0.7 + 0.35 * ox, 0, 1);
    const label = perm > 1.45 ? 'Барьер сосудов разрушен: отёк'
      : perm > 1.15 ? 'Повышенная проницаемость эндотелия'
        : ox > 0.45 ? 'Окислительное повреждение эндотелия'
          : 'Эндотелий цел';
    return { kind: 'vessel', integrity, stress, wall: 0, wallDamage: 0, label };
  }
  const viab = clamp(s.viability ?? 1, 0, 1);
  let wall = 0;
  let extra = 0;
  if (objId === 'bacteria') {
    const lysis = (s.ampOcc || 0) * (s.growthActivity || 0) * 1.6;
    const hypo = hill(m.hypochlorite || 0, 200, 1);
    wall = clamp(lysis + 0.5 * hypo + 0.4 * (1 - viab), 0, 1);
    extra = 0.35 * (1 - viab) + 0.2 * wall;
  } else if (objId === 'plant') {
    wall = clamp(0.5 * clamp((5.6 - (s.pH ?? 7.4)) / 1.4, 0, 1) + 0.35 * (1 - viab), 0, 1);
    extra = 0.2 * wall;
  } else if (objId === 'yeast') {
    wall = clamp(0.3 * (1 - viab) + 0.2 * hill(m.hypochlorite || 0, 300, 1), 0, 1);
  } else if (objId === 'neuron') {
    extra = clamp((s.excitotox || 0) * 0.7 + ((s.atp ?? 1) < 0.3 ? 0.25 : 0), 0, 1);
  } else if (objId === 'immune') {
    extra = clamp(s.apoptosis || 0, 0, 1) * 0.6;
  }
  const stress = clamp(Math.max(ox + extra * 0.5, extra, 1 - viab), 0, 1);
  const integrity = clamp(viab * (1 - 0.3 * wall), 0, 1);
  let label;
  if (dead || integrity < 0.06) label = objId === 'bacteria' ? 'Лизис: стенка и мембрана разрушены' : 'Мембрана разрушена: гибель клетки';
  else if (wall > 0.45) label = 'Разрушение клеточной стенки';
  else if (extra > 0.28 && objId === 'neuron') label = 'Эксцитотоксичность: мембрана повреждена';
  else if (integrity < 0.6) label = `Повреждение мембраны (${pct(integrity)} %)`;
  else if (stress > 0.28) label = 'Окислительное повреждение мембраны';
  else label = objId === 'bacteria' || objId === 'yeast' || objId === 'plant' ? 'Стенка и мембрана целы' : 'Мембрана цела';
  return { kind: CELL_KINDS[objId] || 'cell', integrity, stress, wall, wallDamage: wall, label };
}

/** Повреждение ДНК (ROS, тяжёлые металлы, гипохлорит, эксцитотоксичность). У эритроцита и сред ДНК нет. */
export function dnaState(objId, s) {
  if (NO_DNA.has(objId)) {
    return { present: false, damage: 0, label: objId === 'erythrocyte' ? 'ДНК отсутствует: эритроцит без ядра' : 'Неживая среда: ДНК нет', causes: [] };
  }
  const m = s.medium || {};
  const ox = oxStress(s.ros || 0);
  const metal = heavyMetalEq(m);
  const hypo = hill(m.hypochlorite || 0, 300, 1);
  const exc = clamp(s.excitotox || 0, 0, 1);
  const parts = [
    { label: 'ROS', v: 0.55 * ox },
    { label: 'тяжёлые металлы', v: 0.45 * hill(metal * 0.5, 15, 1) },
    { label: 'гипохлорит', v: 0.3 * hypo },
    { label: 'эксцитотоксичность', v: 0.25 * exc },
  ];
  let damage = clamp(parts.reduce((a, p) => a + p.v, 0), 0, 1);
  if (s.dead) damage = 1;
  const causes = parts.filter((p) => p.v > 0.06).sort((a, b) => b.v - a.v).map((p) => p.label);
  if (s.dead) causes.unshift('гибель клетки');
  const label = damage < 0.08 ? 'ДНК цела' : damage < 0.3 ? 'Единичные разрывы ДНК' : damage < 0.62 ? 'Множественные разрывы цепей' : 'Фрагментация ДНК';
  return { present: true, damage, label, causes };
}

/** Занятость молекулярных мишеней камеры (белки-каналы, рецепторы, ферменты, рибосомы). */
export function molecularTargets(objId, s) {
  const m = s.medium || {};
  const o = drugOccupancy(m);
  const out = [];
  if (objId === 'neuron') {
    const naBlocked = (s.blockNa || 0) > 0.15;
    out.push({ id: 'NaV', name: 'Na⁺-канал', kind: 'channel', place: 'membrane', ion: 'Na⁺', ionColor: '#7fe9ff', occ: s.blockNa || 0, blocked: naBlocked, ligand: has(m, 'ttx') ? lig('ttx') : null, flow: naBlocked ? 0 : clamp((s.activity || 0) / 1.1, 0.12, 1), note: naBlocked ? `блокада ${pct(s.blockNa)} %` : 'проводит Na⁺' });
    const strOcc = s.strOcc || o.str;
    out.push({ id: 'GlyR', name: 'глициновый рецептор', kind: 'channel', place: 'membrane', ion: 'Cl⁻', ionColor: '#b9c9ff', occ: strOcc, blocked: strOcc > 0.2, ligand: strOcc > 0.02 ? lig('strychnine') : null, flow: clamp(0.5 - strOcc * 0.5, 0, 0.5), note: strOcc > 0.2 ? `блокада стрихнином ${pct(strOcc)} %` : 'Cl⁻-торможение' });
    const ach = s.occACh || 0;
    const nic = hill(m.nicotine || 0, 0.3, 1);
    if (ach > 0.05 || nic > 0.05 || has(m, 'acetylcholine') || has(m, 'nicotine')) {
      out.push({ id: 'nAChR', name: 'н-холинорецептор', kind: 'channel', place: 'membrane', ion: 'Na⁺', ionColor: '#7fe9ff', occ: Math.max(ach, nic), blocked: false, ligand: ach >= nic ? { label: 'АХ', color: chemColor('acetylcholine') } : lig('nicotine'), flow: Math.max(ach, nic), note: `активация ${pct(Math.max(ach, nic))} %` });
    }
    if (has(m, 'morphine') || has(m, 'naloxone')) {
      const nalWin = o.nal > 0.3 && has(m, 'naloxone');
      out.push({ id: 'MOR', name: 'μ-опиоидный рецептор', kind: 'receptor', place: 'membrane', occ: o.mor, blocked: false, ligand: nalWin ? lig('naloxone') : lig('morphine'), note: nalWin ? `налоксон вытеснил морфин (${pct(o.nal)} %)` : `опиоидное торможение ${pct(o.mor)} %` });
    }
    if (has(m, 'diazepam') || has(m, 'flumazenil')) {
      const flumWin = o.flum > 0.3 && has(m, 'flumazenil');
      out.push({ id: 'GABA', name: 'GABA_A-рецептор', kind: 'channel', place: 'membrane', ion: 'Cl⁻', ionColor: '#b9c9ff', occ: o.dz, blocked: false, ligand: flumWin ? lig('flumazenil') : lig('diazepam'), flow: clamp(o.dz * 0.8, 0, 0.8), note: flumWin ? `флумазенил ${pct(o.flum)} %` : `Cl⁻-ток ${pct(o.dz)} %` });
    }
    if (has(m, 'paraxon') || has(m, 'pralidoxime')) {
      out.push({ id: 'AChE', name: 'ацетилхолинэстераза', kind: 'enzyme', place: 'membrane', occ: o.acheBlock, blocked: o.acheBlock > 0.2, ligand: o.acheBlock > 0.03 ? lig('paraxon') : null, antidote: has(m, 'pralidoxime') ? lig('pralidoxime') : null, flow: (1 - o.acheBlock) * clamp((m.acetylcholine || 0) / 5, 0, 1), note: o.acheBlock > 0.2 ? `фосфорилирована ${pct(o.acheBlock)} %` : (has(m, 'pralidoxime') ? 'реактивирована пралидоксимом' : 'гидролизует АХ') });
    }
  } else if (objId === 'cardiomyocyte') {
    out.push({ id: 'Beta1', name: 'β₁-адренорецептор', kind: 'receptor', place: 'membrane', occ: s.occAdr || 0, blocked: o.bb > 0.25, ligand: o.bb > 0.25 ? lig('propranolol') : (has(m, 'adrenaline') ? lig('adrenaline') : null), note: o.bb > 0.25 ? `β-блокада ${pct(o.bb)} %` : `адреналин ${pct(s.occAdr || 0)} %` });
    out.push({ id: 'Cav', name: 'Ca²⁺-канал L-типа', kind: 'channel', place: 'membrane', ion: 'Ca²⁺', ionColor: '#ffd08a', occ: o.ccb, blocked: o.ccb > 0.2, ligand: o.ccb > 0.05 ? lig('verapamil') : null, flow: clamp((s.contractility ?? 1) * 0.6 * (1 - (o.ccb || 0)), 0.08, 0.85), note: o.ccb > 0.2 ? `блокада верапамилом ${pct(o.ccb)} %` : 'вход Ca²⁺' });
    out.push({ id: 'M2', name: 'M2-холинорецептор', kind: 'receptor', place: 'membrane', occ: s.occM2 || 0, blocked: (s.blockM2 || 0) > 0.5, ligand: (s.blockM2 || 0) > 0.5 ? lig('atropine') : (has(m, 'acetylcholine') ? { label: 'АХ', color: chemColor('acetylcholine') } : null), note: (s.blockM2 || 0) > 0.5 ? `атропин ${pct(s.blockM2)} %` : `вагус ${pct(s.occM2 || 0)} %` });
    out.push({ id: 'NKA', name: 'Na⁺/K⁺-АТФаза', kind: 'pump', place: 'membrane', occ: o.dig, blocked: o.digTox > 0.3, ligand: o.dig > 0.03 ? lig('digoxin') : null, flow: clamp(1 - 0.6 * (o.dig || 0), 0.2, 1), note: `дигоксин ${pct(o.dig)} %` });
  } else if (objId === 'hepatocyte') {
    const eth = m.ethanol || 0;
    const ac = s.acetaldehyde || 0;
    const apap = m.paracetamol || 0;
    out.push({ id: 'GLUT2', name: 'GLUT2 (глюкоза)', kind: 'channel', place: 'membrane', ion: 'Glc', ionColor: '#7ff0e0', occ: 0, blocked: false, ligand: null, flow: clamp((m.glucose || 0) / 8000, 0.1, 0.8), note: `глюкоза ${((m.glucose || 0) / 1000).toFixed(1)} мМ` });
    if (eth > 100 || has(m, 'disulfiram')) {
      out.push({ id: 'ADH', name: 'алкогольдегидрогеназа', kind: 'enzyme', place: 'cyto', occ: hill(eth, 3000, 1), blocked: false, ligand: eth > 100 ? lig('ethanol') : null, substrate: 'этанол', product: 'ацетальдегид', flow: clamp(eth / 8000, 0, 1), note: eth > 100 ? 'этанол → ацетальдегид' : 'свободна' });
    }
    if (ac > 5 || o.dsf > 0.1 || has(m, 'ethanol')) {
      out.push({ id: 'ALDH', name: 'альдегиддегидрогеназа', kind: 'enzyme', place: 'cyto', occ: o.dsf, blocked: o.dsf > 0.2, ligand: o.dsf > 0.2 ? lig('disulfiram') : null, substrate: 'ацетальдегид', product: 'ацетат', flow: ac > 5 ? clamp(ac / 2000, 0.05, 1) * (1 - 0.88 * o.dsf) : 0, note: o.dsf > 0.2 ? `блокада дисульфирамом ${pct(o.dsf)} %` : (ac > 5 ? 'ацетальдегид → ацетат' : 'свободна') });
    }
    if (apap > 10 || o.dsf > 0.3) {
      out.push({ id: 'CYP2E1', name: 'CYP2E1', kind: 'enzyme', place: 'cyto', occ: hill(apap, 500, 1) * (1 - 0.5 * o.dsf), blocked: o.dsf > 0.3, ligand: o.dsf > 0.3 ? lig('disulfiram') : lig('paracetamol'), substrate: 'парацетамол', product: 'NAPQI', flow: apap > 10 ? clamp(apap / 5000, 0.1, 1) * (1 - 0.5 * o.dsf) : 0, note: o.dsf > 0.3 ? `ингибирован дисульфирамом (${pct(0.5 * o.dsf)} %)` : (apap > 10 ? 'парацетамол → NAPQI' : 'свободен') });
    }
  } else if (objId === 'erythrocyte') {
    const fCO = s.fCO || 0;
    const met = s.mHb || 0;
    out.push({ id: 'Hb', name: 'гемоглобин', kind: 'enzyme', place: 'cyto', occ: fCO, blocked: met > 0.4, ligand: fCO > 0.02 ? lig('co') : { label: met > 0.05 ? 'MetHb' : 'O₂', color: met > 0.05 ? '#b98a5a' : '#7fd8ff' }, substrate: 'O₂', product: 'O₂Hb', flow: met > 0.02 ? clamp(1 - met, 0.05, 1) : 0.6, note: met > 0.05 ? `MetHb ${pct(met)} %` : (fCO > 0.02 ? `COHb ${pct(fCO)} %` : 'переносит O₂') });
    if (met > 0.01 || has(m, 'methylene_blue')) {
      const mb = has(m, 'methylene_blue');
      out.push({ id: 'Red', name: 'MetHb-редуктаза', kind: 'enzyme', place: 'cyto', occ: 0, blocked: false, ligand: mb ? lig('methylene_blue') : null, substrate: 'MetHb', product: 'Hb', flow: met > 0.01 ? clamp(met * 1.2, 0.1, 1) * (mb ? 1 : 0.5) : 0, note: mb ? 'метиленовый синий ускоряет восстановление' : 'восстанавливает MetHb' });
    }
    out.push({ id: 'Band3', name: 'Cl⁻/HCO₃⁻-обменник', kind: 'channel', place: 'membrane', ion: 'Cl⁻', ionColor: '#b9c9ff', occ: 0, blocked: false, ligand: null, flow: 0.45, note: 'газообмен тканей' });
  } else if (objId === 'bacteria') {
    const amp = s.ampOcc || 0;
    out.push({ id: 'PBP', name: 'PBP (сборка стенки)', kind: 'enzyme', place: 'membrane', occ: amp, blocked: amp > 0.2, ligand: amp > 0.03 ? lig('ampicillin') : null, flow: (1 - amp) * clamp((s.growthActivity || 0) / 0.8, 0, 1), note: amp > 0.2 ? `ампициллин ${pct(amp)} %` : 'синтез пептидогликана' });
    if ((s.blac || 0) > 0.02) {
      out.push({ id: 'AmpC', name: 'β-лактамаза AmpC', kind: 'enzyme', place: 'cyto', occ: s.blac || 0, blocked: false, ligand: amp > 0.03 ? lig('ampicillin') : null, substrate: 'ампициллин', product: 'гидролизат', flow: clamp(s.blac || 0, 0, 1), note: `гидролиз ${pct(s.blac)} %` });
    }
    const strep = s.strepOcc || 0;
    const doxy = s.doxyOcc || 0;
    if (strep > 0.02 || doxy > 0.02) {
      const occ = Math.max(strep, doxy);
      out.push({ id: 'Rib30S', name: 'рибосома 30S', kind: 'ribosome', place: 'cyto', occ, blocked: occ > 0.2, ligand: doxy >= strep ? lig('doxycycline') : lig('streptomycin'), flow: clamp((s.growthActivity || 0) / 0.8, 0, 1) * (1 - occ), note: doxy >= strep ? `доксициклин ${pct(doxy)} %` : `стрептомицин ${pct(strep)} %` });
    }
  } else if (objId === 'yeast') {
    const glu = m.glucose || 0;
    const eth = m.ethanol || 0;
    out.push({ id: 'Ferment', name: 'брожение (пируват → этанол)', kind: 'enzyme', place: 'cyto', occ: hill(eth, 50000, 1.5), blocked: false, ligand: eth > 5000 ? lig('ethanol') : (glu > 500 ? lig('glucose') : null), substrate: 'глюкоза', product: 'этанол + CO₂', flow: clamp((s.mu || 0) / 0.03, 0.05, 1), note: `этанол ${(eth / 1000).toFixed(0)} мМ${(s.ethanolInhib || 0) > 0.2 ? ' — ингибирование' : ''}` });
    out.push({ id: 'HATPase', name: 'H⁺-АТФаза плазмалеммы', kind: 'pump', place: 'membrane', occ: 0, blocked: (s.atp || 1) < 0.3, ligand: null, flow: clamp(s.atp || 0, 0.1, 1), note: `АТФ ${pct(s.atp || 0)} %` });
  } else if (objId === 'plant') {
    const atr = s.atrOcc || 0;
    out.push({ id: 'PSII', name: 'фотосистема II (белок D1)', kind: 'psii', place: 'membrane', occ: atr, blocked: atr > 0.2, ligand: atr > 0.03 ? lig('atrazine') : null, flow: clamp(s.ps || 0, 0, 1), note: atr > 0.2 ? `атразин ${pct(atr)} %` : `фотосинтез ${pct(s.ps || 0)} %` });
    if (hill(m.nitrate || 0, 500, 1) > 0.05) {
      out.push({ id: 'NR', name: 'нитратредуктаза', kind: 'enzyme', place: 'cyto', occ: 0, blocked: false, ligand: null, substrate: 'NO₃⁻', product: 'аминокислоты', flow: clamp(hill(m.nitrate || 0, 1500, 1), 0.05, 1), note: `нитрат ${Math.round(m.nitrate || 0)} мкМ` });
    }
  } else if (objId === 'immune') {
    const lps = s.lpsOcc || 0;
    out.push({ id: 'TLR4', name: 'TLR4 (распознавание ЛПС)', kind: 'receptor', place: 'membrane', occ: lps, blocked: false, ligand: lps > 0.03 ? lig('lps') : null, flow: clamp(s.activation || 0, 0, 1), note: lps > 0.03 ? `ЛПС ${pct(lps)} % → NF-κB` : 'покой' });
    if (has(m, 'aspirin') || o.asa > 0.05) {
      out.push({ id: 'COX', name: 'циклооксигеназа (ЦОГ)', kind: 'enzyme', place: 'cyto', occ: o.asa, blocked: o.asa > 0.15, ligand: lig('aspirin'), substrate: 'арахидоновая кислота', product: 'простагландины', flow: clamp(1 - (o.asa || 0), 0.05, 1), note: `аспирин ${pct(o.asa)} %` });
    }
    if (has(m, 'cortisol') || (s.cortOcc || 0) > 0.05) {
      out.push({ id: 'GR', name: 'глюкокортикоидный рецептор', kind: 'receptor', place: 'cyto', occ: s.cortOcc || 0, blocked: false, ligand: lig('cortisol'), note: `кортизол ${pct(s.cortOcc || 0)} % → ↓NF-κB` });
    }
  } else if (objId === 'hemodynamics') {
    const a1 = s.a1 || 0;
    const b2 = s.b2 || 0;
    const m3 = s.m3 || 0;
    const h1 = s.h1 || 0;
    out.push({ id: 'a1', name: 'α₁-адренорецептор', kind: 'receptor', place: 'membrane', occ: a1, blocked: false, ligand: a1 > 0.03 ? lig('adrenaline') : null, note: `сокращение сосудов ${pct(a1)} %` });
    out.push({ id: 'b2', name: 'β₂-адренорецептор', kind: 'receptor', place: 'membrane', occ: b2, blocked: o.bb > 0.25, ligand: o.bb > 0.25 ? lig('propranolol') : (b2 > 0.03 ? lig('adrenaline') : null), note: o.bb > 0.25 ? `β-блокада ${pct(o.bb)} %` : `вазодилатация ${pct(b2)} %` });
    out.push({ id: 'm3', name: 'M3-рецептор эндотелия', kind: 'receptor', place: 'membrane', occ: m3, blocked: false, ligand: m3 > 0.03 ? { label: 'АХ', color: chemColor('acetylcholine') } : null, note: `NO ${(s.no ?? 0.15).toFixed(2)} отн. ед.` });
    out.push({ id: 'h1', name: 'H1-рецептор', kind: 'receptor', place: 'membrane', occ: h1, blocked: (s.blockH1 || 0) > 0.5, ligand: (s.blockH1 || 0) > 0.5 ? lig('loratadine') : (h1 > 0.03 ? lig('histamine') : null), note: (s.blockH1 || 0) > 0.5 ? `лоратадин ${pct(s.blockH1)} %` : `проницаемость ${pct(h1)} %` });
  }
  return out;
}

/** Молекулы, плавающие в среде (для панели и анимации): топ по концентрации. */
function topMolecules(m, limit = 6) {
  const arr = [];
  for (const c of CHEMICALS) {
    if (c.id === 'water' || c.id === 'glucose') continue;
    const conc = m[c.id] || 0;
    if (conc > 0.05) arr.push({ id: c.id, label: c.short, name: c.name, color: c.color, conc });
  }
  arr.sort((a, b) => b.conc - a.conc);
  return arr.slice(0, limit);
}

function envProfile(objId, s) {
  const m = s.medium || {};
  if (objId === 'water') {
    return {
      kind: 'water', ph: s.pH, o2: s.o2 * 0.032, quality: s.quality, alk: s.alk, dic: s.dic,
      sorbed: s.cdSorbed || 0, pollutants: topMolecules(m),
    };
  }
  return {
    kind: 'soil', ph: s.pH, quality: s.quality, kd: s.kd, fDiss: s.fDiss,
    cdDiss: s.cdDiss || 0, pollutants: topMolecules(m),
  };
}

function cellEvents(objId, s, mem, dna, targets) {
  const out = [];
  const ox = oxStress(s.ros || 0);
  if (mem) {
    if (mem.stress > 0.35 || mem.integrity < 0.9) out.push(`Мембрана: ${mem.label}`);
    if (objId === 'bacteria' && (s.ampOcc || 0) > 0.2 && (s.growthActivity || 0) > 0.1) out.push('Ампициллин связал PBP: пептидогликан не строится → осмотический лизис');
    if (objId === 'hemodynamics' && (s.perm ?? 1) > 1.15) out.push('Эндотелий: плазма уходит в интерстиций (отёк), ОЦК падает');
  }
  if (dna && dna.present && dna.damage > 0.08) {
    out.push(`ДНК: ${dna.label}${dna.causes.length ? ` (${dna.causes.slice(0, 2).join(', ')})` : ''}`);
  }
  if (ox > 0.3) out.push(`ROS ${(s.ros || 0).toFixed(2)}: перекисное окисление липидов и разрывы ДНК`);
  if ((s.atp ?? 1) < 0.55) out.push(`Энергетика: АТФ ${pct(s.atp)} % — ионные насосы не справляются`);
  for (const t of targets) {
    if (out.length >= 6) break;
    if (t.note) out.push(`${t.name}: ${t.note}`);
  }
  if (!out.length && mem) out.push(`Мембрана: ${mem.label}`);
  if (out.length < 2 && dna && dna.present) out.push(`ДНК: ${dna.label}`);
  return out.slice(0, 6);
}

function envEvents(objId, env) {
  const out = [];
  if (env.kind === 'water') {
    out.push(`Вода: pH ${env.ph.toFixed(2)} (карбонатный буфер, ALK ${Math.round(env.alk)} мкМ-экв/л)`);
    out.push(`Кислород ${env.o2.toFixed(1)} мг/л · качество ${Math.round(env.quality)}/100`);
    for (const p of env.pollutants.slice(0, 3)) out.push(`${p.name} (${p.label}): ${p.conc < 1 ? p.conc.toFixed(2) : Math.round(p.conc)} мкМ — гидролиз, распад, сорбция`);
    if ((env.sorbed || 0) > 0.5) out.push(`Cd²⁺ сорбируется взвесью и донными отложениями (${Math.round(env.sorbed)} мкМ)`);
  } else {
    out.push(`Почва: pH ${env.ph.toFixed(2)}, Kd ${Math.round(env.kd)} л/кг — сорбировано ${pct(1 - env.fDiss)} %`);
    out.push(`Качество ${Math.round(env.quality)}/100 · подвижный Cd²⁺ ${env.cdDiss.toFixed(2)} мкМ`);
    for (const p of env.pollutants.slice(0, 3)) out.push(`${p.name} (${p.label}): ${p.conc < 1 ? p.conc.toFixed(2) : Math.round(p.conc)} мкМ — сорбция гумусом и деградация`);
  }
  return out.slice(0, 6);
}

/**
 * Полный молекулярный профиль камеры для анимации.
 * @param {string} objId
 * @param {object} s состояние камеры (world.objects[id].state)
 */
export function molecularProfile(objId, s) {
  const membrane = membraneState(objId, s);
  const dna = dnaState(objId, s);
  const env = ENV.has(objId) ? envProfile(objId, s) : null;
  const targets = ENV.has(objId) ? [] : molecularTargets(objId, s);
  const events = env ? envEvents(objId, env) : cellEvents(objId, s, membrane, dna, targets);
  return { objId, membrane, dna, targets, env, events };
}
