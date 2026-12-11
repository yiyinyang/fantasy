import test from 'node:test';
import assert from 'node:assert/strict';

import { textWidth } from '../src/canvas.js';
import { createLayout } from '../src/layout.js';
import { action, createGame, tick } from '../src/game.js';
import { renderScreen } from '../src/render.js';
import { THEMES } from '../src/theme.js';

const plain = (lines) => lines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ''));

function frames(cols, rows) {
  const layout = createLayout(cols, rows);
  const game = createGame({ layout, rng: () => 0.4 });
  const render = (opts = {}) => renderScreen(game, layout, { theme: 'ascii', color: false, cols, ...opts });
  return { layout, game, render };
}

test('画面行数 = 画布高度 + 记分栏/分隔线/仪表盘/提示行', () => {
  const { layout, render } = frames(80, 30);
  const lines = render();
  assert.equal(lines.length, layout.height + 4);
});

test('人物、篮球、篮筐、篮板、支架都在画面里', () => {
  const { game, render, layout } = frames(80, 30);
  const lines = plain(render());
  const body = lines.slice(1, 1 + layout.height);

  const headRow = body[layout.headRow];
  const armRow = body[layout.headRow + 1];
  const legRow = body[layout.headRow + 2];
  assert.match(headRow, / O /, '人物头应该画出来');
  assert.match(armRow, /\/\|\\/, '人物手臂应该画出来');
  assert.match(legRow, /\/ \\/, '人物腿应该画出来');
  assert.match(body[layout.headRow - 1], /o/, '球应该停在出手点上');

  const rimRow = body[game.hoop.rimY];
  assert.match(rimRow, /\+-+\|/, '篮圈画成 +---+ 的样子，右端接篮板');
  assert.match(body[game.hoop.rimY - 1], /\|/, '篮板应该立着');
  assert.match(body[layout.groundY - 1], /\|/, '篮架立柱应该通到地面');
});

test('轨迹提示可以关掉', () => {
  const { game, render } = frames(80, 30);
  action(game); // ready -> angle，此时会画瞄准提示
  const count = (text) => [...text].filter((ch) => ch === '.').length;
  const withGuide = count(plain(render()).join(''));
  const withoutGuide = count(plain(render({ guide: false })).join(''));
  assert.ok(withGuide > withoutGuide, '关掉提示后应该少了那些瞄准点');
});

test('每一行都不会超出终端宽度（记分栏右对齐）', () => {
  for (const [cols, rows] of [
    [64, 24],
    [80, 30],
    [120, 40],
  ]) {
    const { layout, render } = frames(cols, rows);
    const lines = plain(render());
    for (const line of lines) {
      assert.ok(textWidth(line) <= cols, `${cols} 列终端放不下这一行："${line}"`);
    }
    const room = cols - layout.width;
    const offset = room > 1 ? Math.floor(room / 2) : 0;
    assert.equal(textWidth(lines[0]), offset + layout.width, '记分栏应该刚好占满画布宽度');
  }
});

test('颜色开关生效', () => {
  const { render } = frames(80, 30);
  assert.ok(render({ color: true })[0].includes('\x1b['), '开启颜色时应有 ANSI 转义');
  assert.ok(!render({ color: false })[0].includes('\x1b['), '关闭颜色时不应有 ANSI 转义');
});

test('Unicode 主题用的是块状仪表盘', () => {
  const { render } = frames(80, 30);
  const unicodeMeters = plain(render({ theme: 'unicode' })).at(-2);
  const asciiMeters = plain(render({ theme: 'ascii' })).at(-2);
  assert.ok(unicodeMeters.includes(THEMES.unicode.meterFill), 'Unicode 主题应该用 █');
  assert.ok(unicodeMeters.includes(THEMES.unicode.marker), 'Unicode 主题应该用 ◆');
  assert.ok(!asciiMeters.includes(THEMES.unicode.meterFill), 'ASCII 主题不该出现 █');
  assert.ok(asciiMeters.includes(THEMES.ascii.marker), 'ASCII 主题应该用 ^');
});

test('球出手后会随时间推进画面', () => {
  const { game, render } = frames(80, 30);
  action(game);
  action(game);
  action(game);
  const first = plain(render()).join('\n');
  for (let i = 0; i < 6; i++) tick(game);
  const later = plain(render()).join('\n');
  assert.notEqual(first, later, '飞行中画面应该在变化');
});
