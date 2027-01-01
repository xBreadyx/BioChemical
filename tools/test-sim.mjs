/**
 * Поведенческие тесты научной модели: запуск в Node без браузера — `npm test`.
 * Проверяем ключевые механизмы для каждой камеры; при регрессии тест покажет расхождение.
 */
import { World } from '../js/sim/world.js';
import { solvePH } from '../js/sim/models/water.js';
import { runControl, compareWithControl } from '../js/sim/compare.js';
import { doseResponse, describeDoseResponse, analyzeCurve } from '../js/sim/doseResponse.js';
import { buildProtocol, parseProtocol, applyProtocol, protocolCSV, journalCSV } from '../js/sim/protocol.js';

let passed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) passed++;
  else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/** Создать мир, при необходимости внести вещества и прокрутить минуты. */
function run({ add = [], minutes = 0, mutate = null } = {}) {
  const w = new World();
  for (const [obj, chem, dose] of add) w.addChemical(obj, chem, dose);
  if (mutate) mutate(w);
  const steps = Math.round(minutes / 0.25);
  for (let i = 0; i < steps; i++) w.stepOnce();
  return w;
}
const S = (w, id) => w.getObject(id).state;
const approx = (v, lo, hi) => v >= lo && v <= hi;

console.log('\n— Базовая устойчивость (120 мин без воздействий) —');
{
  const w = run({ minutes: 120 });
  for (const id of ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'plant']) {
    const st = w.getObject(id).model.status(S(w, id));
    check(`${id}: норма без веществ`, st.level === 'ok', `статус «${st.label}», viability=${S(w, id).viability.toFixed(2)}`);
  }
  check('bacteria: растёт на глюкозе', S(w, 'bacteria').biomass > 0.5, `OD=${S(w, 'bacteria').biomass.toFixed(2)}`);
  check('yeast: растёт и сбраживает глюкозу', S(w, 'yeast').biomass > 0.35 && (S(w, 'yeast').medium.ethanol || 0) > 2000);
  check('plant: фотосинтез идёт', S(w, 'plant').ps > 0.8);
  const wq = w.getObject('water').model.status(S(w, 'water'));
  check('water: чистая', wq.level === 'ok' && approx(S(w, 'water').pH, 7.4, 8.1), `pH=${S(w, 'water').pH.toFixed(2)}, q=${S(w, 'water').quality}`);
  const sq = w.getObject('soil').model.status(S(w, 'soil'));
  check('soil: здорова', sq.level === 'ok' && approx(S(w, 'soil').pH, 6.4, 6.6), `pH=${S(w, 'soil').pH.toFixed(2)}`);
}

console.log('— Нейрон —');
{
  const w = run({ add: [['neuron', 'acetylcholine', 10]], minutes: 1.5 });
  check('АХ возбуждает нейрон', S(w, 'neuron').activity > 0.7, `activity=${S(w, 'neuron').activity.toFixed(2)}`);
  const w8 = run({ add: [['neuron', 'acetylcholine', 10]], minutes: 10 });
  check('АХ гидролизуется АХЭ', (S(w8, 'neuron').medium.acetylcholine || 0) < 0.5 && S(w8, 'neuron').activity < 0.15,
    `ACh=${S(w8, 'neuron').medium.acetylcholine?.toFixed(2)}, act=${S(w8, 'neuron').activity.toFixed(2)}`);

  const wt = run({ add: [['neuron', 'ttx', 0.05]], minutes: 10 });
  check('TTX блокирует Na⁺-каналы и возбудимость', S(wt, 'neuron').blockNa > 0.6 && S(wt, 'neuron').activity < 0.03,
    `block=${S(wt, 'neuron').blockNa.toFixed(2)}`);
  check('TTX не убивает клетку за 10 мин', S(wt, 'neuron').viability > 0.95, `viab=${S(wt, 'neuron').viability.toFixed(2)}`);
  const wt2 = run({ add: [['neuron', 'ttx', 0.5], ['neuron', 'acetylcholine', 50]], minutes: 1 });
  check('TTX предотвращает возбуждение АХ', S(wt2, 'neuron').activity < 0.05, `act=${S(wt2, 'neuron').activity.toFixed(2)}`);

  const wc = run({ add: [['neuron', 'cyanide', 100]], minutes: 15 });
  check('Цианид обрушивает АТФ нейрона', S(wc, 'neuron').atp < 0.2, `atp=${S(wc, 'neuron').atp.toFixed(2)}`);
  const wc2 = run({ add: [['neuron', 'cyanide', 100]], minutes: 60 });
  check('Цианид убивает нейрон', S(wc2, 'neuron').viability < 0.3, `viab=${S(wc2, 'neuron').viability.toFixed(2)}`);

  const wf = run({ add: [['neuron', 'caffeine', 100]], minutes: 30 });
  check('Кофеин повышает возбудимость без гибели', approx(S(wf, 'neuron').activity, 0.25, 0.6) && S(wf, 'neuron').viability > 0.95,
    `act=${S(wf, 'neuron').activity.toFixed(2)}, viab=${S(wf, 'neuron').viability.toFixed(2)}`);

  const wo = run({ add: [['neuron', 'h2o2', 0.5]], minutes: 30 });
  check('H₂O₂ 0,5 мМ повреждает нейрон (слабая каталаза)', S(wo, 'neuron').viability < 0.85, `viab=${S(wo, 'neuron').viability.toFixed(2)}, ros=${S(wo, 'neuron').ros.toFixed(2)}`);
  const wcaf = run({ add: [['neuron', 'caffeine', 1000], ['neuron', 'acetylcholine', 200]], minutes: 13 });
  check('АХ + кофеин → эксцитотоксичность', S(wcaf, 'neuron').excitotox > 0.2, `ex=${S(wcaf, 'neuron').excitotox.toFixed(2)}, act=${S(wcaf, 'neuron').activity.toFixed(2)}`);
}

console.log('— Кардиомиоцит —');
{
  const w = run({ add: [['cardiomyocyte', 'adrenaline', 1]], minutes: 6 });
  check('Адреналин повышает ЧСС', S(w, 'cardiomyocyte').hr > 105, `hr=${S(w, 'cardiomyocyte').hr.toFixed(0)}`);
  const w2 = run({ add: [['cardiomyocyte', 'adrenaline', 1]], minutes: 45 });
  check('ЧСС возвращается к норме после распада адреналина', approx(S(w2, 'cardiomyocyte').hr, 60, 80), `hr=${S(w2, 'cardiomyocyte').hr.toFixed(0)}`);

  const wa = run({ add: [['cardiomyocyte', 'atropine', 0.3]], minutes: 20 });
  check('Атропин снимает вагусный тонус (ЧСС растёт)', S(wa, 'cardiomyocyte').hr > 70 && S(wa, 'cardiomyocyte').blockM2 > 0.9, `hr=${S(wa, 'cardiomyocyte').hr.toFixed(1)}`);
  const wach = run({ add: [['cardiomyocyte', 'atropine', 0.3]], minutes: 20, mutate: (w) => {} });
  wach.addChemical('cardiomyocyte', 'acetylcholine', 50);
  for (let i = 0; i < 4; i++) wach.stepOnce();
  check('Атропин блокирует эффект АХ на M2', S(wach, 'cardiomyocyte').occM2 < 0.05, `occM2=${S(wach, 'cardiomyocyte').occM2.toFixed(3)}`);

  const wt = run({ add: [['cardiomyocyte', 'ttx', 0.2]], minutes: 25 });
  check('TTX останавливает сердце', S(wt, 'cardiomyocyte').hr < 10 && S(wt, 'cardiomyocyte').contractility < 0.15,
    `hr=${S(wt, 'cardiomyocyte').hr.toFixed(1)}, contr=${S(wt, 'cardiomyocyte').contractility.toFixed(2)}`);
  check('TTX: клетка ещё жива через 25 мин', S(wt, 'cardiomyocyte').viability > 0.9, `viab=${S(wt, 'cardiomyocyte').viability.toFixed(2)}`);

  const wcn = run({ add: [['cardiomyocyte', 'cyanide', 100]], minutes: 15 });
  check('Цианид обрушивает АТФ и сократимость', S(wcn, 'cardiomyocyte').atp < 0.3 && S(wcn, 'cardiomyocyte').contractility < 0.6,
    `atp=${S(wcn, 'cardiomyocyte').atp.toFixed(2)}, contr=${S(wcn, 'cardiomyocyte').contractility.toFixed(2)}`);
  const wcn2 = run({ add: [['cardiomyocyte', 'cyanide', 100]], minutes: 60 });
  check('Цианид убивает кардиомиоцит', S(wcn2, 'cardiomyocyte').viability < 0.4, `viab=${S(wcn2, 'cardiomyocyte').viability.toFixed(2)}`);

  const warr = run({ add: [['cardiomyocyte', 'adrenaline', 50]], minutes: 8 });
  check('Высокая доза адреналина даёт аритмию', S(warr, 'cardiomyocyte').arrhythmia > 0.35, `arr=${S(warr, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
}

console.log('— Гепатоцит —');
{
  let w = run({ add: [['hepatocyte', 'ethanol', 50]], minutes: 30 });
  const st = S(w, 'hepatocyte');
  check('Этанол 50 мМ метаболизируется (ацетат растёт)', (st.medium.acetate || 0) > 5000 && (st.medium.ethanol || 0) < 50000);
  check('Умеренная доза этанола не убивает гепатоцит', st.viability > 0.85, `viab=${st.viability.toFixed(2)}, AcH=${st.acetaldehyde.toFixed(0)}`);
  w = run({ add: [['hepatocyte', 'ethanol', 30]], minutes: 40 });
  check('Пик ацетальдегида умеренный', st.acetaldehyde < 200, `AcH=${S(w, 'hepatocyte').acetaldehyde.toFixed(0)}`);

  w = run({ add: [['hepatocyte', 'ethanol', 400]], minutes: 25 });
  check('Высокая доза этанола → ацетальдегид накапливается', S(w, 'hepatocyte').acetaldehyde > 600, `AcH=${S(w, 'hepatocyte').acetaldehyde.toFixed(0)}`);
  w = run({ add: [['hepatocyte', 'ethanol', 600]], minutes: 60 });
  check('Острая алкогольная интоксикация гепатоцита', S(w, 'hepatocyte').viability < 0.6, `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, AcH=${S(w, 'hepatocyte').acetaldehyde.toFixed(0)}`);

  w = run({ add: [['hepatocyte', 'insulin', 0.05]], minutes: 20 });
  check('Инсулин снижает глюкозу и повышает гликоген', (S(w, 'hepatocyte').medium.glucose || 0) < 4000 && S(w, 'hepatocyte').glycogen > 0.62,
    `glu=${((S(w, 'hepatocyte').medium.glucose || 0) / 1000).toFixed(2)}, glyc=${S(w, 'hepatocyte').glycogen.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'adrenaline', 2]], minutes: 25 });
  check('Адреналин расщепляет гликоген, глюкоза растёт', S(w, 'hepatocyte').glycogen < 0.55 && (S(w, 'hepatocyte').medium.glucose || 0) > 5600,
    `glu=${((S(w, 'hepatocyte').medium.glucose || 0) / 1000).toFixed(2)}, glyc=${S(w, 'hepatocyte').glycogen.toFixed(2)}`);

  w = run({ add: [['hepatocyte', 'h2o2', 0.5]], minutes: 30 });
  check('Гепатоцит обезвреживает H₂O₂ 0,5 мМ', (S(w, 'hepatocyte').medium.h2o2 || 0) < 1 && S(w, 'hepatocyte').viability > 0.9,
    `h2o2=${(S(w, 'hepatocyte').medium.h2o2 || 0).toFixed(1)}, viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);
  const w10 = new World();
  w10.addChemical('hepatocyte', 'h2o2', 10);
  let minV = 1;
  for (let i = 0; i < 240; i++) { w10.stepOnce(); minV = Math.min(minV, S(w10, 'hepatocyte').viability); }
  check('H₂O₂ 10 мМ преодолевает защиту гепатоцита (обратимое повреждение)', minV < 0.75, `min viability=${minV.toFixed(2)}, итог=${S(w10, 'hepatocyte').viability.toFixed(2)}`);
}

console.log('— Эритроцит —');
{
  let w = run({ add: [['erythrocyte', 'co', 1]], minutes: 12 });
  check('CO образует карбоксигемоглобин', S(w, 'erythrocyte').fCO > 0.5 && (1 - S(w, 'erythrocyte').fCO - S(w, 'erythrocyte').mHb) < 0.5,
    `COHb=${(S(w, 'erythrocyte').fCO * 100).toFixed(0)}%`);

  w = run({ add: [['erythrocyte', 'nitrite', 500]], minutes: 25 });
  check('Нитрит окисляет Hb до MetHb', S(w, 'erythrocyte').mHb > 0.3, `MetHb=${(S(w, 'erythrocyte').mHb * 100).toFixed(0)}%`);
  w = run({ add: [['erythrocyte', 'nitrite', 50]], minutes: 25 });
  check('Малая доза нитрита: MetHb умеренный', S(w, 'erythrocyte').mHb < 0.2, `MetHb=${(S(w, 'erythrocyte').mHb * 100).toFixed(0)}%`);

  w = run({ add: [['erythrocyte', 'nacl', 150]], minutes: 20 });
  check('NaCl 150 мМ: гипертония, клетка сморщивается', S(w, 'erythrocyte').volume < 0.7 && S(w, 'erythrocyte').hemolysis < 0.05,
    `vol=${S(w, 'erythrocyte').volume.toFixed(2)}, osm=${S(w, 'erythrocyte').osm.toFixed(0)}`);
  w = run({ add: [['erythrocyte', 'water', 45]], minutes: 30 });
  check('Вода 45%: гипотония, набухание и гемолиз', S(w, 'erythrocyte').volume > 1.5 && S(w, 'erythrocyte').hemolysis > 0.25,
    `vol=${S(w, 'erythrocyte').volume.toFixed(2)}, hem=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(0)}%`);
  w = run({ add: [['erythrocyte', 'water', 20]], minutes: 30 });
  check('Вода 20%: умеренное набухание без массивного гемолиза', S(w, 'erythrocyte').volume > 1.1 && S(w, 'erythrocyte').hemolysis < 0.15,
    `vol=${S(w, 'erythrocyte').volume.toFixed(2)}, hem=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(0)}%`);

  w = run({ add: [['erythrocyte', 'cyanide', 200]], minutes: 30 });
  check('Цианид не действует на эритроцит (нет митохондрий)', S(w, 'erythrocyte').viability > 0.97 && S(w, 'erythrocyte').atp > 0.9,
    `viab=${S(w, 'erythrocyte').viability.toFixed(2)}, atp=${S(w, 'erythrocyte').atp.toFixed(2)}`);

  w = run({ add: [['erythrocyte', 'h2o2', 0.5]], minutes: 20 });
  check('Каталаза эритроцита справляется с H₂O₂ 0,5 мМ', (S(w, 'erythrocyte').medium.h2o2 || 0) < 1 && S(w, 'erythrocyte').viability > 0.95,
    `h2o2=${(S(w, 'erythrocyte').medium.h2o2 || 0).toFixed(2)}`);
  w = run({ add: [['erythrocyte', 'h2o2', 5]], minutes: 40 });
  check('H₂O₂ 5 мМ запускает окислительный гемолиз', S(w, 'erythrocyte').hemolysis > 0.1, `hem=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(1)}%, ros=${S(w, 'erythrocyte').ros.toFixed(2)}`);
}

console.log('— Бактерия E. coli —');
{
  let w = run({ add: [['bacteria', 'ampicillin', 10]], minutes: 25 });
  check('Ампициллин лизирует растущую культуру', S(w, 'bacteria').viability < 0.2, `viab=${S(w, 'bacteria').viability.toFixed(2)}`);
  w = run({ add: [['bacteria', 'ampicillin', 10]], minutes: 25, mutate: (w) => { w.getObject('bacteria').state.medium.glucose = 0; } });
  check('Без глюкозы (персистеры) ампициллин не лизирует', S(w, 'bacteria').viability > 0.75, `viab=${S(w, 'bacteria').viability.toFixed(2)}`);

  w = run({ minutes: 60, mutate: (w) => { w.getObject('bacteria').state.medium.glucose = 6000; } });
  const odHigh = S(w, 'bacteria').biomass;
  const wLow = run({ minutes: 60, mutate: (w) => { w.getObject('bacteria').state.medium.glucose = 200; } });
  const odLow = S(wLow, 'bacteria').biomass;
  check('Добавка глюкозы ускоряет рост', odHigh > odLow + 0.15, `OD(6 мМ)=${odHigh.toFixed(2)}, OD(0,2 мМ)=${odLow.toFixed(2)}`);

  w = run({ add: [['bacteria', 'cyanide', 100]], minutes: 60 });
  check('Цианид: брожение поддерживает АТФ, рост тормозится', S(w, 'bacteria').atp < 0.4 && S(w, 'bacteria').viability > 0.8 && S(w, 'bacteria').biomass < 0.3,
    `atp=${S(w, 'bacteria').atp.toFixed(2)}, OD=${S(w, 'bacteria').biomass.toFixed(2)}, viab=${S(w, 'bacteria').viability.toFixed(2)}`);

  w = run({ add: [['bacteria', 'h2o2', 1]], minutes: 30 });
  check('E. coli переносит H₂O₂ 1 мМ (каталаза)', S(w, 'bacteria').viability > 0.85 && (S(w, 'bacteria').medium.h2o2 || 0) < 1,
    `viab=${S(w, 'bacteria').viability.toFixed(2)}`);
  w = run({ add: [['bacteria', 'nacl', 150]], minutes: 10 });
  check('NaCl 150 мМ: умеренный солевой стресс без лизиса', S(w, 'bacteria').viability > 0.9 && S(w, 'bacteria').osm > 590, `osm=${S(w, 'bacteria').osm.toFixed(0)}`);
  w = run({ add: [['bacteria', 'hcl', 60]], minutes: 30 });
  check('Сильная кислота убивает E. coli', S(w, 'bacteria').viability < 0.6, `viab=${S(w, 'bacteria').viability.toFixed(2)}, pH=${S(w, 'bacteria').pH.toFixed(2)}`);
}

console.log('— Дрожжи —');
{
  let w = run({ add: [['yeast', 'ampicillin', 100]], minutes: 60 });
  check('Ампициллин не действует на дрожжи', S(w, 'yeast').viability > 0.95 && S(w, 'yeast').biomass > 0.45,
    `viab=${S(w, 'yeast').viability.toFixed(2)}, biomass=${S(w, 'yeast').biomass.toFixed(2)}`);

  w = run({ add: [['yeast', 'glucose', 80]], minutes: 90 });
  check('Добавка глюкозы → брожение, этанол растёт', (S(w, 'yeast').medium.ethanol || 0) > 25000 && S(w, 'yeast').biomass > 0.5,
    `EtOH=${((S(w, 'yeast').medium.ethanol || 0) / 1000).toFixed(0)} мМ, X=${S(w, 'yeast').biomass.toFixed(2)}`);

  w = run({ add: [['yeast', 'glucose', 500]], minutes: 240 });
  const y = S(w, 'yeast');
  check('Много глюкозы → этанол > 0,5 М и ингибирование', (y.medium.ethanol || 0) > 500000 && y.ethanolInhib > 0.2, `EtOH=${((y.medium.ethanol || 0) / 1000).toFixed(0)} мМ, inhib=${y.ethanolInhib.toFixed(2)}`);
  w = run({ add: [['yeast', 'ethanol', 1300]], minutes: 120 });
  check('Этанол 1,3 М убивает дрожжи', S(w, 'yeast').viability < 0.5, `viab=${S(w, 'yeast').viability.toFixed(2)}`);

  w = run({ add: [['yeast', 'cyanide', 200]], minutes: 60 });
  check('Цианид: дрожжи живут брожением', S(w, 'yeast').viability > 0.9 && S(w, 'yeast').atp < 0.5, `viab=${S(w, 'yeast').viability.toFixed(2)}, atp=${S(w, 'yeast').atp.toFixed(2)}`);
}

console.log('— Растение —');
{
  let w = run({ add: [['plant', 'atrazine', 0.5]], minutes: 10 });
  check('Атразин блокирует фотосинтез', S(w, 'plant').ps < 0.3 && S(w, 'plant').atrOcc > 0.6, `ps=${S(w, 'plant').ps.toFixed(2)}, occ=${S(w, 'plant').atrOcc.toFixed(2)}`);
  w = run({ add: [['plant', 'atrazine', 0.5]], minutes: 90 });
  check('Атразин убивает клетку листа', S(w, 'plant').viability < 0.5 && S(w, 'plant').chlorophyll < 0.8,
    `viab=${S(w, 'plant').viability.toFixed(2)}, chl=${S(w, 'plant').chlorophyll.toFixed(2)}, ros=${S(w, 'plant').ros.toFixed(2)}`);

  w = run({ add: [['plant', 'nitrate', 8000]], minutes: 10 });
  check('Нитрат усиливает фотосинтез (азотное питание)', S(w, 'plant').ps > 1.05, `ps=${S(w, 'plant').ps.toFixed(2)}`);
  w = run({ add: [['plant', 'nacl', 300]], minutes: 10 });
  check('NaCl 300 мМ угнетает фотосинтез', S(w, 'plant').ps < 0.5, `ps=${S(w, 'plant').ps.toFixed(2)}`);
  w = run({ add: [['plant', 'hcl', 50]], minutes: 20 });
  check('Кислота повреждает клетку листа', S(w, 'plant').viability < 0.8, `viab=${S(w, 'plant').viability.toFixed(2)}, pH=${S(w, 'plant').pH.toFixed(2)}`);
  w = run({ add: [['plant', 'cadmium', 100]], minutes: 30 });
  check('Кадмий угнетает фотосинтез и вызывает хлороз', S(w, 'plant').ps < 0.6 && S(w, 'plant').chlorophyll < 0.9,
    `ps=${S(w, 'plant').ps.toFixed(2)}, chl=${S(w, 'plant').chlorophyll.toFixed(2)}`);
}

console.log('— Водоём —');
{
  check('pH из ALK/DIC: 1200/1250 → ~7,8', approx(solvePH(1200, 1250), 7.6, 8.0), `pH=${solvePH(1200, 1250).toFixed(2)}`);
  let w = run({ add: [['water', 'hcl', 2]], minutes: 1 });
  check('HCl 2 мМ закисляет воду до pH < 3,5', S(w, 'water').pH < 3.5, `pH=${S(w, 'water').pH.toFixed(2)}, alk=${S(w, 'water').alk.toFixed(0)}`);

  w = run({ add: [['water', 'nitrate', 2000]], minutes: 5 });
  check('Нитрат 2 мМ снижает качество воды (эвтрофикация)', S(w, 'water').quality < 90, `q=${S(w, 'water').quality.toFixed(0)}`);

  w = run({ add: [['water', 'h2o2', 5]], minutes: 180 });
  check('H₂O₂ фотолизируется в воде', (S(w, 'water').medium.h2o2 || 0) < 100, `h2o2=${(S(w, 'water').medium.h2o2 || 0).toFixed(1)}`);

  w = run({ add: [['water', 'cadmium', 50]], minutes: 60 });
  check('Cd²⁺ при нейтральном pH сорбируется взвесью', (S(w, 'water').medium.cadmium || 0) < 8, `Cd=${(S(w, 'water').medium.cadmium || 0).toFixed(2)}`);

  w = run({ add: [['water', 'hcl', 2], ['water', 'cadmium', 50]], minutes: 60 });
  check('В кислой воде Cd²⁺ остаётся растворённым', (S(w, 'water').medium.cadmium || 0) > 40, `Cd=${(S(w, 'water').medium.cadmium || 0).toFixed(2)}, pH=${S(w, 'water').pH.toFixed(2)}`);

  w = run({ add: [['water', 'nitrite', 200]], minutes: 60 });
  check('Нитрит окисляется до нитрата', (S(w, 'water').medium.nitrite || 0) < 15 && (S(w, 'water').medium.nitrate || 0) > 150,
    `NO2=${(S(w, 'water').medium.nitrite || 0).toFixed(1)}, NO3=${(S(w, 'water').medium.nitrate || 0).toFixed(0)}`);

  w = run({ add: [['water', 'glucose', 5]], minutes: 10 });
  check('Глюкоза в воде резко снижает O₂', S(w, 'water').o2 * 0.032 < 2, `O2=${(S(w, 'water').o2 * 0.032).toFixed(2)} мг/л`);
}

console.log('— Почва —');
{
  let w = run({ add: [['soil', 'hcl', 40]], minutes: 1 });
  check('HCl 40 ммоль/кг подкисляет почву до pH ~5,6', approx(S(w, 'soil').pH, 5.5, 5.7), `pH=${S(w, 'soil').pH.toFixed(2)}`);

  w = run({ add: [['soil', 'cadmium', 50]], minutes: 5 });
  check('Cd 50 мкмоль/кг при pH 6,5 связан гумусом', S(w, 'soil').cdDiss < 1, `Cd=${S(w, 'soil').cdDiss.toFixed(2)} мкМ, Kd=${S(w, 'soil').kd.toFixed(0)}`);

  w = run({ add: [['soil', 'cadmium', 50], ['soil', 'hcl', 80]], minutes: 5 });
  check('Подкисление повышает подвижность Cd²⁺ в разы', S(w, 'soil').cdDiss > 3, `Cd=${S(w, 'soil').cdDiss.toFixed(2)} мкМ, pH=${S(w, 'soil').pH.toFixed(2)}, Kd=${S(w, 'soil').kd.toFixed(1)}`);

  w = run({ add: [['soil', 'h2o2', 1]], minutes: 20 });
  check('H₂O₂ быстро разлагается в почве', (S(w, 'soil').medium.h2o2 || 0) < 15, `h2o2=${(S(w, 'soil').medium.h2o2 || 0).toFixed(2)}`);

  w = run({ add: [['soil', 'atrazine', 5]], minutes: 120 });
  check('Атразин устойчив в почве', (S(w, 'soil').medium.atrazine || 0) > 4.5, `atr=${(S(w, 'soil').medium.atrazine || 0).toFixed(2)}`);

  w = run({ add: [['soil', 'nitrate', 4000]], minutes: 60 });
  check('Нитрат вымывается из почвы', (S(w, 'soil').medium.nitrate || 0) < 5000, `NO3=${(S(w, 'soil').medium.nitrate || 0).toFixed(0)}`);

  w = run({ add: [['soil', 'water', 30]], minutes: 1 });
  check('Полив увеличивает влажность почвы', S(w, 'soil').waterContent > 0.4, `W=${S(w, 'soil').waterContent.toFixed(2)} л/кг`);
}

console.log('— Осмос и разбавление (клетки) —');
{
  let w = run({ add: [['neuron', 'water', 50]], minutes: 1 });
  check('Разбавление 50% снижает осмолярность до ~150', approx(S(w, 'neuron').osm, 140, 160), `osm=${S(w, 'neuron').osm.toFixed(0)}`);
  w = run({ add: [['neuron', 'nacl', 150]], minutes: 1 });
  check('NaCl 150 мМ поднимает осмолярность до ~600', approx(S(w, 'neuron').osm, 590, 610), `osm=${S(w, 'neuron').osm.toFixed(0)}`);
  w = run({ add: [['bacteria', 'water', 50]], minutes: 30 });
  check('Клеточная стенка защищает бактерию от осмолиза', S(w, 'bacteria').viability > 0.9, `viab=${S(w, 'bacteria').viability.toFixed(2)}`);
}

console.log('— Кровоток и давление (гемодинамика) —');
{
  let w = run({ minutes: 30 });
  check('гемодинамика: исходные АД ~90, ЧСС ~70, МОК ~4,9', approx(S(w, 'hemodynamics').map, 86, 94) && approx(S(w, 'hemodynamics').hr, 64, 74) && approx(S(w, 'hemodynamics').co, 4.5, 5.2),
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, МОК=${S(w, 'hemodynamics').co.toFixed(2)}`);

  w = run({ add: [['hemodynamics', 'adrenaline', 1]], minutes: 4 });
  check('адреналин: вазоконстрикция и гипертензия', S(w, 'hemodynamics').map > 105 && S(w, 'hemodynamics').tone > 1.03 && S(w, 'hemodynamics').tpr > 19.5,
    `АД=${S(w, 'hemodynamics').map.toFixed(0)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'adrenaline', 1]], minutes: 25 });
  check('адреналин инактивируется: АД возвращается к норме', approx(S(w, 'hemodynamics').map, 88, 102), `АД=${S(w, 'hemodynamics').map.toFixed(0)}`);

  // АХ: кратковременная вазодилатация через NO
  w = run({ minutes: 2 });
  const base = S(w, 'hemodynamics').map;
  w.addChemical('hemodynamics', 'acetylcholine', 50);
  let minMap = Infinity;
  for (let i = 0; i < 40; i++) { w.stepOnce(); minMap = Math.min(minMap, S(w, 'hemodynamics').map); }
  check('ацетилхолин: NO эндотелия кратковременно снижает АД', minMap < base - 5, `min АД=${minMap.toFixed(1)} (исходное ${base.toFixed(1)})`);
  for (let i = 0; i < 80; i++) w.stepOnce();
  check('эффект АХ проходит после гидролиза ацетилхолинэстеразой', approx(S(w, 'hemodynamics').map, base - 1.5, base + 1.5), `АД=${S(w, 'hemodynamics').map.toFixed(1)}`);

  w = run({ add: [['hemodynamics', 'histamine', 50]], minutes: 20 });
  check('гистамин: отёк, падение ОЦК и АД', S(w, 'hemodynamics').perm > 1.5 && S(w, 'hemodynamics').vol < 0.86 && S(w, 'hemodynamics').map < 82,
    `прониц=${S(w, 'hemodynamics').perm.toFixed(2)}, ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);

  w = new World();
  w.addChemical('hemodynamics', 'histamine', 50);
  for (let i = 0; i < 80; i++) w.stepOnce(); // 20 мин
  w.addChemical('hemodynamics', 'loratadine', 0.5);
  for (let i = 0; i < 40; i++) w.stepOnce(); // 10 мин
  const permAfter = S(w, 'hemodynamics').perm;
  check('лоратадин блокирует H1: проницаемость нормализуется', permAfter < 1.15, `прониц=${permAfter.toFixed(2)}`);
  w.addChemical('hemodynamics', 'nacl', 300);
  for (let i = 0; i < 40; i++) w.stepOnce();
  check('инфузия NaCl восстанавливает ОЦК и АД после анафилактоида', S(w, 'hemodynamics').vol > 0.86 && S(w, 'hemodynamics').map > 82,
    `ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);

  w = run({ add: [['hemodynamics', 'nacl', 300]], minutes: 10 });
  check('солевая нагрузка увеличивает ОЦК и АД', S(w, 'hemodynamics').vol > 1.12 && S(w, 'hemodynamics').map > 93, `ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'water', 40]], minutes: 10 });
  check('разведение плазмы снижает ОЦК и АД', S(w, 'hemodynamics').vol < 0.8 && S(w, 'hemodynamics').map < 84, `ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'ethanol', 150]], minutes: 8 });
  check('этанол снижает сократимость и АД', S(w, 'hemodynamics').contractility < 0.9 && S(w, 'hemodynamics').map < 85, `сокр=${S(w, 'hemodynamics').contractility.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'cyanide', 100]], minutes: 60 });
  check('цианид: лактат-ацидоз и гипотензия', S(w, 'hemodynamics').lactate > 2.2 && S(w, 'hemodynamics').map < 66, `лактат=${S(w, 'hemodynamics').lactate.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);

  w = run({ add: [['hemodynamics', 'lps', 0.5]], minutes: 60 });
  const sLps = S(w, 'hemodynamics');
  check('ЛПС индуцирует iNOS и снижает АД (сепсис)', sLps.iNos > 0.45 && sLps.map < 70, `iNOS=${sLps.iNos.toFixed(2)}, АД=${sLps.map.toFixed(0)}`);
  const wc = run({ add: [['hemodynamics', 'lps', 0.5], ['hemodynamics', 'cortisol', 2]], minutes: 60 });
  check('кортизол подавляет индукцию iNOS и удерживает АД', S(wc, 'hemodynamics').iNos < 0.3 && S(wc, 'hemodynamics').map > 70 && S(wc, 'hemodynamics').map > sLps.map + 5,
    `iNOS=${S(wc, 'hemodynamics').iNos.toFixed(2)}, АД=${S(wc, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'co', 5]], minutes: 40 });
  check('CO снижает доставку O₂ → гипоксия и падение АД', S(w, 'hemodynamics').lactate > 1.8 && S(w, 'hemodynamics').map < 72, `лактат=${S(w, 'hemodynamics').lactate.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'hcl', 20]], minutes: 10 });
  check('ацидоз угнетает миокард и снижает АД', S(w, 'hemodynamics').map < 74, `АД=${S(w, 'hemodynamics').map.toFixed(0)}, pH=${S(w, 'hemodynamics').pH.toFixed(2)}`);
}

console.log('— Иммунная клетка (макрофаг) —');
{
  let w = run({ minutes: 30 });
  check('макрофаг в покое: нет цитокинов и ROS', S(w, 'immune').viability > 0.97 && S(w, 'immune').cytokines < 2 && S(w, 'immune').activation < 0.05 && S(w, 'immune').ros < 0.15,
    `viab=${S(w, 'immune').viability.toFixed(2)}, cyto=${S(w, 'immune').cytokines.toFixed(1)}`);

  w = run({ add: [['immune', 'lps', 0.1]], minutes: 12 });
  check('ЛПС активирует TLR4: активация, фагоцитоз, ROS', S(w, 'immune').activation > 0.6 && S(w, 'immune').phagocytosis > 0.5 && S(w, 'immune').ros > 0.25 && S(w, 'immune').lpsOcc > 0.5,
    `act=${S(w, 'immune').activation.toFixed(2)}, phag=${S(w, 'immune').phagocytosis.toFixed(2)}, ROS=${S(w, 'immune').ros.toFixed(2)}`);
  w = run({ add: [['immune', 'lps', 0.1]], minutes: 30 });
  check('цитокины растут, ЛПС поглощается и деградирует', S(w, 'immune').cytokines > 35 && (S(w, 'immune').medium.lps || 0) < 0.08 && S(w, 'immune').viability > 0.95,
    `цитокины=${S(w, 'immune').cytokines.toFixed(0)}, ЛПС=${(S(w, 'immune').medium.lps || 0).toFixed(3)}`);

  w = run({ add: [['immune', 'lps', 0.5]], minutes: 30 });
  const cytoLps = S(w, 'immune').cytokines;
  const wc = run({ add: [['immune', 'lps', 0.5], ['immune', 'cortisol', 0.5]], minutes: 30 });
  check('кортизол подавляет продукцию цитокинов более чем наполовину', S(wc, 'immune').cytokines < cytoLps * 0.4, `без кортизола ${cytoLps.toFixed(0)}, с кортизолом ${S(wc, 'immune').cytokines.toFixed(0)}`);
  const we = run({ add: [['immune', 'lps', 0.5], ['immune', 'ethanol', 80]], minutes: 30 });
  check('этанол подавляет активацию макрофага', S(we, 'immune').cytokines < cytoLps * 0.75 && S(we, 'immune').activation < S(w, 'immune').activation,
    `без этанола ${cytoLps.toFixed(0)}, с этанолом ${S(we, 'immune').cytokines.toFixed(0)}`);

  w = run({ add: [['immune', 'cortisol', 10]], minutes: 45 });
  check('высокий кортизол запускает апоптоз макрофага', S(w, 'immune').apoptosis > 0.5 && S(w, 'immune').viability < 0.7, `апоптоз=${S(w, 'immune').apoptosis.toFixed(2)}, viab=${S(w, 'immune').viability.toFixed(2)}`);
  w = run({ add: [['immune', 'cortisol', 0.5]], minutes: 60 });
  check('умеренный кортизол не убивает макрофаг', S(w, 'immune').viability > 0.95 && S(w, 'immune').apoptosis < 0.05);
  w = run({ add: [['immune', 'cyanide', 100]], minutes: 60 });
  check('цианид лишает макрофаг АТФ и убивает его', S(w, 'immune').atp < 0.1 && S(w, 'immune').viability < 0.05 && S(w, 'immune').dead, `viab=${S(w, 'immune').viability.toFixed(2)}, atp=${S(w, 'immune').atp.toFixed(2)}`);
  w = run({ add: [['immune', 'cadmium', 50]], minutes: 60 });
  check('кадмий истощает глутатион макрофага', S(w, 'immune').gsh < 0.6, `GSH=${S(w, 'immune').gsh.toFixed(2)}`);
  w = run({ add: [['immune', 'h2o2', 2]], minutes: 20 });
  check('каталаза макрофага расщепляет H₂O₂', (S(w, 'immune').medium.h2o2 || 0) < 1 && S(w, 'immune').viability > 0.95, `h2o2=${(S(w, 'immune').medium.h2o2 || 0).toFixed(2)}`);
}

console.log('— Новые сценарии: шаги с промоткой времени —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const applySteps = (world, sc) => {
    for (const st of sc.steps) {
      if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) world.stepOnce(); }
      else world.addChemical(st.obj, st.chem, st.dose);
    }
  };
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  let w = new World();
  applySteps(w, byId('immune'));
  check('сценарий «Иммунитет»: шторм → кортизол → апоптоз', S(w, 'immune').apoptosis > 0.5 && S(w, 'immune').viability < 0.7 && S(w, 'immune').cytokines < 25,
    `апоптоз=${S(w, 'immune').apoptosis.toFixed(2)}, viab=${S(w, 'immune').viability.toFixed(2)}, цитокины=${S(w, 'immune').cytokines.toFixed(0)}`);

  w = new World();
  for (const st of byId('hemo').steps) {
    if (st.chem === 'loratadine') {
      check('сценарий «Гемодинамика»: после гистамина и 20 мин — анафилактоидная реакция', S(w, 'hemodynamics').vol < 0.86 && S(w, 'hemodynamics').map < 82,
        `ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
    }
    if (st.chem === 'ethanol') {
      check('сценарий «Гемодинамика»: после лоратадина, ожидания и NaCl давление восстановлено', S(w, 'hemodynamics').map > 84 && S(w, 'hemodynamics').perm < 1.15,
        `АД=${S(w, 'hemodynamics').map.toFixed(0)}, прониц=${S(w, 'hemodynamics').perm.toFixed(2)}, ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}`);
    }
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) w.stepOnce(); } else w.addChemical(st.obj, st.chem, st.dose);
  }
  check('сценарий «Гемодинамика»: финал — шок с лактат-ацидозом', S(w, 'hemodynamics').map < 55 && S(w, 'hemodynamics').lactate > 2.8,
    `АД=${S(w, 'hemodynamics').map.toFixed(0)}, лактат=${S(w, 'hemodynamics').lactate.toFixed(2)}`);

  w = new World();
  let waitSeen = 0;
  for (const st of byId('sepsis').steps) {
    if (st.wait) {
      for (let k = 0; k < Math.round(st.wait / 0.25); k++) w.stepOnce();
      waitSeen++;
      if (waitSeen === 1) {
        check('сценарий «Сепсис»: через 35 мин iNOS и гипотензия', S(w, 'hemodynamics').iNos > 0.4 && S(w, 'hemodynamics').map < 76,
          `iNOS=${S(w, 'hemodynamics').iNos.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
      }
    } else w.addChemical(st.obj, st.chem, st.dose);
  }
  check('сценарий «Сепсис»: кортизол и инфузия восстанавливают давление', S(w, 'hemodynamics').map > 80 && S(w, 'hemodynamics').iNos < 0.2,
    `АД=${S(w, 'hemodynamics').map.toFixed(0)}, iNOS=${S(w, 'hemodynamics').iNos.toFixed(2)}`);
}

console.log('— Перекрёстные влияния новых медиаторов —');
{
  let w = run({ add: [['hepatocyte', 'cortisol', 0.5]], minutes: 30 });
  check('кортизол усиливает глюконеогенез в гепатоците', (S(w, 'hepatocyte').medium.glucose || 0) > 6200 && S(w, 'hepatocyte').viability > 0.95,
    `глюкоза=${((S(w, 'hepatocyte').medium.glucose || 0) / 1000).toFixed(2)} мМ`);
  w = run({ add: [['cardiomyocyte', 'histamine', 20]], minutes: 10 });
  check('гистамин через H2-рецепторы повышает ЧСС', S(w, 'cardiomyocyte').hr > 82, `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(0)}`);
  w = run({ add: [['cardiomyocyte', 'lps', 0.5]], minutes: 15 });
  check('ЛПС угнетает сократимость миокарда', S(w, 'cardiomyocyte').contractility < 0.85, `сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['neuron', 'histamine', 20]], minutes: 6 });
  check('гистамин слегка повышает возбудимость нейрона', S(w, 'neuron').activity > 0.16 && S(w, 'neuron').activity < 0.5, `активность=${S(w, 'neuron').activity.toFixed(2)}`);
  w = run({ add: [['water', 'lps', 0.5]], minutes: 5 });
  check('ЛПС снижает качество воды', S(w, 'water').quality < 97, `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['water', 'histamine', 50]], minutes: 60 });
  check('гистамин быстро разлагается в воде', (S(w, 'water').medium.histamine || 0) < 16, `гистамин=${(S(w, 'water').medium.histamine || 0).toFixed(2)} мкМ`);
  w = run({ add: [['soil', 'cortisol', 5]], minutes: 60 });
  check('кортизол медленно разлагается в почве', (S(w, 'soil').medium.cortisol || 0) > 4.2 && S(w, 'soil').quality < 100,
    `кортизол=${(S(w, 'soil').medium.cortisol || 0).toFixed(2)} мкМ, качество=${S(w, 'soil').quality.toFixed(0)}`);
}

console.log('— Защитные вещества, парацетамол и никотин —');
{
  // Парацетамол и NAC (гепатоцит)
  let w = run({ add: [['hepatocyte', 'paracetamol', 1000]], minutes: 30 });
  check('парацетамол 1 мМ: терапевтическая доза безопасна', S(w, 'hepatocyte').gsh > 0.75 && S(w, 'hepatocyte').apapInjury < 0.02 && S(w, 'hepatocyte').viability > 0.98,
    `GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, injury=${S(w, 'hepatocyte').apapInjury.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'paracetamol', 5000]], minutes: 30 });
  check('парацетамол 5 мМ: истощение глутатиона и повреждение', S(w, 'hepatocyte').gsh < 0.42 && S(w, 'hepatocyte').apapInjury > 0.2 && S(w, 'hepatocyte').viability < 0.85 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Отравление парацетамолом',
    `GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, injury=${S(w, 'hepatocyte').apapInjury.toFixed(2)}, viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'paracetamol', 10000]], minutes: 60 });
  check('парацетамол 10 мМ без антидота убивает гепатоцит', S(w, 'hepatocyte').viability < 0.05, `viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);

  // Ранний NAC предотвращает повреждение, поздний — нет
  const wEarly = new World();
  wEarly.addChemical('hepatocyte', 'paracetamol', 5000);
  for (let i = 0; i < 40; i++) wEarly.stepOnce(); // 10 мин
  const gshAt10 = S(wEarly, 'hepatocyte').gsh;
  wEarly.addChemical('hepatocyte', 'nac', 1000);
  for (let i = 0; i < 160; i++) wEarly.stepOnce(); // 40 мин
  check('NAC через 10 минут после 5 мМ парацетамола предотвращает повреждение', gshAt10 < 0.45 && S(wEarly, 'hepatocyte').gsh > 0.9 && S(wEarly, 'hepatocyte').apapInjury < 0.05 && S(wEarly, 'hepatocyte').viability > 0.92,
    `GSH на 10-й мин=${gshAt10.toFixed(2)} → итог GSH=${S(wEarly, 'hepatocyte').gsh.toFixed(2)}, injury=${S(wEarly, 'hepatocyte').apapInjury.toFixed(2)}, viab=${S(wEarly, 'hepatocyte').viability.toFixed(2)}`);
  const wLate = new World();
  wLate.addChemical('hepatocyte', 'paracetamol', 5000);
  for (let i = 0; i < 80; i++) wLate.stepOnce(); // 20 мин
  wLate.addChemical('hepatocyte', 'nac', 1000);
  for (let i = 0; i < 160; i++) wLate.stepOnce(); // 40 мин
  check('поздний NAC (через 20 минут) уже не спасает клетку полностью', S(wLate, 'hepatocyte').viability < S(wEarly, 'hepatocyte').viability - 0.25,
    `viab ранний=${S(wEarly, 'hepatocyte').viability.toFixed(2)}, поздний=${S(wLate, 'hepatocyte').viability.toFixed(2)}`);

  // NAC против кадмия (глутатион)
  const wCd = run({ add: [['hepatocyte', 'cadmium', 100]], minutes: 60 });
  const wCdNac = run({ add: [['hepatocyte', 'cadmium', 100], ['hepatocyte', 'nac', 1000]], minutes: 60 });
  check('NAC восполняет глутатион и снижает ROS при действии кадмия', S(wCdNac, 'hepatocyte').gsh > S(wCd, 'hepatocyte').gsh + 0.25 && S(wCdNac, 'hepatocyte').ros < S(wCd, 'hepatocyte').ros,
    `GSH ${S(wCd, 'hepatocyte').gsh.toFixed(2)} → ${S(wCdNac, 'hepatocyte').gsh.toFixed(2)}, ROS ${S(wCd, 'hepatocyte').ros.toFixed(2)} → ${S(wCdNac, 'hepatocyte').ros.toFixed(2)}`);

  // H₂O₂ в нейроне: NAC и витамин C
  w = run({ add: [['neuron', 'h2o2', 1]], minutes: 30 });
  const viaNoNac = S(w, 'neuron').viability;
  const wN = run({ add: [['neuron', 'h2o2', 1], ['neuron', 'nac', 500]], minutes: 30 });
  check('NAC защищает нейрон от H₂O₂ 1 мМ', viaNoNac < 0.35 && S(wN, 'neuron').viability > 0.9 && S(wN, 'neuron').ros < 0.2,
    `без NAC viab=${viaNoNac.toFixed(2)}, с NAC viab=${S(wN, 'neuron').viability.toFixed(2)}, ROS=${S(wN, 'neuron').ros.toFixed(2)}`);
  const wV = run({ add: [['neuron', 'vitamin_c', 2], ['neuron', 'h2o2', 1]], minutes: 30 });
  check('витамин C защищает нейрон от H₂O₂ 1 мМ', S(wV, 'neuron').viability > 0.95 && S(wV, 'neuron').ros < 0.1,
    `viab=${S(wV, 'neuron').viability.toFixed(2)}, ROS=${S(wV, 'neuron').ros.toFixed(2)}`);
  const wE = run({ add: [['erythrocyte', 'h2o2', 5]], minutes: 40 });
  const wEN = run({ add: [['erythrocyte', 'h2o2', 5], ['erythrocyte', 'nac', 1000]], minutes: 40 });
  check('NAC ослабляет окислительный гемолиз от H₂O₂ 5 мМ', S(wEN, 'erythrocyte').hemolysis < S(wE, 'erythrocyte').hemolysis - 0.05,
    `гемолиз ${(S(wE, 'erythrocyte').hemolysis * 100).toFixed(0)} % → ${(S(wEN, 'erythrocyte').hemolysis * 100).toFixed(0)} %`);

  // Никотин
  w = run({ add: [['neuron', 'nicotine', 1]], minutes: 20 });
  check('никотин 1 мкМ: стойкое возбуждение без повреждения', S(w, 'neuron').activity > 0.7 && S(w, 'neuron').excitotox < 0.05 && S(w, 'neuron').viability > 0.97,
    `activity=${S(w, 'neuron').activity.toFixed(2)}, excitotox=${S(w, 'neuron').excitotox.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'nicotine', 20]], minutes: 60 });
  check('никотин 20 мкМ: эксцитотоксичность и повреждение нейрона', S(w, 'neuron').excitotox > 0.3 && S(w, 'neuron').viability < 0.25,
    `excitotox=${S(w, 'neuron').excitotox.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'nicotine', 5]], minutes: 10 });
  check('никотин повышает ЧСС и сократимость миокарда', S(w, 'cardiomyocyte').hr > 78 && S(w, 'cardiomyocyte').contractility > 1.03,
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(0)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'nicotine', 5]], minutes: 6 });
  check('никотин повышает АД (вазоконстрикция)', S(w, 'hemodynamics').map > 103 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипертензия',
    `АД=${S(w, 'hemodynamics').map.toFixed(0)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  const wImm = run({ add: [['immune', 'lps', 0.5]], minutes: 25 });
  const wImmNic = run({ add: [['immune', 'lps', 0.5], ['immune', 'nicotine', 1]], minutes: 25 });
  check('никотин через α7-рецепторы ослабляет активацию макрофага', S(wImmNic, 'immune').cytokines < S(wImm, 'immune').cytokines * 0.8 && S(wImmNic, 'immune').activation < S(wImm, 'immune').activation,
    `цитокины ${S(wImm, 'immune').cytokines.toFixed(0)} → ${S(wImmNic, 'immune').cytokines.toFixed(0)}`);

  // Гидрокарбонат натрия: ацидоз, алкалоз, вода, почва, клетки
  w = run({ add: [['hemodynamics', 'hcl', 20]], minutes: 5 });
  const hmAcid = { pH: S(w, 'hemodynamics').pH, map: S(w, 'hemodynamics').map };
  w.addChemical('hemodynamics', 'bicarbonate', 20);
  for (let i = 0; i < 32; i++) w.stepOnce(); // 8 мин
  check('гидрокарбонат восстанавливает pH и АД при ацидозе', hmAcid.pH < 6.8 && hmAcid.map < 72 && approx(S(w, 'hemodynamics').pH, 7.36, 7.44) && S(w, 'hemodynamics').map > 85,
    `pH ${hmAcid.pH.toFixed(2)} → ${S(w, 'hemodynamics').pH.toFixed(2)}, АД ${hmAcid.map.toFixed(0)} → ${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'bicarbonate', 200]], minutes: 8 });
  check('избыток гидрокарбоната вызывает алкалоз', S(w, 'hemodynamics').pH > 7.7 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Алкалоз',
    `pH=${S(w, 'hemodynamics').pH.toFixed(2)}`);
  w = run({ add: [['water', 'hcl', 2]], minutes: 1 });
  w.addChemical('water', 'bicarbonate', 5);
  for (let i = 0; i < 4; i++) w.stepOnce();
  check('гидрокарбонат нейтрализует кислоту в воде', approx(S(w, 'water').pH, 6.0, 7.4) && S(w, 'water').quality > 55, `pH=${S(w, 'water').pH.toFixed(2)}, качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['water', 'bicarbonate', 20]], minutes: 1 });
  check('сода повышает pH и щёлочность воды', S(w, 'water').pH > 8.0 && S(w, 'water').alk > 20000, `pH=${S(w, 'water').pH.toFixed(2)}, ALK=${S(w, 'water').alk.toFixed(0)}`);
  w = run({ add: [['soil', 'cadmium', 50], ['soil', 'hcl', 80]], minutes: 5 });
  const cdAcid = S(w, 'soil').cdDiss;
  w.addChemical('soil', 'bicarbonate', 80);
  for (let i = 0; i < 8; i++) w.stepOnce();
  check('известкование почвы нейтрализует кислоту и снова связывает Cd²⁺', cdAcid > 4 && approx(S(w, 'soil').pH, 6.3, 6.7) && S(w, 'soil').cdDiss < 1 && S(w, 'soil').quality > 85,
    `pH=${S(w, 'soil').pH.toFixed(2)}, Cd=${cdAcid.toFixed(2)} → ${S(w, 'soil').cdDiss.toFixed(2)} мкМ, качество=${S(w, 'soil').quality.toFixed(0)}`);
  w = run({ add: [['neuron', 'hcl', 50]], minutes: 1 });
  w.addChemical('neuron', 'bicarbonate', 60);
  for (let i = 0; i < 8; i++) w.stepOnce();
  check('гидрокарбонат подщелачивает кислую среду клетки', S(w, 'neuron').pH > 7.8, `pH=${S(w, 'neuron').pH.toFixed(2)}`);
}

console.log('— Новые сценарии: антидоты, защита, никотин —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  const applyStep = (w, st) => {
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) w.stepOnce(); }
    else w.addChemical(st.obj, st.chem, st.dose);
  };
  let w = new World();
  let afterOverdose = null;
  for (const st of byId('antidotes').steps) {
    applyStep(w, st);
    if (st.wait === 10) afterOverdose = { gsh: S(w, 'hepatocyte').gsh };
  }
  check('сценарий «Парацетамол и NAC»: истощение GSH и полная защита антидотом',
    afterOverdose.gsh < 0.45 && S(w, 'hepatocyte').gsh > 0.9 && S(w, 'hepatocyte').viability > 0.95 && S(w, 'hepatocyte').apapInjury < 0.05,
    `GSH после передозировки=${afterOverdose.gsh.toFixed(2)}, итог GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);

  w = new World();
  let hemoAcid = null;
  for (const st of byId('protection').steps) {
    if (st.chem === 'bicarbonate') hemoAcid = { pH: S(w, 'hemodynamics').pH, map: S(w, 'hemodynamics').map };
    applyStep(w, st);
  }
  check('сценарий «Витамин C и сода»: нейрон защищён, ацидоз устранён',
    S(w, 'neuron').viability > 0.95 && S(w, 'neuron').ros < 0.1 && hemoAcid.pH < 6.8 && approx(S(w, 'hemodynamics').pH, 7.36, 7.44) && S(w, 'hemodynamics').map > 85,
    `нейрон viab=${S(w, 'neuron').viability.toFixed(2)}, pH ${hemoAcid.pH.toFixed(2)} → ${S(w, 'hemodynamics').pH.toFixed(2)}, АД ${S(w, 'hemodynamics').map.toFixed(0)}`);

  w = new World();
  let immCyto = null;
  let hemoHyper = null;
  for (const st of byId('nicotine').steps) {
    applyStep(w, st);
    if (st.obj === 'immune' && st.wait) immCyto = S(w, 'immune').cytokines;
    if (st.obj === 'hemodynamics' && st.wait) hemoHyper = S(w, 'hemodynamics').map;
  }
  check('сценарий «Никотин»: гипертензия, иммуносупрессия и нейротоксичность',
    hemoHyper > 103 && immCyto > 20 && immCyto < 55 && S(w, 'neuron').viability < 0.25,
    `АД=${hemoHyper.toFixed(0)}, цитокины=${immCyto.toFixed(0)}, нейрон viab=${S(w, 'neuron').viability.toFixed(2)}`);
}

