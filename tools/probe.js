// 调参辅助脚本：检查每个距离是否可解、以及“力度”容错窗口有多宽。
// 用法：node tools/probe.js
import { createLayout } from '../src/layout.js';
import { ANGLE_MIN, ANGLE_MAX, POWER_MIN, POWER_MAX, createHoop, createShot, stepShot, courtEnv, MAX_FLIGHT_FRAMES } from '../src/physics.js';
import { SWEEP_FRAMES } from '../src/game.js';

const layout = createLayout(80, 30);
const env = courtEnv(layout);
const MAX = layout.maxDistance;

function scores(hoop, angle, power) {
  const shot = createShot({ angleDeg: angle, power, release: layout.release, hoop });
  let guard = 0;
  while (!shot.done && guard++ < MAX_FLIGHT_FRAMES) stepShot(shot, env);
  return shot;
}

const rows = [];
for (let d = Math.max(6, layout.minDistance - 6); d <= MAX; d += 1) {
  const hoop = createHoop({ distance: d, releaseX: layout.release.x, rimY: layout.rimY, boardTop: layout.boardTop });
  let best = null;
  for (let a = ANGLE_MIN; a <= ANGLE_MAX; a += 1) {
    // 在该角度下统计可进球的力度区间
    let lo = null;
    let hi = null;
    for (let p = POWER_MIN; p <= POWER_MAX + 1e-9; p += 0.002) {
      if (scores(hoop, a, p).scored) {
        if (lo === null) lo = p;
        hi = p;
      }
    }
    if (lo !== null) {
      const width = hi - lo; // 力度容错窗口
      const meterFrac = width / (POWER_MAX - POWER_MIN);
      const frames = meterFrac * SWEEP_FRAMES;
      const ms = (frames / 30) * 1000;
      if (!best || width > best.width) best = { angle: a, lo, hi, width, ms };
    }
  }
  rows.push({
    distance: d,
    ok: best ? 'yes' : 'NO',
    angle: best ? best.angle : '-',
    powerWindow: best ? best.lo.toFixed(3) + '~' + best.hi.toFixed(3) : '-',
    meterCells: best ? (best.width / (POWER_MAX - POWER_MIN) * 16).toFixed(1) : '-',
    timeWindowMs: best ? best.ms.toFixed(0) : '-',
  });
}
console.table(rows);
console.log('layout:', { width: layout.width, height: layout.height, groundY: layout.groundY, rimY: layout.rimY, release: layout.release, minD: layout.minDistance, maxD: layout.maxDistance });
console.log('sweep frames:', SWEEP_FRAMES, '=> seconds', (SWEEP_FRAMES / 30).toFixed(2));
