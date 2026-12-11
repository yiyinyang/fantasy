import { angleFromT, angleToT, courtEnv, createHoop, createShot, powerFromT, powerToT, stepShot } from './physics.js';

// 固定 30fps：物理按帧推进，仪表指针也按帧扫动，手感与终端性能无关。
export const FPS = 30;
export const SWEEP_FRAMES = 66; // 指针从一个端点扫到另一个端点所需帧数（约 2.2 秒）
export const RESULT_FRAMES = 75; // 结果画面停留帧数（约 2.5 秒后自动下一球）
export const DISTANCE_RANGE = [20, 38];

export function createGame({ layout, rng = Math.random }) {
  const game = {
    layout,
    rng,
    phase: 'ready', // ready -> angle -> power -> flight -> result
    angleT: 0.5,
    angleDir: 1,
    angleDeg: angleFromT(0.5),
    powerT: 0.3,
    powerDir: 1,
    power: powerFromT(0.3),
    ball: null,
    hoop: null,
    distance: 0,
    attempts: 0,
    made: 0,
    streak: 0,
    bestStreak: 0,
    points: 0,
    message: '',
    messageTone: 'dim',
    resultFrames: 0,
    frame: 0,
  };
  nextRound(game);
  game.phase = 'ready';
  return game;
}

// 场地尺寸变化（窗口 resize）时重新摆放篮筐
export function applyLayout(game, layout) {
  game.layout = layout;
  if (game.distance) {
    game.distance = clampDistance(game, game.distance);
    game.hoop = createHoop({
      distance: game.distance,
      releaseX: layout.release.x,
      rimY: layout.rimY,
      boardTop: layout.boardTop,
    });
  }
  return game;
}

function clampDistance(game, distance) {
  const min = Math.min(DISTANCE_RANGE[0], game.layout.maxDistance);
  const max = Math.max(min, Math.min(DISTANCE_RANGE[1], game.layout.maxDistance));
  return Math.min(max, Math.max(min, Math.round(distance)));
}

export function nextRound(game) {
  const { layout, rng } = game;
  const min = Math.min(DISTANCE_RANGE[0], layout.maxDistance);
  const max = Math.max(min, Math.min(DISTANCE_RANGE[1], layout.maxDistance));
  const distance = Math.round(min + (max - min) * rng());

  game.phase = 'angle';
  game.distance = distance;
  game.hoop = createHoop({
    distance,
    releaseX: layout.release.x,
    rimY: layout.rimY,
    boardTop: layout.boardTop,
  });
  game.ball = null;
  game.resultFrames = 0;
  game.message = '';
  game.messageTone = 'dim';

  // 每球指针起点/方向都不同，避免形成固定节奏
  game.angleT = 0.15 + rng() * 0.7;
  game.angleDir = rng() < 0.5 ? 1 : -1;
  game.angleDeg = angleFromT(game.angleT);
  game.powerT = 0.1 + rng() * 0.6;
  game.powerDir = rng() < 0.5 ? 1 : -1;
  game.power = powerFromT(game.powerT);
  return game;
}

// 三角波：指针在 [0,1] 之间来回扫
function sweep(t, dir) {
  let next = t + dir / SWEEP_FRAMES;
  let nextDir = dir;
  if (next > 1) {
    next = 2 - next;
    nextDir = -1;
  } else if (next < 0) {
    next = -next;
    nextDir = 1;
  }
  return [Math.min(1, Math.max(0, next)), nextDir];
}

export function tick(game) {
  game.frame += 1;
  if (game.phase === 'angle') {
    [game.angleT, game.angleDir] = sweep(game.angleT, game.angleDir);
    game.angleDeg = angleFromT(game.angleT);
    return game;
  }
  if (game.phase === 'power') {
    [game.powerT, game.powerDir] = sweep(game.powerT, game.powerDir);
    game.power = powerFromT(game.powerT);
    return game;
  }
  if (game.phase === 'flight') {
    stepShot(game.ball, courtEnv(game.layout));
    if (game.ball.done) finishShot(game);
    return game;
  }
  if (game.phase === 'result') {
    game.resultFrames += 1;
    if (game.resultFrames >= RESULT_FRAMES) nextRound(game);
  }
  return game;
}

// 空格：开始 → 锁定角度 → 出手 → 下一球
export function action(game) {
  if (game.phase === 'ready') {
    game.phase = 'angle';
    return true;
  }
  if (game.phase === 'angle') {
    game.phase = 'power';
    game.message = '';
    return true;
  }
  if (game.phase === 'power') {
    game.phase = 'flight';
    game.ball = createShot({
      angleDeg: game.angleDeg,
      power: game.power,
      release: game.layout.release,
      hoop: game.hoop,
    });
    return true;
  }
  if (game.phase === 'result') {
    nextRound(game);
    return true;
  }
  return false;
}

// 直接指定出手参数（demo / 测试用，绕过仪表盘）
export function setShot(game, { angleDeg, power }) {
  game.angleT = angleToT(angleDeg);
  game.angleDeg = angleDeg;
  game.powerT = powerToT(power);
  game.power = power;
  return game;
}

function finishShot(game) {
  const ball = game.ball;
  game.phase = 'result';
  game.resultFrames = 0;
  game.attempts += 1;

  if (ball.scored) {
    const swish = !ball.touchedRim && !ball.touchedBoard;
    const points = swish ? 3 : 2;
    game.made += 1;
    game.streak += 1;
    game.bestStreak = Math.max(game.bestStreak, game.streak);
    game.points += points;
    game.message = swish ? `空心球！+${points}` : `进了！+${points}`;
    game.messageTone = 'good';
  } else {
    game.streak = 0;
    game.message = ball.touchedBoard ? '打板了，没进…' : ball.touchedRim ? '砸到篮筐了…' : '三不沾…';
    game.messageTone = 'bad';
  }
  return game;
}
