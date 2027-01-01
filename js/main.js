/** Точка входа: связывает научное ядро, сцену, палитру, инспектор, график, журнал и сценарии. */
import { getChemical, CHEMICALS } from './data/chemicals.js';
import { getObjectDef } from './data/objects.js';
import { SCENARIOS, getScenario } from './data/scenarios.js';
import { PRESETS, applyPreset, getPreset } from './data/presets.js';
import { World } from './sim/world.js';
import { Scene, ORDER, PAGE_OF, PAGE_FIRST } from './render/scene.js';
import { Palette } from './ui/palette.js';
import { Inspector } from './ui/inspector.js';
import { ChartView } from './ui/chart.js';
import { EventLog } from './ui/log.js';
import { ScenarioManager } from './ui/scenarioUi.js';
import { CompareDialog } from './ui/compareDialog.js';
import { DoseDialog } from './ui/doseDialog.js';
import { ProtocolUi } from './ui/protocolUi.js';
import { MoleculeDialog } from './ui/moleculeDialog.js';
import { MouseDialog } from './ui/mouseDialog.js';
import { BodyDialog } from './ui/bodyDialog.js';
import { loadSettings, saveSettings } from './state/store.js';
import { $, $$ } from './utils/dom.js';
import { fmtSimTime, fmtDose } from './utils/format.js';

const SPEEDS = [1, 10, 60, 300];
const world = new World();
const settings = loadSettings();
const state = {
  playing: true,
  speed: 1,
  selectedObj: ORDER.includes(settings.selectedObj) ? settings.selectedObj : null,
  chartMode: settings.chartMode === 'effects' ? 'effects' : 'chems',
  chartLog: Boolean(settings.chartLog),
  stagePage: settings.stagePage === 'systems' ? 'systems' : 'cells',
  presetId: PRESETS.some((p) => p.id === settings.presetId) ? settings.presetId : 'healthy',
};

