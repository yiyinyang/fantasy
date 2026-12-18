#!/usr/bin/env node
// tools/embed-texture.mjs
// 把 riverbed.png 以 base64 data URL 写进 water-texture.js，
// 让 water.html 双击用 file:// 打开时也能把 PNG 上传为 WebGL 纹理
// （file:// 下直接 texImage2D 本地图片会被浏览器判定为跨源而报错）。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const png = readFileSync(join(ROOT, 'riverbed.png'));
const b64 = png.toString('base64');

const out = [
  '// 由 tools/embed-texture.mjs 自动生成，请勿手改。',
  `// 内容：riverbed.png（150×150，${(png.length / 1024).toFixed(1)} KB）的 base64 data URL。`,
  `window.RIVERBED_TEXTURE = "data:image/png;base64,${b64}";`,
  '',
].join('\n');

writeFileSync(join(ROOT, 'water-texture.js'), out, 'utf8');
console.log(`已生成 water-texture.js（${(out.length / 1024).toFixed(0)} KB）`);
