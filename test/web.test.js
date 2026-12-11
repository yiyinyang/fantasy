import test from 'node:test';
import assert from 'node:assert/strict';

import { createLayout } from '../src/layout.js';
import { createHoop, launchVelocity } from '../src/physics.js';
import { VIEW_ROWS, createProjector, createWebWorld } from '../web/world.js';

test('web 版本沿用终端版校准好的球场数据', () => {
  const world = createWebWorld();
  assert.equal(world.width, 79);
  assert.equal(world.layout.groundY, 24);
  assert.equal(world.layout.rimY, 16);
  assert.deepEqual(world.layout.release, { x: 7, y: 20 });
  assert.equal(world.viewRows, VIEW_ROWS);
  assert.ok(world.viewRows > world.layout.height, '画布要比球场多留一点地板');
});

test('投影保持“1 行 = 2 列宽”，屏幕上 45° 出手仍像 45°', () => {
  const world = createWebWorld();
  const proj = createProjector({ world, cssWidth: 790 });
  assert.equal(proj.unit, 10);
  assert.equal(proj.width, 790);

  const { vx, vy } = launchVelocity(45, 1);
  const screenAngle = (Math.atan2(-vy * proj.sizeY(1), vx * proj.size(1)) * 180) / Math.PI;
  assert.ok(Math.abs(screenAngle - 45) < 1e-6, `屏幕角应该还是 45°，实际 ${screenAngle}`);

  const proj2 = createProjector({ world, cssWidth: 395 });
  assert.equal(proj2.unit, 5, '缩放后比例不变');
  assert.equal(proj2.height, proj.height / 2);
});

test('画布高度装得下篮板、地面和地板', () => {
  const world = createWebWorld();
  const proj = createProjector({ world, cssWidth: 790 });
  const groundPx = proj.py(world.layout.groundY);
  assert.ok(groundPx < proj.height, '地面要落在画布内');
  assert.ok(proj.height - groundPx > proj.size(2), '地面上方还要留出看得见的地板');
  assert.ok(proj.py(world.layout.boardTop) > 0, '篮板顶部不能是负坐标');
});

test('最远距离的篮架、人物的像素位置都在画布内', () => {
  const world = createWebWorld();
  const proj = createProjector({ world, cssWidth: 790 });
  const hoop = createHoop({
    distance: world.layout.maxDistance,
    releaseX: world.layout.release.x,
    rimY: world.layout.rimY,
    boardTop: world.layout.boardTop,
  });
  assert.ok(proj.px(hoop.poleX + 2) < proj.width, '最远距离时立柱和底座仍在画面内');
  assert.ok(proj.px(world.layout.playerX - 1) > 0, '人物不会被裁掉');
  assert.ok(proj.px(world.layout.release.x) > proj.px(world.layout.playerX), '出手点在人物右侧');
});

test('投影和终端布局的距离范围一致，网页版不会突然变简单', () => {
  const terminal = createLayout(80, 30);
  const world = createWebWorld();
  assert.deepEqual(
    { min: world.layout.minDistance, max: world.layout.maxDistance },
    { min: terminal.minDistance, max: terminal.maxDistance },
  );
});