const ui = {
  scenarioSelect: $('#scenario-select'),
  btnBrief: $('#btn-brief'),
  simTime: $('#sim-time'),
  btnPlay: $('#btn-play'),
  btnReset: $('#btn-reset'),
  btnHelp: $('#btn-help'),
  speedBtns: $$('.speed__btn'),

  chemList: $('#chem-list'),
  chemCount: $('#chem-count'),
  chemSearch: $('#chem-search'),
  chemSearchClear: $('#chem-search-clear'),
  chemEmpty: $('#chem-empty'),
  doseCard: $('#dose-card'),
  doseName: $('#dose-name'),
  doseFormula: $('#dose-formula'),
  doseText: $('#dose-text'),
  doseRange: $('#dose-range'),
  doseValue: $('#dose-value'),
  doseHint: $('#dose-hint'),
  doseClear: $('#dose-clear'),

  pageBtns: $$('.stage-pages__btn'),
  presetSelect: $('#preset-select'),
  taskBar: $('#task-bar'),
  taskTitle: $('#task-title'),
  taskGoal: $('#task-goal'),
  taskProgress: $('#task-progress'),
  taskBadge: $('#task-badge'),
  btnSteps: $('#btn-steps'),

  stageWrap: $('#stage-wrap'),
  stage: $('#stage'),
  tooltip: $('#tooltip'),

  inspTag: $('#insp-tag'),
  inspName: $('#insp-name'),
  inspStatus: $('#insp-status'),
  inspDesc: $('#insp-desc'),
  inspMetrics: $('#insp-metrics'),
  inspEffects: $('#insp-effects'),
  inspPrev: $('#insp-prev'),
  inspNext: $('#insp-next'),

  tabBtns: $$('.tab'),
  scaleToggle: $('#scale-toggle'),
  chartCanvas: $('#chart-canvas'),
  chartLegend: $('#chart-legend'),
  logList: $('#log-list'),

  btnCompare: $('#btn-compare'),
  btnDose: $('#btn-dose'),
  btnProtocol: $('#btn-protocol'),
  btnMolecule: $('#btn-mol'),
  btnMouse: $('#btn-mouse'),
  btnBody: $('#btn-body'),
  compareDialog: $('#compare-dialog'),
  compareClose: $('#compare-close'),
  compareTitle: $('#compare-title'),
  compareNote: $('#compare-note'),
  compareTable: $('#compare-table'),
  doseDialog: $('#dose-dialog'),
  doseClose: $('#dose-close'),
  doseObj: $('#dose-obj'),
  doseChem: $('#dose-chem'),
  doseReadout: $('#dose-readout'),
  doseTime: $('#dose-time'),
  dosePoints: $('#dose-points'),
  doseRun: $('#dose-run'),
  doseCanvas: $('#dose-canvas'),
  doseSummary: $('#dose-summary'),
  doseStatus: $('#dose-status'),
  protocolDialog: $('#protocol-dialog'),
  protocolClose: $('#protocol-close'),
  protocolSummary: $('#protocol-summary'),
  protocolStatus: $('#protocol-status'),
  protocolJson: $('#protocol-json'),
  protocolCsv: $('#protocol-csv'),
  protocolLog: $('#protocol-log'),
  protocolPng: $('#protocol-png'),
  protocolImport: $('#protocol-import'),
  protocolFile: $('#protocol-file'),
  moleculeDialog: $('#molecule-dialog'),
  moleculeClose: $('#molecule-close'),
  moleculeCanvas: $('#molecule-canvas'),
  moleculeObj: $('#molecule-obj'),
  mouseDialog: $('#mouse-dialog'),
  mouseClose: $('#mouse-close'),
  mouseCanvas: $('#mouse-canvas'),
  mouseChem: $('#mouse-chem'),
  mouseDose: $('#mouse-dose'),
  mouseDoseVal: $('#mouse-dose-val'),
  mouseDur: $('#mouse-dur'),
  mouseReplay: $('#mouse-replay'),
  mouseSummary: $('#mouse-summary'),
  mouseSigns: $('#mouse-signs'),
  mouseNote: $('#mouse-note'),
  bodyDialog: $('#body-dialog'),
  bodyClose: $('#body-close'),
  bodyCanvas: $('#body-canvas'),
  bodyChem: $('#body-chem'),
  bodyRoute: $('#body-route'),
  bodyPatient: $('#body-patient'),
  bodyInterval: $('#body-interval'),
  bodyDur: $('#body-dur'),
  bodyDose: $('#body-dose'),
  bodyDoseVal: $('#body-dose-val'),
  bodyReplay: $('#body-replay'),
  bodySummary: $('#body-summary'),
  bodyNote: $('#body-note'),

  briefDialog: $('#brief-dialog'),
  briefClose: $('#brief-close'),
  briefEyebrow: $('#brief-eyebrow'),
  briefTitle: $('#brief-title'),
  briefGoal: $('#brief-goal'),
  briefCheck: $('#brief-check'),
  briefSteps: $('#brief-steps'),
  briefTips: $('#brief-tips'),

  helpDialog: $('#help-dialog'),
  helpClose: $('#help-close'),
};

/* ── Тост ─────────────────────────────────────────── */
const toastEl = $('#toast');
let toastTimer = 0;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), 2600);
}

/* ── Журнал и сцена ───────────────────────────────── */
const log = new EventLog(ui.logList, (objId) => selectObject(objId));
const scene = new Scene({ canvas: ui.stage, tooltip: ui.tooltip, world, onPick: (id) => handleChamberClick(id) });

const palette = new Palette({
  listEl: ui.chemList,
  countEl: ui.chemCount,
  cardEl: ui.doseCard,
  searchEl: ui.chemSearch,
  searchClearEl: ui.chemSearchClear,
  emptyEl: ui.chemEmpty,
  els: {
    name: ui.doseName, formula: ui.doseFormula, text: ui.doseText, hint: ui.doseHint,
    range: ui.doseRange, value: ui.doseValue, clear: ui.doseClear,
  },
  onChange: (chemId) => {
    scene.setActiveChem(chemId);
    saveSettings({ activeChemId: chemId });
  },
  onDragEnd: () => scene.setDropHover(null),
});

const inspector = new Inspector(
  { tag: ui.inspTag, name: ui.inspName, desc: ui.inspDesc, status: ui.inspStatus, metrics: ui.inspMetrics, effects: ui.inspEffects },
  world,
);

