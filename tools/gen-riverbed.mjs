#!/usr/bin/env node
// tools/gen-riverbed.mjs
// 生成 riverbed.svg：150×150 俯视河床，底部卵石，手绘风格。
// 固定随机种子：每次运行输出完全一致，方便 diff 与复现。
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'riverbed.svg');
const SIZE = 150;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// ---------- 确定性随机 ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261218);
const rr = (min, max) => min + rand() * (max - min);
const pick = (list) => list[Math.floor(rand() * list.length) % list.length];
const f = (v) => String(Math.round(v * 10) / 10);

// ---------- 调色板 ----------
const PAL = {
  slate:      { light: '#d7dee0', base: '#94a2a7', dark: '#5e6d75', ink: '#2e3a41' },
  warmgray:   { light: '#e8dfcf', base: '#b3a590', dark: '#77695b', ink: '#3a332b' },
  basalt:     { light: '#adb4ba', base: '#6d757d', dark: '#424a52', ink: '#262e35' },
  sandstone:  { light: '#f5dbad', base: '#d2aa79', dark: '#9c7950', ink: '#4a3826' },
  moss:       { light: '#cfdfbe', base: '#8fa484', dark: '#5a6c56', ink: '#2c3a2d' },
  quartz:     { light: '#f8f3e7', base: '#ded5c2', dark: '#a99f88', ink: '#4c4537' },
  terracotta: { light: '#f0cab3', base: '#cb987e', dark: '#96644f', ink: '#472d22' },
};
const KIND_KEYS = Object.keys(PAL);
const SHADOW = '#234049';
const GLINT = '#f2fdf8';

// ---------- 几何工具 ----------
function lumpyPoints(cx, cy, rx, ry, rot) {
  const n = rx > 3 ? 8 : 6;
  const phase = rr(0, TAU);
  const a2 = rr(0.06, 0.15), p2 = rr(0, TAU);
  const a3 = rr(0.05, 0.12), p3 = rr(0, TAU);
  const a4 = rr(0.02, 0.06), p4 = rr(0, TAU);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = phase + (i / n) * TAU + rr(-0.08, 0.08);
    const lump = 1 + a2 * Math.sin(2 * t + p2) + a3 * Math.sin(3 * t + p3) + a4 * Math.sin(4 * t + p4);
    const lx = Math.cos(t) * rx * lump;
    const ly = Math.sin(t) * ry * lump;
    pts.push([cx + lx * cr - ly * sr, cy + lx * sr + ly * cr]);
  }
  return pts;
}

function smoothClosed(pts) {
  const n = pts.length;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

function smoothOpen(pts) {
  const n = pts.length;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

function localToScreen(s, lx, ly) {
  const cr = Math.cos(s.rot), sr = Math.sin(s.rot);
  return [s.cx + lx * cr - ly * sr, s.cy + lx * sr + ly * cr];
}

function arcPath(s, k, a0, a1, steps = 5) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = (a0 + ((a1 - a0) * i) / steps) * DEG;
    pts.push(localToScreen(s, Math.cos(a) * s.rx * k, Math.sin(a) * s.ry * k));
  }
  return smoothOpen(pts);
}

// ---------- 石头 ----------
const stones = [];

function addStone({ cx, cy, rx, ry, rot = 0, kind, detail = 'full' }) {
  const s = {
    cx, cy, rx, ry, rot: rot * DEG, kind, k: PAL[kind], detail,
    r: (rx + ry) / 2,
    dx: rr(0.9, 1.7), dy: rr(1.1, 2.0),
    d: '',
  };
  s.d = smoothClosed(lumpyPoints(cx, cy, rx, ry, s.rot));
  stones.push(s);
  return s;
}