console.log('— Микроэлементы и минералы —');
{
  // Селен: глутатионпероксидаза
  let w = run({ add: [['neuron', 'h2o2', 1]], minutes: 30 });
  const viaNoSe = S(w, 'neuron').viability;
  const wSe = run({ add: [['neuron', 'h2o2', 1], ['neuron', 'selenium', 1]], minutes: 30 });
  check('селен 1 мкМ защищает нейрон от H₂O₂ 1 мМ (глутатионпероксидаза)', viaNoSe < 0.35 && S(wSe, 'neuron').viability > 0.9 && S(wSe, 'neuron').ros < 0.15,
    `без Se viab=${viaNoSe.toFixed(2)}, с Se viab=${S(wSe, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'selenium', 60]], minutes: 90 });
  check('селен 60 мкМ токсичен (селеноз)', S(w, 'neuron').viability < 0.35 && S(w, 'neuron').ros > 0.5, `viab=${S(w, 'neuron').viability.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);

  // Цинк: макрофаг
  const wLps = run({ add: [['immune', 'lps', 0.1]], minutes: 20 });
  const wZn = run({ add: [['immune', 'lps', 0.1], ['immune', 'zinc', 100]], minutes: 20 });
  check('цинк 100 мкМ усиливает активацию, фагоцитоз и цитокины макрофага',
    S(wZn, 'immune').activation > S(wLps, 'immune').activation + 0.04 && S(wZn, 'immune').phagocytosis > S(wLps, 'immune').phagocytosis + 0.08 && S(wZn, 'immune').cytokines > S(wLps, 'immune').cytokines,
    `act ${S(wLps, 'immune').activation.toFixed(2)}→${S(wZn, 'immune').activation.toFixed(2)}, phag ${S(wLps, 'immune').phagocytosis.toFixed(2)}→${S(wZn, 'immune').phagocytosis.toFixed(2)}, cyto ${S(wLps, 'immune').cytokines.toFixed(0)}→${S(wZn, 'immune').cytokines.toFixed(0)}`);
  w = run({ add: [['immune', 'lps', 0.1]], minutes: 20 });
  const wFe = run({ add: [['immune', 'lps', 0.1], ['immune', 'iron', 50]], minutes: 20 });
  check('железо 50 мкМ усиливает респираторный взрыв макрофага', S(wFe, 'immune').ros > S(w, 'immune').ros + 0.04, `ROS ${S(w, 'immune').ros.toFixed(2)}→${S(wFe, 'immune').ros.toFixed(2)}`);
  w = run({ add: [['neuron', 'zinc', 1000]], minutes: 90 });
  check('цинк 1 мМ токсичен (цинкоз)', S(w, 'neuron').viability < 0.4, `viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'zinc', 100]], minutes: 60 });
  check('цинк 100 мкМ не повреждает нейрон', S(w, 'neuron').viability > 0.95, `viab=${S(w, 'neuron').viability.toFixed(2)}`);

  // Железо и медь: реакция Фентона
  w = run({ add: [['neuron', 'iron', 500]], minutes: 60 });
  check('перегрузка железом (500 мкМ) повреждает нейрон', S(w, 'neuron').viability < 0.3, `viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'iron', 50]], minutes: 60 });
  check('железо 50 мкМ безвредно', S(w, 'neuron').viability > 0.97, `viab=${S(w, 'neuron').viability.toFixed(2)}`);
  const wH = run({ add: [['neuron', 'h2o2', 0.5]], minutes: 30 });
  const wHF = run({ add: [['neuron', 'h2o2', 0.5], ['neuron', 'iron', 100]], minutes: 30 });
  check('железо усиливает повреждение от H₂O₂ (реакция Фентона)', S(wHF, 'neuron').viability < S(wH, 'neuron').viability - 0.2, `viab ${S(wH, 'neuron').viability.toFixed(2)} → ${S(wHF, 'neuron').viability.toFixed(2)}`);
  const wHCu = run({ add: [['neuron', 'h2o2', 0.5], ['neuron', 'copper', 10]], minutes: 30 });
  check('медь 10 мкМ усиливает повреждение от H₂O₂', S(wHCu, 'neuron').viability < S(wH, 'neuron').viability - 0.15, `viab ${S(wH, 'neuron').viability.toFixed(2)} → ${S(wHCu, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'copper', 100]], minutes: 45 });
  check('медь 100 мкМ повреждает нейрон', S(w, 'neuron').viability < 0.35, `viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['erythrocyte', 'iron', 500]], minutes: 40 });
  check('перегрузка железом вызывает окислительный гемолиз', S(w, 'erythrocyte').hemolysis > 0.5, `гемолиз=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(0)} %`);
  const wV = run({ add: [['neuron', 'h2o2', 0.5], ['neuron', 'vitamin_c', 2]], minutes: 30 });
  const wVFe = run({ add: [['neuron', 'h2o2', 0.5], ['neuron', 'vitamin_c', 2], ['neuron', 'iron', 100]], minutes: 30 });
  check('витамин C защищает от H₂O₂, но со свободным железом защита слабеет (прооксидантный потенциал)',
    S(wV, 'neuron').viability > 0.9 && S(wVFe, 'neuron').viability < S(wV, 'neuron').viability - 0.1,
    `витамин C viab=${S(wV, 'neuron').viability.toFixed(2)}, с железом viab=${S(wVFe, 'neuron').viability.toFixed(2)}`);

  // Магний
  w = run({ add: [['neuron', 'nicotine', 20]], minutes: 60 });
  const wMg = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'magnesium', 4]], minutes: 60 });
  check('магний 4 мМ защищает нейрон от эксцитотоксичности никотина', S(w, 'neuron').viability < 0.25 && S(wMg, 'neuron').viability > 0.9 && S(wMg, 'neuron').excitotox < S(w, 'neuron').excitotox * 0.4,
    `без Mg viab=${S(w, 'neuron').viability.toFixed(2)}, с Mg viab=${S(wMg, 'neuron').viability.toFixed(2)}, ex ${S(w, 'neuron').excitotox.toFixed(2)}→${S(wMg, 'neuron').excitotox.toFixed(2)}`);
  const wArr = run({ add: [['cardiomyocyte', 'adrenaline', 50]], minutes: 8 });
  const wArrMg = run({ add: [['cardiomyocyte', 'adrenaline', 50], ['cardiomyocyte', 'magnesium', 4]], minutes: 8 });
  check('магний снижает аритмогенный риск высоких доз адреналина', S(wArr, 'cardiomyocyte').arrhythmia > 0.45 && S(wArrMg, 'cardiomyocyte').arrhythmia < S(wArr, 'cardiomyocyte').arrhythmia * 0.75,
    `аритмия ${S(wArr, 'cardiomyocyte').arrhythmia.toFixed(2)} → ${S(wArrMg, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'magnesium', 2]], minutes: 8 });
  check('магний 2 мМ снижает тонус сосудов и АД', S(w, 'hemodynamics').map < 85 && S(w, 'hemodynamics').tone < 0.95, `АД=${S(w, 'hemodynamics').map.toFixed(0)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'magnesium', 10]], minutes: 6 });
  check('магний 10 мМ: гипермагнезиемия', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипермагнезиемия', `АД=${S(w, 'hemodynamics').map.toFixed(0)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['hemodynamics', 'magnesium', 20]], minutes: 8 });
  check('высокий магний (20 мМ): гипотензия', S(w, 'hemodynamics').map < 70 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия', `АД=${S(w, 'hemodynamics').map.toFixed(0)}`);

  // Вода и почва
  w = run({ add: [['water', 'iron', 50]], minutes: 60 });
  check('железо в нейтральной воде окисляется и выпадает в осадок', (S(w, 'water').medium.iron || 0) < 15 && S(w, 'water').feOxide > 30, `Fe=${(S(w, 'water').medium.iron || 0).toFixed(1)}, осадок=${S(w, 'water').feOxide.toFixed(1)}`);
  const wFeAcid = new World(); wFeAcid.addChemical('water', 'hcl', 2); wFeAcid.addChemical('water', 'iron', 50);
  for (let i = 0; i < 240; i++) wFeAcid.stepOnce();
  check('в кислой воде железо остаётся растворённым', (S(wFeAcid, 'water').medium.iron || 0) > 40, `Fe=${(S(wFeAcid, 'water').medium.iron || 0).toFixed(1)}, pH=${S(wFeAcid, 'water').pH.toFixed(2)}`);
  w = run({ add: [['water', 'copper', 10]], minutes: 2 });
  check('медь 10 мкМ снижает качество воды', S(w, 'water').quality < 82 && S(w, 'water').quality > 50, `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['water', 'magnesium', 2]], minutes: 2 });
  check('магний повышает жёсткость воды, но не ухудшает качество', S(w, 'water').quality > 99, `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['soil', 'copper', 50]], minutes: 2 });
  check('избыток меди в почве снижает качество', S(w, 'soil').quality < 82 && S(w, 'soil').quality > 55, `качество=${S(w, 'soil').quality.toFixed(0)}`);
  w = run({ add: [['soil', 'magnesium', 5]], minutes: 2 });
  check('магний в почве — питательный элемент, не загрязнитель', S(w, 'soil').quality > 99 && (S(w, 'soil').medium.magnesium || 0) > 4500, `качество=${S(w, 'soil').quality.toFixed(0)}`);
}

console.log('— Новые сценарии: микроэлементы —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  const applyStep = (world, st) => {
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) world.stepOnce(); }
    else world.addChemical(st.obj, st.chem, st.dose);
  };
  let w = new World();
  let sePoint = null; let znPoint = null;
  for (const [i, st] of byId('minerals').steps.entries()) {
    applyStep(w, st);
    if (st.obj === 'neuron' && st.wait === 20 && i < 5) sePoint = { via: S(w, 'neuron').viability, ros: S(w, 'neuron').ros };
    if (st.obj === 'immune' && st.wait === 20) znPoint = { cyto: S(w, 'immune').cytokines, phag: S(w, 'immune').phagocytosis };
  }
  check('сценарий «Микроэлементы: защита»: селен, цинк, магний работают',
    sePoint.via > 0.95 && sePoint.ros < 0.1 && znPoint.cyto > 48 && znPoint.phag > 0.78 && S(w, 'neuron').viability > 0.85 && S(w, 'neuron').excitotox < 0.2 && S(w, 'cardiomyocyte').arrhythmia < 0.25,
    `Se: viab=${sePoint.via.toFixed(2)}, Zn: cyto=${znPoint.cyto.toFixed(0)}/phag=${znPoint.phag.toFixed(2)}, Mg: neuron viab=${S(w, 'neuron').viability.toFixed(2)} ex=${S(w, 'neuron').excitotox.toFixed(2)}, cardio arr=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}`);

  w = new World();
  let hepEarly = null; let hepFinal = null;
  for (const st of byId('minerals-tox').steps) {
    applyStep(w, st);
    if (st.obj === 'hepatocyte' && st.wait === 15) hepEarly = { via: S(w, 'hepatocyte').viability, ros: S(w, 'hepatocyte').ros };
    if (st.obj === 'hepatocyte' && st.wait === 10) hepFinal = { via: S(w, 'hepatocyte').viability };
  }
  check('сценарий «Микроэлементы: избыток и Фентон»: железо + H₂O₂ и медь в средах',
    hepEarly.via < 0.8 && hepFinal.via < 0.6 && S(w, 'water').quality < 82 && S(w, 'water').quality > 55 && S(w, 'soil').quality < 82 && S(w, 'soil').quality > 55,
    `гепатоцит ${hepEarly.via.toFixed(2)}→${hepFinal.via.toFixed(2)}, вода=${S(w, 'water').quality.toFixed(0)}, почва=${S(w, 'soil').quality.toFixed(0)}`);
}