const chart = new ChartView({ canvas: ui.chartCanvas, legendEl: ui.chartLegend, world, getObjId: () => state.selectedObj });

const compareDialog = new CompareDialog({
  dialog: ui.compareDialog, closeBtn: ui.compareClose, titleEl: ui.compareTitle, noteEl: ui.compareNote, tableEl: ui.compareTable,
});
const doseDialog = new DoseDialog({
  dialog: ui.doseDialog, closeBtn: ui.doseClose, objEl: ui.doseObj, chemSel: ui.doseChem, readoutSel: ui.doseReadout,
  timeSel: ui.doseTime, pointsSel: ui.dosePoints, runBtn: ui.doseRun, canvas: ui.doseCanvas,
  summaryEl: ui.doseSummary, statusEl: ui.doseStatus,
});
const protocolUi = new ProtocolUi({
  dialog: ui.protocolDialog, closeBtn: ui.protocolClose, summaryEl: ui.protocolSummary, statusEl: ui.protocolStatus,
  btnJson: ui.protocolJson, btnCsv: ui.protocolCsv, btnLog: ui.protocolLog, btnPng: ui.protocolPng,
  btnImport: ui.protocolImport, fileInput: ui.protocolFile, chartCanvas: ui.chartCanvas, world,
  getMeta: () => ({ scenarioId: scenario.active.id, scenarioTitle: scenario.active.title, doneSteps: Array.from(scenario.done), presetId: state.presetId }),
  onImport: (res) => onProtocolImport(res),
});
const moleculeDialog = new MoleculeDialog({
  dialog: ui.moleculeDialog, closeBtn: ui.moleculeClose, canvas: ui.moleculeCanvas, objSelect: ui.moleculeObj,
});
const mouseDialog = new MouseDialog({
  dialog: ui.mouseDialog, closeBtn: ui.mouseClose, canvas: ui.mouseCanvas, chemSel: ui.mouseChem,
  doseRange: ui.mouseDose, doseValueEl: ui.mouseDoseVal, durSel: ui.mouseDur,
  ratioBtns: $$('#mouse-dialog [data-ratio]'), replayBtn: ui.mouseReplay, summaryEl: ui.mouseSummary,
  signsEl: ui.mouseSigns, noteEl: ui.mouseNote,
});
const bodyDialog = new BodyDialog({
  dialog: ui.bodyDialog, closeBtn: ui.bodyClose, canvas: ui.bodyCanvas, chemSel: ui.bodyChem,
  routeSel: ui.bodyRoute, intervalSel: ui.bodyInterval, durSel: ui.bodyDur, patientSel: ui.bodyPatient,
  doseRange: ui.bodyDose, doseValueEl: ui.bodyDoseVal, multBtns: $$('#body-dialog [data-mult]'),
  replayBtn: ui.bodyReplay, summaryEl: ui.bodySummary, noteEl: ui.bodyNote,
});

function onProtocolImport(res) {
  log.clear();
  log.push(res.log.slice(-80));
  if (res.presetId && PRESETS.some((p) => p.id === res.presetId)) {
    state.presetId = res.presetId;
    ui.presetSelect.value = res.presetId;
    ui.presetSelect.title = `${getPreset(res.presetId).desc} (применяется при сбросе опыта)`;
    saveSettings({ presetId: res.presetId });
  }
  if (res.scenarioId && SCENARIOS.some((s) => s.id === res.scenarioId)) scenario.restore(res.scenarioId, res.doneSteps);
  inspector.refresh();
  chart.invalidate();
  updateTime();
  toast(`Протокол загружен: T+ ${fmtSimTime(world.t)}`);
}

const scenario = new ScenarioManager({
  world,
  els: {
    select: ui.scenarioSelect, briefBtn: ui.btnBrief, taskBar: ui.taskBar, taskTitle: ui.taskTitle,
    taskGoal: ui.taskGoal, taskProgress: ui.taskProgress, badgeEl: ui.taskBadge, stepsBtn: ui.btnSteps,
    dialog: ui.briefDialog, eyebrowEl: ui.briefEyebrow, title: ui.briefTitle, goal: ui.briefGoal,
    briefCheckEl: ui.briefCheck, stepsEl: ui.briefSteps, tipsEl: ui.briefTips, closeBtn: ui.briefClose,
  },
  actions: {
    setSpeed: (s) => setSpeed(s),
    selectObject: (id) => selectObject(id),
    selectChem: (id) => palette.select(id),
    onScenario: (id) => saveSettings({ scenarioId: id }),
    afterReset: (w) => applyPreset(w, state.presetId),
  },
});

