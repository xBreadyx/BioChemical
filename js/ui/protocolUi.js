/** Диалог «Протокол опыта»: экспорт JSON/CSV/PNG и импорт JSON обратно в мир. */
import { buildProtocol, parseProtocol, applyProtocol, protocolCSV, journalCSV } from '../sim/protocol.js';
import { fmtSimTime } from '../utils/format.js';

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function clickDownload(name, href) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
}

function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  clickDownload(name, url);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export class ProtocolUi {
  /**
   * @param {Object} opts
   * @param {HTMLDialogElement} opts.dialog
   * @param {HTMLElement} opts.closeBtn
   * @param {HTMLElement} opts.summaryEl
   * @param {HTMLElement} opts.statusEl
   * @param {HTMLButtonElement} opts.btnJson
   * @param {HTMLButtonElement} opts.btnCsv
   * @param {HTMLButtonElement} opts.btnLog
   * @param {HTMLButtonElement} opts.btnPng
   * @param {HTMLButtonElement} opts.btnImport
   * @param {HTMLInputElement} opts.fileInput
   * @param {HTMLCanvasElement} opts.chartCanvas
   * @param {import('../sim/world.js').World} opts.world
   * @param {() => ({ scenarioId?: string, scenarioTitle?: string, doneSteps?: number[] })} opts.getMeta
   * @param {(res: object) => void} opts.onImport
   */
  constructor(opts) {
    this.els = opts;
    this.world = opts.world;
    this.getMeta = opts.getMeta;
    this.onImport = opts.onImport;
    opts.closeBtn.addEventListener('click', () => opts.dialog.close());
    opts.dialog.addEventListener('click', (e) => {
      if (e.target === opts.dialog) opts.dialog.close();
    });
    opts.btnJson.addEventListener('click', () => this.exportJson());
    opts.btnCsv.addEventListener('click', () => this.exportCsv());
    opts.btnLog.addEventListener('click', () => this.exportLog());
    opts.btnPng.addEventListener('click', () => this.exportPng());
    opts.btnImport.addEventListener('click', () => opts.fileInput.click());
    opts.fileInput.addEventListener('change', () => {
      const file = opts.fileInput.files && opts.fileInput.files[0];
      if (!file) return;
      this.importFile(file).finally(() => { opts.fileInput.value = ''; });
    });
  }

  open() {
    this.renderSummary();
    if (!this.els.dialog.open) this.els.dialog.showModal();
  }

  renderSummary() {
    const p = buildProtocol(this.world, this.getMeta());
    let chems = 0;
    for (const id of Object.keys(p.objects)) {
      const med = p.objects[id].state.medium || {};
      chems += Object.keys(med).filter((k) => med[k] > 0).length;
    }
    const sc = p.scenario && p.scenario.title ? ` · сценарий: «${p.scenario.title}»` : '';
    this.els.summaryEl.textContent = `Сейчас: T+ ${fmtSimTime(p.t)} · камер: ${Object.keys(p.objects).length} · веществ в средах: ${chems} · журнал: ${p.log.length} записей${sc}.`;
  }

  exportJson() {
    const p = buildProtocol(this.world, this.getMeta());
    downloadText(`biochem-protocol-${stamp()}.json`, JSON.stringify(p, null, 2), 'application/json;charset=utf-8');
    this.els.statusEl.textContent = `JSON сохранён: ${Object.keys(p.objects).length} камер, ${p.log.length} записей журнала. Его можно загрузить обратно кнопкой «Загрузить JSON».`;
  }

  exportCsv() {
    downloadText(`biochem-readouts-${stamp()}.csv`, `\ufeff${protocolCSV(this.world)}`, 'text/csv;charset=utf-8');
    this.els.statusEl.textContent = 'CSV с таблицей показателей всех камер сохранён (разделитель «;», десятичная запятая).';
  }

  exportLog() {
    downloadText(`biochem-journal-${stamp()}.csv`, `\ufeff${journalCSV(this.world)}`, 'text/csv;charset=utf-8');
    this.els.statusEl.textContent = `Журнал сохранён: ${(this.world.log || []).length} записей.`;
  }

  exportPng() {
    const canvas = this.els.chartCanvas;
    if (!canvas || !canvas.toBlob) {
      this.els.statusEl.textContent = 'График недоступен для экспорта.';
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        this.els.statusEl.textContent = 'Не удалось получить PNG графика.';
        return;
      }
      const url = URL.createObjectURL(blob);
      clickDownload(`biochem-chart-${stamp()}.png`, url);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      this.els.statusEl.textContent = 'PNG текущего графика сохранён.';
    }, 'image/png');
  }

  async importFile(file) {
    try {
      const text = await file.text();
      const data = parseProtocol(text);
      const res = applyProtocol(this.world, data);
      this.onImport(res);
      this.els.statusEl.textContent = `Протокол загружен: T+ ${fmtSimTime(res.t)}, камер: ${Object.keys(data.objects).length}, журнал: ${res.log.length} записей. История графиков начинается с момента загрузки.`;
      this.renderSummary();
    } catch (err) {
      this.els.statusEl.textContent = `Ошибка импорта: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