function stoneSvg(s) {
  const k = s.k;
  const out = [];
  const sw = Math.min(1.55, 0.95 + s.r * 0.035);

  if (s.detail !== 'dot') {
    // 水下柔和投影（略向右下偏移并放大一点）
    out.push(
      `<path d="${s.d}" transform="translate(${f(s.dx)} ${f(s.dy)}) translate(${f(s.cx)} ${f(s.cy)}) scale(1.05) translate(${f(-s.cx)} ${f(-s.cy)})" fill="${SHADOW}" opacity=".3"/>`,
    );
  }

  // 石体：左上亮、右下暗的渐变
  out.push(`<path d="${s.d}" fill="url(#g-${s.kind})"/>`);

  if (s.detail === 'full') {
    // 高光色块（左上）
    const [hx, hy] = localToScreen(s, -0.33 * s.rx, -0.36 * s.ry);
    out.push(
      `<ellipse cx="${f(hx)}" cy="${f(hy)}" rx="${f(s.rx * 0.34)}" ry="${f(s.ry * 0.2)}" transform="rotate(${f(s.rot / DEG - 22)} ${f(hx)} ${f(hy)})" fill="${k.light}" opacity=".72"/>`,
    );
    // 高光弧线
    out.push(
      `<path d="${arcPath(s, 0.7, 196, 252, 4)}" fill="none" stroke="${k.light}" stroke-width="${f(Math.min(1.9, 1.1 + s.r * 0.04))}" stroke-linecap="round" opacity=".85"/>`,
    );
    // 阴影侧铅笔排线
    const n = 2 + Math.floor(rand() * 2.4);
    for (let j = 0; j < n; j++) {
      const a = (22 + (86 * (j + 0.5)) / n + rr(-7, 7)) * DEG;
      const [x1, y1] = localToScreen(s, Math.cos(a) * s.rx * 0.88, Math.sin(a) * s.ry * 0.88);
      const [x2, y2] = localToScreen(s, Math.cos(a) * s.rx * 0.52, Math.sin(a) * s.ry * 0.52);
      out.push(`<path d="M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}" stroke="${k.ink}" stroke-width=".75" stroke-linecap="round" opacity=".62"/>`);
    }
    // 阴影侧断弧线
    out.push(
      `<path d="${arcPath(s, 0.8, 18, 104, 5)}" fill="none" stroke="${k.ink}" stroke-width=".8" stroke-linecap="round" opacity=".42" stroke-dasharray="${f(rr(7, 12))} ${f(rr(2, 4))} ${f(rr(4, 8))} ${f(rr(2, 5))}"/>`,
    );
    // 表面小斑点
    const m = 2 + Math.floor(rand() * 3);
    for (let j = 0; j < m; j++) {
      const [px, py] = localToScreen(s, rr(-0.45, 0.3) * s.rx, rr(-0.1, 0.5) * s.ry);
      out.push(`<circle cx="${f(px)}" cy="${f(py)}" r="${f(rr(0.35, 0.7))}" fill="${k.dark}" opacity=".62"/>`);
    }
  }

  // 墨线主轮廓
  out.push(
    `<path d="${s.d}" fill="none" stroke="${k.ink}" stroke-width="${f(sw)}" stroke-linejoin="round" stroke-linecap="round" opacity=".93"/>`,
  );
  // 复描（断续的草稿笔触，带一点偏移）
  if (s.detail !== 'dot') {
    const dash = `${f(rr(8, 16))} ${f(rr(3, 6))} ${f(rr(10, 20))} ${f(rr(2, 5))} ${f(rr(5, 9))} ${f(rr(3, 6))}`;
    out.push(
      `<path d="${s.d}" fill="none" stroke="${k.ink}" stroke-width="${f(sw * 0.55)}" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${dash}" stroke-dashoffset="${f(rr(0, 30))}" transform="translate(${f(rr(-0.5, 0.5))} ${f(rr(-0.5, 0.5))})" opacity=".5"/>`,
    );
  }
  // 左上边缘的水下反光
  if (s.detail === 'full' && s.r > 4) {
    out.push(
      `<path d="${arcPath(s, 1.17, 190, 274, 5)}" fill="none" stroke="${GLINT}" stroke-width="${f(rr(0.8, 1.15))}" stroke-linecap="round" opacity="${f(rr(0.35, 0.6))}"/>`,
    );
  }
  return out.join('');
}

