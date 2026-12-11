// 显示字符与配色集中在这里，方便整体换皮（ASCII / Unicode 两套外观）。

export const COLORS = {
  reset: '\x1b[0m',
  accent: '\x1b[1;96m',
  head: '\x1b[1;97m',
  dim: '\x1b[90m',
  ball: '\x1b[1;93m',
  trail: '\x1b[33m',
  player: '\x1b[1;96m',
  rim: '\x1b[1;91m',
  board: '\x1b[97m',
  pole: '\x1b[90m',
  net: '\x1b[37m',
  ground: '\x1b[90m',
  good: '\x1b[1;92m',
  bad: '\x1b[1;91m',
  meterFill: '\x1b[92m',
  meterTrack: '\x1b[90m',
  marker: '\x1b[1;93m',
  aim: '\x1b[2;33m',
};

const ASCII = {
  ball: 'o',
  trail: '.',
  ground: '-',
  separator: '-',
  rim: '-',
  rimTip: '+',
  board: '|',
  pole: '|',
  netL: '\\',
  netR: '/',
  arm: '-',
  base: '=',
  aim: '.',
  meterTrack: '.',
  meterFill: '=',
  marker: '^',
  player: [' O ', '/|\\', '/ \\'],
};

const UNICODE = {
  ...ASCII,
  ball: '●',
  trail: '·',
  ground: '─',
  separator: '─',
  rim: '─',
  rimTip: '┬',
  aim: '·',
  meterTrack: '░',
  meterFill: '█',
  marker: '◆',
};

export const THEMES = { ascii: ASCII, unicode: UNICODE };

export function getTheme(name) {
  return THEMES[name] ?? THEMES.unicode;
}