/* ── События мира ─────────────────────────────────── */
world.on('log', (batch) => log.push(batch));
world.on('reset', () => {
  log.clear();
  inspector.refresh();
  chart.invalidate();
  updateTime();
});

function shortBolusLabel(objId, chemId, display) {
  const chem = getChemical(chemId);
  if (!chem) return '';
  if (chemId === 'water') return `H₂O −${Math.round(display)}%`;
  let unit = chem.dose.unit;
  if (objId === 'soil' && chemId === 'cadmium') unit = 'мкмоль/кг';
  else if (objId === 'soil' && chemId === 'hcl') unit = 'ммоль/кг';
  return `${chem.short} ${fmtDose(display)} ${unit}`;
}

world.on('bolus', (e) => {
  const def = getObjectDef(e.objId);
  if (!def) return;
  scene.burst(e.objId, e.chemId, shortBolusLabel(e.objId, e.chemId, e.display));
  toast(`${def.name} ← ${e.message}`);
});

/* ── Выбор камеры и внесение веществ ──────────────── */
function setStagePage(page, { persist = true } = {}) {
  state.stagePage = page === 'systems' ? 'systems' : 'cells';
  scene.setPage(state.stagePage);
  for (const btn of ui.pageBtns) {
    const on = btn.dataset.page === state.stagePage;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  if (persist) saveSettings({ stagePage: state.stagePage });
}

for (const btn of ui.pageBtns) {
  btn.addEventListener('click', () => {
    const page = btn.dataset.page === 'systems' ? 'systems' : 'cells';
    if (page === state.stagePage) return;
    setStagePage(page);
    selectObject(PAGE_FIRST[page]);
  });
}

function selectObject(id) {
  const def = getObjectDef(id);
  if (!def) return;
  state.selectedObj = id;
  const page = PAGE_OF[id] || 'cells';
  if (page !== state.stagePage) setStagePage(page);
  scene.setSelected(id);
  inspector.setObject(id);
  chart.invalidate();
  const pageName = page === 'systems' ? 'Системы организма' : 'Клетки и среды';
  ui.stage.setAttribute(
    'aria-label',
    `Сцена: одиннадцать камер, раздел «${pageName}». Выбрана камера «${def.name}» (${def.tag}). Клавиши 1–9, 0 и − переключают камеры, Пробел — пауза.`,
  );
  const chartPrefix = state.chartMode === 'chems' ? 'График концентраций веществ в камере' : 'График показателей камеры';
  ui.chartCanvas.setAttribute('aria-label', `${chartPrefix} «${def.name}»`);
  saveSettings({ selectedObj: id });
}

function cycleObject(dir) {
  const idx = ORDER.indexOf(state.selectedObj);
  selectObject(ORDER[(idx + dir + ORDER.length) % ORDER.length]);
}

function handleChamberClick(id) {
  selectObject(id);
  const chemId = palette.selectedId;
  if (!chemId) {
    toast(`${getObjectDef(id).name}: выберите вещество слева, чтобы внести его`);
    return;
  }
  world.addChemical(id, chemId, palette.getDoseDisplay());
}

// Drag-and-drop веществ на камеры
ui.stageWrap.addEventListener('dragover', (e) => {
  const types = e.dataTransfer ? Array.from(e.dataTransfer.types) : [];
  if (!types.includes('text/plain')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  scene.setDropHover(scene.chamberAt(e.clientX, e.clientY));
});
ui.stageWrap.addEventListener('dragleave', (e) => {
  if (e.target === ui.stageWrap || e.target === ui.stage) scene.setDropHover(null);
});
ui.stageWrap.addEventListener('drop', (e) => {
  e.preventDefault();
  scene.setDropHover(null);
  const chemId = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
  const id = scene.chamberAt(e.clientX, e.clientY);
  if (!id || !getChemical(chemId)) return;
  if (chemId !== palette.selectedId) palette.select(chemId);
  selectObject(id);
  world.addChemical(id, chemId, palette.getDoseDisplay());
});

ui.inspPrev.addEventListener('click', () => cycleObject(-1));
ui.inspNext.addEventListener('click', () => cycleObject(1));

/* ── Управление временем ──────────────────────────── */
const pauseIcon = ui.btnPlay.querySelector('.icon-pause');
const playIcon = ui.btnPlay.querySelector('.icon-play');

function setPlaying(playing) {
  state.playing = playing;
  ui.btnPlay.setAttribute('aria-label', playing ? 'Пауза' : 'Продолжить');
  ui.btnPlay.title = playing ? 'Пауза (Пробел)' : 'Продолжить (Пробел)';
  pauseIcon.hidden = !playing;
  playIcon.hidden = playing;
}

function setSpeed(speed) {
  const n = Number(speed);
  state.speed = SPEEDS.includes(n) ? n : 1;
  for (const b of ui.speedBtns) {
    const on = Number(b.dataset.speed) === state.speed;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  saveSettings({ speed: state.speed });
}

function updateTime() {
  ui.simTime.textContent = fmtSimTime(world.t, true);
}

function resetAll(message = null) {
  world.reset();
  applyPreset(world, state.presetId);
  scenario.handleReset();
  inspector.refresh();
  updateTime();
  const preset = getPreset(state.presetId);
  const tail = preset.id !== 'healthy' ? ` · пациент: ${preset.title}` : '';
  toast(message || `Опыт сброшен: все камеры вернулись в исходное состояние${tail}`);
}

ui.btnPlay.addEventListener('click', () => setPlaying(!state.playing));
for (const b of ui.speedBtns) b.addEventListener('click', () => setSpeed(Number(b.dataset.speed)));
ui.btnReset.addEventListener('click', () => resetAll());

// Пресеты «пациента»: выбор сохраняется и применяется при сбросе опыта/смене сценария
for (const p of PRESETS) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.title;
  ui.presetSelect.append(opt);
}
ui.presetSelect.value = state.presetId;
ui.presetSelect.title = `${getPreset(state.presetId).desc} (применяется при сбросе опыта)`;
ui.presetSelect.addEventListener('change', () => {
  state.presetId = getPreset(ui.presetSelect.value).id;
  saveSettings({ presetId: state.presetId });
  const p = getPreset(state.presetId);
  ui.presetSelect.title = `${p.desc} (применяется при сбросе опыта)`;
  resetAll(`Пациент: ${p.title}. Опыт сброшен.`);
});

/* ── График: вкладки и шкала ──────────────────────── */
function setChartMode(mode) {
  state.chartMode = mode === 'effects' ? 'effects' : 'chems';
  for (const tab of ui.tabBtns) {
    const on = tab.dataset.chart === state.chartMode;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  ui.scaleToggle.hidden = state.chartMode !== 'chems';
  chart.setMode(state.chartMode);
  chart.invalidate();
  if (state.selectedObj) {
    const def = getObjectDef(state.selectedObj);
    const prefix = state.chartMode === 'chems' ? 'График концентраций веществ в камере' : 'График показателей камеры';
    ui.chartCanvas.setAttribute('aria-label', `${prefix} «${def.name}»`);
  }
  saveSettings({ chartMode: state.chartMode });
}

function setChartLog(flag) {
  state.chartLog = Boolean(flag);
  for (const b of ui.scaleToggle.querySelectorAll('button')) {
    const on = (b.dataset.scale === 'log') === state.chartLog;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  chart.setLog(state.chartLog);
  saveSettings({ chartLog: state.chartLog });
}

for (const tab of ui.tabBtns) tab.addEventListener('click', () => setChartMode(tab.dataset.chart));
for (const b of ui.scaleToggle.querySelectorAll('button')) b.addEventListener('click', () => setChartLog(b.dataset.scale === 'log'));

/* ── Учебные инструменты: A/B, доза–эффект, протокол ─ */
ui.btnCompare.addEventListener('click', () => {
  if (state.selectedObj) compareDialog.open(world, state.selectedObj);
});
ui.btnDose.addEventListener('click', () => {
  if (state.selectedObj) doseDialog.open(state.selectedObj, palette.selectedId);
});
ui.btnProtocol.addEventListener('click', () => protocolUi.open());
ui.btnMolecule.addEventListener('click', () => {
  if (state.selectedObj) moleculeDialog.open(world, state.selectedObj);
});
ui.btnMouse.addEventListener('click', () => mouseDialog.open(palette.selectedId));
ui.btnBody.addEventListener('click', () => bodyDialog.open(palette.selectedId));

/* ── Диалоги ──────────────────────────────────────── */
ui.btnHelp.addEventListener('click', () => {
  if (!ui.helpDialog.open) ui.helpDialog.showModal();
});
ui.helpClose.addEventListener('click', () => ui.helpDialog.close());
for (const d of [ui.helpDialog, ui.briefDialog]) {
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
}

/* ── Клавиатура ───────────────────────────────────── */
window.addEventListener('keydown', (e) => {
  const target = e.target instanceof HTMLElement ? e.target : null;
  const formControl = target ? target.closest('input, select, textarea, [contenteditable="true"]') : null;
  const button = target ? target.closest('button, a') : null;
  const dialogOpen = ui.briefDialog.open || ui.helpDialog.open || ui.compareDialog.open || ui.doseDialog.open || ui.protocolDialog.open || ui.moleculeDialog.open || ui.mouseDialog.open || ui.bodyDialog.open;

  if (e.key === 'Escape') {
    if (!dialogOpen && palette.selectedId) palette.select(null);
    return;
  }
  if (dialogOpen || e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.code === 'Space') {
    if (formControl || button) return; // кнопки обрабатывают пробел сами
    e.preventDefault();
    setPlaying(!state.playing);
    return;
  }
  if (e.code === 'KeyR') {
    if (formControl) return;
    resetAll();
    return;
  }
  if (formControl) return;
  if (e.code === 'Slash') {
    e.preventDefault();
    ui.chemSearch.focus();
    ui.chemSearch.select();
    return;
  }
  if (/^Digit[1-9]$/.test(e.code)) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= ORDER.length) selectObject(ORDER[n - 1]);
    return;
  }
  if (e.code === 'Digit0' || e.code === 'Numpad0') {
    selectObject(ORDER[9]); // кровоток и давление
    return;
  }
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
    selectObject(ORDER[10]); // иммунная клетка
    return;
  }
  if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
    if (button && target && target.closest('.insp-nav')) return;
    e.preventDefault();
    cycleObject(e.code === 'ArrowRight' ? 1 : -1);
  }
});

