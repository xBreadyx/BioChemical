/**
 * Сборка классического бандла js/app.bundle.js из ES-модулей js/.
 * Зачем: при открытии index.html двойным щелчком (file://) браузер блокирует ES-модули из-за CORS,
 * а обычный <script src="..."> работает. Запуск: npm run build (npm start пересобирает сам).
 * Поддерживаются только конструкции, используемые в проекте: именованные импорты,
 * `import * as ns`, `export const/let/function/class` и `export { ... }`.
 * Модуль экспортирует buildBundle() — её использует тест актуальности бандла (npm test).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ENTRY = 'js/main.js';
const OUT = resolve(ROOT, 'js/app.bundle.js');

const IMPORT_RE = /import\s+(\{[^}]*\}|\*\s+as\s+[A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?/g;
const EXPORT_DECL_RE = /^export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\};?[ \t]*\r?\n?/gm;

function resolveId(fromId, spec) {
  const abs = resolve(ROOT, dirname(resolve(ROOT, fromId)), spec);
  const rel = relative(ROOT, abs).split(sep).join('/');
  if (!rel.startsWith('js/') || !rel.endsWith('.js')) throw new Error(`Неподдерживаемый импорт ${spec} в ${fromId}`);
  return rel;
}

/** Собрать бандл в памяти. @returns {Promise<{bundle: string, count: number, bytes: number}>} */
export async function buildBundle() {
  const records = new Map();
  const order = [];

  async function load(id, chain = []) {
    if (records.has(id)) return;
    if (chain.includes(id)) throw new Error(`Циклический импорт: ${[...chain, id].join(' → ')}`);
    const rec = { code: '', deps: [] };
    records.set(id, rec);
    let src = (await readFile(resolve(ROOT, id), 'utf8')).replace(/\r\n/g, '\n');

    // import → __req
    src = src.replace(IMPORT_RE, (m, clause, spec) => {
      const dep = resolveId(id, spec);
      rec.deps.push(dep);
      if (clause.startsWith('{')) {
        const names = clause.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean)
          .map((x) => x.replace(/\s+as\s+/, ': '));
        return `const { ${names.join(', ')} } = __req(${JSON.stringify(dep)});`;
      }
      const ns = clause.replace(/^\*\s+as\s+/, '').trim();
      return `const ${ns} = __req(${JSON.stringify(dep)});`;
    });

    // export → обычные объявления + присваивание в __exports
    const exported = [];
    src = src.replace(EXPORT_DECL_RE, (m, kw, name) => {
      exported.push(name);
      return `${kw} ${name}`;
    });
    src = src.replace(EXPORT_LIST_RE, (m, list) => {
      for (const raw of list.split(',')) {
        const part = raw.trim();
        if (!part) continue;
        const [local, alias] = part.split(/\s+as\s+/).map((x) => x.trim());
        exported.push(alias ? `${alias}: ${local}` : local);
      }
      return '';
    });

    if (/^\s*(import|export)\b/m.test(src)) {
      const bad = src.split('\n').filter((l) => /^\s*(import|export)\b/.test(l));
      throw new Error(`Не удалось преобразовать import/export в ${id}:\n${bad.join('\n')}`);
    }

    const assigns = exported.map((e) => {
      const i = e.indexOf(':');
      return i > 0
        ? `__exports[${JSON.stringify(e.slice(0, i).trim())}] = ${e.slice(i + 1).trim()};`
        : `__exports[${JSON.stringify(e.trim())}] = ${e.trim()};`;
    }).join('\n');

    rec.code = `__def(${JSON.stringify(id)}, function (__exports, __req) {\n'use strict';\n${src}\n${assigns}\n});\n`;
    for (const dep of rec.deps) await load(dep, [...chain, id]);
    order.push(id);
  }

  await load(ENTRY);

  const header = `/* BIO//CHEM — собранный бандл для открытия без сервера (file://). Не редактируйте вручную: исходники в js/, сборка — npm run build. */
(function () {
'use strict';
const __modules = Object.create(null);
function __def(id, fn) { __modules[id] = { fn, exports: null }; }
function __req(id) {
  const m = __modules[id];
  if (!m) throw new Error('Модуль не найден: ' + id);
  if (!m.exports) { m.exports = {}; m.fn(m.exports, __req); }
  return m.exports;
}

`;
  const footer = `\n__req(${JSON.stringify(ENTRY)});\n})();\n`;
  const bundle = header + order.map((id) => records.get(id).code).join('\n') + footer;
  return { bundle, count: order.length, bytes: Buffer.byteLength(bundle) };
}

const isCli = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const { bundle, count, bytes } = await buildBundle();
  await writeFile(OUT, bundle, 'utf8');
  console.log(`Бандл собран: js/app.bundle.js (${count} модулей, ${(bytes / 1024).toFixed(1)} КБ)`);
}