console.log('— Витамины: A, D, E —');
{
  // Витамин E — мембранный антиоксидант
  const wNoE = run({ add: [['neuron', 'h2o2', 0.4]], minutes: 25 });
  const wE = run({ add: [['neuron', 'h2o2', 0.4], ['neuron', 'vitamin_e', 25]], minutes: 25 });
  check('витамин E 25 мкМ защищает нейрон от H₂O₂ 0,4 мМ', S(wNoE, 'neuron').viability < 0.82 && S(wE, 'neuron').viability > 0.94 && S(wE, 'neuron').ros < S(wNoE, 'neuron').ros - 0.05,
    `без E viab=${S(wNoE, 'neuron').viability.toFixed(2)}, с E viab=${S(wE, 'neuron').viability.toFixed(2)}, ROS ${S(wNoE, 'neuron').ros.toFixed(2)}→${S(wE, 'neuron').ros.toFixed(2)}`);
  const wEry = run({ add: [['erythrocyte', 'h2o2', 1], ['erythrocyte', 'iron', 100]], minutes: 30 });
  const wEryE = run({ add: [['erythrocyte', 'h2o2', 1], ['erythrocyte', 'iron', 100], ['erythrocyte', 'vitamin_e', 25]], minutes: 30 });
  check('витамин E смягчает окислительный гемолиз (H₂O₂ + Fe²⁺)', S(wEry, 'erythrocyte').hemolysis > 0.12 && S(wEryE, 'erythrocyte').hemolysis < S(wEry, 'erythrocyte').hemolysis * 0.5 && S(wEryE, 'erythrocyte').viability > 0.92,
    `гемолиз ${(S(wEry, 'erythrocyte').hemolysis * 100).toFixed(1)} % → ${(S(wEryE, 'erythrocyte').hemolysis * 100).toFixed(1)} %, viab ${S(wEryE, 'erythrocyte').viability.toFixed(2)}`);
  const wHep = run({ add: [['hepatocyte', 'iron', 500]], minutes: 40 });
  const wHepE = run({ add: [['hepatocyte', 'iron', 500], ['hepatocyte', 'vitamin_e', 25]], minutes: 40 });
  check('витамин E защищает гепатоцит при перегрузке железом', S(wHepE, 'hepatocyte').viability > S(wHep, 'hepatocyte').viability + 0.12,
    `viab ${S(wHep, 'hepatocyte').viability.toFixed(2)} → ${S(wHepE, 'hepatocyte').viability.toFixed(2)}`);
  const wE100 = run({ add: [['neuron', 'h2o2', 0.4], ['neuron', 'vitamin_e', 100]], minutes: 25 });
  const wE600 = run({ add: [['neuron', 'h2o2', 0.4], ['neuron', 'vitamin_e', 600]], minutes: 25 });
  check('витамин E: 100 мкМ — максимум защиты, 600 мкМ слабее', S(wE100, 'neuron').viability > 0.97 && S(wE600, 'neuron').viability < S(wE100, 'neuron').viability && S(wE600, 'neuron').viability > 0.93,
    `viab 100 мкМ=${S(wE100, 'neuron').viability.toFixed(3)}, 600 мкМ=${S(wE600, 'neuron').viability.toFixed(3)}`);
  const wEC = run({ add: [['neuron', 'h2o2', 0.4], ['neuron', 'vitamin_e', 25], ['neuron', 'vitamin_c', 2]], minutes: 25 });
  check('витамин E и витамин C дополняют друг друга', S(wEC, 'neuron').viability > 0.99 && S(wEC, 'neuron').viability > S(wE, 'neuron').viability + 0.02,
    `E+C viab=${S(wEC, 'neuron').viability.toFixed(3)}, только E=${S(wE, 'neuron').viability.toFixed(3)}`);
  let w = run({ add: [['neuron', 'vitamin_e', 200]], minutes: 90 });
  check('витамин E 200 мкМ безвреден', S(w, 'neuron').viability > 0.95, `viab=${S(w, 'neuron').viability.toFixed(2)}`);

  // Витамины A и D — иммунитет
  const wLps = run({ add: [['immune', 'lps', 0.1]], minutes: 20 });
  const wVA = run({ add: [['immune', 'lps', 0.1], ['immune', 'vitamin_a', 5]], minutes: 20 });
  check('витамин A 5 мкМ усиливает активацию и фагоцитоз макрофага', S(wVA, 'immune').activation > S(wLps, 'immune').activation + 0.04 && S(wVA, 'immune').phagocytosis > S(wLps, 'immune').phagocytosis + 0.08 && S(wVA, 'immune').cytokines > S(wLps, 'immune').cytokines + 2,
    `act ${S(wLps, 'immune').activation.toFixed(2)}→${S(wVA, 'immune').activation.toFixed(2)}, phag ${S(wLps, 'immune').phagocytosis.toFixed(2)}→${S(wVA, 'immune').phagocytosis.toFixed(2)}, cyto ${S(wLps, 'immune').cytokines.toFixed(0)}→${S(wVA, 'immune').cytokines.toFixed(0)}`);
  const wVD = run({ add: [['immune', 'lps', 0.1], ['immune', 'vitamin_d', 0.02]], minutes: 20 });
  check('витамин D 0,02 мкМ (20 нМ) усиливает фагоцитоз и респираторный взрыв макрофага', S(wVD, 'immune').phagocytosis > S(wLps, 'immune').phagocytosis + 0.06 && S(wVD, 'immune').ros > S(wLps, 'immune').ros + 0.03,
    `phag ${S(wLps, 'immune').phagocytosis.toFixed(2)}→${S(wVD, 'immune').phagocytosis.toFixed(2)}, ROS ${S(wLps, 'immune').ros.toFixed(2)}→${S(wVD, 'immune').ros.toFixed(2)}`);
  const wVAVD = run({ add: [['immune', 'lps', 0.1], ['immune', 'vitamin_a', 5], ['immune', 'vitamin_d', 0.02]], minutes: 20 });
  check('витамины A и D вместе дают максимальный иммунный ответ', S(wVAVD, 'immune').activation > 0.8 && S(wVAVD, 'immune').phagocytosis > 0.8 && S(wVAVD, 'immune').cytokines > 50,
    `act=${S(wVAVD, 'immune').activation.toFixed(2)}, phag=${S(wVAVD, 'immune').phagocytosis.toFixed(2)}, cyto=${S(wVAVD, 'immune').cytokines.toFixed(0)}`);
  w = run({ add: [['neuron', 'vitamin_a', 200]], minutes: 90 });
  const wHepVA = run({ add: [['hepatocyte', 'vitamin_a', 200]], minutes: 90 });
  check('витамин A 200 мкМ токсичен (гипервитаминоз A)', S(w, 'neuron').viability < 0.3 && S(wHepVA, 'hepatocyte').viability < 0.4,
    `нейрон viab=${S(w, 'neuron').viability.toFixed(2)}, гепатоцит viab=${S(wHepVA, 'hepatocyte').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'vitamin_a', 60]], minutes: 90 });
  check('витамин A 60 мкМ безвреден', S(w, 'neuron').viability > 0.95, `viab=${S(w, 'neuron').viability.toFixed(2)}`);

  // Витамин D — сосуды и сердце
  const wBase = run({ minutes: 8 });
  w = run({ add: [['hemodynamics', 'vitamin_d', 0.02]], minutes: 8 });
  check('витамин D 0,02 мкМ мягко расширяет сосуды (эндотелиопротекция)', S(w, 'hemodynamics').map < S(wBase, 'hemodynamics').map - 1 && S(w, 'hemodynamics').tone < S(wBase, 'hemodynamics').tone - 0.02 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма',
    `АД ${S(wBase, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}, тонус ${S(wBase, 'hemodynamics').tone.toFixed(2)}→${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'vitamin_d', 1]], minutes: 8 });
  check('гипервитаминоз D: вазоконстрикция, брадикардия и статус «Гипервитаминоз D»', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипервитаминоз D' && S(w, 'hemodynamics').tone > 1.3 && S(w, 'hemodynamics').hr < 63,
    `тонус=${S(w, 'hemodynamics').tone.toFixed(2)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['cardiomyocyte', 'vitamin_d', 1]], minutes: 10 });
  check('гипервитаминоз D повышает аритмогенный риск', S(w, 'cardiomyocyte').arrhythmia > 0.3 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Аритмия',
    `аритмия=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  const wAdr = run({ add: [['cardiomyocyte', 'adrenaline', 50]], minutes: 8 });
  const wAdrVD = run({ add: [['cardiomyocyte', 'adrenaline', 50], ['cardiomyocyte', 'vitamin_d', 1]], minutes: 8 });
  check('витамин D в избытке усиливает аритмогенное действие адреналина', S(wAdrVD, 'cardiomyocyte').arrhythmia > S(wAdr, 'cardiomyocyte').arrhythmia + 0.2,
    `аритмия ${S(wAdr, 'cardiomyocyte').arrhythmia.toFixed(2)} → ${S(wAdrVD, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
}

console.log('— Минералы: кальций, калий, марганец —');
{
  const wBase = run({ minutes: 8 });
  // Кальций
  const wNic = run({ add: [['neuron', 'nicotine', 20]], minutes: 60 });
  const wNicCa = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'calcium', 2]], minutes: 60 });
  check('кальций усиливает эксцитотоксичность никотина', S(wNic, 'neuron').viability < 0.25 && S(wNicCa, 'neuron').viability < S(wNic, 'neuron').viability * 0.5 && S(wNicCa, 'neuron').excitotox > S(wNic, 'neuron').excitotox + 0.05,
    `viab ${S(wNic, 'neuron').viability.toFixed(2)} → ${S(wNicCa, 'neuron').viability.toFixed(2)}, ex ${S(wNic, 'neuron').excitotox.toFixed(2)}→${S(wNicCa, 'neuron').excitotox.toFixed(2)}`);
  const wCardCa = run({ add: [['cardiomyocyte', 'calcium', 4]], minutes: 8 });
  const wCardCaHi = run({ add: [['cardiomyocyte', 'calcium', 12]], minutes: 8 });
  check('кальций повышает сократимость кардиомиоцита (положительный инотропный эффект)', S(wCardCa, 'cardiomyocyte').contractility > S(wBase, 'cardiomyocyte').contractility + 0.02 && S(wCardCa, 'cardiomyocyte').arrhythmia < 0.15,
    `сократимость ${S(wBase, 'cardiomyocyte').contractility.toFixed(2)}→${S(wCardCa, 'cardiomyocyte').contractility.toFixed(2)}, аритмия=${S(wCardCa, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
  check('гиперкальциемия повышает аритмогенный риск', S(wCardCaHi, 'cardiomyocyte').arrhythmia > 0.18, `аритмия=${S(wCardCaHi, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
  let w = run({ add: [['hemodynamics', 'calcium', 4]], minutes: 8 });
  check('кальций сужает сосуды и повышает АД', S(w, 'hemodynamics').map > S(wBase, 'hemodynamics').map + 3 && S(w, 'hemodynamics').tone > 1.1,
    `АД ${S(wBase, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'calcium', 8]], minutes: 8 });
  check('кальций 8 мМ: статус «Гиперкальциемия»', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гиперкальциемия', `АД=${S(w, 'hemodynamics').map.toFixed(0)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);

  // Калий
  const wACh = run({ add: [['neuron', 'acetylcholine', 10]], minutes: 1 });
  const wAChK = run({ add: [['neuron', 'acetylcholine', 10], ['neuron', 'potassium', 3]], minutes: 1 });
  check('умеренный калий (3 мМ) немного повышает возбудимость нейрона', S(wAChK, 'neuron').activity > S(wACh, 'neuron').activity + 0.02,
    `активность ${S(wACh, 'neuron').activity.toFixed(3)} → ${S(wAChK, 'neuron').activity.toFixed(3)}`);
  w = run({ add: [['neuron', 'potassium', 20]], minutes: 8 });
  check('высокий калий (20 мМ) вызывает деполяризационный блок нейрона', S(w, 'neuron').activity < 0.05 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Угнетение',
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['hemodynamics', 'potassium', 5]], minutes: 8 });
  check('калий 5 мМ: гемодинамика в норме', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма' && S(w, 'hemodynamics').map > 86,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['hemodynamics', 'potassium', 10]], minutes: 8 });
  check('калий 10 мМ: гиперкалиемия, АД и сократимость падают', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гиперкалиемия' && S(w, 'hemodynamics').map < 84 && S(w, 'hemodynamics').contractility < 0.89,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, сократимость=${S(w, 'hemodynamics').contractility.toFixed(2)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['hemodynamics', 'potassium', 35]], minutes: 8 });
  check('тяжёлая гиперкалиемия (35 мМ): гипотензия', S(w, 'hemodynamics').map < 68 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия',
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['cardiomyocyte', 'potassium', 10]], minutes: 8 });
  check('калий 10 мМ урежает ЧСС и снижает сократимость кардиомиоцита', S(w, 'cardiomyocyte').hr < S(wBase, 'cardiomyocyte').hr - 5 && S(w, 'cardiomyocyte').contractility < 0.86,
    `ЧСС ${S(wBase, 'cardiomyocyte').hr.toFixed(1)}→${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'potassium', 20]], minutes: 8 });
  check('калий 20 мМ: недостаточность кровообращения', w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Недостаточность кровообращения' && S(w, 'cardiomyocyte').hr < 50,
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  const wSalt = run({ add: [['plant', 'nacl', 200]], minutes: 70 });
  const wSaltCa = run({ add: [['plant', 'nacl', 200], ['plant', 'calcium', 2]], minutes: 70 });
  const wSaltCK = run({ add: [['plant', 'nacl', 200], ['plant', 'calcium', 2], ['plant', 'potassium', 10]], minutes: 70 });
  check('кальций и калий защищают растение от солевого стресса', S(wSalt, 'plant').viability < 0.62 && S(wSaltCa, 'plant').viability > S(wSalt, 'plant').viability + 0.12 && S(wSaltCK, 'plant').viability > 0.82,
    `NaCl: viab=${S(wSalt, 'plant').viability.toFixed(2)}, +Ca=${S(wSaltCa, 'plant').viability.toFixed(2)}, +Ca+K=${S(wSaltCK, 'plant').viability.toFixed(2)}`);

  // Марганец
  w = run({ add: [['neuron', 'manganese', 5]], minutes: 60 });
  check('марганец 5 мкМ безвреден (кофактор Mn-SOD)', S(w, 'neuron').viability > 0.97 && S(w, 'neuron').ros < 0.1, `viab=${S(w, 'neuron').viability.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  const wH2O2 = run({ add: [['neuron', 'h2o2', 0.5]], minutes: 30 });
  const wH2O2Mn = run({ add: [['neuron', 'h2o2', 0.5], ['neuron', 'manganese', 5]], minutes: 30 });
  check('марганец 5 мкМ немного защищает нейрон от H₂O₂', S(wH2O2Mn, 'neuron').viability > S(wH2O2, 'neuron').viability + 0.08,
    `viab ${S(wH2O2, 'neuron').viability.toFixed(2)} → ${S(wH2O2Mn, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'manganese', 120]], minutes: 60 });
  check('марганец 120 мкМ нейротоксичен (манганизм)', S(w, 'neuron').viability < 0.25 && S(w, 'neuron').ros > 0.6,
    `viab=${S(w, 'neuron').viability.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  w = run({ add: [['neuron', 'manganese', 500]], minutes: 40 });
  check('марганец 500 мкМ: тяжёлое повреждение нейрона', S(w, 'neuron').viability < 0.35 && S(w, 'neuron').ros > 0.7,
    `viab=${S(w, 'neuron').viability.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'manganese', 500]], minutes: 90 });
  check('марганец 500 мкМ убивает гепатоцит', S(w, 'hepatocyte').viability < 0.1, `viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);

  // Вода и почва
  w = run({ add: [['water', 'calcium', 2], ['water', 'potassium', 5]], minutes: 5 });
  const wWaterCK = w.getObject('water').model.effects(S(w, 'water'));
  check('кальций и калий в воде — минералы жёсткости и питания, качество не падает', S(w, 'water').quality > 99 && wWaterCK.some((t) => t.includes('Кальций')) && wWaterCK.some((t) => t.includes('Калий')),
    `качество=${S(w, 'water').quality.toFixed(0)}`);
  const wMnWater2 = run({ add: [['water', 'manganese', 100]], minutes: 2 });
  w = run({ add: [['water', 'manganese', 100]], minutes: 60 });
  check('марганец в воде: при нейтральном pH окисляется до MnO₂ и выпадает в осадок', S(wMnWater2, 'water').quality < 90 && S(wMnWater2, 'water').quality > 80 && S(w, 'water').quality > 95 && S(w, 'water').mnOxide > 80 && (S(w, 'water').medium.manganese || 0) < 15,
    `качество 2 мин=${S(wMnWater2, 'water').quality.toFixed(0)}, 60 мин=${S(w, 'water').quality.toFixed(0)}, MnO₂=${S(w, 'water').mnOxide.toFixed(0)}, растворено=${(S(w, 'water').medium.manganese || 0).toFixed(1)}`);
  w = run({ add: [['water', 'manganese', 5]], minutes: 5 });
  check('марганец 5 мкМ в воде почти не ухудшает качество', S(w, 'water').quality > 98, `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'vitamin_e', 25], ['water', 'vitamin_a', 5], ['water', 'vitamin_d', 0.02]], minutes: 5 });
  check('жирорастворимые витамины в воде не ухудшают качество (медленно разлагаются)', S(w, 'water').quality > 99 && (S(w, 'water').medium.vitamin_e || 0) > 20,
    `качество=${S(w, 'water').quality.toFixed(0)}, витамин E=${(S(w, 'water').medium.vitamin_e || 0).toFixed(1)}`);
  w = run({ add: [['soil', 'calcium', 5], ['soil', 'potassium', 10]], minutes: 5 });
  const wSoilCK = w.getObject('soil').model.effects(S(w, 'soil'));
  check('кальций и калий в почве — питательные катионы, качество не падает', S(w, 'soil').quality > 99 && wSoilCK.some((t) => t.includes('Кальций')) && wSoilCK.some((t) => t.includes('Калий')),
    `качество=${S(w, 'soil').quality.toFixed(0)}`);
  const wSoilMn = run({ add: [['soil', 'manganese', 500]], minutes: 5 });
  const wSoilMn60 = run({ add: [['soil', 'manganese', 500]], minutes: 60 });
  check('избыток марганца в почве снижает качество, но Mn²⁺ постепенно закрепляется', S(wSoilMn, 'soil').quality < 88 && S(wSoilMn, 'soil').quality > 75 && (S(wSoilMn, 'soil').medium.manganese || 0) > 300
    && S(wSoilMn60, 'soil').quality > S(wSoilMn, 'soil').quality && (S(wSoilMn60, 'soil').medium.manganese || 0) < 250,
    `качество 5 мин=${S(wSoilMn, 'soil').quality.toFixed(0)} (Mn ${Math.round(S(wSoilMn, 'soil').medium.manganese)}), 60 мин=${S(wSoilMn60, 'soil').quality.toFixed(0)} (Mn ${Math.round(S(wSoilMn60, 'soil').medium.manganese)})`);
  w = run({ add: [['soil', 'vitamin_e', 25], ['soil', 'vitamin_a', 5], ['soil', 'vitamin_d', 0.02]], minutes: 5 });
  check('жирорастворимые витамины в почве сорбируются гумусом, качество не падает', S(w, 'soil').quality > 99 && w.getObject('soil').model.effects(S(w, 'soil')).some((t) => t.includes('витамины')),
    `качество=${S(w, 'soil').quality.toFixed(0)}`);
}

console.log('— Новые сценарии: витамины и минералы —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  const applyStep = (world, st) => {
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) world.stepOnce(); }
    else world.addChemical(st.obj, st.chem, st.dose);
  };
  let w = new World();
  let vitE = null; let immunePt = null; let hemoPt = null;
  for (const st of byId('vitamins').steps) {
    applyStep(w, st);
    if (st.obj === 'neuron' && st.wait === 25) vitE = { via: S(w, 'neuron').viability, ros: S(w, 'neuron').ros };
    if (st.obj === 'immune' && st.wait === 20) immunePt = { act: S(w, 'immune').activation, phag: S(w, 'immune').phagocytosis, cyto: S(w, 'immune').cytokines };
    if (st.obj === 'hemodynamics' && st.wait === 8) hemoPt = { map: S(w, 'hemodynamics').map, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label };
  }
  check('сценарий «Витамины: антиоксиданты и иммунитет»: E, A, D работают, избыток D опасен',
    vitE.via > 0.93 && vitE.ros < 0.35 && immunePt.act > 0.8 && immunePt.phag > 0.8 && immunePt.cyto > 50 && hemoPt.status === 'Норма' && hemoPt.map < 89.5
      && S(w, 'cardiomyocyte').arrhythmia > 0.3 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Аритмия',
    `E: viab=${vitE.via.toFixed(2)}/ROS=${vitE.ros.toFixed(2)}, A+D: act=${immunePt.act.toFixed(2)}/phag=${immunePt.phag.toFixed(2)}/cyto=${immunePt.cyto.toFixed(0)}, D в гемодинамике: АД=${hemoPt.map.toFixed(0)} (${hemoPt.status}), гипервитаминоз D: аритмия=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}`);

  w = new World();
  let plant30 = null; let plant50 = null; let plant70 = null; let mnPt = null; let caPt = null; let kPt = null; let waterPt = null;
  for (const st of byId('minerals-major').steps) {
    applyStep(w, st);
    if (st.obj === 'plant' && st.wait === 30) plant30 = S(w, 'plant').viability;
    if (st.obj === 'plant' && st.wait === 20) { if (plant50 === null) plant50 = S(w, 'plant').viability; else plant70 = S(w, 'plant').viability; }
    if (st.obj === 'neuron' && st.wait === 40) mnPt = { via: S(w, 'neuron').viability, ros: S(w, 'neuron').ros };
    if (st.obj === 'hemodynamics' && st.wait === 8) {
      if (!caPt) caPt = { map: S(w, 'hemodynamics').map, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label };
      else kPt = { map: S(w, 'hemodynamics').map, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label };
    }
    if (st.obj === 'water' && st.wait === 2) waterPt = S(w, 'water').quality;
  }
  check('сценарий «Минералы: кальций, калий, марганец»: защита растения, гиперкалиемия/гиперкальциемия, марганец',
    plant30 < 0.82 && plant50 > 0.76 && plant70 > 0.8 && mnPt.via < 0.35 && mnPt.ros > 0.7 && caPt.status === 'Гиперкальциемия' && caPt.map > 93
      && kPt.status === 'Гиперкалиемия' && kPt.map < 87 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Недостаточность кровообращения' && S(w, 'cardiomyocyte').hr < 50
      && waterPt < 90 && waterPt > 80 && S(w, 'soil').quality < 88 && S(w, 'soil').quality > 78,
    `растение ${plant30.toFixed(2)}→${plant50.toFixed(2)}→${plant70.toFixed(2)}, Mn: viab=${mnPt.via.toFixed(2)}/ROS=${mnPt.ros.toFixed(2)}, Ca: АД ${caPt.map.toFixed(0)} (${caPt.status}), K: АД ${kPt.map.toFixed(0)} (${kPt.status}), кардио ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(0)}, вода=${waterPt.toFixed(0)}, почва=${S(w, 'soil').quality.toFixed(0)}`);
}

console.log('— Лекарственные вещества: кардиология и сосуды —');
{
  const wBase = run({ minutes: 8 });
  // Пропранолол — β-блокатор
  let w = run({ add: [['cardiomyocyte', 'propranolol', 0.5]], minutes: 8 });
  check('пропранолол 0,5 мкМ снижает ЧСС и сократимость кардиомиоцита', S(w, 'cardiomyocyte').hr < S(wBase, 'cardiomyocyte').hr - 5 && S(w, 'cardiomyocyte').contractility < 0.9,
    `ЧСС ${S(wBase, 'cardiomyocyte').hr.toFixed(1)}→${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость ${S(wBase, 'cardiomyocyte').contractility.toFixed(2)}→${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'propranolol', 10]], minutes: 8 });
  check('пропранолол 10 мкМ вызывает брадикардию', w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Брадикардия' && S(w, 'cardiomyocyte').hr < 50,
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  const wAdr = run({ add: [['cardiomyocyte', 'adrenaline', 50]], minutes: 8 });
  const wAdrBb = run({ add: [['cardiomyocyte', 'adrenaline', 50], ['cardiomyocyte', 'propranolol', 0.5]], minutes: 8 });
  check('β-блокатор снимает адренергическую аритмию и тахикардию в кардиомиоците', S(wAdr, 'cardiomyocyte').arrhythmia > 0.45 && S(wAdrBb, 'cardiomyocyte').arrhythmia < S(wAdr, 'cardiomyocyte').arrhythmia * 0.5 && S(wAdrBb, 'cardiomyocyte').hr < S(wAdr, 'cardiomyocyte').hr * 0.6 && w.getObject('cardiomyocyte').model.status(S(wAdrBb, 'cardiomyocyte')).label === 'Норма',
    `аритмия ${S(wAdr, 'cardiomyocyte').arrhythmia.toFixed(2)}→${S(wAdrBb, 'cardiomyocyte').arrhythmia.toFixed(2)}, ЧСС ${S(wAdr, 'cardiomyocyte').hr.toFixed(0)}→${S(wAdrBb, 'cardiomyocyte').hr.toFixed(0)}, статус=${w.getObject('cardiomyocyte').model.status(S(wAdrBb, 'cardiomyocyte')).label}`);
  w = run({ add: [['hemodynamics', 'propranolol', 0.5]], minutes: 8 });
  check('пропранолол 0,5 мкМ снижает ЧСС и АД в кровотоке', S(w, 'hemodynamics').hr < S(wBase, 'hemodynamics').hr - 2 && S(w, 'hemodynamics').map < S(wBase, 'hemodynamics').map - 2,
    `ЧСС ${S(wBase, 'hemodynamics').hr.toFixed(1)}→${S(w, 'hemodynamics').hr.toFixed(1)}, АД ${S(wBase, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}`);
  const wAdrH = run({ add: [['hemodynamics', 'adrenaline', 5]], minutes: 8 });
  const wAdrHBb = run({ add: [['hemodynamics', 'adrenaline', 5], ['hemodynamics', 'propranolol', 0.5]], minutes: 8 });
  check('на фоне адреналина β-блокатор снижает ЧСС, но АД остаётся выше нормы (неоппонированная α₁-вазоконстрикция)', S(wAdrH, 'hemodynamics').map > 130 && S(wAdrHBb, 'hemodynamics').hr < S(wAdrH, 'hemodynamics').hr && S(wAdrHBb, 'hemodynamics').map > 95 && S(wAdrHBb, 'hemodynamics').map < S(wAdrH, 'hemodynamics').map - 20,
    `АД ${S(wAdrH, 'hemodynamics').map.toFixed(0)}→${S(wAdrHBb, 'hemodynamics').map.toFixed(0)}, ЧСС ${S(wAdrH, 'hemodynamics').hr.toFixed(1)}→${S(wAdrHBb, 'hemodynamics').hr.toFixed(1)}`);

  // Верапамил — блокатор Ca²⁺-каналов
  w = run({ add: [['cardiomyocyte', 'verapamil', 1]], minutes: 8 });
  check('верапамил 1 мкМ снижает ЧСС и сократимость кардиомиоцита', S(w, 'cardiomyocyte').hr < S(wBase, 'cardiomyocyte').hr - 5 && S(w, 'cardiomyocyte').contractility < 0.82,
    `ЧСС ${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'verapamil', 5]], minutes: 8 });
  check('передозировка верапамила (5 мкМ) ведёт к недостаточности кровообращения', w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Недостаточность кровообращения' && S(w, 'cardiomyocyte').hr < 45,
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  const wCa12 = run({ add: [['cardiomyocyte', 'calcium', 12]], minutes: 8 });
  const wCa12V = run({ add: [['cardiomyocyte', 'calcium', 12], ['cardiomyocyte', 'verapamil', 1]], minutes: 8 });
  check('верапамил снижает кальций-зависимый аритмогенный риск', S(wCa12, 'cardiomyocyte').arrhythmia > 0.18 && S(wCa12V, 'cardiomyocyte').arrhythmia < S(wCa12, 'cardiomyocyte').arrhythmia * 0.5,
    `аритмия ${S(wCa12, 'cardiomyocyte').arrhythmia.toFixed(3)} → ${S(wCa12V, 'cardiomyocyte').arrhythmia.toFixed(3)}`);
  const wVD1 = run({ add: [['cardiomyocyte', 'vitamin_d', 1]], minutes: 10 });
  const wVD1V = run({ add: [['cardiomyocyte', 'vitamin_d', 1], ['cardiomyocyte', 'verapamil', 1]], minutes: 10 });
  check('верапамил защищает кардиомиоцит от аритмии при гипервитаминозе D', w.getObject('cardiomyocyte').model.status(S(wVD1, 'cardiomyocyte')).label === 'Аритмия' && S(wVD1V, 'cardiomyocyte').arrhythmia < 0.15,
    `аритмия ${S(wVD1, 'cardiomyocyte').arrhythmia.toFixed(2)}→${S(wVD1V, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(wVD1V, 'cardiomyocyte')).label}`);
  w = run({ add: [['hemodynamics', 'verapamil', 1]], minutes: 8 });
  check('верапамил 1 мкМ расширяет сосуды и снижает АД', S(w, 'hemodynamics').map < S(wBase, 'hemodynamics').map - 8 && S(w, 'hemodynamics').tone < 0.9,
    `АД ${S(wBase, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'verapamil', 10]], minutes: 8 });
  check('высокая доза верапамила (10 мкМ) вызывает гипотензию', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия' && S(w, 'hemodynamics').map < 68,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  const wNicCa = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'calcium', 2]], minutes: 60 });
  const wNicCaV = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'calcium', 2], ['neuron', 'verapamil', 2]], minutes: 60 });
  check('верапамил ослабляет кальций-зависимую эксцитотоксичность никотина', S(wNicCa, 'neuron').viability < 0.1 && S(wNicCaV, 'neuron').viability > S(wNicCa, 'neuron').viability * 2 && S(wNicCaV, 'neuron').excitotox < S(wNicCa, 'neuron').excitotox - 0.04,
    `viab ${S(wNicCa, 'neuron').viability.toFixed(3)}→${S(wNicCaV, 'neuron').viability.toFixed(3)}, ex ${S(wNicCa, 'neuron').excitotox.toFixed(2)}→${S(wNicCaV, 'neuron').excitotox.toFixed(2)}`);

  // Дигоксин — сердечный гликозид
  w = run({ add: [['cardiomyocyte', 'digoxin', 0.05]], minutes: 10 });
  check('дигоксин 0,05 мкМ повышает сократимость и урежает ЧСС кардиомиоцита', S(w, 'cardiomyocyte').contractility > 1.08 && S(w, 'cardiomyocyte').hr < 60 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Норма',
    `сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}, ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  w = run({ add: [['cardiomyocyte', 'digoxin', 1]], minutes: 10 });
  check('токсическая доза дигоксина (1 мкМ) вызывает аритмию и падение сократимости', S(w, 'cardiomyocyte').arrhythmia > 0.6 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label !== 'Норма' && S(w, 'cardiomyocyte').contractility < 1.02,
    `аритмия=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  w = run({ add: [['hemodynamics', 'digoxin', 0.05]], minutes: 10 });
  check('дигоксин 0,05 мкМ в кровотоке усиливает сократимость и повышает АД', S(w, 'hemodynamics').contractility > 1.08 && S(w, 'hemodynamics').map > 90 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма',
    `сократимость=${S(w, 'hemodynamics').contractility.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['hemodynamics', 'digoxin', 0.5]], minutes: 10 });
  check('дигоксин 0,5 мкМ: дигиталисная интоксикация в кровотоке', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Дигиталисная интоксикация' && S(w, 'hemodynamics').contractility < 0.92,
    `сократимость=${S(w, 'hemodynamics').contractility.toFixed(2)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);

  // Нитроглицерин — NO-донор
  w = run({ add: [['hemodynamics', 'nitroglycerin', 0.5]], minutes: 8 });
  check('нитроглицерин 0,5 мкМ расширяет сосуды и умеренно снижает АД', S(w, 'hemodynamics').map < S(wBase, 'hemodynamics').map - 2 && S(w, 'hemodynamics').tone < 0.95 && S(w, 'hemodynamics').hr > S(wBase, 'hemodynamics').hr,
    `АД ${S(wBase, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}, ЧСС ${S(wBase, 'hemodynamics').hr.toFixed(1)}→${S(w, 'hemodynamics').hr.toFixed(1)}`);
  w = run({ add: [['hemodynamics', 'nitroglycerin', 20]], minutes: 8 });
  check('передозировка нитроглицерина (20 мкМ) вызывает гипотензию и рефлекторную тахикардию', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия' && S(w, 'hemodynamics').map < 68 && S(w, 'hemodynamics').hr > 80,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['erythrocyte', 'nitroglycerin', 10]], minutes: 30 });
  const wNtgLow = run({ add: [['erythrocyte', 'nitroglycerin', 0.5]], minutes: 30 });
  check('высокие дозы нитроглицерина окисляют гемоглобин до MetHb', S(w, 'erythrocyte').mHb > 0.15 && S(w, 'erythrocyte').mHb < 0.4 && S(w, 'erythrocyte').viability > 0.95 && S(wNtgLow, 'erythrocyte').mHb < 0.03,
    `MetHb ${(S(wNtgLow, 'erythrocyte').mHb * 100).toFixed(1)} % → ${(S(w, 'erythrocyte').mHb * 100).toFixed(1)} %`);
}

console.log('— Лекарственные вещества: обмен, иммунитет, нейроны, бактерии —');
{
  // Аспирин — НПВС, ингибитор ЦОГ
  const wLps = run({ add: [['immune', 'lps', 0.1]], minutes: 20 });
  const wAsa = run({ add: [['immune', 'lps', 0.1], ['immune', 'aspirin', 1]], minutes: 20 });
  check('аспирин 1 мМ снижает продукцию цитокинов макрофага (блокада ЦОГ)', S(wAsa, 'immune').cytokines < S(wLps, 'immune').cytokines - 8 && S(wAsa, 'immune').activation > 0.7 && S(wAsa, 'immune').viability > 0.95,
    `цитокины ${S(wLps, 'immune').cytokines.toFixed(0)}→${S(wAsa, 'immune').cytokines.toFixed(0)}, активация=${S(wAsa, 'immune').activation.toFixed(2)}`);
  const wAsa3 = run({ add: [['immune', 'lps', 0.1], ['immune', 'aspirin', 3]], minutes: 20 });
  check('аспирин 3 мМ сильнее подавляет цитокины, чем 1 мМ', S(wAsa3, 'immune').cytokines < S(wAsa, 'immune').cytokines - 0.5 && S(wAsa3, 'immune').cytokines > 25,
    `цитокины 1 мМ=${S(wAsa, 'immune').cytokines.toFixed(1)}, 3 мМ=${S(wAsa3, 'immune').cytokines.toFixed(1)}`);
  let w = run({ add: [['hepatocyte', 'aspirin', 1]], minutes: 30 });
  check('аспирин 1 мМ безвреден для гепатоцита', S(w, 'hepatocyte').viability > 0.97 && S(w, 'hepatocyte').atp > 0.9 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма',
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);
  w = run({ add: [['hepatocyte', 'aspirin', 5]], minutes: 10 });
  check('аспирин 5 мМ: салицилатное отравление — АТФ падает, ROS и кислотность растут', w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Салицилатное отравление' && S(w, 'hepatocyte').atp < 0.55 && S(w, 'hepatocyte').ros > 0.6 && S(w, 'hepatocyte').pH < 7.25,
    `статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}, АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, ROS=${S(w, 'hepatocyte').ros.toFixed(2)}, pH=${S(w, 'hepatocyte').pH.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'aspirin', 10]], minutes: 20 });
  check('аспирин 10 мМ за 20 минут вызывает тяжёлое повреждение гепатоцита', S(w, 'hepatocyte').viability < 0.4 && S(w, 'hepatocyte').atp < 0.45 && S(w, 'hepatocyte').ros > 0.85,
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, ROS=${S(w, 'hepatocyte').ros.toFixed(2)}`);
  w = run({ add: [['neuron', 'aspirin', 10]], minutes: 60 });
  check('салицилатное отравление повреждает и нейрон', S(w, 'neuron').viability < 0.4 && S(w, 'neuron').atp < 0.6, `viab=${S(w, 'neuron').viability.toFixed(2)}, АТФ=${S(w, 'neuron').atp.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'aspirin', 10]], minutes: 10 });
  check('высокие дозы аспирина вызывают метаболический ацидоз в кровотоке', S(w, 'hemodynamics').pH < 7.25 && S(w, 'hemodynamics').pH > 7.05 && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('ацидоз')),
    `pH=${S(w, 'hemodynamics').pH.toFixed(2)}`);
  const wAtr = run({ add: [['plant', 'atrazine', 0.15]], minutes: 45 });
  const wAtrSa = run({ add: [['plant', 'atrazine', 0.15], ['plant', 'aspirin', 1]], minutes: 45 });
  check('салицилат (аспирин) защищает растение от окислительного стресса при атразине', S(wAtr, 'plant').viability < 0.3 && S(wAtrSa, 'plant').viability > S(wAtr, 'plant').viability + 0.15 && S(wAtrSa, 'plant').ros < S(wAtr, 'plant').ros - 0.07,
    `viab ${S(wAtr, 'plant').viability.toFixed(2)}→${S(wAtrSa, 'plant').viability.toFixed(2)}, ROS ${S(wAtr, 'plant').ros.toFixed(2)}→${S(wAtrSa, 'plant').ros.toFixed(2)}`);

  // Метформин — бигуанид, AMPK
  const wCort = run({ add: [['hepatocyte', 'cortisol', 5]], minutes: 20 });
  const wCortMet = run({ add: [['hepatocyte', 'cortisol', 5], ['hepatocyte', 'metformin', 0.5]], minutes: 20 });
  check('метформин 0,5 мМ подавляет глюконеогенез, вызванный кортизолом', S(wCortMet, 'hepatocyte').medium.glucose < S(wCort, 'hepatocyte').medium.glucose - 1200 && S(wCort, 'hepatocyte').medium.glucose > 6500,
    `глюкоза ${(S(wCort, 'hepatocyte').medium.glucose / 1000).toFixed(2)}→${(S(wCortMet, 'hepatocyte').medium.glucose / 1000).toFixed(2)} мМ`);
  const wRest = run({ minutes: 20 });
  const wMet = run({ add: [['hepatocyte', 'metformin', 0.5]], minutes: 20 });
  check('метформин снижает глюкозу и увеличивает гликоген гепатоцита в покое', S(wMet, 'hepatocyte').medium.glucose < S(wRest, 'hepatocyte').medium.glucose - 400 && S(wMet, 'hepatocyte').glycogen > S(wRest, 'hepatocyte').glycogen + 0.01,
    `глюкоза ${(S(wRest, 'hepatocyte').medium.glucose / 1000).toFixed(2)}→${(S(wMet, 'hepatocyte').medium.glucose / 1000).toFixed(2)} мМ, гликоген ${S(wRest, 'hepatocyte').glycogen.toFixed(3)}→${S(wMet, 'hepatocyte').glycogen.toFixed(3)}`);
  const wGlu = run({ add: [['hepatocyte', 'glucose', 30]], minutes: 60 });
  const wGluMet = run({ add: [['hepatocyte', 'glucose', 30], ['hepatocyte', 'metformin', 2]], minutes: 60 });
  check('метформин 2 мМ уменьшает стеатоз и глюкозу при высокой нагрузке глюкозой', S(wGluMet, 'hepatocyte').steatosis < S(wGlu, 'hepatocyte').steatosis - 0.03 && S(wGluMet, 'hepatocyte').medium.glucose < S(wGlu, 'hepatocyte').medium.glucose - 3000,
    `стеатоз ${S(wGlu, 'hepatocyte').steatosis.toFixed(2)}→${S(wGluMet, 'hepatocyte').steatosis.toFixed(2)}, глюкоза ${(S(wGlu, 'hepatocyte').medium.glucose / 1000).toFixed(1)}→${(S(wGluMet, 'hepatocyte').medium.glucose / 1000).toFixed(1)} мМ`);
  w = run({ add: [['hepatocyte', 'metformin', 20]], minutes: 20 });
  check('метформин 20 мМ снижает АТФ гепатоцита (ингибирование комплекса I)', S(w, 'hepatocyte').atp < 0.6 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Стресс',
    `АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);
  w = run({ add: [['hemodynamics', 'metformin', 20]], minutes: 20 });
  check('высокие дозы метформина вызывают лактат-ацидоз в кровотоке', S(w, 'hemodynamics').lactate > 2.3 && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('лактат-ацидоз')),
    `лактат=${S(w, 'hemodynamics').lactate.toFixed(2)} мМ, АД=${S(w, 'hemodynamics').map.toFixed(0)}`);
  w = run({ add: [['hemodynamics', 'metformin', 0.5]], minutes: 20 });
  check('метформин 0,5 мМ не повышает лактат', S(w, 'hemodynamics').lactate < 0.4, `лактат=${S(w, 'hemodynamics').lactate.toFixed(2)} мМ`);

  // Диазепам — модулятор GABA_A
  w = run({ add: [['neuron', 'diazepam', 0.5]], minutes: 8 });
  check('диазепам 0,5 мкМ снижает возбудимость нейрона, но не угнетает его', S(w, 'neuron').activity < 0.06 && S(w, 'neuron').activity > 0.04 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма',
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'diazepam', 20]], minutes: 8 });
  check('диазепам 20 мкМ вызывает глубокое угнетение нейрона', S(w, 'neuron').activity < 0.035 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Угнетение',
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  const wNic = run({ add: [['neuron', 'nicotine', 20]], minutes: 60 });
  const wNicDz = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'diazepam', 0.5]], minutes: 60 });
  check('диазепам защищает нейрон от эксцитотоксичности никотина', S(wNic, 'neuron').viability < 0.25 && S(wNicDz, 'neuron').viability > 0.95 && S(wNicDz, 'neuron').excitotox < 0.05 && S(wNicDz, 'neuron').activity < 0.7,
    `viab ${S(wNic, 'neuron').viability.toFixed(2)}→${S(wNicDz, 'neuron').viability.toFixed(2)}, ex ${S(wNic, 'neuron').excitotox.toFixed(2)}→${S(wNicDz, 'neuron').excitotox.toFixed(2)}, активность=${S(wNicDz, 'neuron').activity.toFixed(2)}`);
  w = run({ add: [['neuron', 'nicotine', 20], ['neuron', 'diazepam', 0.5]], minutes: 12 });
  check('диазепам предотвращает ранний стресс от никотина (через 12 минут — норма)', w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма' && S(w, 'neuron').atp > 0.85,
    `статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}, АТФ=${S(w, 'neuron').atp.toFixed(2)}`);

  // Стрептомицин — аминогликозидный антибиотик
  const wBactBase = run({ minutes: 30 });
  const wBactStrep = run({ add: [['bacteria', 'streptomycin', 10]], minutes: 30 });
  const liveBase = S(wBactBase, 'bacteria').biomass * S(wBactBase, 'bacteria').viability;
  const liveStrep = S(wBactStrep, 'bacteria').biomass * S(wBactStrep, 'bacteria').viability;
  check('стрептомицин 10 мкМ убивает E. coli за 30 минут (бактерицидное действие)', S(wBactStrep, 'bacteria').viability < 0.15 && liveStrep < liveBase * 0.1 && w.getObject('bacteria').model.status(S(wBactStrep, 'bacteria')).label === 'Гибель под действием стрептомицина',
    `живая биомасса ${liveBase.toFixed(2)}→${liveStrep.toFixed(3)}, жизнеспособность=${(S(wBactStrep, 'bacteria').viability * 100).toFixed(0)} %, статус=${w.getObject('bacteria').model.status(S(wBactStrep, 'bacteria')).label}`);
  const wBactLow = run({ add: [['bacteria', 'streptomycin', 1]], minutes: 60 });
  const wBactCtrl = run({ minutes: 60 });
  check('стрептомицин 1 мкМ лишь замедляет рост бактерий', S(wBactLow, 'bacteria').biomass < S(wBactCtrl, 'bacteria').biomass - 0.04 && S(wBactLow, 'bacteria').viability > 0.75 && !S(wBactLow, 'bacteria').dead,
    `биомасса ${S(wBactCtrl, 'bacteria').biomass.toFixed(2)}→${S(wBactLow, 'bacteria').biomass.toFixed(2)}, жизнеспособность=${(S(wBactLow, 'bacteria').viability * 100).toFixed(0)} %`);
  const wYeastCtrl = run({ minutes: 60 });
  w = run({ add: [['yeast', 'streptomycin', 200]], minutes: 60 });
  check('стрептомицин не действует на дрожжи (80S-рибосомы)', Math.abs(S(w, 'yeast').biomass - S(wYeastCtrl, 'yeast').biomass) < 0.02 && S(w, 'yeast').viability > 0.95,
    `биомасса ${S(wYeastCtrl, 'yeast').biomass.toFixed(2)}→${S(w, 'yeast').biomass.toFixed(2)}`);
  w = run({ add: [['neuron', 'streptomycin', 200]], minutes: 60 });
  check('стрептомицин 200 мкМ безвреден для нейрона', S(w, 'neuron').viability > 0.97, `viab=${S(w, 'neuron').viability.toFixed(2)}`);

  // Лекарства в воде и почве
  w = run({ add: [['water', 'streptomycin', 200]], minutes: 3 });
  check('стрептомицин 200 мкМ снижает качество воды', S(w, 'water').quality < 92 && S(w, 'water').quality > 80 && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Стрептомицин')),
    `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['water', 'metformin', 20]], minutes: 5 });
  check('метформин 20 мМ в воде — стойкий микрозагрязнитель', S(w, 'water').quality < 92 && S(w, 'water').quality > 75, `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['soil', 'metformin', 20]], minutes: 5 });
  check('метформин 20 мМ в почве снижает качество', S(w, 'soil').quality < 92 && S(w, 'soil').quality > 75 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Метформин')),
    `качество=${S(w, 'soil').quality.toFixed(0)}`);
  w = run({ add: [['soil', 'diazepam', 20]], minutes: 5 });
  check('диазепам 20 мкМ в почве — стойкий психотропный загрязнитель', S(w, 'soil').quality < 98 && S(w, 'soil').quality > 90 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Диазепам')),
    `качество=${S(w, 'soil').quality.toFixed(0)}`);
  w = run({ add: [['water', 'aspirin', 10]], minutes: 5 });
  const asaLeft = S(w, 'water').medium.aspirin || 0;
  check('аспирин 10 мМ в воде гидролизуется до салицилата и умеренно снижает качество', S(w, 'water').quality < 95 && S(w, 'water').quality > 85 && asaLeft < 10000 && asaLeft > 9000,
    `качество=${S(w, 'water').quality.toFixed(1)}, осталось=${asaLeft.toFixed(0)} мкМ`);
  w = run({ add: [['soil', 'aspirin', 10]], minutes: 5 });
  check('аспирин в почве разлагается до салицилата', S(w, 'soil').quality < 95 && S(w, 'soil').quality > 85, `качество=${S(w, 'soil').quality.toFixed(1)}`);
}