// 沙纹 / 焦散用的波浪线
function wavePath({ x, y, len, a, amp, waves = 1.2, phase = 0, steps = 6 }) {
  const rad = a * DEG;
  const dx = Math.cos(rad), dy = Math.sin(rad);
  const px = -dy, py = dx;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const off = amp * Math.sin(t * waves * TAU + phase);
    pts.push([x + dx * len * t + px * off, y + dy * len * t + py * off]);
  }
  return smoothOpen(pts);
}

// ---------- 构图数据 ----------
// 四个石簇 + 中部散石：大石手排，小石随机围绕（固定种子，结果确定）
const HEROES = [
  // 下方偏右主石簇
  { cx: 90, cy: 104, rx: 15.5, ry: 11.5, rot: -16, kind: 'slate' },
  { cx: 113, cy: 119, rx: 12, ry: 9.5, rot: 18, kind: 'sandstone' },
  { cx: 67, cy: 120, rx: 10, ry: 8, rot: 28, kind: 'warmgray' },
  { cx: 124, cy: 98, rx: 7.6, ry: 6, rot: -30, kind: 'moss' },
  { cx: 76, cy: 88, rx: 5.6, ry: 4.4, rot: 40, kind: 'quartz' },
  // 左中石簇
  { cx: 34, cy: 80, rx: 14, ry: 10.5, rot: 10, kind: 'warmgray' },
  { cx: 54, cy: 97, rx: 8, ry: 6.5, rot: -22, kind: 'slate' },
  { cx: 19, cy: 101, rx: 7, ry: 5.6, rot: 32, kind: 'basalt' },
  // 右上石簇
  { cx: 115, cy: 40, rx: 12.5, ry: 9.5, rot: -24, kind: 'moss' },
  { cx: 130, cy: 60, rx: 6.8, ry: 5.6, rot: 12, kind: 'warmgray' },
  { cx: 99, cy: 29, rx: 6.2, ry: 5.2, rot: 36, kind: 'terracotta' },
  // 左上石簇
  { cx: 37, cy: 34, rx: 11, ry: 8.5, rot: 18, kind: 'basalt' },
  { cx: 55, cy: 21, rx: 6.2, ry: 5, rot: -28, kind: 'quartz' },
  { cx: 21, cy: 55, rx: 6.8, ry: 5.7, rot: 8, kind: 'sandstone' },
  // 中部散石
  { cx: 76, cy: 63, rx: 7.6, ry: 6, rot: -32, kind: 'terracotta' },
  { cx: 90, cy: 75, rx: 4.6, ry: 3.9, rot: 24, kind: 'slate' },
  { cx: 62, cy: 48, rx: 4.2, ry: 3.4, rot: -12, kind: 'moss' },
  { cx: 130, cy: 84, rx: 4.8, ry: 3.8, rot: 20, kind: 'slate' },
];

const CLUSTERS = [
  { cx: 92, cy: 108, spread: 25, count: 7, rMin: 2.6, rMax: 5.6 },
  { cx: 34, cy: 88, spread: 20, count: 5, rMin: 2.4, rMax: 5 },
  { cx: 118, cy: 46, spread: 19, count: 5, rMin: 2.4, rMax: 5 },
  { cx: 36, cy: 38, spread: 18, count: 4, rMin: 2.2, rMax: 4.6 },
  { cx: 76, cy: 76, spread: 24, count: 4, rMin: 2, rMax: 4 },
  { cx: 120, cy: 104, spread: 14, count: 3, rMin: 2.2, rMax: 4.2 },
];

// 留白区：顶部中间、左下角、右下角留出水面与沙纹
const OPEN_ZONES = [
  { x: 73, y: 13, r: 16 },
  { x: 13, y: 135, r: 16 },
  { x: 137, y: 135, r: 14 },
];

