import test from 'node:test';
import assert from 'node:assert/strict';

import { createLayout } from '../src/layout.js';
import {
  ANGLE_MAX,
  ANGLE_MIN,
  BALL_RADIUS,
  MAX_FLIGHT_FRAMES,
  POWER_MAX,
  POWER_MIN,
  angleFromT,
  angleToT,
  courtEnv,
  createHoop,
  createShot,
  findScoringShot,
  launchVelocity,
  powerFromT,
  powerToT,
  predictTrail,
  stepShot,
} from '../src/physics.js';

const layout = createLayout(80, 30);
const env = courtEnv(layout);
const makeHoop = (distance) =>
  createHoop({ distance, releaseX: layout.release.x, rimY: layout.rimY, boardTop: layout.boardTop });

test('出手角/力度与仪表盘位置可以互相换算', () => {
  assert.equal(Math.round(angleFromT(0)), ANGLE_MIN);
  assert.equal(Math.round(angleFromT(1)), ANGLE_MAX);
  assert.ok(Math.abs(angleToT(angleFromT(0.37)) - 0.37) < 1e-9);
  assert.ok(Math.abs(powerFromT(powerToT(0.83)) - 0.83) < 1e-9);
});

test('出手速度方向正确：向斜上飞', () => {
  const { vx, vy } = launchVelocity(45, 1);
  assert.ok(vx > 0, 'vx 应该向右');
  assert.ok(vy < 0, 'vy 应该向上（y 轴向下）');
  assert.ok(Math.abs(vx - Math.abs(vy) * (1 / 0.5)) < 1e-9, '屏幕上看应接近 45°');
});

test('篮圈几何：两个短梁之间留出能过球的开口', () => {
  const hoop = makeHoop(28);
  assert.ok(hoop.frontRim.x1 < hoop.gapLeft, '前沿短梁不能伸进开口');
  assert.ok(hoop.backRim.x0 > hoop.gapRight, '篮板侧短梁不能伸进开口');
  assert.ok(hoop.gapRight - hoop.gapLeft > BALL_RADIUS * 2, '开口宽度要大于球直径');
});

test('所有可选距离都存在能进球的出手参数', () => {
  for (let distance = layout.minDistance; distance <= layout.maxDistance; distance += 2) {
    const combo = findScoringShot(layout, makeHoop(distance));
    assert.ok(combo, `距离 ${distance} 应该存在可进球的组合`);
  }
});

test('存在“空心球”组合：进球且不碰筐不碰板', () => {
  const hoop = makeHoop(30);
  const combo = findScoringShot(layout, hoop, { requireClean: true });
  assert.ok(combo);
  const shot = createShot({ angleDeg: combo.angleDeg, power: combo.power, release: layout.release, hoop });
  let guard = 0;
  while (!shot.done && guard++ < MAX_FLIGHT_FRAMES) stepShot(shot, env);
  assert.equal(shot.scored, true);
  assert.equal(shot.touchedRim, false);
  assert.equal(shot.touchedBoard, false);
});

test('力度太小的球进不了筐', () => {
  const hoop = makeHoop(layout.maxDistance);
  const shot = createShot({ angleDeg: ANGLE_MAX, power: POWER_MIN, release: layout.release, hoop });
  let guard = 0;
  while (!shot.done && guard++ < MAX_FLIGHT_FRAMES) stepShot(shot, env);
  assert.equal(shot.scored, false);
  assert.equal(shot.done, true, '球应该落地并结束');
});

test('再离谱的球也不会飞出画面、也不会卡死', () => {
  const hoop = makeHoop(30);
  for (const angle of [ANGLE_MIN, 35, 45, 60, ANGLE_MAX]) {
    for (const power of [POWER_MIN, 0.8, POWER_MAX]) {
      const shot = createShot({ angleDeg: angle, power, release: layout.release, hoop });
      let guard = 0;
      while (!shot.done && guard++ < MAX_FLIGHT_FRAMES) stepShot(shot, env);
      assert.equal(shot.done, true, `angle=${angle} power=${power} 应该结束`);
      const minY = Math.min(...shot.trail.map((p) => p[1]));
      const maxY = Math.max(...shot.trail.map((p) => p[1]));
      const maxX = Math.max(...shot.trail.map((p) => p[0]));
      assert.ok(minY >= 0.4, `不能飞出画面上沿 (minY=${minY})`);
      assert.ok(maxY <= env.groundY, `不能穿到地下 (maxY=${maxY})`);
      assert.ok(maxX <= env.width + 4, `不能飞出画面右侧 (maxX=${maxX})`);
    }
  }
});

test('预览轨迹只画到最高点之前，不会泄露落点', () => {
  const shot = createShot({ angleDeg: 60, power: 0.9, release: layout.release, hoop: makeHoop(30) });
  const points = predictTrail({ x: shot.x, y: shot.y, vx: shot.vx, vy: shot.vy });
  assert.ok(points.length > 3);
  for (const point of points) assert.ok(point.y < layout.groundY);
});
