   import test from 'node:test';
import assert from 'node:assert/strict';

import { createLayout } from '../src/layout.js';
import {
  DISTANCE_RANGE,
  FPS,
  RESULT_FRAMES,
  SWEEP_FRAMES,
  action,
  applyLayout,
  createGame,
  nextRound,
  setShot,
  tick,
} from '../src/game.js';
import { ANGLE_MAX, ANGLE_MIN, findScoringShot } from '../src/physics.js';

const fixedRng = () => 0.5;

function shoot(game) {
  action(game); // ready/angle -> angle/power
  action(game); // -> power/flight
  action(game); // -> flight（多按一次无副作用）
  let guard = 0;
  while (game.phase === 'flight' && guard++ < FPS * 20) tick(game);
  return game;
}

test('状态机：ready -> angle -> power -> flight -> result -> 下一球', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  assert.equal(game.phase, 'ready');

  action(game);
  assert.equal(game.phase, 'angle');

  const before = game.angleT;
  tick(game);
  assert.notEqual(game.angleT, before, '角度指针应该在扫动');
  assert.ok(game.angleDeg >= ANGLE_MIN && game.angleDeg <= ANGLE_MAX);

  action(game);
  assert.equal(game.phase, 'power');
  tick(game);
  assert.ok(game.power > 0);

  action(game);
  assert.equal(game.phase, 'flight');
  assert.ok(game.ball, '出手后应该有球');

  let guard = 0;
  while (game.phase === 'flight' && guard++ < FPS * 20) tick(game);
  assert.equal(game.phase, 'result');
  assert.equal(game.attempts, 1);

  for (let i = 0; i < RESULT_FRAMES + 1; i++) tick(game);
  assert.equal(game.phase, 'angle', '结果画面停留后自动进入下一球');
  assert.equal(game.ball, null);
});

test('指针不会跑出 0~1 区间，且会来回折返', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  action(game);
  const seen = new Set();
  for (let i = 0; i < SWEEP_FRAMES * 3; i++) {
    tick(game);
    assert.ok(game.angleT >= 0 && game.angleT <= 1);
    seen.add(game.angleDir);
  }
  assert.deepEqual([...seen].sort(), [-1, 1], '指针应该往返扫动');
});

test('空心球得 3 分，命中率/连中随之更新', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  const combo = findScoringShot(layout, game.hoop, { requireClean: true });
  assert.ok(combo, '当前篮筐应该能进空心球');

  setShot(game, combo);
  shoot(game);

  assert.equal(game.phase, 'result');
  assert.equal(game.points, 3);
  assert.equal(game.made, 1);
  assert.equal(game.attempts, 1);
  assert.equal(game.streak, 1);
  assert.match(game.message, /空心球/);
  assert.equal(game.messageTone, 'good');
});

test('没进球不得分，连中清零', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  game.streak = 4;

  setShot(game, { angleDeg: ANGLE_MAX, power: 0.62 });
  shoot(game);

  assert.equal(game.phase, 'result');
  assert.equal(game.points, 0);
  assert.equal(game.made, 0);
  assert.equal(game.streak, 0);
  assert.equal(game.messageTone, 'bad');
});

test('每球篮筐距离都在允许范围内', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  for (let i = 0; i < 30; i++) {
    nextRound(game);
    assert.ok(game.distance >= DISTANCE_RANGE[0] && game.distance <= DISTANCE_RANGE[1]);
    assert.ok(game.hoop.rimTipX > layout.release.x);
    assert.ok(game.hoop.rimBackX + 4 < layout.width + 1, '篮架要留在画面内');
  }
});

test('长时间乱按也不会崩、状态始终合法', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: () => 0.62 });
  const phases = new Set(['ready', 'angle', 'power', 'flight', 'result']);
  const presses = [1, 7, 23, 40, 71, 99, 133, 170, 211, 260, 301, 355];

  for (let frame = 0; frame < 3000; frame++) {
    if (presses.includes(frame)) action(game);
    tick(game);

    assert.ok(phases.has(game.phase), `未知阶段 ${game.phase}`);
    assert.ok(game.angleT >= 0 && game.angleT <= 1);
    assert.ok(game.powerT >= 0 && game.powerT <= 1);
    assert.ok(game.angleDeg >= ANGLE_MIN - 1e-9 && game.angleDeg <= ANGLE_MAX + 1e-9);
    if (game.ball) {
      assert.ok(Number.isFinite(game.ball.x) && Number.isFinite(game.ball.y), '球坐标不能是 NaN');
      assert.ok(game.ball.trail.length > 0 && game.ball.trail.length <= 600);
    }
    assert.ok(game.attempts >= game.made);
  }

  assert.ok(game.attempts > 0, '乱按也应该投出过球');
});

test('窗口尺寸变化后会重新摆放篮筐', () => {
  const layout = createLayout(80, 30);
  const game = createGame({ layout, rng: fixedRng });
  const beforeRimY = game.hoop.rimY;

  const small = createLayout(64, 24);
  applyLayout(game, small);

  assert.equal(game.layout, small);
  assert.equal(game.hoop.rimY, small.rimY);
  assert.notEqual(game.hoop.rimY, beforeRimY, '篮筐高度应该跟着新布局走');
  assert.ok(game.distance <= small.maxDistance);
  assert.equal(game.hoop.rimTipX, small.release.x + game.distance);
  assert.ok(game.hoop.rimBackX + 4 <= small.width, '缩窗后篮架仍要在画面内');
});
