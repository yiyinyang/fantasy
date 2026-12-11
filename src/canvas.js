import { COLORS } from './theme.js';

// 一个字符一格的画布：先行后列存字符，同时记录每格颜色。
export class Canvas {
  constructor(width, height, { color = true } = {}) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.color = color;
    this.chars = Array.from({ length: this.height }, () => new Array(this.width).fill(' '));
    this.paint = Array.from({ length: this.height }, () => new Array(this.width).fill(null));
  }

  set(x, y, ch, color = null) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return this;
    this.chars[cy][cx] = String(ch)[0] ?? ' ';
    this.paint[cy][cx] = this.color ? (color ?? null) : null;
    return this;
  }

  text(x, y, str, color = null) {
    [...String(str)].forEach((ch, i) => this.set(x + i, y, ch, color));
    return this;
  }

  hline(x0, x1, y, ch, color = null) {
    const from = Math.min(x0, x1);
    const to = Math.max(x0, x1);
    for (let x = from; x <= to; x++) this.set(x, y, ch, color);
    return this;
  }

  vline(x, y0, y1, ch, color = null) {
    const from = Math.min(y0, y1);
    const to = Math.max(y0, y1);
    for (let y = from; y <= to; y++) this.set(x, y, ch, color);
    return this;
  }

  // 输出为若干行字符串；行尾空白被裁掉，颜色变化处自动插入 ANSI 转义。
  toLines() {
    const lines = [];
    for (let y = 0; y < this.height; y++) {
      let last = -1;
      for (let x = this.width - 1; x >= 0; x--) {
        if (this.chars[y][x] !== ' ') {
          last = x;
          break;
        }
      }
      if (last < 0) {
        lines.push('');
        continue;
      }
      let out = '';
      let current = null;
      for (let x = 0; x <= last; x++) {
        const color = this.paint[y][x];
        if (color !== current) {
          out += color ?? COLORS.reset;
          current = color;
        }
        out += this.chars[y][x];
      }
      if (current) out += COLORS.reset;
      lines.push(out);
    }
    return lines;
  }
}

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

// 终端显示宽度：CJK / 全角字符占 2 列，ANSI 转义不占宽。
export function textWidth(str) {
  const plain = String(str).replace(ANSI_PATTERN, '');
  let width = 0;
  for (const ch of plain) {
    const code = ch.codePointAt(0);
    width += isWide(code) ? 2 : 1;
  }
  return width;
}

function isWide(code) {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f9ff)
  );
}

// 把 "左段 + 空白 + 右段" 拼成恰好 displayWidth 宽的一行。
export function joinSides(left, right, displayWidth, { color = true } = {}) {
  const pad = displayWidth - textWidth(left) - textWidth(right);
  const gap = ' '.repeat(Math.max(1, pad));
  return `${left}${color ? COLORS.reset : ''}${gap}${right}`;
}

// 把纯文本裁到指定显示宽度（不会把 CJK 字符切一半）
export function cutToWidth(str, maxWidth) {
  if (maxWidth <= 0) return '';
  let width = 0;
  let out = '';
  for (const ch of String(str)) {
    const w = isWide(ch.codePointAt(0)) ? 2 : 1;
    if (width + w > maxWidth) break;
    out += ch;
    width += w;
  }
  return out;
}

// 把纯文本片段数组（含颜色）拼成一行，返回 { plain, colored }。
export function segmentsToLine(segments, color = true) {
  let plain = '';
  let colored = '';
  for (const seg of segments) {
    plain += seg.text;
    colored += color && seg.color ? seg.color + seg.text : seg.text;
  }
  return { plain, colored: color ? colored + COLORS.reset : colored };
}