console.log('— Новые сценарии: кардиология и терапия —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  const applyStep = (world, st) => {
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) world.stepOnce(); }
    else world.addChemical(st.obj, st.chem, st.dose);
  };
  let w = new World();
  let arrPt = null; let propPt = null; const hPts = [];
  for (const st of byId('cardiology').steps) {
    applyStep(w, st);
    if (st.obj === 'cardiomyocyte' && st.wait === 8) {
      const snap = { arr: S(w, 'cardiomyocyte').arrhythmia, hr: S(w, 'cardiomyocyte').hr, status: w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label };
      if (!arrPt) arrPt = snap; else propPt = snap;
    }
    if (st.obj === 'hemodynamics' && st.wait === 8) {
      hPts.push({ map: S(w, 'hemodynamics').map, hr: S(w, 'hemodynamics').hr, contr: S(w, 'hemodynamics').contractility, tone: S(w, 'hemodynamics').tone, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label });
    }
  }
  check('сценарий «Кардиология»: адреналин → β-блокатор → нитроглицерин → верапамил → дигоксин',
    arrPt.status === 'Аритмия' && arrPt.arr > 0.45 && arrPt.hr > 130
      && propPt.status === 'Норма' && propPt.arr < 0.2 && propPt.hr < 85
      && hPts.length === 4
      && hPts[0].status === 'Норма' && hPts[0].map < 88 && hPts[0].map > 80 && hPts[0].hr > 70
      && hPts[1].status === 'Норма' && hPts[1].map < 77 && hPts[1].tone < 0.85
      && hPts[2].status === 'Норма' && hPts[2].contr > 1.05 && hPts[2].hr < 69
      && hPts[3].status === 'Гипотензия' && hPts[3].map < 62 && hPts[3].contr < 0.8,
    `кардио: аритмия ${arrPt.status} (риск ${arrPt.arr.toFixed(2)}, ЧСС ${arrPt.hr.toFixed(0)}) → ${propPt.status} (риск ${propPt.arr.toFixed(2)}, ЧСС ${propPt.hr.toFixed(0)}); гемодинамика: АД ${hPts.map((p) => p.map.toFixed(0)).join('→')}, статусы ${hPts.map((p) => p.status).join('→')}, сократимость ${hPts.map((p) => p.contr.toFixed(2)).join('→')}`);

  w = new World();
  let cytoPt = null; let dzPt = null; let cortPt = null; let metPt = null; let asaPt = null; let strepPt = null; let waterPt = null;
  for (const st of byId('therapy').steps) {
    applyStep(w, st);
    if (st.obj === 'immune' && st.wait === 20) cytoPt = { cyto: S(w, 'immune').cytokines, act: S(w, 'immune').activation, status: w.getObject('immune').model.status(S(w, 'immune')).label };
    if (st.obj === 'neuron' && st.wait === 12) dzPt = { viab: S(w, 'neuron').viability, ex: S(w, 'neuron').excitotox, atp: S(w, 'neuron').atp, status: w.getObject('neuron').model.status(S(w, 'neuron')).label };
    if (st.obj === 'hepatocyte' && st.wait === 20) {
      if (!cortPt) cortPt = { glu: S(w, 'hepatocyte').medium.glucose / 1000 };
      else metPt = { glu: S(w, 'hepatocyte').medium.glucose / 1000, gly: S(w, 'hepatocyte').glycogen };
    }
    if (st.obj === 'hepatocyte' && st.wait === 10) asaPt = { viab: S(w, 'hepatocyte').viability, atp: S(w, 'hepatocyte').atp, ros: S(w, 'hepatocyte').ros, ph: S(w, 'hepatocyte').pH, status: w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label };
    if (st.obj === 'bacteria' && st.wait === 20) strepPt = { viab: S(w, 'bacteria').viability, status: w.getObject('bacteria').model.status(S(w, 'bacteria')).label };
    if (st.obj === 'water' && st.wait === 3) waterPt = S(w, 'water').quality;
  }
  const soilQ = S(w, 'soil').quality;
  check('сценарий «Терапия»: аспирин, диазепам, метформин, стрептомицин и экология',
    cytoPt.cyto < 36 && cytoPt.act > 0.7 && cytoPt.status === 'Активирован (M1)'
      && dzPt.viab > 0.98 && dzPt.ex < 0.05 && dzPt.atp > 0.85 && dzPt.status === 'Норма'
      && cortPt.glu > 6.9 && metPt.glu < cortPt.glu - 0.7 && metPt.gly > 0.63
      && asaPt.status === 'Салицилатное отравление' && asaPt.atp < 0.55 && asaPt.viab < 0.8 && asaPt.ros > 0.6
      && strepPt.viab < 0.3 && strepPt.status === 'Гибель под действием стрептомицина'
      && waterPt < 92 && waterPt > 80 && soilQ < 92 && soilQ > 80,
    `иммунитет: цитокины=${cytoPt.cyto.toFixed(0)} (${cytoPt.status}); нейрон: viab=${dzPt.viab.toFixed(2)}/ex=${dzPt.ex.toFixed(2)}/АТФ=${dzPt.atp.toFixed(2)}; гепатоцит: глюкоза ${cortPt.glu.toFixed(1)}→${metPt.glu.toFixed(1)} мМ, гликоген ${(metPt.gly * 100).toFixed(0)} %; аспирин: ${asaPt.status} (АТФ ${asaPt.atp.toFixed(2)}, ROS ${asaPt.ros.toFixed(2)}, viab ${asaPt.viab.toFixed(2)}); E. coli: viab=${strepPt.viab.toFixed(2)} (${strepPt.status}); вода=${waterPt.toFixed(0)}, почва=${soilQ.toFixed(0)}`);
}

console.log('— Лекарственные взаимодействия —');
{
  const ddi = (w, id) => w.getObject(id).model.effects(S(w, id)).filter((t) => t.includes('Взаимодействие'));

  // Силденафил + нитроглицерин
  const wBase10 = run({ minutes: 10 });
  let w = run({ add: [['hemodynamics', 'sildenafil', 1]], minutes: 8 });
  check('силденафил 1 мкМ сам по себе лишь умеренно снижает АД', S(w, 'hemodynamics').map > 84 && S(w, 'hemodynamics').map < 90 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма',
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  const wNtg = run({ add: [['hemodynamics', 'nitroglycerin', 0.5]], minutes: 8 });
  w = run({ add: [['hemodynamics', 'nitroglycerin', 0.5], ['hemodynamics', 'sildenafil', 1]], minutes: 8 });
  check('силденафил + нитроглицерин: аддитивная вазодилатация и тяжёлая гипотензия', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия' && S(w, 'hemodynamics').map < 66 && S(w, 'hemodynamics').map < S(wNtg, 'hemodynamics').map - 15 && S(w, 'hemodynamics').hr > 80 && ddi(w, 'hemodynamics').some((t) => t.includes('Силденафил + нитроглицерин')),
    `АД ${S(wNtg, 'hemodynamics').map.toFixed(1)}→${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  check('в журнал записывается предупреждение об опасном взаимодействии', w.log.some((e) => e.text.includes('Взаимодействие — Силденафил + нитроглицерин') && e.level === 'danger'),
    `записей журнала: ${w.log.length}`);

  // Пропранолол + верапамил, пропранолол + дигоксин
  const wProp = run({ add: [['cardiomyocyte', 'propranolol', 0.5]], minutes: 8 });
  const wVera = run({ add: [['cardiomyocyte', 'verapamil', 1]], minutes: 8 });
  w = run({ add: [['cardiomyocyte', 'propranolol', 0.5], ['cardiomyocyte', 'verapamil', 1]], minutes: 8 });
  check('пропранолол + верапамил: аддитивная кардиодепрессия (брадикардия, падение минутного объёма)',
    wProp.getObject('cardiomyocyte').model.status(S(wProp, 'cardiomyocyte')).label === 'Норма' && wVera.getObject('cardiomyocyte').model.status(S(wVera, 'cardiomyocyte')).label === 'Норма'
      && S(w, 'cardiomyocyte').hr < 44 && S(w, 'cardiomyocyte').contractility < 0.62 && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Недостаточность кровообращения'
      && ddi(w, 'cardiomyocyte').some((t) => t.includes('Пропранолол + верапамил')),
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  w = run({ add: [['hemodynamics', 'propranolol', 0.5], ['hemodynamics', 'verapamil', 1]], minutes: 8 });
  check('пропранолол + верапамил в кровотоке: гипотензия и брадикардия', w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия' && S(w, 'hemodynamics').map < 66 && S(w, 'hemodynamics').hr < 65 && S(w, 'hemodynamics').contractility < 0.85,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, сократимость=${S(w, 'hemodynamics').contractility.toFixed(2)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['cardiomyocyte', 'propranolol', 0.5], ['cardiomyocyte', 'digoxin', 0.05]], minutes: 10 });
  check('пропранолол + дигоксин: аддитивная брадикардия', w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Брадикардия' && S(w, 'cardiomyocyte').hr < 47 && ddi(w, 'cardiomyocyte').some((t) => t.includes('Пропранолол + дигоксин')),
    `ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);

  // Дигоксин + верапамил (P-гликопротеин)
  const wDig = run({ add: [['cardiomyocyte', 'digoxin', 0.2]], minutes: 10 });
  w = run({ add: [['cardiomyocyte', 'digoxin', 0.2], ['cardiomyocyte', 'verapamil', 1]], minutes: 10 });
  check('верапамил повышает концентрацию дигоксина (P-гликопротеин) и провоцирует интоксикацию',
    wDig.getObject('cardiomyocyte').model.status(S(wDig, 'cardiomyocyte')).label === 'Норма' && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label !== 'Норма'
      && S(w, 'cardiomyocyte').arrhythmia > 0.4 && ddi(w, 'cardiomyocyte').some((t) => t.includes('Дигоксин + верапамил') && t.includes('P-гликопротеин')),
    `аритмия ${S(wDig, 'cardiomyocyte').arrhythmia.toFixed(2)}→${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);

  // Дигоксин + фуросемид (гипокалиемия) и коррекция калием
  const wDigLow = run({ add: [['cardiomyocyte', 'digoxin', 0.1]], minutes: 10 });
  const wDigFuro = run({ add: [['cardiomyocyte', 'digoxin', 0.1], ['cardiomyocyte', 'furosemide', 50]], minutes: 10 });
  const wDigFuroK = run({ add: [['cardiomyocyte', 'digoxin', 0.1], ['cardiomyocyte', 'furosemide', 50], ['cardiomyocyte', 'potassium', 6]], minutes: 10 });
  check('фуросемид через гипокалиемию усиливает токсичность дигоксина',
    wDigLow.getObject('cardiomyocyte').model.status(S(wDigLow, 'cardiomyocyte')).label === 'Норма' && wDigFuro.getObject('cardiomyocyte').model.status(S(wDigFuro, 'cardiomyocyte')).label === 'Аритмия'
      && S(wDigFuro, 'cardiomyocyte').arrhythmia > 0.3 && ddi(wDigFuro, 'cardiomyocyte').some((t) => t.includes('Дигоксин + фуросемид')),
    `аритмия ${S(wDigLow, 'cardiomyocyte').arrhythmia.toFixed(2)}→${S(wDigFuro, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${wDigFuro.getObject('cardiomyocyte').model.status(S(wDigFuro, 'cardiomyocyte')).label}`);
  check('калий корригирует гипокалиемию и снимает дигоксиновую аритмию',
    wDigFuroK.getObject('cardiomyocyte').model.status(S(wDigFuroK, 'cardiomyocyte')).label === 'Норма' && S(wDigFuroK, 'cardiomyocyte').arrhythmia < 0.2
      && ddi(wDigFuroK, 'cardiomyocyte').some((t) => t.includes('Фуросемид + калий')) && !ddi(wDigFuroK, 'cardiomyocyte').some((t) => t.includes('Дигоксин + фуросемид')),
    `аритмия=${S(wDigFuroK, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${wDigFuroK.getObject('cardiomyocyte').model.status(S(wDigFuroK, 'cardiomyocyte')).label}`);

  // Фуросемид + аспирин
  w = run({ add: [['hemodynamics', 'furosemide', 50]], minutes: 10 });
  check('фуросемид 50 мкМ снижает ОЦК, ударный объём и АД', S(w, 'hemodynamics').map < 84 && S(w, 'hemodynamics').map > 76 && S(w, 'hemodynamics').sv < 58 && S(w, 'hemodynamics').hr > S(wBase10, 'hemodynamics').hr + 3 && S(w, 'hemodynamics').vol < 0.97,
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, УО=${S(w, 'hemodynamics').sv.toFixed(1)} мл, ОЦК=${S(w, 'hemodynamics').vol.toFixed(2)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}`);
  const wFuro = run({ add: [['hemodynamics', 'furosemide', 50]], minutes: 20 });
  w = run({ add: [['hemodynamics', 'furosemide', 50], ['hemodynamics', 'aspirin', 1]], minutes: 20 });
  check('аспирин ослабляет диуретическое действие фуросемида', S(w, 'hemodynamics').map > S(wFuro, 'hemodynamics').map + 2 && S(w, 'hemodynamics').vol > S(wFuro, 'hemodynamics').vol + 0.02 && ddi(w, 'hemodynamics').some((t) => t.includes('Фуросемид + аспирин')),
    `АД без аспирина=${S(wFuro, 'hemodynamics').map.toFixed(1)} → с аспирином=${S(w, 'hemodynamics').map.toFixed(1)}; ОЦК ${S(wFuro, 'hemodynamics').vol.toFixed(3)} → ${S(w, 'hemodynamics').vol.toFixed(3)}`);

  // Этанол + диазепам, кофеин + диазепам
  const wEth = run({ add: [['neuron', 'ethanol', 30]], minutes: 8 });
  const wDz = run({ add: [['neuron', 'diazepam', 0.5]], minutes: 8 });
  w = run({ add: [['neuron', 'ethanol', 30], ['neuron', 'diazepam', 0.5]], minutes: 8 });
  check('этанол + диазепам: аддитивное угнетение нейрона',
    wEth.getObject('neuron').model.status(S(wEth, 'neuron')).label === 'Норма' && wDz.getObject('neuron').model.status(S(wDz, 'neuron')).label === 'Норма'
      && S(w, 'neuron').activity < 0.03 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Угнетение' && ddi(w, 'neuron').some((t) => t.includes('Этанол + диазепам')),
    `активность: этанол ${S(wEth, 'neuron').activity.toFixed(3)}, диазепам ${S(wDz, 'neuron').activity.toFixed(3)}, вместе ${S(w, 'neuron').activity.toFixed(3)} (${w.getObject('neuron').model.status(S(w, 'neuron')).label})`);
  w = run({ add: [['neuron', 'caffeine', 100], ['neuron', 'diazepam', 0.5]], minutes: 8 });
  check('кофеин ослабляет седативное действие диазепама (фармакодинамический антагонизм)',
    S(w, 'neuron').activity > S(wDz, 'neuron').activity + 0.12 && S(w, 'neuron').activity < 0.3 && ddi(w, 'neuron').some((t) => t.includes('Кофеин + диазепам')),
    `активность: диазепам ${S(wDz, 'neuron').activity.toFixed(3)} → с кофеином ${S(w, 'neuron').activity.toFixed(3)}`);

  // Адреналин + пропранолол (антагонизм / неоппонированная α₁)
  w = run({ add: [['cardiomyocyte', 'adrenaline', 50], ['cardiomyocyte', 'propranolol', 0.5]], minutes: 8 });
  check('взаимодействие «адреналин + пропранолол» в сердце — конкурентный антагонизм', ddi(w, 'cardiomyocyte').some((t) => t.includes('Адреналин + пропранолол') && t.includes('снимает тахикардию')), ddi(w, 'cardiomyocyte').join(' | '));
  w = run({ add: [['hemodynamics', 'adrenaline', 5], ['hemodynamics', 'propranolol', 0.5]], minutes: 8 });
  check('в кровотоке β-блокада с адреналином даёт неоппонированную α₁-вазоконстрикцию (предупреждение)', ddi(w, 'hemodynamics').some((t) => t.includes('Адреналин + пропранолол') && t.includes('α₁-вазоконстрикция')), ddi(w, 'hemodynamics').join(' | '));

  // Этанол + парацетамол (индукция CYP2E1)
  const wApap = run({ add: [['hepatocyte', 'paracetamol', 5000]], minutes: 30 });
  w = run({ add: [['hepatocyte', 'paracetamol', 5000], ['hepatocyte', 'ethanol', 50]], minutes: 30 });
  check('этанол усиливает гепатотоксичность парацетамола (индукция CYP2E1)',
    S(w, 'hepatocyte').apapInjury > S(wApap, 'hepatocyte').apapInjury + 0.25 && S(w, 'hepatocyte').viability < S(wApap, 'hepatocyte').viability - 0.3 && S(w, 'hepatocyte').gsh < S(wApap, 'hepatocyte').gsh
      && ddi(w, 'hepatocyte').some((t) => t.includes('Этанол + парацетамол')),
    `повреждение ${S(wApap, 'hepatocyte').apapInjury.toFixed(2)}→${S(w, 'hepatocyte').apapInjury.toFixed(2)}, viab ${S(wApap, 'hepatocyte').viability.toFixed(2)}→${S(w, 'hepatocyte').viability.toFixed(2)}, GSH ${S(wApap, 'hepatocyte').gsh.toFixed(2)}→${S(w, 'hepatocyte').gsh.toFixed(2)}`);

  // NAC + парацетамол (антидот)
  const wNoNac = run({ add: [['hepatocyte', 'paracetamol', 5000]], minutes: 40 });
  const wNac = new World();
  wNac.addChemical('hepatocyte', 'paracetamol', 5000);
  for (let i = 0; i < 40; i++) wNac.stepOnce();
  wNac.addChemical('hepatocyte', 'nac', 1000);
  for (let i = 0; i < 120; i++) wNac.stepOnce();
  check('NAC — антидот парацетамола: взаимодействие спасает гепатоцит',
    wNac.getObject('hepatocyte').model.status(S(wNac, 'hepatocyte')).label === 'Норма' && S(wNac, 'hepatocyte').viability > 0.95 && S(wNac, 'hepatocyte').apapInjury < 0.05 && S(wNoNac, 'hepatocyte').viability < 0.6
      && ddi(wNac, 'hepatocyte').some((t) => t.startsWith('✓') && t.includes('NAC + парацетамол')) && wNac.log.some((e) => e.text.includes('Взаимодействие — NAC + парацетамол')),
    `без NAC: viab=${S(wNoNac, 'hepatocyte').viability.toFixed(2)}; с NAC: viab=${S(wNac, 'hepatocyte').viability.toFixed(2)}, GSH=${S(wNac, 'hepatocyte').gsh.toFixed(2)}, статус=${wNac.getObject('hepatocyte').model.status(S(wNac, 'hepatocyte')).label}`);

  // Стрептомицин + фуросемид (предупреждение)
  w = run({ add: [['hemodynamics', 'streptomycin', 20], ['hemodynamics', 'furosemide', 50]], minutes: 5 });
  check('стрептомицин + фуросемид: предупреждение о суммировании ото-/нефротоксичности', ddi(w, 'hemodynamics').some((t) => t.includes('Стрептомицин + фуросемид')), ddi(w, 'hemodynamics').join(' | '));

  // Силденафил и фуросемид в воде и почве
  w = run({ add: [['water', 'furosemide', 500]], minutes: 5 });
  check('фуросемид 500 мкМ снижает качество воды (микрозагрязнитель)', S(w, 'water').quality < 93 && S(w, 'water').quality > 85 && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Фуросемид')),
    `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'furosemide', 500]], minutes: 5 });
  check('фуросемид в почве вымывается и снижает качество', S(w, 'soil').quality < 97 && S(w, 'soil').quality > 92 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Фуросемид')),
    `качество=${S(w, 'soil').quality.toFixed(1)}`);
  w = run({ add: [['water', 'sildenafil', 10]], minutes: 5 });
  check('силденафил 10 мкМ в воде — фармацевтический микрозагрязнитель', S(w, 'water').quality < 99 && S(w, 'water').quality > 95, `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'sildenafil', 10]], minutes: 5 });
  check('силденафил 10 мкМ в почве сохраняется', S(w, 'soil').quality < 99.5 && S(w, 'soil').quality > 97 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Силденафил')),
    `качество=${S(w, 'soil').quality.toFixed(1)}`);
}

console.log('— Новые сценарии: лекарственные взаимодействия —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const byId = (id) => SCENARIOS.find((s) => s.id === id);
  const applyStep = (world, st) => {
    if (st.wait) { for (let k = 0; k < Math.round(st.wait / 0.25); k++) world.stepOnce(); }
    else world.addChemical(st.obj, st.chem, st.dose);
  };
  let w = new World();
  const pts = [];
  for (const st of byId('ddi-risk').steps) {
    applyStep(w, st);
    if (st.wait === 8 && st.obj === 'hemodynamics') pts.push({ tag: 'hemo', map: S(w, 'hemodynamics').map, hr: S(w, 'hemodynamics').hr, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label });
    if (st.wait === 10 && st.obj === 'cardiomyocyte') pts.push({ tag: 'cardio', arr: S(w, 'cardiomyocyte').arrhythmia, hr: S(w, 'cardiomyocyte').hr, status: w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label });
    if (st.wait === 8 && st.obj === 'neuron') pts.push({ tag: 'neuron', act: S(w, 'neuron').activity, status: w.getObject('neuron').model.status(S(w, 'neuron')).label });
  }
  check('сценарий «Взаимодействия: опасные сочетания»: силденафил + нитроглицерин, дигоксин + верапамил, этанол + диазепам',
    pts.length === 6
      && pts[0].status === 'Норма' && pts[0].map > 84
      && pts[1].status === 'Гипотензия' && pts[1].map < 68 && pts[1].hr > 80
      && pts[2].status === 'Норма' && pts[2].arr > 0.2 && pts[2].arr < 0.3
      && pts[3].status === 'Недостаточность кровообращения' && pts[3].arr > 0.4 && pts[3].hr < 46
      && pts[4].status === 'Норма' && pts[4].act > 0.04
      && pts[5].status === 'Угнетение' && pts[5].act < 0.03,
    `гемодинамика: ${pts[0].status} (АД ${pts[0].map.toFixed(0)}) → ${pts[1].status} (АД ${pts[1].map.toFixed(0)}, ЧСС ${pts[1].hr.toFixed(0)}); кардио: ${pts[2].status} (риск ${pts[2].arr.toFixed(2)}) → ${pts[3].status} (риск ${pts[3].arr.toFixed(2)}, ЧСС ${pts[3].hr.toFixed(0)}); нейрон: ${pts[4].status} (акт. ${pts[4].act.toFixed(3)}) → ${pts[5].status} (акт. ${pts[5].act.toFixed(3)})`);

  w = new World();
  let n1 = null; let n2 = null; let c1 = null; let c2 = null; let c3 = null; let h1 = null; let h2 = null; let p1 = null; let p2 = null;
  for (const st of byId('ddi-antidote').steps) {
    applyStep(w, st);
    if (st.obj === 'neuron' && st.wait === 8) {
      if (!n1) n1 = { act: S(w, 'neuron').activity };
      else n2 = { act: S(w, 'neuron').activity, status: w.getObject('neuron').model.status(S(w, 'neuron')).label };
    }
    if (st.obj === 'cardiomyocyte' && st.wait === 10) {
      const p = { arr: S(w, 'cardiomyocyte').arrhythmia, status: w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label };
      if (!c1) c1 = p; else if (!c2) c2 = p; else c3 = p;
    }
    if (st.obj === 'hemodynamics' && st.wait === 10) {
      const p = { map: S(w, 'hemodynamics').map, vol: S(w, 'hemodynamics').vol };
      if (!h1) h1 = p; else h2 = p;
    }
    if (st.obj === 'hepatocyte' && st.wait === 10) p1 = { gsh: S(w, 'hepatocyte').gsh };
    if (st.obj === 'hepatocyte' && st.wait === 30) p2 = { gsh: S(w, 'hepatocyte').gsh, injury: S(w, 'hepatocyte').apapInjury, viab: S(w, 'hepatocyte').viability, status: w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label };
  }
  check('сценарий «Взаимодействия: антагонизм и антидоты»: кофеин + диазепам, дигоксин + фуросемид + калий, фуросемид + аспирин, NAC + парацетамол',
    n1.act > 0.04 && n1.act < 0.06 && n2.act > 0.2 && n2.status === 'Норма'
      && c1.status === 'Норма' && c1.arr < 0.12
      && c2.status === 'Аритмия' && c2.arr > 0.3
      && c3.status === 'Норма' && c3.arr < 0.2
      && h1.map < 83 && h1.map > 78 && h2.map > 81 && h2.vol > 0.92 && h2.map > h1.map + 0.8
      && p1.gsh < 0.4
      && p2.status === 'Норма' && p2.gsh > 0.9 && p2.injury < 0.02 && p2.viab > 0.97,
    `нейрон: ${n1.act.toFixed(3)} → ${n2.act.toFixed(3)} (${n2.status}); кардио: ${c1.arr.toFixed(2)} (${c1.status}) → ${c2.arr.toFixed(2)} (${c2.status}) → ${c3.arr.toFixed(2)} (${c3.status}); гемодинамика: АД ${h1.map.toFixed(1)}/ОЦК ${h1.vol.toFixed(3)} → АД ${h2.map.toFixed(1)}/ОЦК ${h2.vol.toFixed(3)}; гепатоцит: GSH ${p1.gsh.toFixed(2)} → ${p2.gsh.toFixed(2)}, injury ${p2.injury.toFixed(3)}, viab ${p2.viab.toFixed(2)} (${p2.status})`);
}

console.log('— Учебные инструменты: контроль, доза–эффект, протокол, бандл —');
{
  // A/B: контроль без веществ
  const wCtl = new World();
  for (let i = 0; i < 40; i++) wCtl.stepOnce(); // 10 мин
  const ctrlReads = wCtl.getObject('cardiomyocyte').model.readouts(runControl('cardiomyocyte', 10));
  const freshReads = wCtl.getObject('cardiomyocyte').model.readouts(wCtl.getObject('cardiomyocyte').state);
  check('контроль совпадает с чистой камерой за то же время', ctrlReads.every((r, i) => r.key === freshReads[i].key && Math.abs(r.value - freshReads[i].value) < 1e-12),
    `ключей: ${ctrlReads.length}`);
  check('runControl возвращает null для неизвестной камеры', runControl('unknown', 5) === null);
  const wHemo = run({ add: [['hemodynamics', 'nitroglycerin', 0.5]], minutes: 8 });
  const cmp = compareWithControl(wHemo.getObject('hemodynamics'), wHemo.t);
  const row = (k) => cmp.rows.find((r) => r.key === k);
  check('A/B: нитроглицерин снижает АД относительно контроля', row('map').delta < -2 && row('map').significant && row('hr').delta > 0 && cmp.control.status === 'Норма',
    `ΔАД=${row('map').delta.toFixed(2)}, ΔЧСС=${row('hr').delta.toFixed(2)}; контроль ${cmp.control.status} → опыт ${cmp.experience.status}`);
  const cmpNone = compareWithControl(run({ minutes: 4 }).getObject('neuron'), 4);
  check('A/B: без веществ все дельты нулевые', cmpNone.rows.every((r) => r.delta === 0 && !r.significant), `строк: ${cmpNone.rows.length}`);
  const cmpLong = compareWithControl(new World().getObject('neuron'), 2000);
  check('A/B: контроль ограничен 24 ч модельного времени', cmpLong.limited === true && cmpLong.minutes === 1440, `минут=${cmpLong.minutes}, limited=${cmpLong.limited}`);

  // Кривые «доза–эффект»
  const dr = doseResponse({ objId: 'cardiomyocyte', chemId: 'verapamil', readoutKey: 'hr', minutes: 10, points: 9 });
  check('кривая доза–эффект: 9 точек от min до max, ЧСС падает с ростом дозы', dr.points.length === 9 && Math.abs(dr.points[0].dose - dr.min) < 1e-9 && Math.abs(dr.points[8].dose - dr.max) < 1e-6 && dr.points[0].value > dr.points[8].value + 15 && dr.points[0].value > 55 && dr.points[8].value < 40,
    `ЧСС ${dr.points[0].value.toFixed(1)} → ${dr.points[8].value.toFixed(1)}, дозы ${dr.min}–${dr.max} ${dr.unit}`);
  check('EC50 оценена и лежит внутри диапазона доз', dr.hasEffect && dr.ec50 > dr.min && dr.ec50 < dr.max && dr.direction === 'down',
    `EC50=${dr.ec50?.toFixed(3)} ${dr.unit}, направление=${dr.direction}`);
  const drH2O2 = doseResponse({ objId: 'neuron', chemId: 'h2o2', readoutKey: 'viability', minutes: 30, points: 7 });
  check('кривая доза–эффект: H₂O₂ снижает жизнеспособность нейрона', drH2O2.direction === 'down' && drH2O2.points[0].value > 95 && drH2O2.points[6].value < 60 && drH2O2.ec50 > drH2O2.min,
    `viab ${drH2O2.points[0].value.toFixed(1)} % → ${drH2O2.points[6].value.toFixed(1)} %, EC50=${drH2O2.ec50?.toFixed(3)} мМ`);
  const drNone = doseResponse({ objId: 'neuron', chemId: 'nac', readoutKey: 'activity', minutes: 10, points: 5 });
  check('кривая доза–эффект: вещество без влияния на показатель даёт «нет эффекта»', drNone.hasEffect === false && drNone.ec50 === null && describeDoseResponse(drNone).includes('не меняется'),
    describeDoseResponse(drNone));
  check('описание кривой содержит EC₅₀ и направление', describeDoseResponse(dr).includes('EC₅₀') && describeDoseResponse(dr).includes('снижается'), describeDoseResponse(dr));
  const bell = analyzeCurve([{ dose: 1, value: 1 }, { dose: 2, value: 5 }, { dose: 4, value: 1 }]);
  check('analyzeCurve распознаёт кривую с максимумом (bell) и точку экстремума', bell.direction === 'bell' && bell.ecMax === 2 && bell.extremeValue === 5 && bell.ec50 !== null,
    `направление=${bell.direction}, экстремум=${bell.ecMax}, EC50=${bell.ec50?.toFixed(2)}`);
  let drErr = '';
  try { doseResponse({ objId: 'nope', chemId: 'verapamil' }); } catch (e) { drErr = e.message; }
  check('кривая доза–эффект: неизвестная камера — понятная ошибка', drErr.includes('Неизвестная камера'), drErr);

  // Протокол опыта
  const wP = new World();
  wP.addChemical('hemodynamics', 'nitroglycerin', 0.5);
  wP.addChemical('neuron', 'caffeine', 100);
  for (let i = 0; i < 32; i++) wP.stepOnce(); // 8 мин
  const before = { map: S(wP, 'hemodynamics').map, act: S(wP, 'neuron').activity, t: wP.t, logN: wP.log.length };
  const proto = buildProtocol(wP, { scenarioId: 'heart', scenarioTitle: 'Сердце: адреналин, вагус и атропин', doneSteps: [0, 2] });
  check('протокол: JSON-структура с камерами, средой, журналом и сценарием', proto.app === 'biochem-protocol' && proto.version === 1 && Object.keys(proto.objects).length === 11 && proto.t === wP.t && proto.log.length === wP.log.length && proto.objects.hemodynamics.state.medium.nitroglycerin > 0 && proto.scenario.id === 'heart' && proto.doneSteps.length === 2,
    `камер: ${Object.keys(proto.objects).length}, журнал: ${proto.log.length}`);
  const jsonText = JSON.stringify(proto);
  check('протокол сериализуется в JSON и разбирается parseProtocol', parseProtocol(jsonText).t === proto.t);
  let bad = ''; let bad2 = '';
  try { parseProtocol('{oops'); } catch (e) { bad = e.message; }
  try { parseProtocol('{"app":"other"}'); } catch (e) { bad2 = e.message; }
  check('parseProtocol отклоняет битый JSON и чужой формат', bad.includes('JSON') && bad2.includes('BIO//CHEM'), `${bad} | ${bad2}`);
  const wFresh = new World();
  const imp = applyProtocol(wFresh, parseProtocol(jsonText));
  check('импорт протокола восстанавливает время, среды, показатели и журнал',
    imp.ok && Math.abs(wFresh.t - before.t) < 1e-6 && Math.abs(S(wFresh, 'hemodynamics').map - before.map) < 1e-4 && Math.abs(S(wFresh, 'neuron').activity - before.act) < 1e-4 && wFresh.log.length === before.logN && imp.scenarioId === 'heart' && imp.doneSteps.join(',') === '0,2' && S(wFresh, 'hemodynamics').medium.nitroglycerin > 0,
    `t=${wFresh.t}, АД=${S(wFresh, 'hemodynamics').map.toFixed(2)} (было ${before.map.toFixed(2)}), журнал=${wFresh.log.length} (было ${before.logN})`);
  let alive = true;
  for (let i = 0; i < 8; i++) wFresh.stepOnce();
  alive = Number.isFinite(S(wFresh, 'hemodynamics').map) && Number.isFinite(S(wFresh, 'neuron').activity);
  check('после импорта модель продолжает работать', alive);
  let impErr = '';
  try { applyProtocol(wFresh, { app: 'biochem-protocol', version: 1, objects: { neuron: { state: { viability: 'x', medium: { caffeine: -5 } } } } }); } catch (e) { impErr = e.message; }
  check('импорт игнорирует некорректные поля состояния', impErr === '' && Number.isFinite(S(wFresh, 'neuron').viability) && (S(wFresh, 'neuron').medium.caffeine || 0) >= 0, impErr || 'ok');
  const csv = protocolCSV(wP);
  const jcsv = journalCSV(wP);
  check('CSV показателей: заголовок и строки всех камер', csv.startsWith('Камера;Код;Показатель;Значение;Единица;Уровень;Статус') && csv.includes(';map;') && csv.includes(';quality;') && csv.trim().split('\n').length > 60,
    `строк=${csv.trim().split('\n').length}`);
  check('CSV журнала: время, камера, уровень, событие', jcsv.startsWith('Время_мин;Время;Камера;Уровень;Событие') && jcsv.includes('Кровоток и давление') && jcsv.trim().split('\n').length === wP.log.length + 1,
    `строк=${jcsv.trim().split('\n').length}, журнал=${wP.log.length}`);

  // Бандл для file://
  const { readFile } = await import('node:fs/promises');
  const { buildBundle } = await import('./bundle.mjs');
  const built = await buildBundle();
  const actual = await readFile(new URL('../js/app.bundle.js', import.meta.url), 'utf8');
  check('js/app.bundle.js актуален (пересобран после правок js/)', actual === built.bundle,
    actual === built.bundle ? '' : `файл ${(actual.length / 1024).toFixed(1)} КБ, свежая сборка ${(built.bytes / 1024).toFixed(1)} КБ — запустите npm run build`);
  check('бандл содержит модули новых инструментов', ['js/sim/compare.js', 'js/sim/doseResponse.js', 'js/sim/protocol.js', 'js/ui/compareDialog.js', 'js/ui/doseDialog.js', 'js/ui/protocolUi.js'].every((m) => built.bundle.includes(`__def(${JSON.stringify(m)}`) || built.bundle.includes(m)),
    `модулей: ${built.count}`);
}

console.log('— Пресеты пациента и задачи с автопроверкой —');
{
  const { applyPreset, PRESETS, getPreset } = await import('../js/data/presets.js');
  check('пресеты: здоровый, ХБП, цирроз; getPreset по умолчанию — здоровый', PRESETS.length === 3 && getPreset('nope').id === 'healthy' && PRESETS.map((p) => p.id).join(',') === 'healthy,ckd,cirrhosis');
  let w = new World();
  applyPreset(w, 'ckd');
  check('пресет ХБП: почечный клиренс 35 % и исходный K⁺ 5,6 мМ', S(w, 'hemodynamics').renalClear === 0.35 && Math.abs(S(w, 'hemodynamics').medium.potassium - 5600) < 1e-6 && Math.abs(S(w, 'cardiomyocyte').medium.potassium - 5600) < 1e-6,
    `renalClear=${S(w, 'hemodynamics').renalClear}, K=${S(w, 'hemodynamics').medium.potassium}`);
  w.addChemical('hemodynamics', 'potassium', 2);
  for (let i = 0; i < 32; i++) w.stepOnce();
  const wH = new World();
  wH.addChemical('hemodynamics', 'potassium', 2);
  for (let i = 0; i < 32; i++) wH.stepOnce();
  check('пресет ХБП: добавление 2 мМ калия даёт гиперкалиемию (у здорового — норма)',
    w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гиперкалиемия' && wH.getObject('hemodynamics').model.status(S(wH, 'hemodynamics')).label === 'Норма',
    `ХБП: ${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}, здоровый: ${wH.getObject('hemodynamics').model.status(S(wH, 'hemodynamics')).label}`);
  w = new World(); applyPreset(w, 'ckd'); w.addChemical('hemodynamics', 'furosemide', 50);
  for (let i = 0; i < 80; i++) w.stepOnce();
  const wHf = new World(); wHf.addChemical('hemodynamics', 'furosemide', 50);
  for (let i = 0; i < 80; i++) wHf.stepOnce();
  const cCkd = S(w, 'hemodynamics').medium.furosemide;
  const cH = S(wHf, 'hemodynamics').medium.furosemide;
  check('пресет ХБП: фуросемид выводится медленнее (концентрация выше)', cCkd > cH + 3 && cCkd < 60, `ХБП ${cCkd.toFixed(1)} мкМ против ${cH.toFixed(1)} мкМ`);
  w = new World(); applyPreset(w, 'cirrhosis');
  check('пресет цирроза: печёночный клиренс 40 %, CYP2E1 0,15, глутатион 55 %',
    S(w, 'hemodynamics').hepaticClear === 0.4 && Math.abs(S(w, 'hepatocyte').cypBase - 0.15) < 1e-9 && Math.abs(S(w, 'hepatocyte').gsh - 0.55) < 1e-9,
    `hepaticClear=${S(w, 'hemodynamics').hepaticClear}, cypBase=${S(w, 'hepatocyte').cypBase}, gsh=${S(w, 'hepatocyte').gsh}`);
  const wC = new World(); applyPreset(wC, 'cirrhosis'); wC.addChemical('hepatocyte', 'paracetamol', 5000);
  for (let i = 0; i < 60; i++) wC.stepOnce();
  const wHp = new World(); wHp.addChemical('hepatocyte', 'paracetamol', 5000);
  for (let i = 0; i < 60; i++) wHp.stepOnce();
  check('пресет цирроза: парацетамол 5 мМ за 15 минут повреждает гепатоцит сильнее',
    S(wC, 'hepatocyte').apapInjury > S(wHp, 'hepatocyte').apapInjury + 0.05 && wC.getObject('hepatocyte').model.status(S(wC, 'hepatocyte')).label === 'Отравление парацетамолом',
    `повреждение ${S(wHp, 'hepatocyte').apapInjury.toFixed(2)}→${S(wC, 'hepatocyte').apapInjury.toFixed(2)}, статус=${wC.getObject('hepatocyte').model.status(S(wC, 'hepatocyte')).label}`);
  w = new World(); applyPreset(w, 'cirrhosis'); w.addChemical('hemodynamics', 'propranolol', 0.5);
  for (let i = 0; i < 80; i++) w.stepOnce();
  const wHpr = new World(); wHpr.addChemical('hemodynamics', 'propranolol', 0.5);
  for (let i = 0; i < 80; i++) wHpr.stepOnce();
  check('пресет цирроза: пропранолол сохраняется дольше', S(w, 'hemodynamics').medium.propranolol > S(wHpr, 'hemodynamics').medium.propranolol + 0.03,
    `${S(wHpr, 'hemodynamics').medium.propranolol.toFixed(3)} → ${S(w, 'hemodynamics').medium.propranolol.toFixed(3)} мкМ через 20 мин`);
  const pr = buildProtocol(w, { presetId: 'cirrhosis' });
  const impW = new World();
  const r = applyProtocol(impW, JSON.parse(JSON.stringify(pr)));
  check('протокол сохраняет и восстанавливает пресет пациента', pr.presetId === 'cirrhosis' && r.presetId === 'cirrhosis');

  // Задачи с автопроверкой
  const { TASKS } = await import('../js/data/tasks.js');
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  check('задачи входят в общий список сценариев (32 обычных + 5 задач = 37)', TASKS.length === 5 && SCENARIOS.length === 37 && TASKS.every((t) => SCENARIOS.includes(t) && typeof t.check === 'function'),
    `сценариев: ${SCENARIOS.length}, задач: ${TASKS.length}`);
  const solutions = {
    'task-peroxide': [['neuron', 'h2o2', 0.5], ['neuron', 'vitamin_c', 2], { wait: 15 }],
    'task-antidote': [['hepatocyte', 'paracetamol', 5000], { wait: 10 }, ['hepatocyte', 'nac', 1000], { wait: 30 }],
    'task-hypotension': [['hemodynamics', 'lps', 0.3], { wait: 35 }, ['hemodynamics', 'adrenaline', 2], ['hemodynamics', 'cortisol', 2], { wait: 60 }, ['hemodynamics', 'nacl', 300], { wait: 8 }],
    'task-digoxin': [['cardiomyocyte', 'digoxin', 0.1], ['cardiomyocyte', 'furosemide', 50], { wait: 10 }, ['cardiomyocyte', 'potassium', 6], { wait: 10 }],
    'task-nicotine': [['neuron', 'nicotine', 20], ['neuron', 'diazepam', 0.5], { wait: 20 }],
  };
  const playSteps = (world, list) => {
    for (const sd of list) {
      if (Array.isArray(sd)) world.addChemical(sd[0], sd[1], sd[2]);
      else for (let k = 0; k < Math.round(sd.wait / 0.25); k++) world.stepOnce();
    }
    return world;
  };
  for (const task of TASKS) {
    check(`задача «${task.id}»: до начала цель не достигнута`, task.check(new World()) === false);
    const wSol = playSteps(new World(), solutions[task.id]);
    check(`задача «${task.id}»: эталонное решение приводит к цели`, task.check(wSol) === true,
      `viab=${S(wSol, 'neuron').viability.toFixed(2)}, ex=${S(wSol, 'neuron').excitotox.toFixed(2)}, arr=${S(wSol, 'cardiomyocyte').arrhythmia.toFixed(2)}, map=${S(wSol, 'hemodynamics').map.toFixed(0)}, gsh=${S(wSol, 'hepatocyte').gsh.toFixed(2)}`);
  }
  const wPart = playSteps(new World(), solutions['task-digoxin'].slice(0, 3));
  check('задача «дигоксин»: без калия аритмия не устранена (цель не достигнута)',
    S(wPart, 'cardiomyocyte').arrhythmia > 0.3 && TASKS.find((t) => t.id === 'task-digoxin').check(wPart) === false,
    `аритмия=${S(wPart, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
}

console.log('— Антидоты и новые яды: ФОС, метанол, цианид, метгемоглобин —');
{
  const ddi = (w, id) => w.getObject(id).model.effects(S(w, id)).filter((t) => t.includes('Взаимодействие'));

  // Параоксон и пралидоксим
  let w = run({ add: [['neuron', 'paraxon', 0.05]], minutes: 60 });
  check('параоксон 0,05 мкМ: умеренная блокада АХЭ без гибели нейрона', S(w, 'neuron').viability > 0.95 && S(w, 'neuron').activity > 0.5 && S(w, 'neuron').excitotox < 0.05,
    `viab=${S(w, 'neuron').viability.toFixed(2)}, активность=${S(w, 'neuron').activity.toFixed(2)}`);
  w = run({ add: [['neuron', 'paraxon', 0.5]], minutes: 60 });
  check('параоксон 0,5 мкМ: холинергический криз и гибель нейрона', S(w, 'neuron').viability < 0.1 && S(w, 'neuron').excitotox > 0.3 && S(w, 'neuron').atp < 0.6 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Тяжёлое повреждение',
    `viab=${S(w, 'neuron').viability.toFixed(3)}, ex=${S(w, 'neuron').excitotox.toFixed(2)}, АТФ=${S(w, 'neuron').atp.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'paraxon', 0.5], ['neuron', 'pralidoxime', 100]], minutes: 60 });
  check('пралидоксим 100 мкМ реактивирует АХЭ и спасает нейрон от параоксона', S(w, 'neuron').viability > 0.95 && S(w, 'neuron').excitotox < 0.05 && S(w, 'neuron').activity < 0.3 && ddi(w, 'neuron').some((t) => t.startsWith('✓') && t.includes('Параоксон + пралидоксим')),
    `viab=${S(w, 'neuron').viability.toFixed(2)}, ex=${S(w, 'neuron').excitotox.toFixed(2)}, активность=${S(w, 'neuron').activity.toFixed(2)}`);
  w = run({ add: [['neuron', 'pralidoxime', 100]], minutes: 60 });
  check('пралидоксим без отравления не действует на нейрон', S(w, 'neuron').viability > 0.97 && Math.abs(S(w, 'neuron').activity - 0.08) < 0.01, `активность=${S(w, 'neuron').activity.toFixed(3)}`);
  const wLateBase = run({ add: [['neuron', 'paraxon', 0.5]], minutes: 40 });
  const wLate = new World();
  wLate.addChemical('neuron', 'paraxon', 0.5);
  for (let i = 0; i < 80; i++) wLate.stepOnce(); // 20 мин
  wLate.addChemical('neuron', 'pralidoxime', 100);
  for (let i = 0; i < 80; i++) wLate.stepOnce(); // ещё 20 мин
  check('поздний пралидоксим (через 20 минут) спасает частично', S(wLate, 'neuron').viability > 0.35 && S(wLate, 'neuron').viability > S(wLateBase, 'neuron').viability + 0.2 && S(wLate, 'neuron').excitotox < 0.2,
    `viab с PAM=${S(wLate, 'neuron').viability.toFixed(2)} против ${S(wLateBase, 'neuron').viability.toFixed(2)} без PAM, ex=${S(wLate, 'neuron').excitotox.toFixed(2)}`);

  // Флумазенил и диазепам
  w = run({ add: [['neuron', 'diazepam', 20]], minutes: 8 });
  const wDz = w;
  w = run({ add: [['neuron', 'diazepam', 20], ['neuron', 'flumazenil', 1]], minutes: 8 });
  check('флумазенил 1 мкМ снимает глубокое угнетение нейрона диазепамом 20 мкМ',
    wDz.getObject('neuron').model.status(S(wDz, 'neuron')).label === 'Угнетение' && S(w, 'neuron').activity > 0.05 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && ddi(w, 'neuron').some((t) => t.startsWith('✓') && t.includes('Диазепам + флумазенил')),
    `активность ${S(wDz, 'neuron').activity.toFixed(3)} → ${S(w, 'neuron').activity.toFixed(3)} (${w.getObject('neuron').model.status(S(w, 'neuron')).label})`);
  w = run({ add: [['neuron', 'flumazenil', 1]], minutes: 8 });
  check('флумазенил без диазепама не меняет возбудимость', Math.abs(S(w, 'neuron').activity - 0.08) < 0.01, `активность=${S(w, 'neuron').activity.toFixed(3)}`);

  // Метанол и этанол
  w = run({ add: [['hepatocyte', 'methanol', 10]], minutes: 30 });
  check('метанол 10 мМ за 30 минут: формиат, ацидоз и метанольное отравление', (S(w, 'hepatocyte').formate || 0) > 3000 && S(w, 'hepatocyte').pH < 7.2 && S(w, 'hepatocyte').atp < 0.7 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Метанольное отравление',
    `формиат=${Math.round(S(w, 'hepatocyte').formate)} мкМ, pH=${S(w, 'hepatocyte').pH.toFixed(2)}, АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);
  w = run({ add: [['hepatocyte', 'methanol', 10]], minutes: 60 });
  check('метанол 10 мМ за 60 минут вызывает тяжёлое повреждение гепатоцита', S(w, 'hepatocyte').viability < 0.5 && S(w, 'hepatocyte').atp < 0.6 && (S(w, 'hepatocyte').formate || 0) > 5000,
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, формиат=${Math.round(S(w, 'hepatocyte').formate)} мкМ`);
  const wMeEt = run({ add: [['hepatocyte', 'methanol', 10], ['hepatocyte', 'ethanol', 50]], minutes: 60 });
  check('этанол 50 мМ — антидот метанола: конкуренция за АДГ предотвращает отравление',
    wMeEt.getObject('hepatocyte').model.status(S(wMeEt, 'hepatocyte')).label === 'Норма' && S(wMeEt, 'hepatocyte').viability > 0.95 && (S(wMeEt, 'hepatocyte').formate || 0) < 2000
      && wMeEt.log.some((e) => e.text.includes('Взаимодействие — Метанол + этанол')),
    `viab=${S(wMeEt, 'hepatocyte').viability.toFixed(2)}, формиат=${Math.round(S(wMeEt, 'hepatocyte').formate)} мкМ, статус=${wMeEt.getObject('hepatocyte').model.status(S(wMeEt, 'hepatocyte')).label}`);
  w = run({ add: [['hepatocyte', 'ethanol', 50]], minutes: 60 });
  check('этанол 50 мМ сам по себе не повреждает гепатоцит за 60 минут', S(w, 'hepatocyte').viability > 0.97 && S(w, 'hepatocyte').acetaldehyde < 100, `viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);

  // Цианид и тиосульфат натрия
  w = run({ add: [['neuron', 'cyanide', 100]], minutes: 30 });
  const wCn = w;
  w = run({ add: [['neuron', 'cyanide', 100], ['neuron', 'sodium_thiosulfate', 2]], minutes: 30 });
  check('тиосульфат натрия 2 мМ снимает блокаду дыхательной цепи цианидом', S(wCn, 'neuron').viability < 0.2 && S(w, 'neuron').viability > 0.95 && S(w, 'neuron').cnBlock < 0.45 && S(w, 'neuron').atp > 0.8 && ddi(w, 'neuron').some((t) => t.startsWith('✓') && t.includes('Цианид + тиосульфат натрия')),
    `viab ${S(wCn, 'neuron').viability.toFixed(2)}→${S(w, 'neuron').viability.toFixed(2)}, блокада ${S(wCn, 'neuron').cnBlock.toFixed(2)}→${S(w, 'neuron').cnBlock.toFixed(2)}, АТФ=${S(w, 'neuron').atp.toFixed(2)}`);
  const wCNh = run({ add: [['hemodynamics', 'cyanide', 100]], minutes: 15 });
  const wCNhT = run({ add: [['hemodynamics', 'cyanide', 100], ['hemodynamics', 'sodium_thiosulfate', 2]], minutes: 15 });
  check('тиосульфат ослабляет цианидный шок в кровотоке (АД выше, лактат ниже)', S(wCNhT, 'hemodynamics').map > S(wCNh, 'hemodynamics').map + 5 && S(wCNhT, 'hemodynamics').lactate < S(wCNh, 'hemodynamics').lactate - 0.3,
    `АД ${S(wCNh, 'hemodynamics').map.toFixed(0)}→${S(wCNhT, 'hemodynamics').map.toFixed(0)}, лактат ${S(wCNh, 'hemodynamics').lactate.toFixed(2)}→${S(wCNhT, 'hemodynamics').lactate.toFixed(2)}`);

  // Метиленовый синий и метгемоглобин
  const wNit = run({ add: [['erythrocyte', 'nitrite', 100]], minutes: 30 });
  const wNitMb = run({ add: [['erythrocyte', 'nitrite', 100], ['erythrocyte', 'methylene_blue', 2]], minutes: 30 });
  check('метиленовый синий 2 мкМ ускоряет восстановление MetHb, вызванного нитритом', S(wNit, 'erythrocyte').mHb > 0.09 && S(wNitMb, 'erythrocyte').mHb < S(wNit, 'erythrocyte').mHb * 0.65 && ddi(wNitMb, 'erythrocyte').some((t) => t.startsWith('✓') && t.includes('Метиленовый синий + MetHb')),
    `MetHb ${(S(wNit, 'erythrocyte').mHb * 100).toFixed(1)} % → ${(S(wNitMb, 'erythrocyte').mHb * 100).toFixed(1)} %`);
  const wNitMbHi = run({ add: [['erythrocyte', 'nitrite', 100], ['erythrocyte', 'methylene_blue', 10]], minutes: 30 });
  check('метиленовый синий 10 мкМ снижает MetHb ещё сильнее', S(wNitMbHi, 'erythrocyte').mHb < S(wNitMb, 'erythrocyte').mHb, `MetHb=${(S(wNitMbHi, 'erythrocyte').mHb * 100).toFixed(1)} %`);

  // Новые вещества в воде и почве
  w = run({ add: [['water', 'paraxon', 1]], minutes: 3 });
  check('параоксон 1 мкМ снижает качество воды и даёт предупреждение danger', S(w, 'water').quality < 86 && S(w, 'water').quality > 70 && w.log.some((e) => e.level === 'danger' && e.text.includes('Параоксон')),
    `качество=${S(w, 'water').quality.toFixed(0)}`);
  w = run({ add: [['soil', 'paraxon', 2]], minutes: 3 });
  check('параоксон в почве токсичен для почвенной биоты', S(w, 'soil').quality < 84 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Параоксон')), `качество=${S(w, 'soil').quality.toFixed(0)}`);
  w = run({ add: [['water', 'methanol', 10]], minutes: 3 });
  check('метанол 10 мМ в воде разлагается и не даёт штрафа качества', S(w, 'water').quality > 99 && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Метанол')), `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'methylene_blue', 2]], minutes: 3 });
  check('метиленовый синий 2 мкМ — небольшой вклад в качество воды', S(w, 'water').quality < 100 && S(w, 'water').quality > 98, `качество=${S(w, 'water').quality.toFixed(2)}`);
  w = run({ add: [['water', 'sodium_thiosulfate', 2]], minutes: 3 });
  check('тиосульфат натрия не ухудшает качество воды', S(w, 'water').quality > 99, `качество=${S(w, 'water').quality.toFixed(2)}`);
}

