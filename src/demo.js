import { createLayout } from './layout.js';
import { FPS, action, createGame, nextRound, setShot, tick } from './game.js';
import { renderScreen } from './render.js';
import { findScoringShot, powerToT } from './physics.js';

// 简易线性同余伪随机，保证 --demo 每次输出一致
function seededRandom(seed = 20240101) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

// 非交互演示：自动算出能进的参数再出手，可在没有 TTY 的终端/CI 里跑。
export function runDemo({
  shots = 3,
  theme = 'unicode',
  color = false,
  guide = true,
  cols = 80,
  rows = 26,
  log = console.log,
} = {}) {
  const layout = createLayout(cols, rows);
  const game = createGame({ layout, rng: seededRandom() });
  const results = [];

  for (let i = 0; i < shots; i++) {
    if (i > 0) nextRound(game);

    const combo = findScoringShot(layout, game.hoop, { requireClean: true }) ?? { angleDeg: 50, power: 0.9 };
    setShot(game, combo);
    const madeBefore = game.made;

    log('');
    log(`── 第 ${i + 1} 球 · 距离 ${game.distance} · 出手角 ${Math.round(combo.angleDeg)}° · 力度 ${Math.round(powerToT(combo.power) * 100)}% ──`);

    // 一路按空格：ready/angle -> angle/power -> power/flight
    while (game.phase !== 'flight') {
      if (!action(game)) break;
    }

    let guard = 0;
    while (game.phase !== 'result' && guard++ < FPS * 30) tick(game);

    for (const line of renderScreen(game, layout, { theme, color, guide, cols })) log(line);
    log(`结果：${game.message}   累计 ${game.points} 分   命中 ${game.made}/${game.attempts}`);

    results.push({
      distance: game.distance,
      angleDeg: combo.angleDeg,
      power: combo.power,
      scored: game.made > madeBefore,
      message: game.message,
    });
  }

  const made = results.filter((r) => r.scored).length;
  log('');
  log(`演示结束：${made}/${results.length} 球命中，当前总分 ${game.points}，命中率 ${game.made}/${game.attempts}。`);
  return { game, results };
}