/* ── Запуск ───────────────────────────────────────── */
setPlaying(true);
setChartMode(state.chartMode);
setChartLog(state.chartLog);
setStagePage(state.stagePage, { persist: false });

const storedScenario = SCENARIOS.some((s) => s.id === settings.scenarioId) ? settings.scenarioId : 'free';
scenario.setScenario(storedScenario, { reset: true });
if (SPEEDS.includes(Number(settings.speed)) && settings.scenarioId === storedScenario) {
  setSpeed(Number(settings.speed));
} else {
  setSpeed(scenario.active.speed);
}
selectObject(state.selectedObj || scenario.active.focus || ORDER[0]);

const storedChem = getChemical(settings.activeChemId);
const initialChem = storedChem && storedChem.palette !== false ? storedChem.id : 'acetylcholine';
palette.select(initialChem);
updateTime();

let lastFrame = performance.now();
let lastUi = 0;

function frame(now) {
  const dtReal = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (state.playing && !document.hidden) world.advance(dtReal * state.speed);
  scene.render(now);
  if (now - lastUi >= 100) {
    lastUi = now;
    updateTime();
    inspector.update(now);
    scenario.updateCheck();
  }
  chart.render(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Экспорт для отладки в консоли (не является публичным API)
window.__BIOCHEM__ = {
  world, scene, palette, inspector, chart, scenario, state, ORDER, CHEMICALS,
  compareDialog, doseDialog, protocolUi, moleculeDialog, mouseDialog, bodyDialog,
};