console.log('— Новый сценарий: яды и антидоты —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const sc = SCENARIOS.find((s) => s.id === 'poison-antidotes');
  const w = new World();
  const pts = {};
  for (const sd of sc.steps) {
    if (sd.wait) {
      for (let k = 0; k < Math.round(sd.wait / 0.25); k++) w.stepOnce();
      if (sd.obj === 'neuron') pts[sd.wait === 10 ? 'n1' : 'n2'] = { viab: S(w, 'neuron').viability, ex: S(w, 'neuron').excitotox, act: S(w, 'neuron').activity };
      if (sd.obj === 'hepatocyte') pts[sd.wait === 8 ? 'h1' : 'h2'] = { formate: S(w, 'hepatocyte').formate || 0, viab: S(w, 'hepatocyte').viability, status: w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label };
      if (sd.obj === 'hemodynamics') pts[sd.wait === 20 ? 'm1' : 'm2'] = { map: S(w, 'hemodynamics').map, lac: S(w, 'hemodynamics').lactate, cn: S(w, 'hemodynamics').cnBlock };
      if (sd.obj === 'erythrocyte') pts[pts.e1 ? 'e2' : 'e1'] = { mHb: S(w, 'erythrocyte').mHb };
    } else {
      w.addChemical(sd.obj, sd.chem, sd.dose);
    }
  }
  check('сценарий «Яды и антидоты»: пралидоксим, этанол, тиосульфат, метиленовый синий',
    pts.n1.ex > 0.25 && pts.n1.viab < 0.96 && pts.n2.ex < 0.2 && pts.n2.act < 0.3 && pts.n2.viab > 0.8
      && pts.h1.formate > 1000 && pts.h2.formate < 1600 && pts.h2.viab > 0.85
      && pts.m1.cn > 0.85 && pts.m2.cn < 0.5 && pts.m2.map > pts.m1.map + 5
      && pts.e1.mHb > 0.2 && pts.e2.mHb < pts.e1.mHb && S(w, 'erythrocyte').mHb < 0.3,
    `нейрон: ex ${pts.n1.ex.toFixed(2)}→${pts.n2.ex.toFixed(2)}, viab ${pts.n1.viab.toFixed(2)}→${pts.n2.viab.toFixed(2)}; гепатоцит: формиат ${Math.round(pts.h1.formate)}→${Math.round(pts.h2.formate)}, viab ${pts.h2.viab.toFixed(2)}; гемодинамика: блокада ${pts.m1.cn.toFixed(2)}→${pts.m2.cn.toFixed(2)}, АД ${pts.m1.map.toFixed(0)}→${pts.m2.map.toFixed(0)}; эритроцит: MetHb ${(pts.e1.mHb * 100).toFixed(0)}→${(pts.e2.mHb * 100).toFixed(0)} %`);
}

