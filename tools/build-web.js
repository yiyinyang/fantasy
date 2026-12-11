#!/usr/bin/env node
// 把网页版打包成一个可以随便丢的静态文件 dist/index.html：
// HTML + CSS + JS 全部内联，JS 从 ES module 转成普通 <script>，
// 所以既能放到任意静态托管，也能直接双击用 file:// 打开。
//
// 只支持项目里实际出现的语法子集：
//   import { a, b as c } from './x.js';
//   export const / let / function / class、export { a as b };
// 出现 default / 命名空间 / 动态 import 会直接报错，避免悄悄打错包。
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm;
const EXPORT_DECL_RE = /^export\s+(const|let|var|function|class|async\s+function)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\}\s*;?[ \t]*$/gm;

function splitList(list) {
  return list
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// "a as b" → { local: 'a', exported: 'b' }
function normalizeBinding(item) {
  const [local, exported] = item.split(/\s+as\s+/);
  return { local: local.trim(), exported: (exported ?? local).trim() };
}

// 解析单个模块：抽出 import/export，返回去掉关键字的模块体
export function parseModule(source) {
  const imports = [];
  const exports = [];
  let code = source;

  code = code.replace(IMPORT_RE, (match, names, spec) => {
    imports.push({
      spec,
      bindings: splitList(names).map((item) => {
        const { local, exported } = normalizeBinding(item);
        return { imported: local, local: exported };
      }),
    });
    return '';
  });

  if (/^import\s+/m.test(code)) throw new Error('只支持 `import { ... } from "..."`（不支持 default / 命名空间 / 副作用导入）');
  if (/^export\s+default\b/m.test(code)) throw new Error('不支持 export default');
  if (/^export\s+\*/m.test(code)) throw new Error('不支持 export *');
  if (/\bimport\s*\(/.test(code)) throw new Error('不支持动态 import()');

  code = code.replace(EXPORT_DECL_RE, (match, kind, name) => {
    exports.push({ exported: name, local: name });
    return `${kind} ${name}`;
  });

  code = code.replace(EXPORT_LIST_RE, (match, list) => {
    for (const item of splitList(list)) exports.push(normalizeBinding(item));
    return '';
  });

  return { code, imports, exports };
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) throw new Error(`不支持裸模块说明符：${spec}（来自 ${fromFile}）`);
  return resolve(dirname(fromFile), spec);
}

// 从入口出发深度优先，得到「依赖在前」的模块顺序
export function collectModules(entryFile) {
  const order = [];
  const indexByFile = new Map();
  const visiting = new Set();

  function visit(file) {
    if (indexByFile.has(file)) return indexByFile.get(file);
    if (visiting.has(file)) throw new Error(`检测到循环依赖：${relative(ROOT, file)}`);
    visiting.add(file);
    const parsed = parseModule(readFileSync(file, 'utf8'));
    for (const imp of parsed.imports) visit(resolveImport(file, imp.spec));
    visiting.delete(file);
    const index = order.length;
    order.push({ file, parsed });
    indexByFile.set(file, index);
    return index;
  }

  visit(entryFile);
  return { order, indexByFile };
}

// 生成一个普通 <script> 就能直接跑的 IIFE 包
export function buildBundle(entryFile) {
  const { order, indexByFile } = collectModules(entryFile);
  const chunks = ['(function () {', '"use strict";'];

  order.forEach((mod, index) => {
    chunks.push('');
    chunks.push(`/* ===== ${relative(ROOT, mod.file).replace(/\\/g, '/')} ===== */`);
    chunks.push(`var __m${index} = (function () {`);
    chunks.push('var __e = {};');
    for (const imp of mod.parsed.imports) {
      const depIndex = indexByFile.get(resolveImport(mod.file, imp.spec));
      const pattern = imp.bindings
        .map((binding) => (binding.imported === binding.local ? binding.imported : `${binding.imported}: ${binding.local}`))
        .join(', ');
      chunks.push(`var { ${pattern} } = __m${depIndex};`);
    }
    chunks.push(mod.parsed.code.trim());
    for (const ex of mod.parsed.exports) chunks.push(`__e.${ex.exported} = ${ex.local};`);
    chunks.push('return __e;');
    chunks.push('})();');
  });

  chunks.push('})();');
  return `${chunks.join('\n')}\n`;
}

// 把样式和脚本内联进 index.html
export function inlineHtml(html, css, js) {
  const withCss = html.replace(/[ \t]*<link[^>]*rel="stylesheet"[^>]*>\s*/i, `<style>\n${css}\n    </style>\n`);
  const withJs = withCss.replace(
    /[ \t]*<script[^>]*src="[^"]*main\.js"[^>]*>\s*<\/script>\s*/i,
    `<script>\n${js}\n    </script>\n`,
  );
  if (withJs.includes('type="module"') || withJs.includes('./style.css') || withJs.includes('./main.js')) {
    throw new Error('内联失败：页面里还残留外部引用，构建脚本要跟着 index.html 一起改');
  }
  return withJs;
}

export async function build({ root = ROOT, outDir = join(ROOT, 'dist') } = {}) {
  const [html, css] = await Promise.all([
    readFile(join(root, 'web/index.html'), 'utf8'),
    readFile(join(root, 'web/style.css'), 'utf8'),
  ]);
  const js = buildBundle(join(root, 'web/main.js'));
  const output = inlineHtml(html, css, js);
  await mkdir(outDir, { recursive: true });
  const file = join(outDir, 'index.html');
  await writeFile(file, output, 'utf8');
  return { file, bytes: Buffer.byteLength(output, 'utf8') };
}

async function main() {
  const { file, bytes } = await build();
  console.log('');
  console.log('  网页版静态构建完成');
  console.log(`  \x1b[96m${relative(ROOT, file).replace(/\\/g, '/')}\x1b[0m  ${(bytes / 1024).toFixed(1)} KB（单文件，CSS/JS 全部内联）`);
  console.log('  放到任意静态托管即可，也可以直接双击打开。');
  console.log('');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
