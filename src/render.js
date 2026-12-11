import { Canvas, cutToWidth, joinSides, segmentsToLine, textWidth } from './canvas.js';
import { COLORS, getTheme } from './theme.js';
import { elapsedMs } from './game.js';
import { isLayoutCramped } from './layout.js';
import { angleToT, launchVelocity, powerToT, predictTrail } from './physics.js';

// 把一帧画面渲染成若干行字符串（第一行是记分栏，最后两行是仪表盘和提示）。
export function renderScreen(game, layout, opts = {}) {
  const theme = getTheme(opts.theme);
  const color = opts.color !== false;
  const canvas = new Canvas(layout.width, layout.height, { color });

  drawCourt(canvas, game, layout, theme, color);
  drawPlayer(canvas, layout, theme, color);
  drawGuide(canvas, game, layout, theme, color, opts);
  drawBall(canvas, game, layout, theme, color);

  const offset = screenOffset(layout, opts.cols);
  const pad = ' '.repeat(offset);
  const body = canvas.toLines().map((line) => (line ? pad + line : ''));

  return [
    pad + renderHeader(game, layout, color),
    ...body,
    pad + renderSeparator(layout, theme, color),
    pad + renderMeters(game, layout, theme, color),
    pad + renderHint(game, layout, theme, color),
  ];
}

function screenOffset(layout, cols) {
  const total = cols ?? layout.cols ?? layout.width;
  const room = (total || layout.width) - layout.width;
  return room > 1 ? Math.floor(room / 2) : 0;
}

function drawCourt(canvas, game, layout, theme, color) {
  const hoop = game.hoop;
  const col = (key) => (color ? COLORS[key] : null);

  // 地面
  canvas.hline(0, canvas.width - 1, layout.groundY, theme.ground, col('ground'));
  if (!hoop) return;

  // 篮板
  canvas.vline(hoop.rimBackX, hoop.boardTop, hoop.rimY, theme.board, col('board'));
  // 篮圈：前沿 + 横杆
  canvas.hline(hoop.rimTipX, hoop.rimBackX - 1, hoop.rimY, theme.rim, col('rim'));
  canvas.set(hoop.rimTipX, hoop.rimY, theme.rimTip, col('rim'));
  // 网
  canvas.set(hoop.rimTipX + 1, hoop.rimY + 1, theme.netL, col('net'));
  canvas.set(hoop.rimBackX - 2, hoop.rimY + 1, theme.netR, col('net'));
  canvas.set(hoop.rimTipX + 2, hoop.rimY + 2, theme.netL, col('net'));
  canvas.set(hoop.rimBackX - 3, hoop.rimY + 2, theme.netR, col('net'));
  // 支架：横向支臂 + 立柱 + 底座
  canvas.hline(hoop.rimBackX + 1, hoop.poleX, hoop.rimY - 2, theme.arm, col('pole'));
  canvas.vline(hoop.poleX, hoop.rimY - 2, layout.groundY - 1, theme.pole, col('pole'));
  canvas.hline(hoop.poleX - 1, hoop.poleX + 2, layout.groundY, theme.base, col('pole'));
}

function drawPlayer(canvas, layout, theme, color) {
  const col = color ? COLORS.player : null;
  theme.player.forEach((line, i) => canvas.text(layout.playerX, layout.headRow + i, line, col));
}

function drawGuide(canvas, game, layout, theme, color, opts) {
  if (opts.guide === false) return;
  if (game.phase === 'flight' || game.phase === 'result') return;
  const { vx, vy } = launchVelocity(game.angleDeg, game.power);
  const points = predictTrail({ x: layout.release.x, y: layout.release.y, vx, vy }, { ratio: 0.5 });
  for (const point of points) canvas.set(point.x, point.y, theme.aim, color ? COLORS.aim : null);
}

function drawBall(canvas, game, layout, theme, color) {
  const ball = game.ball;
  if (!ball) {
    // 还没出手：球停在手上
    canvas.set(layout.release.x, layout.release.y, theme.ball, color ? COLORS.ball : null);
    return;
  }
  for (const [x, y] of ball.trail) canvas.set(x, y, theme.trail, color ? COLORS.trail : null);
  canvas.set(ball.x, ball.y, theme.ball, color ? COLORS.ball : null);
}

function renderHeader(game, layout, color) {
  const segments = [
    { text: 'TEXT SHOT', color: COLORS.accent },
    { text: ' 第 ', color: COLORS.dim },
    { text: `${game.round}/${game.rounds}`, color: COLORS.head },
    { text: ' 球 · 总分 ', color: COLORS.dim },
    { text: String(game.points), color: COLORS.head },
    { text: ' · 命中 ', color: COLORS.dim },
    { text: `${game.made}/${game.rounds}`, color: COLORS.head },
    { text: ' · 用时 ', color: COLORS.dim },
    { text: `${(elapsedMs(game) / 1000).toFixed(1)}s`, color: COLORS.head },
  ];
  if (game.streak >= 2) {
    segments.push(
      { text: ' 连中 ', color: COLORS.dim },
      { text: String(game.streak), color: COLORS.good },
    );
  }
  if (game.bestStreak >= 2) {
    segments.push(
      { text: ' 最佳 ', color: COLORS.dim },
      { text: String(game.bestStreak), color: COLORS.head },
    );
  }
  const left = segmentsToLine(segments, color);
  const right = segmentsToLine(
    [
      { text: '距离 ', color: COLORS.dim },
      { text: String(game.distance), color: COLORS.head },
    ],
    color,
  );
  return joinSides(left.colored, right.colored, layout.width, { color });
}