console.log('— Антибиотикорезистентность и доксициклин —');
{
  // Наивные бактерии: высокая доза ампициллина не индуцирует AmpC (амплификация подавлена)
  let w = run({ add: [['bacteria', 'ampicillin', 10]], minutes: 25 });
  const liveSens = S(w, 'bacteria').biomass * S(w, 'bacteria').viability;
  check('ампициллин 10 мкМ с нуля лизирует культуру (AmpC не индуцирована)', S(w, 'bacteria').viability < 0.2 && (S(w, 'bacteria').blac || 0) < 0.05,
    `viab=${S(w, 'bacteria').viability.toFixed(3)}, blac=${(S(w, 'bacteria').blac || 0).toFixed(3)}`);
  // Суб-ингибирующая доза индуцирует β-лактамазу
  w = run({ add: [['bacteria', 'ampicillin', 0.4]], minutes: 30 });
  check('суб-ингибирующий ампициллин 0,4 мкМ индуцирует β-лактамазу AmpC без лизиса',
    S(w, 'bacteria').blac > 0.35 && S(w, 'bacteria').viability > 0.95 && S(w, 'bacteria').biomass > 0.2 && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Устойчивость к β-лактаму',
    `blac=${S(w, 'bacteria').blac.toFixed(2)}, viab=${S(w, 'bacteria').viability.toFixed(2)}, биомасса=${S(w, 'bacteria').biomass.toFixed(2)}, статус=${w.getObject('bacteria').model.status(S(w, 'bacteria')).label}`);
  check('β-лактамаза отображается в активных механизмах бактерии', w.getObject('bacteria').model.effects(S(w, 'bacteria')).some((x) => x.includes('β-лактамаза AmpC')), '');
  // Резистентная культура: высокая доза ампициллина не работает
  const wRes = new World();
  wRes.addChemical('bacteria', 'ampicillin', 0.4);
  for (let i = 0; i < 120; i++) wRes.stepOnce(); // 30 мин
  wRes.addChemical('bacteria', 'ampicillin', 10);
  for (let i = 0; i < 100; i++) wRes.stepOnce(); // 25 мин
  const liveRes = S(wRes, 'bacteria').biomass * S(wRes, 'bacteria').viability;
  check('после индукции AmpC ампициллин 10 мкМ не убивает бактерии (устойчивость)',
    S(wRes, 'bacteria').viability > 0.85 && S(wRes, 'bacteria').blac > 0.4 && S(wRes, 'bacteria').ampOcc < 0.1
      && wRes.getObject('bacteria').model.status(S(wRes, 'bacteria')).label === 'Устойчивость к β-лактаму'
      && wRes.log.some((e) => e.level === 'danger' && e.text.includes('β-лактамаза защищает')),
    `viab=${S(wRes, 'bacteria').viability.toFixed(2)}, blac=${S(wRes, 'bacteria').blac.toFixed(2)}, ampOcc=${S(wRes, 'bacteria').ampOcc.toFixed(3)}, статус=${wRes.getObject('bacteria').model.status(S(wRes, 'bacteria')).label}`);
  check('устойчивая культура продолжает расти на фоне ампициллина (живая биомасса выше в 20+ раз)', liveRes > liveSens * 20 && S(wRes, 'bacteria').biomass > 0.35,
    `живая биомасса: устойчивые ${liveRes.toFixed(2)} против чувствительных ${liveSens.toFixed(3)}`);
  // Доксициклин — бактериостатик
  const wCtrl = run({ minutes: 30 });
  const wDoxy = run({ add: [['bacteria', 'doxycycline', 10]], minutes: 30 });
  check('доксициклин 10 мкМ останавливает рост без лизиса (бактериостатик)',
    S(wDoxy, 'bacteria').biomass < S(wCtrl, 'bacteria').biomass * 0.65 && S(wDoxy, 'bacteria').viability > 0.95 && S(wDoxy, 'bacteria').mu < 0.008
      && wDoxy.getObject('bacteria').model.status(S(wDoxy, 'bacteria')).label === 'Рост угнетён доксициклином',
    `биомасса ${S(wCtrl, 'bacteria').biomass.toFixed(2)}→${S(wDoxy, 'bacteria').biomass.toFixed(2)}, viab=${S(wDoxy, 'bacteria').viability.toFixed(2)}, μ=${S(wDoxy, 'bacteria').mu.toFixed(4)}`);
  // Доксициклин действует на устойчивую к ампициллину культуру
  const bBefore = S(wRes, 'bacteria').biomass;
  wRes.addChemical('bacteria', 'doxycycline', 10);
  for (let i = 0; i < 120; i++) wRes.stepOnce(); // 30 мин
  check('доксициклин действует на устойчивую к ампициллину культуру (другая мишень)',
    S(wRes, 'bacteria').mu < 0.008 && S(wRes, 'bacteria').biomass < bBefore + 0.08 && S(wRes, 'bacteria').viability > 0.9
      && wRes.getObject('bacteria').model.status(S(wRes, 'bacteria')).label === 'Рост угнетён доксициклином'
      && wRes.getObject('bacteria').model.effects(S(wRes, 'bacteria')).some((x) => x.includes('Доксициклин')),
    `μ=${S(wRes, 'bacteria').mu.toFixed(4)}, биомасса ${bBefore.toFixed(2)}→${S(wRes, 'bacteria').biomass.toFixed(2)}, viab=${S(wRes, 'bacteria').viability.toFixed(2)}, статус=${wRes.getObject('bacteria').model.status(S(wRes, 'bacteria')).label}`);
  // Стрептомицин действует на устойчивую культуру бактерицидно
  const wResStrep = new World();
  wResStrep.addChemical('bacteria', 'ampicillin', 0.4);
  for (let i = 0; i < 120; i++) wResStrep.stepOnce();
  wResStrep.addChemical('bacteria', 'streptomycin', 10);
  for (let i = 0; i < 120; i++) wResStrep.stepOnce();
  check('стрептомицин убивает устойчивую к ампициллину культуру (β-лактамаза не защищает)', S(wResStrep, 'bacteria').viability < 0.2 && wResStrep.getObject('bacteria').model.status(S(wResStrep, 'bacteria')).label === 'Гибель под действием стрептомицина',
    `viab=${S(wResStrep, 'bacteria').viability.toFixed(2)}, статус=${wResStrep.getObject('bacteria').model.status(S(wResStrep, 'bacteria')).label}`);
  // Избирательная токсичность доксициклина
  const wYeastD = run({ add: [['yeast', 'doxycycline', 200]], minutes: 60 });
  const wYeastC = run({ minutes: 60 });
  check('доксициклин не действует на дрожжи (80S-рибосомы)', Math.abs(S(wYeastD, 'yeast').biomass - S(wYeastC, 'yeast').biomass) < 0.02 && S(wYeastD, 'yeast').viability > 0.95,
    `биомасса ${S(wYeastC, 'yeast').biomass.toFixed(2)}→${S(wYeastD, 'yeast').biomass.toFixed(2)}`);
  const wNeuD = run({ add: [['neuron', 'doxycycline', 200]], minutes: 60 });
  check('доксициклин 200 мкМ безвреден для нейрона', S(wNeuD, 'neuron').viability > 0.97, `viab=${S(wNeuD, 'neuron').viability.toFixed(2)}`);
  // Вода и почва
  w = run({ add: [['water', 'doxycycline', 100]], minutes: 3 });
  check('доксициклин 100 мкМ снижает качество воды', S(w, 'water').quality < 97 && S(w, 'water').quality > 90 && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Доксициклин')),
    `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'doxycycline', 100]], minutes: 3 });
  check('доксициклин 100 мкМ снижает качество почвы', S(w, 'soil').quality < 98 && S(w, 'soil').quality > 92 && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Доксициклин')),
    `качество=${S(w, 'soil').quality.toFixed(1)}`);
}

console.log('— Новый сценарий: антибиотикорезистентность —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const sc = SCENARIOS.find((s) => s.id === 'resistance');
  const w = new World();
  const pts = {};
  for (const sd of sc.steps) {
    if (sd.wait) {
      for (let k = 0; k < Math.round(sd.wait / 0.25); k++) w.stepOnce();
      if (sd.obj === 'bacteria') {
        const s = S(w, 'bacteria');
        const key = sd.wait === 30 && !pts.b1 ? 'b1' : sd.wait === 25 ? 'b2' : 'b3';
        pts[key] = { blac: s.blac || 0, viab: s.viability, biomass: s.biomass, mu: s.mu, ampOcc: s.ampOcc, status: w.getObject('bacteria').model.status(s).label };
      }
      if (sd.obj === 'water') pts.water = S(w, 'water').quality;
      if (sd.obj === 'soil') pts.soil = S(w, 'soil').quality;
    } else w.addChemical(sd.obj, sd.chem, sd.dose);
  }
  check('сценарий «Антибиотикорезистентность»: индукция AmpC, провал ампициллина, доксициклин, экология',
    pts.b1.blac > 0.35 && pts.b1.viab > 0.95 && pts.b1.status === 'Устойчивость к β-лактаму'
      && pts.b2.viab > 0.85 && pts.b2.ampOcc < 0.1 && pts.b2.blac > 0.4 && pts.b2.status === 'Устойчивость к β-лактаму' && pts.b2.biomass > pts.b1.biomass + 0.1
      && pts.b3.mu < 0.008 && pts.b3.biomass < pts.b2.biomass + 0.1 && pts.b3.viab > 0.9 && pts.b3.status === 'Рост угнетён доксициклином'
      && pts.water < 97 && pts.water > 90 && pts.soil < 98 && pts.soil > 92,
    `AmpC ${pts.b1.blac.toFixed(2)}→${pts.b2.blac.toFixed(2)}; viab ${pts.b1.viab.toFixed(2)}→${pts.b2.viab.toFixed(2)}→${pts.b3.viab.toFixed(2)}; биомасса ${pts.b1.biomass.toFixed(2)}→${pts.b2.biomass.toFixed(2)}→${pts.b3.biomass.toFixed(2)}; μ ${pts.b2.mu.toFixed(3)}→${pts.b3.mu.toFixed(3)}; статусы: ${pts.b1.status} / ${pts.b2.status} / ${pts.b3.status}; вода=${pts.water.toFixed(0)}, почва=${pts.soil.toFixed(0)}`);
}

console.log('— Тяжёлые металлы, DMSA и антагонизм Hg–Se —');
{
  const { heavyMetalEq } = await import('../js/sim/cellKit.js');
  const eq = (m) => heavyMetalEq(m);
  check('эквивалент тяжёлых металлов: Pb 0,8×, Hg 2×, As 0,7×, Cd 1×',
    Math.abs(eq({ cadmium: 10 }) - 10) < 1e-9 && Math.abs(eq({ lead: 10 }) - 8) < 1e-9 && Math.abs(eq({ mercury: 10 }) - 20) < 1e-9 && Math.abs(eq({ arsenic: 10 }) - 7) < 1e-9,
    `Cd=${eq({ cadmium: 10 })}, Pb=${eq({ lead: 10 })}, Hg=${eq({ mercury: 10 })}, As=${eq({ arsenic: 10 })}`);
  check('DMSA 200 мкМ снижает свободную концентрацию металлов в 4,2 раза, селен почти вдвое ослабляет ртуть',
    Math.abs(eq({ lead: 100, dmsa: 200 }) - 80 / 4.2) < 0.01 && Math.abs(eq({ mercury: 10, selenium: 5 }) - 10.91) < 0.05 && Math.abs(eq({ mercury: 10, selenium: 1 }) - 13.33) < 0.05,
    `Pb+DMSA=${eq({ lead: 100, dmsa: 200 }).toFixed(2)}, Hg+Se5=${eq({ mercury: 10, selenium: 5 }).toFixed(2)}, Hg+Se1=${eq({ mercury: 10, selenium: 1 }).toFixed(2)}`);

  // Нейрон: свинец 100 мкМ
  let w = run({ add: [['neuron', 'lead', 100]], minutes: 60 });
  check('свинец 100 мкМ за 60 минут истощает глутатион и запускает окислительный стресс (статус «Стресс»)',
    S(w, 'neuron').gsh < 0.35 && S(w, 'neuron').mt > 0.6 && S(w, 'neuron').ros > 0.35 && S(w, 'neuron').viability < 0.9
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс' && w.log.some((e) => e.text.includes('Тяжёлые металлы')),
    `GSH=${S(w, 'neuron').gsh.toFixed(2)}, MT=${S(w, 'neuron').mt.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'lead', 200]], minutes: 120 });
  check('без хелатора свинец 200 мкМ убивает нейрон к 120-й минуте', S(w, 'neuron').dead && S(w, 'neuron').viability === 0 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Гибель клетки',
    `viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  // Последовательное введение: Pb 60 мин → DMSA → 60 мин
  w = new World(); w.addChemical('neuron', 'lead', 100);
  for (let i = 0; i < 240; i++) w.stepOnce();
  w.addChemical('neuron', 'dmsa', 200);
  for (let i = 0; i < 240; i++) w.stepOnce();
  let eff = w.getObject('neuron').model.effects(S(w, 'neuron'));
  check('DMSA 200 мкМ через 60 минут после свинца восстанавливает нейрон (жизнеспособность 100 %, «Норма»)',
    S(w, 'neuron').viability > 0.98 && S(w, 'neuron').gsh > 0.4 && S(w, 'neuron').ros < 0.3
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && eff.some((x) => x.includes('Взаимодействие — DMSA + тяжёлые металлы')) && w.log.some((e) => e.text.includes('Взаимодействие — DMSA + тяжёлые металлы')),
    `viab=${S(w, 'neuron').viability.toFixed(2)}, GSH=${S(w, 'neuron').gsh.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);

  // Ртуть и селен (кардиомиоцит)
  w = run({ add: [['cardiomyocyte', 'mercury', 30]], minutes: 120 });
  const hgAlone = { gsh: S(w, 'cardiomyocyte').gsh, ros: S(w, 'cardiomyocyte').ros };
  let wSe = new World(); wSe.addChemical('cardiomyocyte', 'mercury', 30);
  for (let i = 0; i < 240; i++) wSe.stepOnce();
  wSe.addChemical('cardiomyocyte', 'selenium', 5);
  for (let i = 0; i < 240; i++) wSe.stepOnce();
  eff = wSe.getObject('cardiomyocyte').model.effects(S(wSe, 'cardiomyocyte'));
  check('селен ослабляет токсичность ртути (Hg–Se): глутатион выше, ROS ниже, взаимодействие активно',
    S(wSe, 'cardiomyocyte').gsh > hgAlone.gsh + 0.2 && S(wSe, 'cardiomyocyte').ros < hgAlone.ros - 0.05
      && eff.some((x) => x.includes('Взаимодействие — Ртуть + селен')),
    `GSH ${hgAlone.gsh.toFixed(2)}→${S(wSe, 'cardiomyocyte').gsh.toFixed(2)}, ROS ${hgAlone.ros.toFixed(2)}→${S(wSe, 'cardiomyocyte').ros.toFixed(2)}`);
  check('селен не заменяет хелатор: DMSA снижает ртуть сильнее, чем селен (свободный металл 60 → 14 против 33 мкМ)',
    eq({ mercury: 30, dmsa: 200 }) < eq({ mercury: 30, selenium: 5 }) && Math.abs(eq({ mercury: 30, selenium: 5 }) - 32.73) < 0.05,
    `Hg+DMSA=${eq({ mercury: 30, dmsa: 200 }).toFixed(1)}, Hg+Se=${eq({ mercury: 30, selenium: 5 }).toFixed(1)}`);

  // Мышьяк в гепатоците
  w = run({ add: [['hepatocyte', 'arsenic', 200]], minutes: 120 });
  check('мышьяк 200 мкМ за 120 минут вызывает тяжёлое повреждение гепатоцита',
    S(w, 'hepatocyte').viability < 0.4 && S(w, 'hepatocyte').gsh < 0.3 && S(w, 'hepatocyte').ros > 0.45
      && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Тяжёлое повреждение',
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, ROS=${S(w, 'hepatocyte').ros.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);
  w = new World(); w.addChemical('hepatocyte', 'arsenic', 200);
  for (let i = 0; i < 240; i++) w.stepOnce();
  w.addChemical('hepatocyte', 'dmsa', 200);
  for (let i = 0; i < 240; i++) w.stepOnce();
  check('DMSA 200 мкМ останавливает повреждение гепатоцита мышьяком и восстанавливает клетку',
    S(w, 'hepatocyte').viability > 0.98 && S(w, 'hepatocyte').gsh > 0.45 && S(w, 'hepatocyte').ros < 0.25
      && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма',
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, ROS=${S(w, 'hepatocyte').ros.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);

  // Эритроцит: свинец и гемолиз
  w = run({ add: [['erythrocyte', 'lead', 50]], minutes: 60 });
  check('свинец 50 мкМ за 60 минут вызывает массивный гемолиз эритроцита', S(w, 'erythrocyte').hemolysis > 0.3 && S(w, 'erythrocyte').gsh < 0.5
    && w.getObject('erythrocyte').model.status(S(w, 'erythrocyte')).label === 'Массивный гемолиз',
  `гемолиз=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(0)}%, GSH=${S(w, 'erythrocyte').gsh.toFixed(2)}`);
  w = new World(); w.addChemical('erythrocyte', 'lead', 50);
  for (let i = 0; i < 20; i++) w.stepOnce(); // 5 мин
  w.addChemical('erythrocyte', 'dmsa', 200);
  for (let i = 0; i < 220; i++) w.stepOnce(); // 55 мин
  check('ранний DMSA (через 5 минут) предотвращает гемолиз от свинца', S(w, 'erythrocyte').hemolysis < 0.03 && S(w, 'erythrocyte').viability > 0.97 && S(w, 'erythrocyte').gsh > 0.6
    && w.getObject('erythrocyte').model.status(S(w, 'erythrocyte')).label === 'Норма',
  `гемолиз=${(S(w, 'erythrocyte').hemolysis * 100).toFixed(1)}%, viab=${S(w, 'erythrocyte').viability.toFixed(2)}, GSH=${S(w, 'erythrocyte').gsh.toFixed(2)}`);

  // Растение и бактерии
  w = run({ add: [['plant', 'lead', 100]], minutes: 20 });
  check('свинец 100 мкМ угнетает фотосинтез растения', S(w, 'plant').ps < 0.55 && S(w, 'plant').gsh < 0.55
    && w.getObject('plant').model.status(S(w, 'plant')).label === 'Угнетение фотосинтеза' && w.getObject('plant').model.effects(S(w, 'plant')).some((x) => x.includes('Тяжёлые металлы')),
  `ps=${S(w, 'plant').ps.toFixed(2)}, GSH=${S(w, 'plant').gsh.toFixed(2)}, статус=${w.getObject('plant').model.status(S(w, 'plant')).label}`);
  w = run({ add: [['bacteria', 'lead', 100]], minutes: 60 });
  check('свинец 100 мкМ убивает популяцию E. coli', S(w, 'bacteria').viability < 0.5 && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Гибель популяции',
    `viab=${S(w, 'bacteria').viability.toFixed(2)}, статус=${w.getObject('bacteria').model.status(S(w, 'bacteria')).label}`);
  // Вода и почва
  const envQ = (obj, chem, dose, minutes = 10) => {
    const ww = run({ add: [[obj, chem, dose]], minutes });
    return { q: S(ww, obj).quality, log: ww.log };
  };
  const wPb = envQ('water', 'lead', 20), wHg = envQ('water', 'mercury', 5), wAs = envQ('water', 'arsenic', 20);
  check('тяжёлые металлы снижают качество воды (Pb 20 → 75, Hg 5 → 70, As 20 → 75) и дают предупреждения',
    wPb.q < 78 && wPb.q > 70 && wHg.q < 73 && wHg.q > 66 && wAs.q < 78 && wAs.q > 70
      && wPb.log.some((e) => e.text.includes('Свинец')) && wHg.log.some((e) => e.text.includes('Ртуть')) && wAs.log.some((e) => e.text.includes('Мышьяк')),
    `Pb=${wPb.q.toFixed(1)}, Hg=${wHg.q.toFixed(1)}, As=${wAs.q.toFixed(1)}`);
  const sPb = envQ('soil', 'lead', 20), sHg = envQ('soil', 'mercury', 5), sAs = envQ('soil', 'arsenic', 20);
  check('тяжёлые металлы снижают качество почвы и дают предупреждения',
    sPb.q < 93 && sPb.q > 84 && sHg.q < 90 && sHg.q > 80 && sAs.q < 95 && sAs.q > 86
      && sPb.log.some((e) => e.text.includes('Свинец')) && sHg.log.some((e) => e.text.includes('Ртуть')) && sAs.log.some((e) => e.text.includes('Мышьяк')),
    `Pb=${sPb.q.toFixed(1)}, Hg=${sHg.q.toFixed(1)}, As=${sAs.q.toFixed(1)}`);
  w = run({ add: [['water', 'lead', 20]], minutes: 10 });
  check('свинец остаётся в воде (медленная сорбция) и отображается в механизмах', w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Свинец')) && (S(w, 'water').medium.lead || 0) > 19,
    `Pb в воде=${(S(w, 'water').medium.lead || 0).toFixed(2)} мкМ`);
}

console.log('— Плавиковая кислота (HF) и кальций —');
{
  const { fluorideTox } = await import('../js/sim/cellKit.js');
  check('фторидная токсичность: HF 5 мМ блокирует гликолиз на 86 %, кальций 15 мМ снижает блокаду до 21 %',
    Math.abs(fluorideTox({ medium: { hydrofluoric_acid: 5000 } }) - 0.862) < 0.01
      && Math.abs(fluorideTox({ medium: { hydrofluoric_acid: 5000, calcium: 15000 } }) - 0.21) < 0.02,
    `без Ca=${fluorideTox({ medium: { hydrofluoric_acid: 5000 } }).toFixed(3)}, с Ca=${fluorideTox({ medium: { hydrofluoric_acid: 5000, calcium: 15000 } }).toFixed(3)}`);
  let w = run({ add: [['neuron', 'hydrofluoric_acid', 5]], minutes: 20 });
  check('HF 5 мМ в нейроне: АТФ падает до 60 %, pH 7,19, статус «Стресс», фторидный флаг в журнале',
    S(w, 'neuron').atp < 0.65 && S(w, 'neuron').atp > 0.5 && S(w, 'neuron').pH < 7.25 && S(w, 'neuron').pH > 7.1
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
      && w.log.some((e) => e.text.includes('Фторид ингибирует енолазу') && e.level === 'danger'),
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}, pH=${S(w, 'neuron').pH.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  // HF 20 мин → Ca 15 мМ → 10 мин
  w = new World(); w.addChemical('neuron', 'hydrofluoric_acid', 5);
  for (let i = 0; i < 80; i++) w.stepOnce();
  w.addChemical('neuron', 'calcium', 15);
  for (let i = 0; i < 40; i++) w.stepOnce();
  const effN = w.getObject('neuron').model.effects(S(w, 'neuron'));
  check('кальций 15 мМ снимает фторидный блок: АТФ 99 %, нейрон в норме, взаимодействие «HF + кальций»',
    S(w, 'neuron').atp > 0.95 && S(w, 'neuron').activity > 0.12 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && effN.some((x) => x.includes('Взаимодействие — Плавиковая кислота + кальций')),
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}, активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  check('кальций не устраняет ацидоз HF (pH остаётся 7,19): антидот связывает F⁻, а не H⁺', S(w, 'neuron').pH < 7.25 && S(w, 'neuron').pH > 7.1,
    `pH=${S(w, 'neuron').pH.toFixed(2)}`);
  w = run({ add: [['neuron', 'hydrofluoric_acid', 5], ['neuron', 'calcium', 15]], minutes: 20 });
  check('при одновременном введении HF и кальция АТФ нейрона остаётся в норме', S(w, 'neuron').atp > 0.95 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма',
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}`);

  // Кардиомиоцит
  w = run({ add: [['cardiomyocyte', 'hydrofluoric_acid', 5]], minutes: 30 });
  check('HF 5 мМ в кардиомиоците: АТФ 52 %, брадикардия и падение сократимости — «Недостаточность кровообращения»',
    S(w, 'cardiomyocyte').atp < 0.6 && S(w, 'cardiomyocyte').hr < 50 && S(w, 'cardiomyocyte').contractility < 0.75
      && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Недостаточность кровообращения',
    `АТФ=${S(w, 'cardiomyocyte').atp.toFixed(2)}, ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = new World(); w.addChemical('cardiomyocyte', 'hydrofluoric_acid', 5);
  for (let i = 0; i < 120; i++) w.stepOnce();
  w.addChemical('cardiomyocyte', 'calcium', 15);
  for (let i = 0; i < 80; i++) w.stepOnce();
  check('кальций 15 мМ восстанавливает кардиомиоцит после HF: АТФ 100 %, ЧСС и сократимость в норме',
    S(w, 'cardiomyocyte').atp > 0.95 && S(w, 'cardiomyocyte').hr > 60 && S(w, 'cardiomyocyte').contractility > 0.9
      && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Норма',
    `АТФ=${S(w, 'cardiomyocyte').atp.toFixed(2)}, ЧСС=${S(w, 'cardiomyocyte').hr.toFixed(1)}, сократимость=${S(w, 'cardiomyocyte').contractility.toFixed(2)}`);

  // Гепатоцит
  w = run({ add: [['hepatocyte', 'hydrofluoric_acid', 5]], minutes: 25 });
  check('HF 5 мМ в гепатоците: АТФ 54 %, статус «Отравление фторидом»', S(w, 'hepatocyte').atp < 0.6
    && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Отравление фторидом',
  `АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);
  w = new World(); w.addChemical('hepatocyte', 'hydrofluoric_acid', 5);
  for (let i = 0; i < 100; i++) w.stepOnce();
  w.addChemical('hepatocyte', 'calcium', 15);
  for (let i = 0; i < 60; i++) w.stepOnce();
  check('кальций восстанавливает АТФ гепатоцита после HF и снимает статус отравления',
    S(w, 'hepatocyte').atp > 0.95 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма',
    `АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}, статус=${w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label}`);

  // Бактерии и вода
  const wctrlB = run({ minutes: 60 });
  w = run({ add: [['bacteria', 'hydrofluoric_acid', 5]], minutes: 60 });
  check('фторид угнетает рост и энергетику бактерий (АТФ 48 %, биомасса ниже контроля в 1,7 раза)',
    S(w, 'bacteria').atp < 0.55 && S(w, 'bacteria').biomass < S(wctrlB, 'bacteria').biomass * 0.65,
    `АТФ=${S(w, 'bacteria').atp.toFixed(2)}, биомасса ${S(wctrlB, 'bacteria').biomass.toFixed(2)}→${S(w, 'bacteria').biomass.toFixed(2)}`);
  w = run({ add: [['water', 'hydrofluoric_acid', 2]], minutes: 3 });
  check('HF 2 мМ закисляет воду до pH 3,1 (качество 41 из 100, «Сильное загрязнение»)',
    S(w, 'water').pH < 4 && S(w, 'water').pH > 2.5 && S(w, 'water').quality < 50 && S(w, 'water').quality > 30
      && w.getObject('water').model.status(S(w, 'water')).label === 'Сильное загрязнение' && w.log.some((e) => e.text.includes('Плавиковая кислота')),
    `pH=${S(w, 'water').pH.toFixed(2)}, качество=${S(w, 'water').quality.toFixed(1)}, статус=${w.getObject('water').model.status(S(w, 'water')).label}`);
  const wSoilHF = run({ add: [['soil', 'hydrofluoric_acid', 5]], minutes: 10 });
  check('HF 5 мМ снижает качество почвы и даёт предупреждение', S(wSoilHF, 'soil').quality < 90 && S(wSoilHF, 'soil').quality > 80
    && wSoilHF.log.some((e) => e.text.includes('Плавиковая кислота')), `качество=${S(wSoilHF, 'soil').quality.toFixed(1)}`);
}

console.log('— Опиоид морфин, налоксон и аддитивное угнетение ЦНС —');
{
  const { drugOccupancy } = await import('../js/sim/drugKit.js');
  const { interactionMods, drugInteractions } = await import('../js/sim/interactions.js');
  const oMor = drugOccupancy({ morphine: 10 });
  const oNal = drugOccupancy({ morphine: 10, naloxone: 2 });
  check('занятость μ-опиоидных рецепторов: морфин 10 мкМ → 100 %, налоксон 2 мкМ вытесняет морфин (5 %)',
    oMor.mor > 0.95 && oMor.morHi > 0.95 && oNal.mor < 0.1 && oNal.morHi < 0.15 && oNal.nal > 0.95,
    `mor=${oMor.mor.toFixed(2)}→${oNal.mor.toFixed(2)}, morHi=${oMor.morHi.toFixed(2)}→${oNal.morHi.toFixed(2)}, nal=${oNal.nal.toFixed(2)}`);
  let w = run({ add: [['neuron', 'morphine', 10]], minutes: 10 });
  check('морфин 10 мкМ угнетает нейрон: разряды 0,029, статус «Опиоидное угнетение», запись в журнале',
    S(w, 'neuron').activity < 0.035 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Опиоидное угнетение'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Морфин — агонист μ-опиоидных рецепторов'))
      && w.log.some((e) => e.text.includes('Морфин активирует μ-опиоидные рецепторы')),
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'morphine', 10], ['neuron', 'naloxone', 2]], minutes: 10 });
  check('налоксон 2 мкМ снимает опиоидное угнетение: активность 0,075, «Норма», взаимодействие «Морфин + налоксон»',
    S(w, 'neuron').activity > 0.065 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Морфин + налоксон'))
      && w.log.some((e) => e.text.includes('Налоксон вытесняет морфин')),
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  // Этанол + морфин, затем налоксон
  w = new World(); w.addChemical('neuron', 'morphine', 10);
  for (let i = 0; i < 40; i++) w.stepOnce();
  w.addChemical('neuron', 'ethanol', 50);
  for (let i = 0; i < 40; i++) w.stepOnce();
  let eff = w.getObject('neuron').model.effects(S(w, 'neuron'));
  check('этанол 50 мМ + морфин 10 мкМ: аддитивное угнетение (активность 0,008), взаимодействие «Этанол + морфин»',
    S(w, 'neuron').activity < 0.015 && eff.some((x) => x.includes('Взаимодействие — Этанол + морфин'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Этанол + морфин')),
    `активность=${S(w, 'neuron').activity.toFixed(3)}`);
  w.addChemical('neuron', 'naloxone', 2);
  for (let i = 0; i < 40; i++) w.stepOnce();
  eff = w.getObject('neuron').model.effects(S(w, 'neuron'));
  check('налоксон снимает только опиоидный компонент: активность 0,033, статус «Угнетение» (этанол сохраняется)',
    S(w, 'neuron').activity > 0.028 && S(w, 'neuron').activity < 0.04
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Угнетение'
      && eff.some((x) => x.includes('Взаимодействие — Морфин + налоксон')) && !eff.some((x) => x.includes('Этанол + морфин')),
    `активность=${S(w, 'neuron').activity.toFixed(3)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  // Морфин + диазепам
  w = run({ add: [['neuron', 'morphine', 10], ['neuron', 'diazepam', 1]], minutes: 10 });
  check('диазепам 1 мкМ + морфин 10 мкМ: аддитивное угнетение (0,008) и взаимодействие «Диазепам + морфин»',
    S(w, 'neuron').activity < 0.015
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Диазепам + морфин')),
    `активность=${S(w, 'neuron').activity.toFixed(3)}`);
  const im3 = interactionMods({ morphine: 10, diazepam: 1, ethanol: 50000 });
  check('модификаторы взаимодействий: morEth ≈ 0,77, morDz ≈ 0,95, cnsSyn ≈ 0,64',
    im3.morEth > 0.7 && im3.morDz > 0.9 && im3.cnsSyn > 0.6,
    `morEth=${im3.morEth.toFixed(2)}, morDz=${im3.morDz.toFixed(2)}, cnsSyn=${im3.cnsSyn.toFixed(2)}`);

  // Гемодинамика: передозировка и налоксон
  w = new World(); w.addChemical('hemodynamics', 'morphine', 100);
  for (let i = 0; i < 80; i++) w.stepOnce();
  const hemoMor = { map: S(w, 'hemodynamics').map, hr: S(w, 'hemodynamics').hr, status: w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label };
  check('передозировка морфина 100 мкМ в кровотоке: АД 71, ЧСС 65, статус «Опиоидная интоксикация»',
    hemoMor.map < 76 && hemoMor.map > 65 && hemoMor.hr < 67 && hemoMor.status === 'Опиоидная интоксикация'
      && w.log.some((e) => e.text.includes('Передозировка опиоида')),
    `АД=${hemoMor.map.toFixed(1)}, ЧСС=${hemoMor.hr.toFixed(1)}, статус=${hemoMor.status}`);
  w.addChemical('hemodynamics', 'naloxone', 2);
  for (let i = 0; i < 80; i++) w.stepOnce();
  const hemoEff = w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics'));
  check('налоксон 2 мкМ восстанавливает гемодинамику: АД 88, ЧСС 69, статус «Норма»',
    S(w, 'hemodynamics').map > 85 && S(w, 'hemodynamics').hr > 67 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма'
      && hemoEff.some((x) => x.includes('Взаимодействие — Морфин + налоксон'))
      && hemoEff.some((x) => x.includes('Налоксон — конкурентный антагонист')),
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  // Налоксон сам по себе не влияет на нейрон
  w = run({ add: [['neuron', 'naloxone', 20]], minutes: 10 });
  check('налоксон без опиоида не меняет активность нейрона (избирательность антагониста)',
    Math.abs(S(w, 'neuron').activity - 0.08) < 0.005 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма',
    `активность=${S(w, 'neuron').activity.toFixed(3)}`);
  check('диазепам + морфин активны как взаимодействие в drugInteractions', drugInteractions({ medium: { morphine: 10, diazepam: 1 } }, 'neuron').length === 1
    && drugInteractions({ medium: { morphine: 10, naloxone: 2 } }, 'hemodynamics').some((x) => x.id === 'mor_nal'));
  // Вода и почва
  w = run({ add: [['water', 'morphine', 10]], minutes: 5 });
  check('морфин в воде — микрозагрязнитель (качество 98 из 100, флаг лекарств)', S(w, 'water').quality < 99 && S(w, 'water').quality > 96
    && w.log.some((e) => e.text.includes('Лекарственные препараты в воде')) && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Опиоиды')),
  `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'morphine', 10]], minutes: 5 });
  check('морфин в почве — стойкий микрозагрязнитель (качество 99,2 из 100)', S(w, 'soil').quality < 99.5 && S(w, 'soil').quality > 98
    && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Опиоиды')),
  `качество=${S(w, 'soil').quality.toFixed(1)}`);
}

console.log('— Новые сценарии: тяжёлые металлы, фторид, опиоид —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const runScenario = (id, track) => {
    const sc = SCENARIOS.find((x) => x.id === id);
    const w = new World();
    const pts = {};
    sc.steps.forEach((sd, i) => {
      if (sd.wait) { for (let k = 0; k < Math.round(sd.wait / 0.25); k++) w.stepOnce(); }
      else w.addChemical(sd.obj, sd.chem, sd.dose);
      if (track[i]) pts[track[i]] = { obj: sd.obj, s: structuredClone(w.getObject(sd.obj).state), status: w.getObject(sd.obj).model.status(w.getObject(sd.obj).state).label, effects: w.getObject(sd.obj).model.effects(w.getObject(sd.obj).state) };
    });
    return { sc, w, pts };
  };
  let { sc, w, pts } = runScenario('heavy-metals', { 1: 'pb0', 3: 'pbD', 5: 'hg0', 7: 'hgSe', 9: 'as0', 11: 'asD', 15: 'eryD', 17: 'plant' });
  check('сценарий «Тяжёлые металлы и хелаторы»: Pb → DMSA, Hg → Se, As → DMSA, эритроцит, растение',
    sc.steps.length === 18
      && pts.pb0.status === 'Стресс' && pts.pb0.s.viability < 0.9 && pts.pb0.s.gsh < 0.35
      && pts.pbD.status === 'Норма' && pts.pbD.s.viability > 0.98 && pts.pbD.effects.some((x) => x.includes('DMSA + тяжёлые металлы'))
      && pts.hgSe.s.gsh > pts.hg0.s.gsh + 0.2 && pts.hgSe.s.ros < pts.hg0.s.ros - 0.08 && pts.hgSe.effects.some((x) => x.includes('Ртуть + селен'))
      && pts.as0.status === 'Тяжёлое повреждение' && pts.asD.status === 'Норма' && pts.asD.s.viability > 0.98
      && pts.eryD.status === 'Норма' && pts.eryD.s.hemolysis < 0.03
      && pts.plant.status === 'Угнетение фотосинтеза' && pts.plant.s.ps < 0.55,
    `Pb ${pts.pb0.s.viability.toFixed(2)}→${pts.pbD.s.viability.toFixed(2)}, Hg GSH ${pts.hg0.s.gsh.toFixed(2)}→${pts.hgSe.s.gsh.toFixed(2)}, As ${pts.as0.status}→${pts.asD.status}, гемолиз=${(pts.eryD.s.hemolysis * 100).toFixed(1)}%, растение ps=${pts.plant.s.ps.toFixed(2)}`);
  ({ sc, w, pts } = runScenario('fluoride-calcium', { 1: 'n0', 3: 'nCa', 5: 'c0', 7: 'cCa', 9: 'h0', 11: 'hCa', 13: 'water' }));
  check('сценарий «Плавиковая кислота и кальций»: нейрон, кардиомиоцит, гепатоцит, водоём',
    sc.steps.length === 14
      && pts.n0.status === 'Стресс' && pts.n0.s.atp < 0.65 && pts.nCa.status === 'Норма' && pts.nCa.s.atp > 0.95 && pts.nCa.effects.some((x) => x.includes('Плавиковая кислота + кальций'))
      && pts.c0.status === 'Недостаточность кровообращения' && pts.cCa.status === 'Норма' && pts.cCa.s.atp > 0.95 && pts.cCa.s.hr > 60
      && pts.h0.status === 'Отравление фторидом' && pts.hCa.status === 'Норма' && pts.hCa.s.atp > 0.95
      && pts.water.status === 'Сильное загрязнение' && pts.water.s.quality < 50 && pts.water.s.pH < 4,
    `нейрон ATP ${pts.n0.s.atp.toFixed(2)}→${pts.nCa.s.atp.toFixed(2)}, кардио ${pts.c0.status}→${pts.cCa.status} (ЧСС ${pts.cCa.s.hr.toFixed(0)}), гепатоцит ${pts.h0.status}→${pts.hCa.status}, вода q=${pts.water.s.quality.toFixed(0)} pH=${pts.water.s.pH.toFixed(1)}`);
  ({ sc, w, pts } = runScenario('morphine-naloxone', { 1: 'nMor', 3: 'nEth', 5: 'nNal', 7: 'hMor', 9: 'hNal' }));
  check('сценарий «Опиоид, этанол и налоксон»: ЦНС, аддитивность с этанолом, налоксон в нейроне и кровотоке',
    sc.steps.length === 10
      && pts.nMor.status === 'Опиоидное угнетение' && pts.nMor.s.activity < 0.035
      && pts.nEth.status === 'Опиоидное угнетение' && pts.nEth.s.activity < 0.015 && pts.nEth.effects.some((x) => x.includes('Этанол + морфин'))
      && pts.nNal.status === 'Угнетение' && pts.nNal.s.activity > 0.025 && pts.nNal.s.activity < 0.04 && pts.nNal.effects.some((x) => x.includes('Морфин + налоксон'))
      && pts.hMor.status === 'Опиоидная интоксикация' && pts.hMor.s.map < 76
      && pts.hNal.status === 'Норма' && pts.hNal.s.map > 85 && pts.hNal.s.hr > 67,
    `нейрон: ${pts.nMor.s.activity.toFixed(3)}→${pts.nEth.s.activity.toFixed(3)}→${pts.nNal.s.activity.toFixed(3)} (${pts.nNal.status}); гемодинамика: АД ${pts.hMor.s.map.toFixed(1)}→${pts.hNal.s.map.toFixed(1)} (${pts.hMor.status}→${pts.hNal.status})`);
  const { CHEMICALS, CHEMICAL_GROUPS } = await import('../js/data/chemicals.js');
  check('справочник: 74 вещества, 8 групп, все новые вещества доступны в палитре', CHEMICALS.length === 74 && CHEMICAL_GROUPS.length === 8
    && ['lead', 'mercury', 'arsenic', 'dmsa', 'hydrofluoric_acid', 'morphine', 'naloxone', 'strychnine', 'cocaine', 'disulfiram', 'oxalic_acid', 'sulfuric_acid', 'hypochlorite', 'ammonia', 'hydrogen_sulfide', 'silver', 'chromium'].every((id) => CHEMICALS.some((c) => c.id === id && c.palette !== false)),
  `веществ: ${CHEMICALS.length}, групп: ${CHEMICAL_GROUPS.length}`);
}

console.log('— Стрихнин, кокаин и дисульфирам —');
{
  const { drugOccupancy } = await import('../js/sim/drugKit.js');
  const { interactionMods } = await import('../js/sim/interactions.js');
  const oStr = drugOccupancy({ strychnine: 5 }), oCoc = drugOccupancy({ cocaine: 20 }), oDsf = drugOccupancy({ disulfiram: 0.5 }), oDsf2 = drugOccupancy({ disulfiram: 2 });
  check('занятость мишеней: стрихнин 5 мкМ → 95 % GlyR, кокаин 20 мкМ → 98 % / 94 %, дисульфирам 0,5 и 2 мкМ → 63 и 87 %',
    oStr.str > 0.93 && oCoc.coc > 0.95 && oCoc.cocHi > 0.9 && oDsf.dsf > 0.6 && oDsf.dsf < 0.65 && oDsf2.dsf > 0.85,
    `str=${oStr.str.toFixed(2)}, coc=${oCoc.coc.toFixed(2)}, cocHi=${oCoc.cocHi.toFixed(2)}, dsf=${oDsf.dsf.toFixed(2)}/${oDsf2.dsf.toFixed(2)}`);

  // Стрихнин
  let w = run({ add: [['neuron', 'strychnine', 5]], minutes: 3 });
  check('стрихнин 5 мкМ за 3 минуты вызывает судороги: активность 1,78, эксцитотоксичность 0,44, статус «Судороги»',
    S(w, 'neuron').activity > 1.6 && S(w, 'neuron').excitotox > 0.3 && S(w, 'neuron').viability > 0.9
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Судороги'
      && w.log.some((e) => e.text.includes('Стрихнин блокирует глициновые рецепторы') && e.level === 'danger')
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Стрихнин блокирует глициновые рецепторы')),
    `activity=${S(w, 'neuron').activity.toFixed(2)}, ex=${S(w, 'neuron').excitotox.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'strychnine', 5]], minutes: 20 });
  check('без антидота стрихнин 5 мкМ за 20 минут истощает нейрон (жизнеспособность 10 %, «Тяжёлое повреждение»)', S(w, 'neuron').viability < 0.2
    && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Тяжёлое повреждение',
  `viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'strychnine', 5], ['neuron', 'diazepam', 5]], minutes: 10 });
  check('диазепам 5 мкМ вместе со стрихнином предупреждает судороги: активность 0,78, «Норма», взаимодействие «Стрихнин + диазепам»',
    S(w, 'neuron').activity < 0.85 && S(w, 'neuron').viability > 0.95 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Стрихнин + диазепам'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Стрихнин + диазепам')),
    `activity=${S(w, 'neuron').activity.toFixed(3)}, viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = new World(); w.addChemical('neuron', 'strychnine', 5);
  for (let i = 0; i < 12; i++) w.stepOnce(); // 3 мин
  const actSeizure = S(w, 'neuron').activity;
  w.addChemical('neuron', 'diazepam', 5);
  for (let i = 0; i < 40; i++) w.stepOnce(); // 10 мин
  check('поздний диазепам (через 3 минуты) купирует судороги (активность 1,78 → 0,78), но повреждение уже наступило (76 %, «Стресс»)',
    actSeizure > 1.6 && S(w, 'neuron').activity < 0.85 && S(w, 'neuron').viability > 0.7 && S(w, 'neuron').viability < 0.85
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
      && w.log.some((e) => e.text.includes('Диазепам усилил GABA-торможение')),
    `activity ${actSeizure.toFixed(2)}→${S(w, 'neuron').activity.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);

  // Кокаин
  w = run({ add: [['neuron', 'cocaine', 20]], minutes: 10 });
  check('кокаин 20 мкМ возбуждает нейрон (активность 1,32) и запускает эксцитотоксичность: «Стресс», 30 минут → 8 %',
    S(w, 'neuron').activity > 1.2 && S(w, 'neuron').excitotox > 0.4 && S(w, 'neuron').viability < 0.8 && S(w, 'neuron').viability > 0.55
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Кокаин блокирует обратный захват моноаминов')),
    `activity=${S(w, 'neuron').activity.toFixed(2)}, ex=${S(w, 'neuron').excitotox.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'cocaine', 20]], minutes: 30 });
  check('кокаин 20 мкМ за 30 минут убивает нейрон', S(w, 'neuron').viability < 0.15 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Тяжёлое повреждение',
    `viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'cocaine', 20]], minutes: 15 });
  check('кокаин 20 мкМ в кардиомиоците: ЧСС 102, сократимость 127 %, аритмогенный риск 0,33 — «Аритмия»',
    S(w, 'cardiomyocyte').hr > 95 && S(w, 'cardiomyocyte').contractility > 1.15 && S(w, 'cardiomyocyte').arrhythmia > 0.3
      && w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label === 'Аритмия'
      && w.getObject('cardiomyocyte').model.effects(S(w, 'cardiomyocyte')).some((x) => x.includes('Кокаин: симпатомиметик')),
    `HR=${S(w, 'cardiomyocyte').hr.toFixed(1)}, contr=${S(w, 'cardiomyocyte').contractility.toFixed(2)}, arr=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'cocaine', 20], ['cardiomyocyte', 'ethanol', 100]], minutes: 15 });
  check('этанол 100 мМ + кокаин 20 мкМ в кардиомиоците: аритмогенный риск 0,51, взаимодействие «Этанол + кокаин»',
    S(w, 'cardiomyocyte').arrhythmia > 0.45
      && w.getObject('cardiomyocyte').model.effects(S(w, 'cardiomyocyte')).some((x) => x.includes('Взаимодействие — Этанол + кокаин'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Этанол + кокаин') && e.level === 'danger'),
    `arr=${S(w, 'cardiomyocyte').arrhythmia.toFixed(2)}, статус=${w.getObject('cardiomyocyte').model.status(S(w, 'cardiomyocyte')).label}`);
  w = run({ add: [['hemodynamics', 'cocaine', 20]], minutes: 15 });
  const hemoCoc = { map: S(w, 'hemodynamics').map, hr: S(w, 'hemodynamics').hr };
  check('кокаин 20 мкМ в кровотоке: АД 105, ЧСС 74, статус «Кокаиновая гипертензия»',
    hemoCoc.map > 104 && hemoCoc.map < 108 && hemoCoc.hr > 72 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Кокаиновая гипертензия'
      && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('Кокаин') && x.includes('симпатомиметик')),
    `АД=${hemoCoc.map.toFixed(1)}, ЧСС=${hemoCoc.hr.toFixed(1)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = new World(); w.addChemical('hemodynamics', 'cocaine', 20);
  for (let i = 0; i < 60; i++) w.stepOnce(); // 15 мин
  w.addChemical('hemodynamics', 'propranolol', 1);
  for (let i = 0; i < 60; i++) w.stepOnce(); // 15 мин
  check('кокаин + пропранолол: ЧСС падает (74 → 62), но тонус сосудов растёт (1,30 → 1,82) и АД 105 → 111 — гипертензия сохраняется',
    S(w, 'hemodynamics').hr < 67 && S(w, 'hemodynamics').map > 108 && S(w, 'hemodynamics').tone > 1.6
      && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('Взаимодействие — Кокаин + пропранолол'))
      && w.log.some((e) => e.text.includes('Кокаин + β-блокатор: α₁-вазоконстрикция неоппонирована')),
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, ЧСС=${S(w, 'hemodynamics').hr.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  check('модификатор bbCoc = bb·coc > 0,8 для кокаина 20 мкМ + пропранолола 1 мкМ', interactionMods({ cocaine: 20, propranolol: 1 }).bbCoc > 0.8,
    `bbCoc=${interactionMods({ cocaine: 20, propranolol: 1 }).bbCoc.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'cocaine', 20], ['hemodynamics', 'ethanol', 100]], minutes: 15 });
  check('этанол 100 мМ + кокаин 20 мкМ в кровотоке: АД 80, сократимость 54 %, «Нарушение доставки O₂» и взаимодействие «Этанол + кокаин»',
    S(w, 'hemodynamics').map < 85 && S(w, 'hemodynamics').contractility < 0.65
      && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('Взаимодействие — Этанол + кокаин')),
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, contr=${S(w, 'hemodynamics').contractility.toFixed(2)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);

  // Дисульфирам
  w = run({ add: [['hepatocyte', 'ethanol', 20]], minutes: 20 });
  check('этанол 20 мМ без дисульфирама метаболизируется без накопления ацетальдегида (АЛДГ работает)', S(w, 'hepatocyte').acetaldehyde < 5 && S(w, 'hepatocyte').gsh > 0.95
    && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма', `acald=${Math.round(S(w, 'hepatocyte').acetaldehyde)}, GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'ethanol', 20], ['hepatocyte', 'disulfiram', 0.5]], minutes: 20 });
  check('дисульфирам 0,5 мкМ + этанол 20 мМ: ацетальдегид 744 мкМ, глутатион 51 %, жизнеспособность 22 % — «Тяжёлое повреждение»',
    S(w, 'hepatocyte').acetaldehyde > 500 && S(w, 'hepatocyte').gsh < 0.65 && S(w, 'hepatocyte').viability < 0.4
      && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Тяжёлое повреждение'
      && w.getObject('hepatocyte').model.effects(S(w, 'hepatocyte')).some((x) => x.includes('Взаимодействие — Этанол + дисульфирам'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Этанол + дисульфирам')),
    `acald=${Math.round(S(w, 'hepatocyte').acetaldehyde)}, GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}, viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'disulfiram', 2]], minutes: 20 });
  check('дисульфирам 2 мкМ без этанола безвреден для гепатоцита', S(w, 'hepatocyte').viability > 0.98 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма'
    && w.getObject('hepatocyte').model.effects(S(w, 'hepatocyte')).some((x) => x.includes('Дисульфирам блокирует альдегиддегидрогеназу')),
  `viab=${S(w, 'hepatocyte').viability.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'paracetamol', 5000]], minutes: 30 });
  check('парацетамол 5 мМ без защиты: «Отравление парацетамолом» (жизнеспособность 65 %, NAPQI 0,35)',
    S(w, 'hepatocyte').viability < 0.75 && S(w, 'hepatocyte').apapInjury > 0.25 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Отравление парацетамолом',
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, apapInjury=${S(w, 'hepatocyte').apapInjury.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'paracetamol', 5000], ['hepatocyte', 'disulfiram', 2]], minutes: 30 });
  check('дисульфирам 2 мкМ защищает гепатоцит от парацетамола 5 мМ (ингибирование CYP2E1): жизнеспособность 100 %, «Норма»',
    S(w, 'hepatocyte').viability > 0.98 && S(w, 'hepatocyte').apapInjury < 0.05 && S(w, 'hepatocyte').gsh > 0.35
      && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма'
      && w.getObject('hepatocyte').model.effects(S(w, 'hepatocyte')).some((x) => x.includes('Взаимодействие — Дисульфирам + парацетамол'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Дисульфирам + парацетамол')),
    `viab=${S(w, 'hepatocyte').viability.toFixed(2)}, apapInjury=${S(w, 'hepatocyte').apapInjury.toFixed(2)}, GSH=${S(w, 'hepatocyte').gsh.toFixed(2)}`);
}

console.log('— Щавелевая кислота, аммиак, гипохлорит, сероводород, серная кислота —');
{
  const { oxalateTox, cyanideBlock } = await import('../js/sim/cellKit.js');
  const { interactionMods } = await import('../js/sim/interactions.js');
  check('токсичность оксалата: 5 мМ — 77 %, с кальцием 10 мМ — 23 %; кальций осаждает оксалат',
    Math.abs(oxalateTox({ medium: { oxalic_acid: 5000 } }) - 0.769) < 0.005
      && Math.abs(oxalateTox({ medium: { oxalic_acid: 5000, calcium: 10000 } }) - 0.233) < 0.01,
    `без Ca=${oxalateTox({ medium: { oxalic_acid: 5000 } }).toFixed(3)}, с Ca=${oxalateTox({ medium: { oxalic_acid: 5000, calcium: 10000 } }).toFixed(3)}`);
  let w = run({ add: [['neuron', 'oxalic_acid', 5]], minutes: 15 });
  check('щавелевая кислота 5 мМ в нейроне: АТФ 50 %, pH 6,9, «Стресс», оксалатный флаг в журнале',
    S(w, 'neuron').atp < 0.6 && S(w, 'neuron').pH < 7.0 && S(w, 'neuron').pH > 6.8
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
      && w.log.some((e) => e.text.includes('Щавелевая кислота (оксалат) блокирует гликолиз')),
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}, pH=${S(w, 'neuron').pH.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['neuron', 'oxalic_acid', 5], ['neuron', 'calcium', 10]], minutes: 15 });
  check('кальций 10 мМ снимает блок гликолиза от оксалата: АТФ 100 %, «Норма», взаимодействие «Щавелевая кислота + кальций»',
    S(w, 'neuron').atp > 0.95 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Щавелевая кислота + кальций'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Щавелевая кислота + кальций')),
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  check('кальций не устраняет ацидоз щавелевой кислоты (pH остаётся 6,9)', S(w, 'neuron').pH < 7.0 && S(w, 'neuron').pH > 6.8, `pH=${S(w, 'neuron').pH.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'oxalic_acid', 5]], minutes: 15 });
  const hepOx = S(w, 'hepatocyte').atp;
  const wOxCa = run({ add: [['hepatocyte', 'oxalic_acid', 5], ['hepatocyte', 'calcium', 10]], minutes: 15 });
  check('оксалат в гепатоците снижает АТФ до 52 % («Стресс»), кальций возвращает 100 %', hepOx < 0.6 && S(wOxCa, 'hepatocyte').atp > 0.95
    && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Стресс' && wOxCa.getObject('hepatocyte').model.status(S(wOxCa, 'hepatocyte')).label === 'Норма',
  `АТФ ${hepOx.toFixed(2)}→${S(wOxCa, 'hepatocyte').atp.toFixed(2)}`);
  w = run({ add: [['cardiomyocyte', 'oxalic_acid', 5]], minutes: 15 });
  const cOx = { atp: S(w, 'cardiomyocyte').atp, contr: S(w, 'cardiomyocyte').contractility };
  const wOxCaC = run({ add: [['cardiomyocyte', 'oxalic_acid', 5], ['cardiomyocyte', 'calcium', 10]], minutes: 15 });
  check('оксалат в кардиомиоците: АТФ 65 %, сократимость 81 %; с кальцием — АТФ 100 %, сократимость 96 %',
    cOx.atp < 0.7 && cOx.contr < 0.86 && S(wOxCaC, 'cardiomyocyte').atp > 0.95 && S(wOxCaC, 'cardiomyocyte').contractility > 0.92,
    `АТФ ${cOx.atp.toFixed(2)}→${S(wOxCaC, 'cardiomyocyte').atp.toFixed(2)}, сократимость ${cOx.contr.toFixed(2)}→${S(wOxCaC, 'cardiomyocyte').contractility.toFixed(2)}`);
  w = run({ add: [['erythrocyte', 'oxalic_acid', 5]], minutes: 30 });
  check('оксалат снижает АТФ эритроцита (46 %)', S(w, 'erythrocyte').atp < 0.52, `АТФ=${S(w, 'erythrocyte').atp.toFixed(2)}`);

  // Аммиак
  w = run({ add: [['neuron', 'ammonia', 5000]], minutes: 15 });
  check('аммиак 5000 мкМ в нейроне: АТФ 67 %, ROS 0,23, статус «Аммиачная интоксикация»',
    S(w, 'neuron').atp < 0.72 && S(w, 'neuron').atp > 0.6 && S(w, 'neuron').ros > 0.18
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Аммиачная интоксикация'
      && w.log.some((e) => e.text.includes('Аммиак 5000 мкМ: истощение')),
    `АТФ=${S(w, 'neuron').atp.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}, статус=${w.getObject('neuron').model.status(S(w, 'neuron')).label}`);
  w = run({ add: [['hepatocyte', 'ammonia', 5000]], minutes: 10 });
  const nh10 = S(w, 'hepatocyte').medium.ammonia;
  const wNH20 = run({ add: [['hepatocyte', 'ammonia', 5000]], minutes: 20 });
  check('печень обезвреживает аммиак: 5000 → 3033 мкМ за 10 минут и 1839 за 20, АТФ 100 %, «Норма»',
    nh10 > 2800 && nh10 < 3300 && S(wNH20, 'hepatocyte').medium.ammonia < 2100 && S(wNH20, 'hepatocyte').medium.ammonia < nh10
      && S(w, 'hepatocyte').atp > 0.95 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Норма',
    `NH3 10 мин=${Math.round(nh10)}, 20 мин=${Math.round(S(wNH20, 'hepatocyte').medium.ammonia)}`);

  // Гипохлорит и хлорамины
  w = run({ add: [['neuron', 'hypochlorite', 500]], minutes: 15 });
  check('гипохлорит 500 мкМ в нейроне: ROS 0,69, жизнеспособность 78 %, «Стресс»', S(w, 'neuron').ros > 0.6 && S(w, 'neuron').viability < 0.85
    && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
    && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Гипохлорит')),
  `ROS=${S(w, 'neuron').ros.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  const wHypo10 = run({ add: [['neuron', 'hypochlorite', 500]], minutes: 10 });
  w = run({ add: [['neuron', 'ammonia', 2000], ['neuron', 'hypochlorite', 500]], minutes: 10 });
  check('аммиак 2000 мкМ + гипохлорит 500 мкМ: хлорамины усиливают ROS (1,19 против 0,55 у одного гипохлорита)',
    S(w, 'neuron').ros > 1.0 && S(w, 'neuron').ros > S(wHypo10, 'neuron').ros + 0.4
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Аммиак + гипохлорит'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Аммиак + гипохлорит') && e.level === 'danger'),
    `ROS ${S(wHypo10, 'neuron').ros.toFixed(2)}→${S(w, 'neuron').ros.toFixed(2)}`);
  check('модификатор chloram > 0,5 для аммиака 2000 мкМ + гипохлорита 500 мкМ', interactionMods({ ammonia: 2000, hypochlorite: 500 }).chloram > 0.5,
    `chloram=${interactionMods({ ammonia: 2000, hypochlorite: 500 }).chloram.toFixed(2)}`);
  w = run({ add: [['bacteria', 'hypochlorite', 50]], minutes: 30 });
  check('гипохлорит 50 мкМ повреждает E. coli (жизнеспособность 77 %, «Повреждение клеток»)', S(w, 'bacteria').viability < 0.85 && S(w, 'bacteria').viability > 0.6
    && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Повреждение клеток', `viab=${S(w, 'bacteria').viability.toFixed(2)}`);
  w = run({ add: [['bacteria', 'hypochlorite', 500]], minutes: 30 });
  check('гипохлорит 500 мкМ — дезинфекция: за 30 минут гибнет 88 % популяции («Гибель популяции»)',
    S(w, 'bacteria').viability < 0.2 && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Гибель популяции'
      && w.log.some((e) => e.text.includes('Гипохлорит окисляет белки и липиды бактерии')),
    `viab=${S(w, 'bacteria').viability.toFixed(2)}, статус=${w.getObject('bacteria').model.status(S(w, 'bacteria')).label}`);
  w = run({ add: [['bacteria', 'hypochlorite', 500]], minutes: 60 });
  check('к 60-й минуте гипохлорит 500 мкМ лизирует популяцию полностью', S(w, 'bacteria').viability === 0 && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Популяция лизирована',
    `viab=${S(w, 'bacteria').viability.toFixed(2)}`);

  // Сероводород
  const cbH2S = cyanideBlock({ hydrogen_sulfide: 20 }), cbCN = cyanideBlock({ cyanide: 20 }), cbBoth = cyanideBlock({ cyanide: 20, hydrogen_sulfide: 20 });
  check('блокада дыхательной цепи: H₂S 20 мкМ ≈ 62 %, CN 20 мкМ ≈ 75 %, вместе ≈ 84 % (суммирование)',
    Math.abs(cbH2S - 0.619) < 0.02 && Math.abs(cbCN - 0.75) < 0.02 && Math.abs(cbBoth - 0.841) < 0.02 && cbBoth > cbCN + 0.08,
    `H₂S=${cbH2S.toFixed(3)}, CN=${cbCN.toFixed(3)}, CN+H₂S=${cbBoth.toFixed(3)}`);
  w = run({ add: [['neuron', 'hydrogen_sulfide', 20]], minutes: 10 });
  check('сероводород 20 мкМ в нейроне: блокада дыхательной цепи 61 %, АТФ 59 %, «Стресс», подпись «Сероводород»',
    S(w, 'neuron').cnBlock > 0.55 && S(w, 'neuron').atp < 0.65
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Стресс'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Сероводород ингибирует комплекс IV'))
      && w.log.some((e) => e.text.includes('Сероводород блокирует цитохром-c-оксидазу')),
    `cnBlock=${S(w, 'neuron').cnBlock.toFixed(2)}, АТФ=${S(w, 'neuron').atp.toFixed(2)}`);
  const wCNonly = run({ add: [['neuron', 'cyanide', 20]], minutes: 10 });
  w = run({ add: [['neuron', 'cyanide', 20], ['neuron', 'hydrogen_sulfide', 20]], minutes: 10 });
  check('цианид 20 мкМ + сероводород 20 мкМ: блокада 84 % против 75 %, АТФ 30 % против 41 % — взаимодействие «Цианид + сероводород»',
    S(w, 'neuron').cnBlock > S(wCNonly, 'neuron').cnBlock + 0.05 && S(w, 'neuron').atp < S(wCNonly, 'neuron').atp - 0.05
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Цианид + сероводород'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Цианид + сероводород')),
    `cnBlock ${S(wCNonly, 'neuron').cnBlock.toFixed(2)}→${S(w, 'neuron').cnBlock.toFixed(2)}, АТФ ${S(wCNonly, 'neuron').atp.toFixed(2)}→${S(w, 'neuron').atp.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'hydrogen_sulfide', 0.3]], minutes: 10 });
  check('сероводород 0,3 мкМ в кровотоке — газотрансмиттер: АД 87 мм рт. ст., тонус 0,92, «Норма»',
    S(w, 'hemodynamics').map < 89 && S(w, 'hemodynamics').map > 84 && S(w, 'hemodynamics').tone < 0.95
      && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма'
      && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('Сероводород H₂S')),
    `АД=${S(w, 'hemodynamics').map.toFixed(1)}, тонус=${S(w, 'hemodynamics').tone.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'hydrogen_sulfide', 100]], minutes: 10 });
  check('сероводород 100 мкМ в кровотоке: АД 68 мм рт. ст., лактат 1,06 мМ — «Гипотензия»', S(w, 'hemodynamics').map < 70 && S(w, 'hemodynamics').lactate > 0.95
    && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия',
  `АД=${S(w, 'hemodynamics').map.toFixed(1)}, лактат=${S(w, 'hemodynamics').lactate.toFixed(2)}, статус=${w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label}`);
  w = run({ add: [['hepatocyte', 'hydrogen_sulfide', 20]], minutes: 15 });
  check('сероводород 20 мкМ в гепатоците: АТФ 62 %, «Стресс»', S(w, 'hepatocyte').atp < 0.66 && w.getObject('hepatocyte').model.status(S(w, 'hepatocyte')).label === 'Стресс',
    `АТФ=${S(w, 'hepatocyte').atp.toFixed(2)}`);
  w = run({ add: [['bacteria', 'hydrogen_sulfide', 20]], minutes: 60 });
  check('сероводород 20 мкМ угнетает дыхание E. coli: АТФ 54 %, статус «Дыхание заблокировано»', S(w, 'bacteria').atp < 0.6
    && w.getObject('bacteria').model.status(S(w, 'bacteria')).label === 'Дыхание заблокировано'
    && w.getObject('bacteria').model.effects(S(w, 'bacteria')).some((x) => x.includes('Сероводород блокирует цитохромоксидазу')),
  `АТФ=${S(w, 'bacteria').atp.toFixed(2)}, статус=${w.getObject('bacteria').model.status(S(w, 'bacteria')).label}`);

  // Серная кислота
  w = run({ add: [['neuron', 'sulfuric_acid', 10]], minutes: 10 });
  check('серная кислота 10 мМ в нейроне: pH 5,73, жизнеспособность 57 %, «Тяжёлое повреждение»',
    S(w, 'neuron').pH < 6.0 && S(w, 'neuron').pH > 5.5 && S(w, 'neuron').viability < 0.7
      && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Тяжёлое повреждение'
      && w.log.some((e) => e.text.includes('Ацидоз среды')),
    `pH=${S(w, 'neuron').pH.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'sulfuric_acid', 10], ['neuron', 'bicarbonate', 20]], minutes: 10 });
  check('гидрокарбонат 20 мМ нейтрализует 2 H⁺ серной кислоты: pH 7,4, «Норма», взаимодействие «Серная кислота + гидрокарбонат»',
    S(w, 'neuron').pH > 7.3 && S(w, 'neuron').viability > 0.95 && w.getObject('neuron').model.status(S(w, 'neuron')).label === 'Норма'
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Серная кислота + гидрокарбонат'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Серная кислота + гидрокарбонат')),
    `pH=${S(w, 'neuron').pH.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'sulfuric_acid', 10]], minutes: 10 });
  check('серная кислота 10 мМ в кровотоке: pH 6,6, АД 67 мм рт. ст. — «Гипотензия»', S(w, 'hemodynamics').pH < 6.8 && S(w, 'hemodynamics').map < 72
    && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Гипотензия',
  `pH=${S(w, 'hemodynamics').pH.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(1)}`);
  w = run({ add: [['hemodynamics', 'sulfuric_acid', 10], ['hemodynamics', 'bicarbonate', 20]], minutes: 10 });
  check('гидрокарбонат 20 мМ в кровотоке снимает ацидоз от серной кислоты: pH 7,4, АД 90, «Норма»',
    S(w, 'hemodynamics').pH > 7.3 && S(w, 'hemodynamics').map > 87 && w.getObject('hemodynamics').model.status(S(w, 'hemodynamics')).label === 'Норма'
      && w.getObject('hemodynamics').model.effects(S(w, 'hemodynamics')).some((x) => x.includes('Взаимодействие — Серная кислота + гидрокарбонат')),
    `pH=${S(w, 'hemodynamics').pH.toFixed(2)}, АД=${S(w, 'hemodynamics').map.toFixed(1)}`);
  w = run({ add: [['water', 'sulfuric_acid', 10]], minutes: 10 });
  check('серная кислота 10 мМ в водоёме: pH 1,73, качество 28 из 100 — «Критическое загрязнение»',
    S(w, 'water').pH < 2.5 && S(w, 'water').quality < 35 && w.getObject('water').model.status(S(w, 'water')).label === 'Критическое загрязнение',
    `pH=${S(w, 'water').pH.toFixed(2)}, качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'oxalic_acid', 3]], minutes: 10 });
  check('щавелевая кислота 3 мМ закисляет воду до pH 2,3 (качество 26 из 100, «Критическое загрязнение»)',
    S(w, 'water').pH < 3 && S(w, 'water').quality < 30 && w.getObject('water').model.status(S(w, 'water')).label === 'Критическое загрязнение',
    `pH=${S(w, 'water').pH.toFixed(2)}, качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'sulfuric_acid', 10]], minutes: 10 });
  check('серная кислота 10 мМ подкисляет почву (pH 6,1) и снижает качество до 88 из 100', S(w, 'soil').pH < 6.2 && S(w, 'soil').quality < 92
    && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Серная кислота')),
  `pH=${S(w, 'soil').pH.toFixed(2)}, качество=${S(w, 'soil').quality.toFixed(1)}`);
}