function overlapsStone(cx, cy, r, pad = 0.96) {
  for (const s of stones) {
    if (Math.hypot(cx - s.cx, cy - s.cy) < (r + s.r) * pad) return true;
  }
  return false;
}
const inOpenZone = (x, y, r) => OPEN_ZONES.some((z) => Math.hypot(x - z.x, y - z.y) < z.r + r);

// 水彩晕染底：沙地的冷暖与明暗（柔边）
const BED_BLOBS = [
  { cx: 24, cy: 20, rx: 34, ry: 22, rot: -20, fill: '#a7d8cd', op: 0.5 },
  { cx: 120, cy: 22, rx: 30, ry: 20, rot: 20, fill: '#93c4b0', op: 0.4 },
  { cx: 132, cy: 118, rx: 34, ry: 26, rot: -25, fill: '#74b7bb', op: 0.42 },
  { cx: 28, cy: 118, rx: 36, ry: 24, rot: 10, fill: '#cdb47a', op: 0.5 },
  { cx: 78, cy: 74, rx: 28, ry: 22, rot: 0, fill: '#86c4bd', op: 0.36 },
  { cx: 70, cy: 134, rx: 26, ry: 16, rot: 0, fill: '#bda36c', op: 0.45 },
  { cx: 64, cy: 10, rx: 26, ry: 13, rot: 0, fill: '#edd9aa', op: 0.5 },
  { cx: 12, cy: 76, rx: 18, ry: 16, rot: 0, fill: '#9fd0c4', op: 0.36 },
];

// 沙纹：顺着水流（右上 → 左下）的浅脊，深线 + 亮线配对
const RIPPLES = [
  { x: 37, y: 5, len: 34, a: 146, amp: 1.5, waves: 1.3, w: 1.5 },
  { x: 82, y: 5, len: 38, a: 148, amp: 1.6, waves: 1.4, w: 1.5 },
  { x: 86, y: 17, len: 24, a: 145, amp: 1.2, waves: 1.0, w: 1.3 },
  { x: 149, y: 8, len: 26, a: 147, amp: 1.3, waves: 1.1, w: 1.4 },
  { x: 149, y: 68, len: 24, a: 146, amp: 1.2, waves: 1.0, w: 1.3 },
  { x: 147, y: 126, len: 28, a: 148, amp: 1.4, waves: 1.2, w: 1.5 },
  { x: 60, y: 140, len: 18, a: 162, amp: 1.1, waves: 0.9, w: 1.3 },
  { x: 46, y: 118, len: 34, a: 150, amp: 1.5, waves: 1.3, w: 1.5 },
  { x: 42, y: 136, len: 26, a: 152, amp: 1.3, waves: 1.0, w: 1.4 },
  { x: 60, y: 90, len: 22, a: 146, amp: 1.0, waves: 0.8, w: 1.2 },
  { x: 101, y: 66, len: 20, a: 150, amp: 1.0, waves: 0.8, w: 1.2 },
];

// 水层后景晕染（叠加在石头之上，让水下更有层次）
const POST_BLOBS = [
  { cx: 140, cy: 128, rx: 38, ry: 28, rot: -24, fill: '#2c8492', op: 0.3 },
  { cx: 132, cy: 20, rx: 30, ry: 20, rot: 18, fill: '#3f95a0', op: 0.22 },
  { cx: 15, cy: 13, rx: 30, ry: 20, rot: -15, fill: '#e4f8ef', op: 0.36 },
  { cx: 76, cy: 70, rx: 26, ry: 18, rot: 8, fill: '#57adb2', op: 0.16 },
  { cx: 20, cy: 126, rx: 26, ry: 18, rot: -20, fill: '#3f98a1', op: 0.2 },
];