function renderSeparator(layout, theme, color) {
  const line = theme.separator.repeat(layout.width);
  return color ? COLORS.ground + line + COLORS.reset : line;
}

function slider(t, length, { fill, theme, color, active }) {
  const pos = Math.min(length - 1, Math.max(0, Math.round(t * (length - 1))));
  const runs = [];
  for (let i = 0; i < length; i++) {
    let glyph = theme.meterTrack;
    let tone = COLORS.meterTrack;
    if (fill && i < pos) {
      glyph = theme.meterFill;
      tone = COLORS.meterFill;
    }
    if (i === pos) {
      glyph = theme.marker;
      tone = active ? COLORS.marker : COLORS.dim;
    }
    const last = runs[runs.length - 1];
    if (last && last.tone === tone) last.text += glyph;
    else runs.push({ tone, text: glyph });
  }
  const out = runs.map((run) => (color ? run.tone + run.text : run.text)).join('');
  return color ? out + COLORS.reset : out;
}

function renderMeters(game, layout, theme, color) {
  const length = Math.max(8, Math.min(18, Math.floor((layout.width - 30) / 2)));
  const angleActive = game.phase === 'angle';
  const powerActive = game.phase === 'power';

  const left = segmentsToLine(
    [
      { text: '角度 ', color: angleActive ? COLORS.head : COLORS.dim },
      { text: '[', color: COLORS.dim },
      { text: slider(angleToT(game.angleDeg), length, { theme, color, active: angleActive }) },
      { text: '] ', color: COLORS.dim },
      { text: `${Math.round(game.angleDeg)}°`, color: angleActive ? COLORS.marker : COLORS.dim },
    ],
    color,
  );

  const right = segmentsToLine(
    [
      { text: '力度 ', color: powerActive ? COLORS.head : COLORS.dim },
      { text: '[', color: COLORS.dim },
      { text: slider(powerToT(game.power), length, { theme, color, fill: true, active: powerActive }) },
      { text: '] ', color: COLORS.dim },
      { text: `${Math.round(powerToT(game.power) * 100)}%`, color: powerActive ? COLORS.marker : COLORS.dim },
    ],
    color,
  );

  return joinSides(left.colored, right.colored, layout.width, { color });
}

function renderHint(game, layout, theme, color) {
  const seg = (text, tone = 'dim') => ({ text, color: COLORS[tone] });
  const pct = Math.round(powerToT(game.power) * 100);
  let segments;

  if (game.phase === 'ready') {
    segments = [seg('空格 ', 'head'), seg('开始瞄篮  '), seg('看准角度再按空格锁定', 'dim')];
  } else if (game.phase === 'angle') {
    segments = [seg('空格 ', 'head'), seg('锁定角度  '), seg('q ', 'head'), seg('退出')];
  } else if (game.phase === 'power') {
    segments = [seg('空格 ', 'head'), seg('出手！  '), seg(`角度 ${Math.round(game.angleDeg)}° · 力度 ${pct}%`)];
  } else if (game.phase === 'flight') {
    segments = [seg(`球在飞… 角度 ${Math.round(game.angleDeg)}° · 力度 ${pct}%`)];
  } else if (game.phase === 'over') {
    const tone = game.messageTone === 'good' ? 'good' : 'bad';
    segments = [seg(`本局 ${game.points} 分（${game.made}/${game.rounds}）· ${(game.finalMs / 1000).toFixed(1)}s  `, tone), seg('空格 ', 'head'), seg('再来一局')];
  } else {
    const tone = game.messageTone === 'good' ? 'good' : 'bad';
    segments = [seg(`${game.message}  `, tone), seg('空格 ', 'head'), seg('继续')];
  }

  if (isLayoutCramped(layout)) segments.push(seg('   [终端有点小，80x26 更好看]', 'bad'));

  // 终端太窄时把提示裁掉，绝不让这一行换行把画面撑乱
  const kept = [];
  let width = 0;
  for (const item of segments) {
    const itemWidth = textWidth(item.text);
    if (width + itemWidth > layout.width) {
      const rest = layout.width - width;
      if (rest > 0) kept.push({ ...item, text: cutToWidth(item.text, rest) });
      break;
    }
    kept.push(item);
    width += itemWidth;
  }
  return segmentsToLine(kept, color).colored;
}