console.log('— Серебро и хромат: тяжёлые металлы с антагонистами —');
{
  const { heavyMetalEq } = await import('../js/sim/cellKit.js');
  check('эквиваленты: Ag 10 → 9 мкМ Cd, с NaCl 10 мМ → 1,5; Cr 20 → 24, с витамином C 2 мМ → 6,65',
    Math.abs(heavyMetalEq({ silver: 10 }) - 9) < 1e-9 && Math.abs(heavyMetalEq({ silver: 10, nacl: 10000 }) - 1.5) < 1e-9
      && Math.abs(heavyMetalEq({ chromium: 20 }) - 24) < 1e-9 && Math.abs(heavyMetalEq({ chromium: 20, vitamin_c: 2000 }) - 6.648) < 0.01,
    `Ag=${heavyMetalEq({ silver: 10 })}, Ag+NaCl=${heavyMetalEq({ silver: 10, nacl: 10000 })}, Cr=${heavyMetalEq({ chromium: 20 })}, Cr+VitC=${heavyMetalEq({ chromium: 20, vitamin_c: 2000 }).toFixed(2)}`);
  let w = run({ add: [['neuron', 'silver', 20]], minutes: 60 });
  check('серебро 20 мкМ за час истощает глутатион нейрона (67 %) и повышает ROS', S(w, 'neuron').gsh < 0.72 && S(w, 'neuron').gsh > 0.6 && S(w, 'neuron').ros > 0.1
    && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Серебро Ag⁺')),
  `GSH=${S(w, 'neuron').gsh.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  w = run({ add: [['neuron', 'silver', 20], ['neuron', 'nacl', 20]], minutes: 60 });
  check('хлорид натрия 20 мМ осаждает серебро в AgCl: глутатион 96 %, взаимодействие «Серебро + хлорид натрия»',
    S(w, 'neuron').gsh > 0.9 && S(w, 'neuron').viability > 0.95
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Серебро + хлорид натрия'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Серебро + хлорид натрия')),
    `GSH=${S(w, 'neuron').gsh.toFixed(2)}, viab=${S(w, 'neuron').viability.toFixed(2)}`);
  w = run({ add: [['neuron', 'silver', 20], ['neuron', 'dmsa', 200]], minutes: 60 });
  check('DMSA 200 мкМ хелатирует серебро: глутатион 83 % против 67 % без хелатора', S(w, 'neuron').gsh > 0.78
    && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('DMSA хелатирует Ag⁺')), `GSH=${S(w, 'neuron').gsh.toFixed(2)}`);
  w = run({ add: [['neuron', 'chromium', 40]], minutes: 60 });
  check('хромат Cr(VI) 40 мкМ за час: глутатион 40 %, ROS 0,28', S(w, 'neuron').gsh < 0.45 && S(w, 'neuron').gsh > 0.35 && S(w, 'neuron').ros > 0.24
    && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Хромат Cr(VI)')),
  `GSH=${S(w, 'neuron').gsh.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  w = run({ add: [['neuron', 'chromium', 40], ['neuron', 'vitamin_c', 2]], minutes: 60 });
  check('витамин C 2 мМ восстанавливает Cr(VI) до Cr(III): глутатион 84 %, ROS 0,07, взаимодействие «Хромат + витамин C»',
    S(w, 'neuron').gsh > 0.8 && S(w, 'neuron').ros < 0.1
      && w.getObject('neuron').model.effects(S(w, 'neuron')).some((x) => x.includes('Взаимодействие — Хромат + витамин C'))
      && w.log.some((e) => e.text.includes('Взаимодействие — Хромат + витамин C')),
    `GSH=${S(w, 'neuron').gsh.toFixed(2)}, ROS=${S(w, 'neuron').ros.toFixed(2)}`);
  w = run({ add: [['water', 'silver', 5]], minutes: 10 });
  const wAg = { q: S(w, 'water').quality, log: w.log.some((e) => e.text.includes('Серебро')) };
  const wCr = run({ add: [['water', 'chromium', 20]], minutes: 10 });
  check('серебро 5 мкМ (качество воды 94) и хромат 20 мкМ (75) — загрязнители воды с предупреждениями',
    wAg.q < 96 && wAg.q > 90 && wAg.log && S(wCr, 'water').quality < 78 && S(wCr, 'water').quality > 70 && wCr.log.some((e) => e.text.includes('Хромат')),
    `Ag=${wAg.q.toFixed(1)}, Cr=${S(wCr, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'silver', 5]], minutes: 10 });
  const sAg = S(w, 'soil').quality;
  const sCr = run({ add: [['soil', 'chromium', 20]], minutes: 10 });
  check('серебро и хромат снижают качество почвы и описываются в механизмах', sAg < 99 && sAg > 95 && S(sCr, 'soil').quality < 90 && S(sCr, 'soil').quality > 84
    && w.getObject('soil').model.effects(S(w, 'soil')).some((x) => x.includes('Серебро')) && sCr.getObject('soil').model.effects(S(sCr, 'soil')).some((x) => x.includes('Хромат')),
  `Ag=${sAg.toFixed(1)}, Cr=${S(sCr, 'soil').quality.toFixed(1)}`);

  // Вода и почва для остальных новых веществ
  w = run({ add: [['water', 'strychnine', 5]], minutes: 10 });
  check('стрихнин 5 мкМ в воде: качество 92,5, danger-предупреждение', S(w, 'water').quality < 94 && S(w, 'water').quality > 90
    && w.log.some((e) => e.text.includes('Стрихнин') && e.level === 'danger'), `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'cocaine', 5]], minutes: 10 });
  check('кокаин 5 мкМ в воде: качество 95 и предупреждение', S(w, 'water').quality < 96.5 && S(w, 'water').quality > 92
    && w.log.some((e) => e.text.includes('Кокаин')), `качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'hypochlorite', 500]], minutes: 10 });
  check('гипохлорит 500 мкМ в воде: расходуется (409 мкМ), качество 91, флаг дезинфектанта',
    (S(w, 'water').medium.hypochlorite || 0) < 430 && (S(w, 'water').medium.hypochlorite || 0) > 380 && S(w, 'water').quality < 94
      && w.log.some((e) => e.text.includes('Гипохлорит')) && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Гипохлорит')),
    `остаток=${(S(w, 'water').medium.hypochlorite || 0).toFixed(1)}, качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'ammonia', 2000]], minutes: 10 });
  check('аммиак 2000 мкМ в воде: нитрификация расходует O₂ (0,7 мг/л), нитрат 142 мкМ, качество 51, «Сильное загрязнение»',
    S(w, 'water').o2 * 0.032 < 2 && (S(w, 'water').medium.nitrate || 0) > 100 && S(w, 'water').quality < 56 && S(w, 'water').quality > 46
      && w.getObject('water').model.status(S(w, 'water')).label === 'Сильное загрязнение' && w.log.some((e) => e.text.includes('Аммиак')),
    `O₂=${(S(w, 'water').o2 * 0.032).toFixed(1)} мг/л, нитрат=${Math.round(S(w, 'water').medium.nitrate || 0)}, качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['water', 'hydrogen_sulfide', 50]], minutes: 10 });
  check('сероводород 50 мкМ в воде: окисляется с расходом O₂, качество 91, danger-предупреждение',
    S(w, 'water').o2 * 0.032 < 8.8 && S(w, 'water').quality < 94 && S(w, 'water').quality > 88
      && w.log.some((e) => e.text.includes('Сероводород') && e.level === 'danger')
      && w.getObject('water').model.effects(S(w, 'water')).some((x) => x.includes('Сероводород')),
    `O₂=${(S(w, 'water').o2 * 0.032).toFixed(1)} мг/л, качество=${S(w, 'water').quality.toFixed(1)}`);
  w = run({ add: [['soil', 'strychnine', 5]], minutes: 10 });
  const sStr = S(w, 'soil').quality;
  const sHypo = run({ add: [['soil', 'hypochlorite', 500]], minutes: 10 });
  const sNH = run({ add: [['soil', 'ammonia', 2000]], minutes: 10 });
  const sH2S = run({ add: [['soil', 'hydrogen_sulfide', 50]], minutes: 10 });
  check('почва: стрихнин 5 мкМ (97), гипохлорит 500 (92), аммиак 2000 (91), сероводород 50 (92) — качество снижается, есть пояснения',
    sStr < 98.5 && S(sHypo, 'soil').quality < 94 && S(sNH, 'soil').quality < 93 && S(sH2S, 'soil').quality < 94
      && sHypo.log.some((e) => e.text.includes('Гипохлорит')) && sNH.log.some((e) => e.text.includes('Аммиак')) && sH2S.log.some((e) => e.text.includes('Сероводород')),
    `стрихнин=${sStr.toFixed(1)}, гипохлорит=${S(sHypo, 'soil').quality.toFixed(1)}, аммиак=${S(sNH, 'soil').quality.toFixed(1)}, H₂S=${S(sH2S, 'soil').quality.toFixed(1)}`);
}

console.log('— Новые сценарии: стрихнин/кокаин/дисульфирам и метаболические яды —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const runScenario = (id, track) => {
    const sc = SCENARIOS.find((x) => x.id === id);
    const w = new World();
    const pts = {};
    sc.steps.forEach((sd, i) => {
      if (sd.wait) { for (let k = 0; k < Math.round(sd.wait / 0.25); k++) w.stepOnce(); }
      else w.addChemical(sd.obj, sd.chem, sd.dose);
      if (track[i]) pts[track[i]] = { obj: sd.obj, s: structuredClone(w.getObject(sd.obj).state), status: w.getObject(sd.obj).model.status(w.getObject(sd.obj).state).label, effects: w.getObject(sd.obj).model.effects(w.getObject(sd.obj).state) };
    });
    return { sc, w, pts };
  };
  let { sc, pts } = runScenario('stimulants-convulsants', { 1: 'str', 3: 'strDz', 5: 'coc', 7: 'cocEth', 9: 'hemoCoc', 11: 'hemoBb', 14: 'dsf' });
  check('сценарий «Стрихнин, кокаин и дисульфирам»: судороги → диазепам, аритмия + этанол, кокаиновая гипертензия + β-блокатор, ацетальдегид',
    sc.steps.length === 15
      && pts.str.status === 'Судороги' && pts.str.s.activity > 1.6
      && pts.strDz.status === 'Стресс' && pts.strDz.s.activity < 0.85 && pts.strDz.s.viability < 0.85 && pts.strDz.effects.some((x) => x.includes('Стрихнин + диазепам'))
      && pts.coc.status === 'Аритмия' && pts.coc.s.hr > 95 && pts.coc.s.arrhythmia > 0.3
      && pts.cocEth.status === 'Аритмия' && pts.cocEth.s.arrhythmia > 0.45 && pts.cocEth.effects.some((x) => x.includes('Этанол + кокаин'))
      && pts.hemoCoc.status === 'Кокаиновая гипертензия' && pts.hemoCoc.s.map > 104 && pts.hemoCoc.s.hr > 72
      && pts.hemoBb.status === 'Кокаиновая гипертензия' && pts.hemoBb.s.map > 108 && pts.hemoBb.s.hr < 67 && pts.hemoBb.s.tone > 1.6 && pts.hemoBb.effects.some((x) => x.includes('Кокаин + пропранолол'))
      && pts.dsf.status === 'Тяжёлое повреждение' && pts.dsf.s.acetaldehyde > 500 && pts.dsf.s.viability < 0.35 && pts.dsf.effects.some((x) => x.includes('Этанол + дисульфирам')),
    `стрихнин: ${pts.str.status} (${pts.str.s.activity.toFixed(2)})→${pts.strDz.status} (${pts.strDz.s.activity.toFixed(2)}); кокаин: ${pts.coc.status} (${pts.coc.s.arrhythmia.toFixed(2)})→${pts.cocEth.status} (${pts.cocEth.s.arrhythmia.toFixed(2)}); АД ${pts.hemoCoc.s.map.toFixed(1)}→${pts.hemoBb.s.map.toFixed(1)} (ЧСС ${pts.hemoCoc.s.hr.toFixed(0)}→${pts.hemoBb.s.hr.toFixed(0)}); ацетальдегид ${Math.round(pts.dsf.s.acetaldehyde)}, viab ${pts.dsf.s.viability.toFixed(2)}`);
  ({ sc, pts } = runScenario('metabolic-toxins', { 1: 'nOx', 3: 'nCa', 5: 'nNH', 7: 'nCl', 9: 'hNH', 12: 'hApap', 14: 'hH2S', 16: 'bact', 18: 'wNH', 20: 'wH2SO4' }));
  check('сценарий «Щавелевая кислота, аммиак, хлорамины и сероводород»: оксалат → кальций, аммиак → печень, хлорамины, H₂S, гипохлорит, водоём',
    sc.steps.length === 21
      && pts.nOx.status === 'Стресс' && pts.nOx.s.atp < 0.6
      && pts.nCa.status === 'Норма' && pts.nCa.s.atp > 0.95 && pts.nCa.effects.some((x) => x.includes('Щавелевая кислота + кальций'))
      && pts.nNH.s.ros > 0.2
      && pts.nCl.status === 'Тяжёлое повреждение' && pts.nCl.s.ros > 1.0 && pts.nCl.s.viability < 0.6 && pts.nCl.effects.some((x) => x.includes('Аммиак + гипохлорит'))
      && pts.hNH.status === 'Норма' && pts.hNH.s.medium.ammonia < 3500 && pts.hNH.s.medium.ammonia > 2700
      && pts.hApap.status === 'Норма' && pts.hApap.s.viability > 0.98 && pts.hApap.s.apapInjury < 0.05 && pts.hApap.s.medium.ammonia < 800 && pts.hApap.effects.some((x) => x.includes('Дисульфирам + парацетамол'))
      && pts.hH2S.status === 'Стресс' && pts.hH2S.s.atp < 0.65
      && pts.bact.status === 'Гибель популяции' && pts.bact.s.viability < 0.2
      && pts.wNH.status === 'Сильное загрязнение' && pts.wNH.s.o2 * 0.032 < 2 && (pts.wNH.s.medium.nitrate || 0) > 100
      && pts.wH2SO4.status === 'Критическое загрязнение' && pts.wH2SO4.s.pH < 2.5 && pts.wH2SO4.s.quality < 10,
    `нейрон: оксалат ${pts.nOx.status} (АТФ ${pts.nOx.s.atp.toFixed(2)})→${pts.nCa.status} (АТФ ${pts.nCa.s.atp.toFixed(2)}); аммиак ROS ${pts.nNH.s.ros.toFixed(2)}; хлорамины ${pts.nCl.status} (ROS ${pts.nCl.s.ros.toFixed(2)}, viab ${pts.nCl.s.viability.toFixed(2)}); печень NH₃ ${Math.round(pts.hNH.s.medium.ammonia)}→${Math.round(pts.hApap.s.medium.ammonia)}; H₂S ${pts.hH2S.status} (АТФ ${pts.hH2S.s.atp.toFixed(2)}); бактерии ${pts.bact.status} (${pts.bact.s.viability.toFixed(2)}); вода NH₃ ${pts.wNH.status} (O₂ ${(pts.wNH.s.o2 * 0.032).toFixed(1)} мг/л, NO₃ ${Math.round(pts.wNH.s.medium.nitrate || 0)}), H₂SO₄ pH ${pts.wH2SO4.s.pH.toFixed(2)}`);
}

console.log('— Молекулярный уровень: мембрана, ДНК, мишени, события —');
{
  const { molecularProfile } = await import('../js/sim/molecular.js');
  const { OBJECTS } = await import('../js/data/objects.js');
  const { CHEMICALS } = await import('../js/data/chemicals.js');
  const prof = (w, id) => molecularProfile(id, S(w, id));
  const w0 = new World();

  // Базовые профили всех 11 камер
  for (const def of OBJECTS) {
    const p = prof(w0, def.id);
    check(`молекулярный профиль «${def.id}» без веществ строится и содержит события`,
      Array.isArray(p.events) && p.events.length > 0 && p.events.every((e) => typeof e === 'string' && e.length > 3)
        && ((p.membrane && p.membrane.integrity === 1 && p.membrane.stress < 0.05) || (!p.membrane && p.env)),
      `events=${p.events.length}, membrane=${p.membrane ? p.membrane.integrity : 'env'}`);
  }
  let p = prof(w0, 'neuron');
  check('нейрон в норме: мембрана цела, ДНК цела, Na⁺-канал проводит Na⁺, глициновый рецептор тормозит',
    p.membrane.kind === 'cell' && p.dna.present && p.dna.damage === 0 && p.targets.length >= 2
      && p.targets.some((t) => t.id === 'NaV' && t.kind === 'channel' && t.flow > 0.05)
      && p.targets.some((t) => t.id === 'GlyR' && /Cl⁻/.test(t.ion)),
    p.targets.map((t) => t.id).join(','));
  p = prof(w0, 'erythrocyte');
  check('эритроцит: ДНК отсутствует (безъядерная клетка), мембрана и гемоглобин в норме',
    p.dna.present === false && p.dna.label.includes('эритроцит без ядра') && p.membrane.kind === 'erythrocyte'
      && p.targets.some((t) => t.id === 'Hb') && p.targets.some((t) => t.id === 'Band3'),
    `${p.dna.label}; targets=${p.targets.map((t) => t.id).join(',')}`);

  // Эритроцит: гемолиз и MetHb
  let w = run({ add: [['erythrocyte', 'h2o2', 5]], minutes: 40 });
  p = prof(w, 'erythrocyte');
  check('H₂O₂ 5 мМ в эритроците: гемолиз, мембрана повреждена (интегральность < 0.6), события описывают гемолиз',
    p.membrane.integrity < 0.6 && p.membrane.label.includes('Гемолиз') && p.events.some((e) => e.includes('Гемолиз')),
    `${p.membrane.label}, integrity=${p.membrane.integrity.toFixed(2)}`);
  w = run({ add: [['erythrocyte', 'nitrite', 300]], minutes: 30 });
  p = prof(w, 'erythrocyte');
  const hbNit = p.targets.find((t) => t.id === 'Hb');
  check('нитрит 300 мкМ: гемоглобин превращён в MetHb (45 %), редуктаза восстанавливает MetHb',
    hbNit && hbNit.note.includes('MetHb 45') && hbNit.blocked && p.targets.some((t) => t.id === 'Red'),
    hbNit ? hbNit.note : 'нет цели Hb');
  w = run({ add: [['erythrocyte', 'nitrite', 300], ['erythrocyte', 'methylene_blue', 5]], minutes: 30 });
  p = prof(w, 'erythrocyte');
  const redMb = p.targets.find((t) => t.id === 'Red');
  check('метиленовый синий 5 мкМ ускоряет восстановление MetHb (21 % против 45 %)',
    p.targets.find((t) => t.id === 'Hb').note.includes('MetHb 21') && redMb.ligand && redMb.ligand.label === 'MetB',
    `${p.targets.find((t) => t.id === 'Hb').note}, Red=${redMb && redMb.note}`);

  // Нейрон: ROS, тяжёлые металлы, стрихнин, параоксон, опиоид, ГАМК
  w = run({ add: [['neuron', 'h2o2', 1]], minutes: 30 });
  p = prof(w, 'neuron');
  check('H₂O₂ 1 мМ в нейроне: повреждение мембраны (интегральность 20 %), ROS-стресс и разрывы ДНК (55 %)',
    p.membrane.integrity < 0.3 && p.membrane.stress > 0.9 && p.dna.damage > 0.4 && p.dna.causes.includes('ROS')
      && p.events.some((e) => e.includes('ROS')),
    `integrity=${p.membrane.integrity.toFixed(2)}, dna=${p.dna.damage.toFixed(2)}, causes=${p.dna.causes.join(',')}`);
  w = run({ add: [['neuron', 'chromium', 40]], minutes: 60 });
  const dnaCr = prof(w, 'neuron').dna;
  const wCrC = run({ add: [['neuron', 'chromium', 40], ['neuron', 'vitamin_c', 2]], minutes: 60 });
  const dnaCrC = prof(wCrC, 'neuron').dna;
  check('хромат 40 мкМ повреждает ДНК нейрона (33 %, тяжёлые металлы), витамин C снижает повреждение до 14 %',
    dnaCr.damage > 0.25 && dnaCr.damage < 0.5 && dnaCr.causes.includes('тяжёлые металлы') && dnaCrC.damage < dnaCr.damage - 0.1,
    `Cr=${dnaCr.damage.toFixed(2)}, Cr+VitC=${dnaCrC.damage.toFixed(2)} (${dnaCrC.causes.join(',')})`);
  w = run({ add: [['neuron', 'strychnine', 5]], minutes: 3 });
  p = prof(w, 'neuron');
  const gly = p.targets.find((t) => t.id === 'GlyR');
  check('стрихнин 5 мкМ: глициновый рецептор заблокирован (95 %), мембрана повреждена эксцитотоксичностью, ДНК повреждена',
    gly && gly.blocked && gly.occ > 0.8 && gly.ligand && gly.ligand.label === 'Stry' && gly.flow < 0.1
      && p.membrane.label.includes('Эксцитотоксичность') && p.dna.damage > 0.1,
    `GlyR occ=${gly && gly.occ.toFixed(2)}, membrane=${p.membrane.label}, dna=${p.dna.damage.toFixed(2)}`);
  w = run({ add: [['neuron', 'strychnine', 5], ['neuron', 'diazepam', 5]], minutes: 10 });
  p = prof(w, 'neuron');
  const gaba = p.targets.find((t) => t.id === 'GABA');
  check('стрихнин + диазепам: появляется GABA_A-канал с Cl⁻-током (99 %), мембрана цела',
    gaba && gaba.occ > 0.8 && gaba.flow > 0.5 && gaba.ligand && gaba.ligand.label === 'Diaz' && p.membrane.integrity > 0.95,
    gaba ? `${gaba.note}, flow=${gaba.flow.toFixed(2)}, memb=${p.membrane.integrity.toFixed(2)}` : 'нет GABA');
  w = run({ add: [['neuron', 'paraxon', 0.5]], minutes: 20 });
  p = prof(w, 'neuron');
  const ache = p.targets.find((t) => t.id === 'AChE');
  check('параоксон 0,5 мкМ: ацетилхолинэстераза фосфорилирована (91 %), мембрана повреждена (57 %), ДНК: единичные разрывы',
    ache && ache.blocked && ache.occ > 0.8 && ache.ligand && ache.ligand.label === 'Prx' && !ache.antidote
      && p.membrane.integrity < 0.7 && p.dna.damage > 0.1,
    `AChE=${ache && ache.occ.toFixed(2)}, memb=${p.membrane.integrity.toFixed(2)}, dna=${p.dna.damage.toFixed(2)}`);
  w = run({ add: [['neuron', 'paraxon', 0.5], ['neuron', 'pralidoxime', 100]], minutes: 20 });
  p = prof(w, 'neuron');
  const achePam = p.targets.find((t) => t.id === 'AChE');
  check('параоксон + пралидоксим: АХЭ реактивирована (блокада 11 %), появляется токен-антидот PAM, мембрана цела',
    achePam && achePam.occ < 0.2 && !achePam.blocked && achePam.antidote && achePam.antidote.label === 'PAM'
      && achePam.note.includes('реактивирована') && p.membrane.integrity > 0.95,
    achePam ? `${achePam.note}, occ=${achePam.occ.toFixed(2)}` : 'нет AChE');
  w = run({ add: [['neuron', 'morphine', 10]], minutes: 10 });
  const mor = prof(w, 'neuron').targets.find((t) => t.id === 'MOR');
  const wNal = run({ add: [['neuron', 'morphine', 10], ['neuron', 'naloxone', 2]], minutes: 10 });
  const morNal = prof(wNal, 'neuron').targets.find((t) => t.id === 'MOR');
  check('морфин занимает μ-опиоидный рецептор (100 %), налоксон вытесняет его (5 %) и подписывается как антагонист',
    mor && mor.occ > 0.9 && mor.ligand.label === 'Mor' && morNal && morNal.occ < 0.15 && morNal.ligand.label === 'Nal'
      && morNal.note.includes('налоксон вытеснил'),
    `Mor=${mor && mor.occ.toFixed(2)} → ${morNal && morNal.occ.toFixed(2)} (${morNal && morNal.ligand.label})`);

  // Бактерии: лизис стенки, AmpC, рибосома
  w = run({ add: [['bacteria', 'ampicillin', 10]], minutes: 25 });
  p = prof(w, 'bacteria');
  const pbp = p.targets.find((t) => t.id === 'PBP');
  check('ампициллин 10 мкМ: стенка и мембрана разрушены (лизис), ДНК фрагментирована, PBP заблокирован (86 %)',
    p.membrane.integrity < 0.1 && p.membrane.label.includes('Лизис') && p.membrane.wallDamage > 0.8 && p.dna.damage === 1
      && pbp && pbp.blocked && pbp.ligand.label === 'Amp' && p.events.some((e) => e.includes('лизис')),
    `${p.membrane.label}, wall=${p.membrane.wallDamage.toFixed(2)}, PBP=${pbp && pbp.occ.toFixed(2)}`);
  const wRes = new World();
  wRes.addChemical('bacteria', 'ampicillin', 0.5);
  for (let i = 0; i < 120; i++) wRes.stepOnce();
  wRes.addChemical('bacteria', 'ampicillin', 10);
  for (let i = 0; i < 100; i++) wRes.stepOnce();
  p = prof(wRes, 'bacteria');
  const ampC = p.targets.find((t) => t.id === 'AmpC');
  check('индуцированная культура: β-лактамаза AmpC активна (70 %) и гидролизует ампициллин, стенка цела',
    ampC && ampC.occ > 0.5 && ampC.flow > 0.5 && ampC.note.includes('гидролиз') && p.membrane.integrity > 0.9 && p.membrane.wallDamage < 0.2,
    ampC ? `${ampC.note}, стенка=${p.membrane.integrity.toFixed(2)}` : 'нет AmpC');
  w = run({ add: [['bacteria', 'doxycycline', 10]], minutes: 30 });
  p = prof(w, 'bacteria');
  const rib = p.targets.find((t) => t.id === 'Rib30S');
  check('доксициклин 10 мкМ: рибосома 30S заблокирована (91 %), поток синтеза белка остановлен, мембрана цела',
    rib && rib.blocked && rib.occ > 0.8 && rib.ligand.label === 'Doxy' && rib.flow < 0.15 && p.membrane.integrity > 0.95,
    rib ? `${rib.note}, flow=${rib.flow.toFixed(2)}` : 'нет 30S');

  // Печень, растение, иммунитет, гемодинамика
  w = run({ add: [['hepatocyte', 'ethanol', 20], ['hepatocyte', 'disulfiram', 0.5]], minutes: 20 });
  p = prof(w, 'hepatocyte');
  const adh = p.targets.find((t) => t.id === 'ADH');
  const aldh = p.targets.find((t) => t.id === 'ALDH');
  check('этанол + дисульфирам в гепатоците: АДГ работает, АЛДГ заблокирована (63 %), мембрана повреждена (22 %), ДНК повреждена',
    adh && adh.flow > 0.2 && aldh && aldh.blocked && aldh.occ > 0.5 && aldh.ligand.label === 'DSF' && aldh.flow < 0.35
      && p.membrane.integrity < 0.4 && p.dna.damage > 0.35,
    `ADH=${adh && adh.flow.toFixed(2)}, ALDH=${aldh && aldh.occ.toFixed(2)}/${aldh && aldh.flow.toFixed(2)}, memb=${p.membrane.integrity.toFixed(2)}`);
  w = run({ add: [['hepatocyte', 'paracetamol', 5000]], minutes: 30 });
  p = prof(w, 'hepatocyte');
  const cyp = p.targets.find((t) => t.id === 'CYP2E1');
  check('парацетамол 5 мМ: CYP2E1 превращает парацетамол в NAPQI, мембрана окислительно повреждена',
    cyp && cyp.flow > 0.08 && cyp.note.includes('NAPQI') && cyp.ligand.label === 'APAP' && p.membrane.integrity < 0.8,
    cyp ? `${cyp.note}, flow=${cyp.flow.toFixed(2)}` : 'нет CYP2E1');
  w = run({ add: [['plant', 'atrazine', 0.5]], minutes: 30 });
  p = prof(w, 'plant');
  const psii = p.targets.find((t) => t.id === 'PSII');
  check('атразин 0,5 мкМ: фотосистема II заблокирована (81 %), поток электронов упал, ДНК повреждена ROS',
    psii && psii.blocked && psii.occ > 0.7 && psii.flow < 0.35 && p.dna.damage > 0.3 && p.dna.causes.includes('ROS'),
    `PSII=${psii && psii.occ.toFixed(2)}, flow=${psii && psii.flow.toFixed(2)}, dna=${p.dna.damage.toFixed(2)}`);
  w = run({ add: [['immune', 'lps', 0.3]], minutes: 30 });
  p = prof(w, 'immune');
  const tlr = p.targets.find((t) => t.id === 'TLR4');
  check('ЛПС 0,3 мкМ в макрофаге: TLR4 занят (87 %), поток активации NF-κB растёт, ROS повреждает ДНК',
    tlr && tlr.occ > 0.8 && tlr.ligand.label === 'LPS' && tlr.flow > 0.5 && p.dna.damage > 0.08,
    `TLR4=${tlr && tlr.occ.toFixed(2)}, flow=${tlr && tlr.flow.toFixed(2)}, dna=${p.dna.damage.toFixed(2)}`);
  w = run({ add: [['hemodynamics', 'lps', 0.3]], minutes: 35 });
  p = prof(w, 'hemodynamics');
  check('ЛПС в кровотоке: эндотелий с повышенной проницаемостью (интегральность 84 %), M3-рецептор показывает NO',
    p.membrane.kind === 'vessel' && p.membrane.integrity < 0.9 && p.membrane.label.includes('проницаемость')
      && p.targets.some((t) => t.id === 'm3' && /NO/.test(t.note)),
    `${p.membrane.label}, integrity=${p.membrane.integrity.toFixed(2)}`);

  // Вода и почва
  w = run({ add: [['water', 'nitrite', 500], ['water', 'glucose', 5]], minutes: 10 });
  p = prof(w, 'water');
  check('водоём: химическая среда (pH, O₂, качество), нитрит в списке молекул, кислород падает, есть события',
    p.env && p.env.kind === 'water' && p.env.o2 < 1 && p.env.quality < 60 && p.env.pollutants.some((x) => x.label === 'NO₂⁻')
      && p.events.some((e) => e.includes('Кислород')),
    `O₂=${p.env && p.env.o2.toFixed(2)} мг/л, качество=${p.env && p.env.quality.toFixed(0)}, pollutants=${p.env && p.env.pollutants.map((x) => x.label).join(',')}`);
  w = run({ add: [['soil', 'cadmium', 50]], minutes: 10 });
  p = prof(w, 'soil');
  check('почва: гумус сорбирует кадмий (Kd 100 л/кг), подвижный Cd²⁺ в растворе и в списке молекул, есть события',
    p.env && p.env.kind === 'soil' && p.env.kd > 90 && p.env.cdDiss > 0.2 && p.env.pollutants.some((x) => x.label === 'Cd²⁺')
      && p.events.some((e) => e.includes('Kd')),
    `Kd=${p.env && p.env.kd.toFixed(0)}, Cd=${p.env && p.env.cdDiss.toFixed(2)}`);

  // Контракт: профиль не бросает исключений ни для одной камеры со всеми веществами сразу
  const wAll = new World();
  for (const c of CHEMICALS) {
    for (const def of OBJECTS) {
      if (c.id === 'water' || c.id === 'glucose') continue;
      wAll.addChemical(def.id, c.id, c.dose.def);
    }
  }
  for (let i = 0; i < 12; i++) wAll.stepOnce();
  let ok = true;
  const broken = [];
  for (const def of OBJECTS) {
    try {
      const pr = molecularProfile(def.id, S(wAll, def.id));
      if (!Array.isArray(pr.events) || !Array.isArray(pr.targets)) throw new Error('shape');
      for (const t of pr.targets) if (!Number.isFinite(t.occ) || !Number.isFinite(t.flow || 0)) throw new Error('target ' + t.id);
    } catch (e) {
      ok = false;
      broken.push(`${def.id}: ${e.message}`);
    }
  }
  check('молекулярный профиль всех 11 камер не бросает исключений со всеми веществами сразу', ok, broken.join('; '));
}

console.log('— Опыт на мышах (in vivo) —');
{
  const { simulateMouse, mouseConfig, mouseSubstances, OUTCOME_LABEL } = await import('../js/sim/mouse.js');
  const { CHEMICALS } = await import('../js/data/chemicals.js');
  const DEFAULTS = ['none', 'mild', 'moderate', 'severe', 'dead'];
  const missing = CHEMICALS.filter((c) => !mouseConfig(c.id));
  check('настройки опыта на мышах есть для всех 74 веществ; у 71 вещества индивидуальный профиль и LD50',
    missing.length === 0 && mouseSubstances().length === 71
      && CHEMICALS.every((c) => { const cfg = mouseConfig(c.id); return cfg.ld50 > 0 && cfg.lo < cfg.hi && cfg.def >= cfg.lo && cfg.def <= cfg.hi && cfg.ta > 0 && cfg.te > 0; }),
    `без настроек: ${missing.map((c) => c.id).join(',') || 'нет'}, профилей: ${mouseSubstances().length}`);

  let r = simulateMouse('ethanol', 3000, { minutes: 240 });
  check('этанол 3000 мг/кг (0,43 × LD50): умеренная интоксикация — атаксия, седация, брадипноэ, гипотермия, без гибели',
    r.outcome === 'moderate' && r.deathT === null && r.signs.includes('атаксия') && r.signs.includes('седация')
      && r.signs.includes('брадипноэ') && r.signs.includes('гипотермия') && r.summary.includes('Умеренная интоксикация'),
    `outcome=${r.outcomeLabel}, signs=${r.signs.join(',')}`);
  r = simulateMouse('ethanol', 9000, { minutes: 240 });
  const deadSample = r.samples.find((s) => !s.alive);
  check('этанол 9000 мг/кг (1,29 × LD50): гибель через 8 минут, после смерти ЧСС и ЧД равны нулю',
    r.outcome === 'dead' && r.deathT !== null && r.deathT > 0 && r.deathT < 20 && deadSample && deadSample.hr === 0 && deadSample.rr === 0
      && r.summary.includes('Гибель'),
    `deathT=${r.deathT}, outcome=${r.outcomeLabel}`);
  r = simulateMouse('diazepam', 2, { minutes: 240 });
  const rDzHigh = simulateMouse('diazepam', 15, { minutes: 240 });
  const rDzDead = simulateMouse('diazepam', 40, { minutes: 240 });
  check('диазепам: 2 мг/кг — лёгкая седация и атаксия, 15 мг/кг — тяжёлая с утратой рефлекса, 40 мг/кг (2 × LD50) — гибель',
    r.outcome === 'mild' && r.signs.includes('седация') && r.signs.includes('атаксия')
      && rDzHigh.outcome === 'severe' && rDzHigh.samples.some((s) => s.reflex < 0.3) && rDzDead.outcome === 'dead' && rDzDead.deathT < 25,
    `2: ${r.outcomeLabel}; 15: ${rDzHigh.outcomeLabel}; 40: ${rDzDead.outcomeLabel} (t=${rDzDead.deathT})`);
  r = simulateMouse('strychnine', 0.6, { minutes: 240 });
  const rStrDead = simulateMouse('strychnine', 2.4, { minutes: 240 });
  check('стрихнин 0,6 мг/кг — судороги и тремор (умеренная интоксикация); 2,4 мг/кг (2 × LD50) — гибель',
    (r.outcome === 'moderate' || r.outcome === 'severe') && r.signs.includes('судороги') && r.signs.includes('тремор')
      && rStrDead.outcome === 'dead' && rStrDead.deathT < 20,
    `0,6: ${r.outcomeLabel} (${r.signs.slice(0, 3).join(',')}); 2,4: ${rStrDead.outcomeLabel} (t=${rStrDead.deathT})`);
  r = simulateMouse('paraxon', 0.2, { minutes: 240 });
  const rParDead = simulateMouse('paraxon', 5, { minutes: 240 });
  const rParPeak = r.samples.reduce((a, b) => (b.E > a.E ? b : a), r.samples[0]);
  check('параоксон 0,2 мг/кг — холинергический синдром (слюнотечение, слезотечение, миоз, брадикардия); 5 мг/кг (2 × LD50) — гибель',
    r.signs.some((s) => s.startsWith('миоз')) && rParPeak.hr < 540
      && rParDead.outcome === 'dead' && rParDead.deathT < 25,
    `0,2: ${r.outcomeLabel} (${r.signs.slice(0, 4).join(',')}, hr=${Math.round(rParPeak.hr)}); 5: ${rParDead.outcomeLabel} (t=${rParDead.deathT})`);
  r = simulateMouse('cyanide', 1, { minutes: 240 });
  const rCnDead = simulateMouse('cyanide', 10, { minutes: 240 });
  check('цианид 1 мг/кг — одышка и цианоз; 10 мг/кг (2 × LD50) — быстрая гибель (до 15 минут)',
    r.signs.includes('одышка') && r.signs.includes('цианоз') && rCnDead.outcome === 'dead' && rCnDead.deathT < 15,
    `1: ${r.outcomeLabel} (${r.signs.slice(0, 4).join(',')}); 10: ${rCnDead.outcomeLabel} (t=${rCnDead.deathT})`);
  r = simulateMouse('insulin', 0.03, { minutes: 240 });
  check('инсулин 0,03 мг/кг — гипогликемический синдром: тремор, судороги, гипотермия',
    r.outcome === 'moderate' && r.signs.includes('судороги') && r.signs.includes('тремор') && r.signs.includes('гипотермия'),
    `outcome=${r.outcomeLabel}, signs=${r.signs.join(',')}`);
  r = simulateMouse('paracetamol', 150, { minutes: 240 });
  const early = r.samples.find((s) => s.t >= 4 && s.t <= 6);
  const peakP = r.samples.reduce((a, b) => (b.E > a.E ? b : a), r.samples[0]);
  check('парацетамол 150 мг/кг — латентная гепатотоксичность: в первые минуты мышь активна, затем взъерошенная шерсть, атаксия, гипотермия',
    r.outcome === 'moderate' && early && early.activity > 0.85 && peakP.E > 0.4 && r.signs.includes('взъерошенная шерсть')
      && r.signs.includes('атаксия') && r.signs.includes('гипотермия') && peakP.t > 40,
    `early act=${early && early.activity.toFixed(2)}, peak t=${peakP.t} E=${peakP.E.toFixed(2)}, signs=${r.signs.slice(0, 4).join(',')}`);
  r = simulateMouse('ttx', 0.006, { minutes: 240 });
  const rTtxDead = simulateMouse('ttx', 0.024, { minutes: 240 });
  const ttxPeak = r.samples.reduce((a, b) => (b.E > a.E ? b : a), r.samples[0]);
  check('тетродотоксин 0,006 мг/кг — паралич дыхания (ЧД < 80, рефлекс утрачен); 0,024 мг/кг (2 × LD50) — гибель до 15 минут',
    ttxPeak.rr < 80 && ttxPeak.reflex < 0.3 && rTtxDead.outcome === 'dead' && rTtxDead.deathT < 15,
    `rr=${Math.round(ttxPeak.rr)}, reflex=${ttxPeak.reflex}, 2×LD50 deathT=${rTtxDead.deathT}`);
  r = simulateMouse('lps', 6, { minutes: 240 });
  const rLpsDead = simulateMouse('lps', 16, { minutes: 240 });
  check('ЛПС 6 мг/кг — септический шок (гипотермия, одышка, цианоз, атаксия); 16 мг/кг (2 × LD50) — гибель',
    r.outcome === 'severe' && r.signs.includes('гипотермия') && r.signs.includes('одышка') && r.signs.includes('цианоз')
      && rLpsDead.outcome === 'dead' && rLpsDead.deathT < 100,
    `6: ${r.outcomeLabel} (${r.signs.slice(0, 4).join(',')}); 16: ${rLpsDead.outcomeLabel} (t=${rLpsDead.deathT})`);
  r = simulateMouse('histamine', 80, { minutes: 240 });
  const hPeak = r.samples.reduce((a, b) => (b.E > a.E ? b : a), r.samples[0]);
  check('гистамин 80 мг/кг — анафилактоидная реакция: одышка, цианоз, падение АД (55 против 95 мм рт. ст.)',
    r.outcome === 'severe' && r.signs.includes('одышка') && r.signs.includes('цианоз') && hPeak.map < 65 && r.signs.includes('гипотензия'),
    `outcome=${r.outcomeLabel}, MAP=${hPeak.map.toFixed(0)}, signs=${r.signs.slice(0, 4).join(',')}`);
  r = simulateMouse('vitamin_c', 50, { minutes: 240 });
  check('витамин C 50 мг/кг (0,01 × LD50) — без видимых эффектов; признаки отсутствуют', r.outcome === 'none' && r.signs.length === 0
    && r.summary.includes('Без видимых эффектов') && r.ld50Note.includes('LD50'), `outcome=${r.outcomeLabel}, signs=${r.signs.length}`);
  const order = ['ethanol', 'strychnine', 'cyanide'].map((id) => {
    const lo = simulateMouse(id, mouseConfig(id).ld50 * 0.05), hi = simulateMouse(id, mouseConfig(id).ld50 * 2);
    return DEFAULTS.indexOf(lo.outcome) < DEFAULTS.indexOf(hi.outcome) && hi.outcome === 'dead';
  });
  check('доза-эффект: рост дозы усиливает исход (0,05 × LD50 → мягче, 2 × LD50 → гибель) для этанола, стрихнина и цианида', order.every(Boolean),
    order.map((x, i) => `${['ethanol', 'strychnine', 'cyanide'][i]}:${x}`).join(' '));
  check('неизвестное вещество → null; огромная доза убивает быстро; все 74 вещества при своей дозе по умолчанию считаются без ошибок',
    simulateMouse('unknown', 10) === null && simulateMouse('strychnine', 1000).outcome === 'dead' && simulateMouse('strychnine', 1000).deathT < 10
      && CHEMICALS.every((c) => { const cfg = mouseConfig(c.id); const res = simulateMouse(c.id, cfg.def, { minutes: 240 }); return res && res.samples.length > 20 && DEFAULTS.includes(res.outcome) && typeof res.summary === 'string' && res.summary.length > 10; }),
  `strychnine 1000 мг/кг: deathT=${simulateMouse('strychnine', 1000).deathT}`);
  check('кинетика: экспозиция E(t) растёт к пику и спадает (этанол 3000 мг/кг), LD50-модель симметрична по дозе', (() => {
    const a = simulateMouse('ethanol', 3000, { minutes: 240 });
    const e0 = a.samples[0].E, ePeak = Math.max(...a.samples.map((s) => s.E)), eEnd = a.samples[a.samples.length - 1].E;
    const b = simulateMouse('ethanol', 6000, { minutes: 240 });
    return e0 === 0 && ePeak > 0.4 && ePeak < 0.5 && eEnd < ePeak * 0.6 && Math.abs(b.peakE - 2 * a.peakE) < 0.02;
  })(), '');
}

console.log('— Организм: фармакокинетика и фармакодинамика (PK/PD) —');
{
  const { simulatePk, pkConfig, PK_SUBSTANCES, PK_PATIENTS, PK_ROUTES } = await import('../js/sim/pk.js');
  const { CHEMICALS } = await import('../js/data/chemicals.js');
  const pk = (o) => simulatePk(o);

  check('PK-таблица: 21 вещество, все есть в справочнике; параметры положительны, дозы в диапазоне; 3 пути и 3 пресета пациента',
    PK_SUBSTANCES.length === 21 && Object.keys(PK_PATIENTS).length === 3 && Object.keys(PK_PATIENTS).join(',') === 'healthy,ckd,cirrhosis' && PK_ROUTES.length === 3
      && PK_SUBSTANCES.every((id) => {
        const c = pkConfig(id);
        return c && CHEMICALS.some((x) => x.id === id) && c.F > 0 && c.F <= 1 && c.ka > 0 && c.vd > 0 && c.cl > 0 && c.renal >= 0 && c.renal <= 1
          && c.lo < c.hi && c.def >= c.lo && c.def <= c.hi && c.toxic > 0 && (!c.range || (c.range[0] < c.range[1] && c.range[0] > 0)) && c.ec50 > 0;
      }),
    `веществ: ${PK_SUBSTANCES.length}, без конфигурации: ${PK_SUBSTANCES.filter((id) => !pkConfig(id)).join(',') || 'нет'}`);

  let r = pk({ chemId: 'paracetamol', dose: 20 });
  check('парацетамол 20 мг/кг внутрь: Cmax 12,5 мг/л через 1,3 ч, t½ 1,95 ч, AUC 54,6 — терапевтический диапазон, эффект 67 %',
    r.cmax > 11.5 && r.cmax < 13.5 && r.tmax > 1.0 && r.tmax < 1.6 && r.halfLife > 1.8 && r.halfLife < 2.2 && r.auc > 45 && r.auc < 65
      && r.verdict === 'therapeutic' && r.verdictLabel === 'Терапевтический диапазон' && r.peakEffect > 0.6 && r.peakEffect < 0.75
      && Math.abs(r.halfLife - Math.LN2 * r.cfg.vd / r.clEff) < 0.02 && r.summary.includes('Парацетамол') && r.summary.includes('Терапевтический диапазон'),
    `Cmax=${r.cmax.toFixed(2)}, tmax=${r.tmax.toFixed(2)}, t½=${r.halfLife.toFixed(2)}, AUC=${r.auc.toFixed(1)}, ${r.verdictLabel}, эффект=${(r.peakEffect * 100).toFixed(0)}%`);
  r = pk({ chemId: 'paracetamol', dose: 200 });
  check('парацетамол 200 мг/кг внутрь: Cmax 124,6 мг/л — токсическая концентрация (порог 100 мг/л)',
    r.cmax > 110 && r.verdict === 'toxic' && r.summary.includes('Токсическая концентрация'), `Cmax=${r.cmax.toFixed(1)}, ${r.verdictLabel}`);
  r = pk({ chemId: 'paracetamol', dose: 0.01 });
  check('парацетамол 0,01 мг/кг — ниже терапевтического диапазона, эффект 0 %', r.verdict === 'low' && r.peakEffect < 0.01 && r.cmax < 0.01,
    `Cmax=${r.cmax.toFixed(4)}, эффект=${(r.peakEffect * 100).toFixed(0)}%`);
  const pOral = pk({ chemId: 'paracetamol', dose: 20 });
  const pIv = pk({ chemId: 'paracetamol', dose: 20, route: 'iv' });
  const pIm = pk({ chemId: 'paracetamol', dose: 20, route: 'im' });
  check('пути введения: в/в — Cmax 22,2 сразу (F = 100 %, выше «высокого» диапазона); в/м — F 90 %, медленнее всасывание (Tmax 1,7 ч против 1,3 ч внутрь)',
    pIv.cmax > pOral.cmax * 1.5 && pIv.tmax < 0.05 && Math.abs(pIv.fRoute - 1) < 1e-9 && pIv.verdict === 'high'
      && Math.abs(pIm.fRoute - 0.9) < 1e-9 && pIm.tmax > pOral.tmax + 0.25 && pIm.cmax < pOral.cmax && pIm.auc > pOral.auc * 0.9,
    `Cmax внутрь ${pOral.cmax.toFixed(1)}, в/в ${pIv.cmax.toFixed(1)}, в/м ${pIm.cmax.toFixed(1)}; Tmax в/м ${pIm.tmax.toFixed(2)} ч`);

  // Морфин: первое прохождение и цирроз
  const mOral = pk({ chemId: 'morphine', dose: 0.3 });
  const mIv = pk({ chemId: 'morphine', dose: 0.3, route: 'iv' });
  const mCirr = pk({ chemId: 'morphine', dose: 0.3, presetId: 'cirrhosis' });
  const mCirrIv = pk({ chemId: 'morphine', dose: 0.3, route: 'iv', presetId: 'cirrhosis' });
  check('морфин 0,3 мг/кг: внутрь F 30 % — Cmax 0,014 (ниже диапазона); в/в — 0,086 (терапевтический); при циррозе F растёт до 68 %, Cmax 0,039, t½ 2,0 → 4,4 ч',
    Math.abs(mOral.fRoute - 0.3) < 1e-9 && mOral.verdict === 'low' && mIv.verdict === 'therapeutic'
      && mCirr.fRoute > 0.65 && mCirr.cmax > mOral.cmax * 2.5 && mCirr.verdict === 'therapeutic'
      && mCirr.halfLife > mOral.halfLife * 2 && Math.abs(mCirrIv.cmax - mIv.cmax) < 1e-6 && mCirrIv.halfLife > mIv.halfLife * 2,
    `Cmax внутрь ${mOral.cmax.toFixed(3)} → цирроз ${mCirr.cmax.toFixed(3)}; F ${mOral.fRoute.toFixed(2)} → ${mCirr.fRoute.toFixed(2)}; t½ ${mOral.halfLife.toFixed(2)} → ${mCirr.halfLife.toFixed(2)} ч`);

  // Дигоксин: ХБП и повторные дозы
  const dH = pk({ chemId: 'digoxin', dose: 0.015, intervalH: 24, durationH: 48 });
  const dC = pk({ chemId: 'digoxin', dose: 0.015, intervalH: 24, durationH: 48, presetId: 'ckd' });
  check('дигоксин 0,015 мг/кг каждые 24 ч, 48 ч (2 дозы): у здорового Cmax 0,0022 — выше диапазона; при ХБП клиренс 0,087 против 0,16, t½ 30 → 56 ч, Cmax 0,0030 — токсическая концентрация',
    dH.doseTimes.length === 2 && dH.verdict === 'high' && dC.verdict === 'toxic' && dC.cmax > dH.cmax * 1.25
      && dC.halfLife > dH.halfLife * 1.7 && Math.abs(dC.clEff / dH.clEff - (0.7 * 0.35 + 0.3)) < 0.01
      && dC.auc > dH.auc * 1.3 && dC.summary.includes('2 дозы каждые 24 ч') && dC.summary.includes('ХБП'),
    `Cmax ${dH.cmax.toFixed(4)}→${dC.cmax.toFixed(4)}, t½ ${dH.halfLife.toFixed(1)}→${dC.halfLife.toFixed(1)} ч, CL ${dH.clEff.toFixed(3)}→${dC.clEff.toFixed(3)}`);
  // Метформин: почечный клиренс 98 %, цирроз не влияет
  const metH = pk({ chemId: 'metformin', dose: 10 });
  const metC = pk({ chemId: 'metformin', dose: 10, presetId: 'cirrhosis' });
  const metK = pk({ chemId: 'metformin', dose: 10, presetId: 'ckd' });
  check('метформин 10 мг/кг (98 % выводится почками): цирроз почти не меняет Cmax и t½, а ХБП повышает t½ с 3,8 до 10,4 ч и Cmax в 1,8 раза',
    Math.abs(metC.cmax - metH.cmax) < 0.05 && Math.abs(metC.halfLife - metH.halfLife) < 0.15
      && metK.halfLife > metH.halfLife * 2.4 && metK.cmax > metH.cmax * 1.7 && metK.verdict === 'therapeutic',
    `Cmax ${metH.cmax.toFixed(2)} / цирроз ${metC.cmax.toFixed(2)} / ХБП ${metK.cmax.toFixed(2)}; t½ ${metH.halfLife.toFixed(1)} / ${metC.halfLife.toFixed(1)} / ${metK.halfLife.toFixed(1)} ч`);
  const furH = pk({ chemId: 'furosemide', dose: 0.5 });
  const furK = pk({ chemId: 'furosemide', dose: 0.5, presetId: 'ckd' });
  check('фуросемид (70 % почечной экскреции): при ХБП клиренс падает с 0,06 до 0,033 л/ч/кг, t½ растёт с 1,7 до 3,2 ч', furK.clEff < furH.clEff * 0.7 && furK.halfLife > furH.halfLife * 1.6,
    `CL ${furH.clEff.toFixed(3)}→${furK.clEff.toFixed(3)}, t½ ${furH.halfLife.toFixed(2)}→${furK.halfLife.toFixed(2)} ч`);

  // Повторные дозы и накопление
  const single = pk({ chemId: 'paracetamol', dose: 10 });
  const multi = pk({ chemId: 'paracetamol', dose: 10, intervalH: 4, durationH: 24 });
  check('повторные дозы: 10 мг/кг каждые 4 ч, 24 ч → 6 доз, Cmax 8,9 против 6,2 у однократной, AUC в 5,6 раза больше (накопление)',
    multi.doseTimes.length === 6 && multi.doseTimes[0] === 0 && multi.doseTimes[5] === 20 && multi.cmax > single.cmax * 1.3 && multi.auc > single.auc * 5 && multi.tmax > 20,
    `доз=${multi.doseTimes.length}; Cmax ${single.cmax.toFixed(2)}→${multi.cmax.toFixed(2)}; AUC ${single.auc.toFixed(1)}→${multi.auc.toFixed(1)}`);

  // Токсины и вердикты
  r = pk({ chemId: 'paraxon', dose: 0.01 });
  const rLow = pk({ chemId: 'paraxon', dose: 0.0001 });
  check('параоксон 0,01 мг/кг внутрь — токсическая концентрация (0,0031 против порога 0,002 мг/л, эффект 80 %); 0,0001 мг/кг — «Ниже токсической концентрации»',
    r.verdict === 'toxic' && r.cmax > 0.002 && r.peakEffect > 0.7 && rLow.verdict === 'low' && rLow.verdictLabel === 'Ниже токсической концентрации' && rLow.peakEffect < 0.1,
    `0,01: ${r.verdictLabel} (Cmax ${r.cmax.toFixed(4)}); 0,0001: ${rLow.verdictLabel}`);
  const stry = pk({ chemId: 'strychnine', dose: 0.5 });
  const ethH = pk({ chemId: 'ethanol', dose: 1000 });
  const ethT = pk({ chemId: 'ethanol', dose: 8000 });
  check('стрихнин 0,5 мг/кг — токсическая концентрация (0,165 против 0,1 мг/л); этанол 1000 мг/кг — выше диапазона (882 мг/л), 8000 мг/кг — токсическая (7055 против 3000)',
    stry.verdict === 'toxic' && stry.cmax > 0.1 && ethH.verdict === 'high' && ethH.cmax > 800 && ethH.cmax < 1000 && ethT.verdict === 'toxic' && ethT.cmax > 3000,
    `стрихнин ${stry.cmax.toFixed(3)} (${stry.verdictLabel}); этанол ${ethH.cmax.toFixed(0)} (${ethH.verdictLabel}) / ${ethT.cmax.toFixed(0)} (${ethT.verdictLabel})`);

  // Контракт и формат
  const combos = [];
  for (const id of PK_SUBSTANCES) {
    for (const route of ['oral', 'iv', 'im']) {
      for (const presetId of ['healthy', 'ckd', 'cirrhosis']) {
        const cfg = pkConfig(id);
        const res = simulatePk({ chemId: id, dose: cfg.def, route, presetId, intervalH: 8, durationH: 24 });
        if (!res || res.samples.length < 10 || !Number.isFinite(res.cmax) || !Number.isFinite(res.auc) || !['low', 'therapeutic', 'high', 'toxic'].includes(res.verdict) || typeof res.summary !== 'string' || res.summary.length < 30) combos.push(`${id}/${route}/${presetId}`);
      }
    }
  }
  check('все 21 вещество × 3 пути × 3 пресета пациента считаются без ошибок; неизвестное вещество → null', combos.length === 0 && simulatePk({ chemId: 'unknown', dose: 1 }) === null, combos.slice(0, 4).join('; '));
  r = pk({ chemId: 'digoxin', dose: 0.015, intervalH: 24, durationH: 48, presetId: 'ckd' });
  check('формат сводки: русская десятичная запятая, число доз и единицы измерения', /0,015 мг\/кг/.test(r.summary) && /2 дозы каждые 24 ч/.test(r.summary) && /мг·ч\/л/.test(r.summary) && /t½/.test(r.summary),
    r.summary.slice(0, 90));
}

console.log('— UI-контракт моделей: методы не бросают исключений со всеми веществами —');
{
  const { CHEMICALS } = await import('../js/data/chemicals.js');
  for (const objId of ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'bacteria', 'yeast', 'plant', 'water', 'soil', 'hemodynamics', 'immune']) {
    const w = new World();
    let error = '';
    try {
      // все вещества из палитры — в одну камеру; по 16 шагов после каждого блока, затем проверка всех методов UI
      for (const chem of CHEMICALS) {
        if (chem.palette === false) continue;
        if (chem.group === 'inorganic' && chem.id === 'water') w.addChemical(objId, chem.id, 10);
        else w.addChemical(objId, chem.id, Math.min(chem.dose.max, Math.max(chem.dose.min, chem.dose.def * 3)));
        if (['salts', 'iron', 'copper'].includes(chem.id) || chem.id === 'hcl' || chem.id === 'h2o2') continue;
      }
      for (let i = 0; i < 40; i++) w.stepOnce();
      const o = w.getObject(objId);
      const effects = o.model.effects(o.state);
      const readouts = o.model.readouts(o.state);
      const chart = o.model.chartSeries(o.state);
      const status = o.model.status(o.state);
      if (!Array.isArray(effects) || !Array.isArray(readouts) || !Array.isArray(chart) || typeof status.label !== 'string') error = 'неверный формат результата';
      for (const r of readouts) if (!Number.isFinite(r.value) || !Number.isFinite(r.pct)) { error = `нечисловой показатель ${r.key}`; break; }
      for (const c of chart) if (!Number.isFinite(c.value)) { error = `нечисловой ряд ${c.key}`; break; }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    check(`${objId}: effects/readouts/chartSeries/status работают со всеми веществами`, error === '', error);
  }
}

console.log('— Сценарии: ссылочная целостность —');
{
  const { SCENARIOS } = await import('../js/data/scenarios.js');
  const { getChemical } = await import('../js/data/chemicals.js');
  const { getObjectDef } = await import('../js/data/objects.js');
  for (const sc of SCENARIOS) {
    check(`сценарий «${sc.id}»: камера фокуса и скорость`, !!getObjectDef(sc.focus) && [1, 10, 60, 300].includes(sc.speed));
    check(`сценарий «${sc.id}»: есть цель и подсказки`, typeof sc.goal === 'string' && sc.goal.length > 20 && Array.isArray(sc.tips) && sc.tips.length > 0);
    for (const [i, st] of sc.steps.entries()) {
      const objOk = !!getObjectDef(st.obj);
      if (st.wait) {
        check(`«${sc.id}» шаг ${i + 1}: промотка времени корректна`, objOk && st.wait > 0 && st.wait <= 240, `${st.obj} · +${st.wait} мин`);
        continue;
      }
      const chem = getChemical(st.chem);
      const doseOk = !!chem && st.dose >= chem.dose.min * 0.999 && st.dose <= chem.dose.max * 1.001;
      check(`«${sc.id}» шаг ${i + 1}: вещество, камера и доза корректны`, objOk && !!chem && chem.palette !== false && doseOk,
        `${st.obj} ← ${st.chem} ${st.dose}${chem ? ' ' + chem.dose.unit : ''}`);
      check(`«${sc.id}» шаг ${i + 1}: есть заголовок и пояснение`, typeof st.title === 'string' && st.title.length > 2 && typeof st.note === 'string' && st.note.length > 10);
    }
  }

  // Прогон сценария «Осмос» по шагам через 10 минут: сморщивание → норма → набухание → гемолиз
  const w = new World();
  const runMin = (m) => { for (let i = 0; i < m / 0.25; i++) w.stepOnce(); };
  w.addChemical('erythrocyte', 'nacl', 150); runMin(10);
  const v1 = S(w, 'erythrocyte').volume;
  w.addChemical('erythrocyte', 'water', 40); runMin(10);
  const v2 = S(w, 'erythrocyte').volume;
  w.addChemical('erythrocyte', 'water', 30); runMin(10);
  const v3 = S(w, 'erythrocyte').volume;
  w.addChemical('erythrocyte', 'water', 35); runMin(30);
  const hem = S(w, 'erythrocyte').hemolysis;
  check('сценарий «Осмос»: креyация → норма → набухание → гемолиз', v1 < 0.7 && approx(v2, 0.8, 0.92) && v3 > 1.1 && v3 < 1.3 && hem > 0.5,
    `vol=${v1.toFixed(2)} → ${v2.toFixed(2)} → ${v3.toFixed(2)}, гемолиз=${(hem * 100).toFixed(0)}%`);

  // Прогон «Почва»: Cd связан → кислота мобилизует
  const ws = new World();
  ws.addChemical('soil', 'cadmium', 50);
  for (let i = 0; i < 40; i++) ws.stepOnce();
  const cd0 = S(ws, 'soil').cdDiss;
  ws.addChemical('soil', 'hcl', 40);
  for (let i = 0; i < 40; i++) ws.stepOnce();
  ws.addChemical('soil', 'hcl', 40);
  for (let i = 0; i < 40; i++) ws.stepOnce();
  const cd1 = S(ws, 'soil').cdDiss;
  check('сценарий «Почва»: кислота переводит Cd²⁺ в подвижную форму', cd0 < 1 && cd1 > 4, `Cd=${cd0.toFixed(2)} → ${cd1.toFixed(2)} мкМ, pH=${S(ws, 'soil').pH.toFixed(2)}`);
}

console.log(`\nИтог: ${passed} проверок пройдено, ${failures.length} провалено.`);
if (failures.length) {
  console.log('\nПровалы:');
  failures.forEach((f) => console.log(' • ' + f));
  process.exit(1);
}