// 焦散光纹：跨过石头与沙地的手绘亮线
const CAUSTICS = [
  { x: 20, y: 22, len: 66, a: 146, amp: 2.6, waves: 1.7 },
  { x: 126, y: 14, len: 78, a: 150, amp: 3.0, waves: 1.9 },
  { x: 148, y: 84, len: 84, a: 148, amp: 3.2, waves: 2.0 },
  { x: 138, y: 116, len: 64, a: 152, amp: 2.4, waves: 1.6 },
  { x: 102, y: 74, len: 46, a: 144, amp: 2.0, waves: 1.2 },
  { x: 74, y: 6, len: 40, a: 150, amp: 2.0, waves: 1.2 },
];

// 水面高光短划
const GLINTS = [
  { x: 79, y: 51, len: 4.2, a: -34, w: 1.3 },
  { x: 47, y: 60, len: 3.2, a: -32, w: 1.1 },
  { x: 105, y: 53, len: 3.6, a: -36, w: 1.2 },
  { x: 13, y: 73, len: 3.0, a: -30, w: 1.0 },
  { x: 60, y: 132, len: 4.0, a: -34, w: 1.2 },
  { x: 133, y: 112, len: 3.4, a: -36, w: 1.1 },
  { x: 140, y: 70, len: 3.0, a: -32, w: 1.0 },
  { x: 26, y: 18, len: 3.6, a: -34, w: 1.1 },
  { x: 84, y: 30, len: 3.0, a: -30, w: 1.0 },
];

const BUBBLES = [
  { x: 74, y: 45, r: 2.3 },
  { x: 80.5, y: 38.5, r: 1.4 },
  { x: 67.5, y: 53, r: 1.0 },
  { x: 29, y: 125.5, r: 1.7 },
  { x: 33, y: 120.5, r: 1.0 },
];

const SPECK_COLORS = ['#6f6248', '#5b564c', '#806f52', '#4e5b57', '#8a795a', '#3f4e4c', '#a08a5f'];

// 1) 大石
for (const hero of HEROES) addStone({ ...hero, detail: 'full' });

// 2) 小石：围绕石簇随机点缀
for (const c of CLUSTERS) {
  for (let n = 0; n < c.count; n++) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const ang = rr(0, TAU), rad = Math.sqrt(rand());
      const x = c.cx + Math.cos(ang) * c.spread * rad * 1.25;
      const y = c.cy + Math.sin(ang) * c.spread * rad * 0.9;
      const r = rr(c.rMin, c.rMax);
      if (x < 4 + r || x > 146 - r || y < 4 + r || y > 146 - r) continue;
      if (inOpenZone(x, y, r) || overlapsStone(x, y, r, 0.98)) continue;
      addStone({ cx: x, cy: y, rx: r * rr(1.05, 1.35), ry: r * rr(0.82, 1), rot: rr(-60, 60), kind: pick(KIND_KEYS), detail: 'lite' });
      break;
    }
  }
}

// 3) 碎小卵石（只保留底色和轮廓）
for (let n = 0; n < 24; n++) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const x = rr(6, 144), y = rr(6, 144);
    const r = rr(1.2, 2.3);
    if (inOpenZone(x, y, -4) || overlapsStone(x, y, r, 1.0)) continue;
    addStone({ cx: x, cy: y, rx: r * rr(1.05, 1.3), ry: r * rr(0.85, 1), rot: rr(-80, 80), kind: pick(KIND_KEYS), detail: 'dot' });
    break;
  }
}

// ---------- 砂砾 ----------
function buildGravel() {
  const out = [];
  // 细砂粒
  for (let n = 0; n < 170; n++) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = rr(2, 148), y = rr(2, 148);
      const r = rr(0.35, 0.85);
      if (overlapsStone(x, y, r + 0.6, 1.0)) continue;
      out.push(
        `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * rr(0.72, 1.05))}" transform="rotate(${f(rr(0, 180))} ${f(x)} ${f(y)})" fill="${pick(SPECK_COLORS)}" opacity="${f(rr(0.3, 0.55))}"/>`,
      );
      break;
    }
  }
  // 稍大的小砾石（只补底色，不描边）
  for (let n = 0; n < 34; n++) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const x = rr(3, 147), y = rr(3, 147);
      const r = rr(0.9, 1.45);
      if (overlapsStone(x, y, r + 0.4, 1.0)) continue;
      const k = PAL[pick(KIND_KEYS)];
      out.push(
        `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * rr(0.7, 0.95))}" transform="rotate(${f(rr(0, 180))} ${f(x)} ${f(y)})" fill="${k.base}" opacity=".8"/>`,
      );
      break;
    }
  }
  return out.join('\n');
}

