import test from 'node:test';
import assert from 'node:assert/strict';

import { action, createGame, tick } from '../src/game.js';
import { FIGURE, createCourtRenderer } from '../web/render.js';
import { createWebWorld } from '../web/world.js';
import { createStubCanvas } from '../tools/stub-canvas.js';

test('画布渲染：各个阶段都能画完，而且真的产生了绘制调用', () => {
  const world = createWebWorld();
  const { canvas, calls } = createStubCanvas();
  const renderer = createCourtRenderer({ canvas, world });

  const proj = renderer.resize(790, 2);
  assert.equal(canvas.width, Math.round(proj.width * 2), '按 devicePixelRatio 放大画布');
  assert.ok(Math.abs(canvas.height - proj.height * 2) <= 1);

  const game = createGame({ layout: world.layout, rng: () => 0.4 });
  const phases = new Set();
  let frames = 0;

  for (let frame = 0; frame < 200; frame++) {
    if ([0, 3, 5, 9].includes(frame)) action(game);
    tick(game);
    phases.add(game.phase);
    const before = calls.length;
    assert.doesNotThrow(() => {
      renderer.draw(game, {
        alpha: 0.5,
        prev: { x: world.layout.release.x, y: world.layout.release.y },
        dt: 1 / 60,
        dtFrames: 1,
        time: frame * 16,
        shake: 4,
        guide: true,
      });
    });
    assert.ok(calls.length > before, `第 ${frame} 帧应该有绘制调用`);
    if (game.ball) frames += 1;
  }

  assert.ok(frames > 0, '应该投出过球');
  assert.ok(phases.has('flight'), '应该经历飞行阶段');
  assert.ok(phases.size >= 3, '应该覆盖多个阶段');
  assert.ok(calls.some((call) => call.name === 'ellipse'), '应该画过篮筐/人物这类椭圆/圆');
  assert.ok(calls.some((call) => call.name === 'stroke'), '应该画过线条');
});

test('关掉轨迹提示后瞄准点会消失', () => {
  const world = createWebWorld();
  const { canvas, calls } = createStubCanvas();
  const renderer = createCourtRenderer({ canvas, world });
  renderer.resize(790, 1);
  const game = createGame({ layout: world.layout, rng: () => 0.4 });
  action(game); // ready -> angle，此时有瞄准提示

  const countDots = (guide) => {
    const from = calls.length;
    renderer.draw(game, { alpha: 1, dt: 0, time: 0, guide });
    return calls.slice(from).filter((call) => call.name === 'arc').length;
  };

  assert.ok(countDots(true) > countDots(false), '开提示时应该多画一些点');
});

test('渲染坐标映射正确：球停在出手点，篮圈画在 rimY 上', () => {
  const world = createWebWorld();
  const { canvas, calls } = createStubCanvas();
  const renderer = createCourtRenderer({ canvas, world });
  const proj = renderer.resize(790, 1);
  const game = createGame({ layout: world.layout, rng: () => 0.4 });

  renderer.draw(game, { alpha: 1, dt: 0, time: 0, guide: false });

  const rimY = proj.py(game.hoop.rimY);
  const rimLine = calls.find(
    (call) => call.name === 'lineTo' && Math.abs(call.args[1] - rimY) < 1e-6 && call.args[0] > proj.px(game.hoop.rimTipX),
  );
  assert.ok(rimLine, '篮圈应该画在 rimY 这条水平线上');

  const releaseX = proj.px(world.layout.release.x);
  const releaseY = proj.py(world.layout.release.y);
  const ball = calls.filter(
    (call) => call.name === 'arc' && Math.abs(call.args[0] - releaseX) < 1e-6 && Math.abs(call.args[1] - releaseY) < 1e-6,
  );
  assert.ok(ball.length > 0, '还没出手时球应该停在出手点');
  assert.ok(releaseY < proj.py(world.layout.groundY), '出手点在地面之上');
});

test('进球粒子会随寿命自行清空', () => {
  const world = createWebWorld();
  const { canvas } = createStubCanvas();
  const renderer = createCourtRenderer({ canvas, world });
  renderer.resize(400, 1);

  renderer.particles.burst(20, 12, { count: 12 });
  assert.equal(renderer.particles.items.length, 12);
  renderer.particles.update(0.2);
  assert.equal(renderer.particles.items.length, 12, '短时间内还没消失');
  renderer.particles.update(3);
  assert.equal(renderer.particles.items.length, 0, '寿命到了要清掉');
});

test('人物是纯黑剪影：黑色填充 + 一圈浅色轮廓，没有肤色/球衣/头发色', () => {
  const world = createWebWorld();
  const { canvas, calls } = createStubCanvas();
  const renderer = createCourtRenderer({ canvas, world });
  renderer.resize(790, 1);
  const game = createGame({ layout: world.layout, rng: () => 0.4 });

  renderer.draw(game, { alpha: 1, dt: 0, time: 0, guide: false });

  const filled = calls.filter((call) => call.name === 'set:fillStyle').map((call) => String(call.args[0]));
  const stroked = calls.filter((call) => call.name === 'set:strokeStyle').map((call) => String(call.args[0]));

  assert.ok(filled.includes(FIGURE.ink), '人物主体应该用纯黑填充');
  assert.ok(stroked.includes(FIGURE.rim), '应该先描一圈浅色轮廓，保证深色背景下看得清');

  // 之前那个“有肤色/球衣/头发”的彩色小人用过的颜色，一个都不许再出现
  for (const banned of ['#f7cba4', '#21d3c2', '#0e8f86', '#111a2b', '#1b2438', '#3ae8d6', '#0b1220']) {
    assert.ok(!filled.includes(banned), `不该再出现 ${banned}`);
    assert.ok(!stroked.includes(banned), `不该再出现 ${banned}`);
  }
});

