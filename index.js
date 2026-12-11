#!/usr/bin/env node
import process from 'node:process';
import readline from 'node:readline';

import { FPS, action, applyLayout, createGame, tick } from './src/game.js';
import { createLayout } from './src/layout.js';
import { renderScreen } from './src/render.js';
import { runDemo } from './src/demo.js';

const VERSION = '1.0.0';

const HELP = `
TEXT SHOT  —  终端里的横版投篮小游戏

用法
  node index.js [选项]

玩法
  1) 角度指针会在 20°~80° 之间来回扫动，按 空格 锁定出手角度
  2) 力度指针接着扫动，再按 空格 出手
  3) 球按真实抛物线飞行、会撞筐撞板，进筐得分：空心球 +3，擦筐/擦板进 +2
  4) 每球篮筐距离都不一样，按 空格 继续（不按也会自动继续）

按键
  空格 / 回车        开始 · 锁定角度 · 出手 · 继续
  r                  重新开始
  q / Esc / Ctrl+C   退出

选项
  --ascii            使用纯 ASCII 外观（默认 Unicode）
  --no-color         关闭彩色
  --no-guide         隐藏瞄准轨迹提示（更难）
  --demo [球数]      非交互演示（默认 3 球），可在无 TTY 的环境运行
  -h, --help         显示帮助
  -v, --version      显示版本

建议终端尺寸：80 列 x 26 行以上。
`;

function parseArgs(argv) {
  const opts = {
    theme: 'unicode',
    color: true,
    guide: true,
    demo: false,
    demoShots: 3,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--ascii') opts.theme = 'ascii';
    else if (arg === '--unicode') opts.theme = 'unicode';
    else if (arg === '--no-color') opts.color = false;
    else if (arg === '--color') opts.color = true;
    else if (arg === '--no-guide') opts.guide = false;
    else if (arg === '--demo') {
      opts.demo = true;
      const next = argv[i + 1];
      if (next && /^\d+$/.test(next)) {
        opts.demoShots = Math.max(1, Math.min(20, Number(next)));
        i += 1;
      }
    } else if (arg === '--help-me') {
      opts.help = true;
    } else {
      console.error(`未知参数：${arg}\n用 --help 查看用法。`);
      process.exitCode = 2;
      return null;
    }
  }
  return opts;
}

function playInteractive(opts) {
  const out = process.stdout;
  let layout = createLayout(out.columns, out.rows);
  let game = createGame({ layout });
  let timer = null;

  out.write('\x1b[?1049h'); // 切到备用屏幕
  out.write('\x1b[?25l'); // 隐藏光标
  out.write('\x1b[2J\x1b[H');

  const renderOpts = () => ({ theme: opts.theme, color: opts.color, guide: opts.guide, cols: out.columns });

  let lastFrame = '';
  function draw() {
    const lines = renderScreen(game, layout, renderOpts());
    const frame = `\x1b[H${lines.map((line) => `${line}\x1b[K`).join('\r\n')}\x1b[J`;
    if (frame === lastFrame) return; // 画面没变就不重画，省 CPU 也不闪
    lastFrame = frame;
    out.write(frame);
  }

  function cleanup() {
    out.write('\x1b[0m\x1b[?25h\x1b[?1049l'); // 恢复颜色/光标/主屏幕
  }

  function quit(code = 0) {
    clearInterval(timer);
    process.stdin.setRawMode?.(false);
    process.stdin.pause();
    cleanup();
    process.exit(code);
  }

  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.setRawMode) process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdin.on('keypress', (str, key) => {
    if (!key) return;
    if (key.ctrl && key.name === 'c') return quit(0);
    if (key.name === 'q' || key.name === 'escape') return quit(0);
    if (key.name === 'r') {
      game = createGame({ layout });
      lastFrame = '';
      draw();
      return undefined;
    }
    if (key.name === 'space' || key.name === 'return' || key.name === 'enter') {
      action(game);
      draw();
    }
    return undefined;
  });

  out.on('resize', () => {
    layout = createLayout(out.columns, out.rows);
    applyLayout(game, layout);
    out.write('\x1b[2J');
    lastFrame = '';
    draw();
  });

  process.on('exit', cleanup);
  process.on('SIGTERM', () => quit(0));

  timer = setInterval(() => {
    tick(game);
    draw();
  }, 1000 / FPS);

  draw();
  return timer;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts) return;

  if (opts.help) {
    console.log(HELP);
    return;
  }
  if (opts.version) {
    console.log(VERSION);
    return;
  }
  if (opts.demo) {
    runDemo({
      shots: opts.demoShots,
      theme: opts.theme,
      color: opts.color && Boolean(process.stdout.isTTY),
      guide: opts.guide,
    });
    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('需要交互式终端（TTY）才能玩。');
    console.error('想看效果可以在命令行里运行：node index.js --demo');
    process.exitCode = 1;
    return;
  }

  playInteractive(opts);
}

main();