// ---------- defs：渐变与手绘滤镜 ----------
function defs() {
  const p = [];
  p.push('<defs>');
  p.push('<linearGradient id="bedGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0e0b8"/><stop offset=".5" stop-color="#e3cfa0"/><stop offset="1" stop-color="#d2b886"/></linearGradient>');
  p.push('<linearGradient id="waterGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9adcd4" stop-opacity=".14"/><stop offset=".5" stop-color="#58b2b7" stop-opacity=".22"/><stop offset="1" stop-color="#3594a0" stop-opacity=".34"/></linearGradient>');
  p.push('<radialGradient id="glow" cx=".18" cy=".14" r=".85"><stop offset="0" stop-color="#eefaf3" stop-opacity=".38"/><stop offset=".55" stop-color="#d8f3ea" stop-opacity=".1"/><stop offset="1" stop-color="#d8f3ea" stop-opacity="0"/></radialGradient>');
  p.push('<radialGradient id="vignette" cx=".5" cy=".48" r=".74"><stop offset=".55" stop-color="#18303a" stop-opacity="0"/><stop offset="1" stop-color="#18303a" stop-opacity=".18"/></radialGradient>');
  for (const [name, k] of Object.entries(PAL)) {
    p.push(`<linearGradient id="g-${name}" x1=".12" y1=".08" x2=".88" y2=".94"><stop offset="0" stop-color="${k.light}"/><stop offset=".48" stop-color="${k.base}"/><stop offset="1" stop-color="${k.dark}"/></linearGradient>`);
  }
  // 手绘抖动：线条被噪声位移，模拟手抖笔触
  p.push('<filter id="wob" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G"/></filter>');
  // 更细的抖动：用于沙纹、焦散等细线
  p.push('<filter id="wob2" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="11" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.7" xChannelSelector="R" yChannelSelector="G"/></filter>');
  // 水彩晕染：先扭曲再高斯模糊，得到不规则柔边色块
  p.push('<filter id="wash" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.032" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="14" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="3.4"/></filter>');
  // 纸纹颗粒：噪声转为暖色半透明斑点
  p.push('<filter id="grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="9" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0.23 0 0 0 0 0.18 0 0 0 0 0.12 1.25 0 0 0 -0.48"/></filter>');
  p.push('</defs>');
  return p.join('\n');
}

