#!/usr/bin/env node
// tools/render.mjs
// 用本机 Chrome / Edge 的无头模式把 riverbed.svg 渲染成 PNG：
//   riverbed.png      150×150 实际像素
//   riverbed@4x.png   600×600 放大预览
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = join(ROOT, 'riverbed.svg');
if (!existsSync(svgPath)) {
  console.error('找不到 riverbed.svg，请先运行：npm run gen');
  process.exit(1);
}
const svg = readFileSync(svgPath, 'utf8');

function findBrowser() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return candidates.find((p) => p && existsSync(p));
}

const browser = findBrowser();
if (!browser) {
  console.error('未找到 Chrome / Edge，无法渲染 PNG（riverbed.svg 本身已可用）。');
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), 'riverbed-render-'));
const page = join(tmp, 'page.html');
writeFileSync(
  page,
  `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{display:block}</style></head><body>${svg}</body></html>`,
  'utf8',
);

const jobs = [
  { out: 'riverbed.png', scale: 1 },
  { out: 'riverbed@4x.png', scale: 4 },
];

for (const job of jobs) {
  const target = join(ROOT, job.out);
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${join(tmp, 'profile')}`,
    `--force-device-scale-factor=${job.scale}`,
    '--window-size=150,150',
    `--screenshot=${target}`,
    pathToFileURL(page).href,
  ];
  const res = spawnSync(browser, args, { encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0 || !existsSync(target)) {
    console.error(`渲染 ${job.out} 失败：`, res.stderr || res.stdout || res.error);
    process.exitCode = 1;
  } else {
    console.log('已生成', job.out);
  }
}

try {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
} catch {
  // 临时目录清理失败不影响结果
}