// ---------- 组装 SVG ----------
function build() {
  const L = [];
  L.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-labelledby="rb-title rb-desc">`);
  L.push('<title id="rb-title">俯视河床 · 手绘风格（150×150）</title>');
  L.push('<desc id="rb-desc">2D 俯视的河床：水下的卵石与沙地，手绘墨线、铅笔排线与水彩晕染质感。</desc>');
  L.push(defs());

  // 河床底层：沙地 + 水彩晕染 + 沙纹 + 砂砾
  L.push('<g id="bed">');
  L.push(`<rect width="${SIZE}" height="${SIZE}" fill="url(#bedGrad)"/>`);
  L.push('<g filter="url(#wash)">');
  for (const b of BED_BLOBS) {
    L.push(`<ellipse cx="${b.cx}" cy="${b.cy}" rx="${b.rx}" ry="${b.ry}" transform="rotate(${b.rot} ${b.cx} ${b.cy})" fill="${b.fill}" opacity="${b.op}"/>`);
  }
  L.push('</g>');
  L.push('<g fill="none" stroke-linecap="round" filter="url(#wob2)">');
  RIPPLES.forEach((rp, i) => {
    const d = wavePath({ ...rp, phase: i * 1.7 });
    L.push(`<path d="${d}" transform="translate(.5 .9)" stroke="#8f7852" stroke-width="${f(rp.w * 1.1)}" opacity=".52"/>`);
    L.push(
      `<path d="${d}" stroke="#fdf3d5" stroke-width="${f(rp.w)}" opacity=".85" stroke-dasharray="${f(rp.len * rr(0.3, 0.5))} ${f(rr(3, 6))} ${f(rp.len * rr(0.25, 0.4))} ${f(rr(4, 7))}"/>`,
    );
  });
  L.push('</g>');
  L.push('<g id="gravel">');
  L.push(buildGravel());
  L.push('</g>');
  L.push('</g>');

  // 石头（整体套一层轻微的手绘抖动）
  L.push('<g id="stones" filter="url(#wob)">');
  for (const s of stones) L.push(stoneSvg(s));
  L.push('</g>');

  // 水层：青蓝罩染 + 左上受光 + 后景晕染 + 焦散光纹 + 水面高光与气泡
  L.push('<g id="water">');
  L.push(`<rect width="${SIZE}" height="${SIZE}" fill="url(#waterGrad)"/>`);
  L.push(`<rect width="${SIZE}" height="${SIZE}" fill="url(#glow)"/>`);
  L.push('<g filter="url(#wash)">');
  for (const b of POST_BLOBS) {
    L.push(`<ellipse cx="${b.cx}" cy="${b.cy}" rx="${b.rx}" ry="${b.ry}" transform="rotate(${b.rot} ${b.cx} ${b.cy})" fill="${b.fill}" opacity="${b.op}"/>`);
  }
  L.push('</g>');
  L.push('<g fill="none" stroke-linecap="round" filter="url(#wob2)">');
  CAUSTICS.forEach((c, i) => {
    const d = wavePath({ ...c, phase: i * 2.1 });
    L.push(`<path d="${d}" stroke="#f4fef9" stroke-width="1.15" opacity=".42"/>`);
    L.push(
      `<path d="${d}" transform="translate(.5 -.4)" stroke="#ffffff" stroke-width=".65" opacity=".55" stroke-dasharray="${f(rr(9, 16))} ${f(rr(4, 8))} ${f(rr(12, 22))} ${f(rr(5, 9))}"/>`,
    );
  });
  L.push('</g>');
  L.push('<g fill="none" stroke-linecap="round" stroke="#ffffff">');
  for (const g of GLINTS) {
    const rad = g.a * DEG;
    L.push(`<path d="M${f(g.x)} ${f(g.y)}l${f(Math.cos(rad) * g.len)} ${f(Math.sin(rad) * g.len)}" stroke-width="${g.w}" opacity=".75"/>`);
  }
  L.push('</g>');
  for (const b of BUBBLES) {
    L.push(`<circle cx="${b.x}" cy="${b.y}" r="${b.r}" fill="#ffffff" fill-opacity=".1" stroke="#f4fffb" stroke-width=".7" opacity=".8"/>`);
    L.push(`<circle cx="${f(b.x - b.r * 0.34)}" cy="${f(b.y - b.r * 0.36)}" r="${f(b.r * 0.22)}" fill="#ffffff" opacity=".9"/>`);
  }
  L.push('</g>');

  // 收尾：纸纹颗粒 + 轻微暗角
  L.push('<g id="finish">');
  L.push('<rect width="150" height="150" filter="url(#grain)" opacity=".28" style="mix-blend-mode:multiply"/>');
  L.push('<rect width="150" height="150" fill="url(#vignette)"/>');
  L.push('</g>');
  L.push('</svg>');
  return L.join('\n');
}

writeFileSync(OUT, build() + '\n', 'utf8');
console.log(`已生成 ${OUT}（${stones.length} 块石头）`);
