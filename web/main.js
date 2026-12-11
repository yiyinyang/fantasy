import { FPS, action, createGame, tick } from '../src/game.js';
import { angleToT, powerToT } from '../src/physics.js';
import { createCourtRenderer } from './render.js';
import { createSfx } from './sfx.js';
import { createWebWorld } from './world.js';

const world = createWebWorld();
const sfx = createSfx();

const dom = {
  stage: document.getElementById('stage'),
  canvas: document.getElementById('court'),
  banner: document.getElementById('banner'),
  hint: document.getElementById('hint'),
  points: document.getElementById('stat-points'),
  made: document.getElementById('stat-made'),
  streak: document.getElementById('stat-streak'),
  best: document.getElementById('stat-best'),
  distance: document.getElementById('stat-distance'),
  angleMeter: document.getElementById('meter-angle'),
  angleValue: document.getElementById('value-angle'),
  powerMeter: document.getElementById('meter-power'),
  powerValue: document.getElementById('value-power'),
  mute: document.getElementById('mute'),
};

let game = createGame({ layout: world.layout });
const renderer = createCourtRenderer({ canvas: dom.canvas, world });

let guideOn = true;
let shake = 0;
let bannerTimer = 0;
let prevBall = { x: world.layout.release.x, y: world.layout.release.y };

const HINTS = {
  ready: '按 空格 / 点击球场　开始瞄篮',
  angle: '角度指针在扫动，看准了按 空格 锁定',
  power: '看准力度，再按 空格 出手',
  flight: '球在空中…',
  result: '空格 继续下一球（稍后自动继续）',
};

function fit() {
  const width = dom.stage.clientWidth;
  if (!width) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.resize(width, ratio);
}

function showBanner(text, tone) {
  dom.banner.textContent = text;
  dom.banner.className = `banner show ${tone}`;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    dom.banner.className = 'banner';
  }, 1500);
}

let hudKey = '';
function syncHud() {
  const pct = Math.round(powerToT(game.power) * 100);
  const deg = Math.round(game.angleDeg);
  const key = [game.points, game.made, game.attempts, game.streak, game.bestStreak, game.distance, deg, pct, game.phase].join('|');
  if (key === hudKey) return;
  hudKey = key;

  dom.points.textContent = String(game.points);
  dom.made.textContent = `${game.made}/${game.attempts}`;
  dom.streak.textContent = String(game.streak);
  dom.best.textContent = String(game.bestStreak);
  dom.distance.textContent = String(game.distance);
  dom.angleValue.textContent = `${deg}°`;
  dom.powerValue.textContent = `${pct}%`;
  dom.angleMeter.style.setProperty('--pos', `${(angleToT(game.angleDeg) * 100).toFixed(2)}%`);
  dom.powerMeter.style.setProperty('--pos', `${(powerToT(game.power) * 100).toFixed(2)}%`);
  dom.angleMeter.classList.toggle('active', game.phase === 'angle');
  dom.powerMeter.classList.toggle('active', game.phase === 'power');
  dom.hint.textContent = HINTS[game.phase] ?? '';
}

function onShotEnd() {
  const ball = game.ball;
  const hoop = game.hoop;
  if (ball.scored) {
    const swish = !ball.touchedRim && !ball.touchedBoard;
    renderer.particles.burst(hoop.rimBackX - 3, hoop.rimY, {
      count: swish ? 26 : 16,
      hue: swish ? 160 : 36,
      speed: swish ? 12 : 9,
    });
    sfx.score(swish);
    shake = swish ? 3 : 6;
    showBanner(game.message, 'good');
  } else {
    if (ball.touchedRim || ball.touchedBoard) shake = 9;
    sfx.miss();
    showBanner(game.message, 'bad');
  }
}

function stepGame() {
  if (game.ball && game.phase === 'flight') prevBall = { x: game.ball.x, y: game.ball.y };
  const wasFlight = game.phase === 'flight';
  tick(game);
  if (wasFlight && game.phase === 'result') onShotEnd();
}

function press() {
  const before = game.phase;
  action(game);
  if (game.phase === before) return;

  if (game.phase === 'flight') {
    prevBall = { x: world.layout.release.x, y: world.layout.release.y };
    sfx.release();
  } else {
    sfx.tick();
  }
  if (before === 'result') {
    renderer.particles.clear();
    shake = 0;
  }
  syncHud();
}

function restart() {
  game = createGame({ layout: world.layout });
  prevBall = { x: world.layout.release.x, y: world.layout.release.y };
  renderer.particles.clear();
  clearTimeout(bannerTimer);
  dom.banner.className = 'banner';
  hudKey = '';
  shake = 0;
  syncHud();
}

function toggleMute() {
  const muted = sfx.toggleMute();
  dom.mute.textContent = muted ? '🔇' : '🔊';
  dom.mute.setAttribute('aria-pressed', String(muted));
  dom.mute.title = muted ? '音效已关闭（M）' : '音效已开启（M）';
}

function toggleGuide() {
  guideOn = !guideOn;
  showBanner(guideOn ? '轨迹提示：开' : '轨迹提示：关', 'tone');
}

window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') {
    event.preventDefault();
    press();
    return;
  }
  if (event.key === 'r' || event.key === 'R') {
    restart();
    return;
  }
  if (event.key === 'm' || event.key === 'M') {
    toggleMute();
    return;
  }
  if (event.key === 'g' || event.key === 'G') toggleGuide();
});

dom.stage.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  press();
});
dom.mute.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleMute();
});

// 固定 30Hz 逻辑 + 60Hz 渲染，球的位置在两次逻辑帧之间插值，看起来更顺滑
const STEP = 1 / FPS;
let acc = 0;
let last = performance.now();

function loop(now) {
  const deltaMs = Math.min(120, now - last);
  last = now;
  acc += deltaMs / 1000;

  let steps = 0;
  while (acc >= STEP && steps < 6) {
    stepGame();
    acc -= STEP;
    steps += 1;
  }

  renderer.draw(game, {
    alpha: acc / STEP,
    prev: prevBall,
    dt: deltaMs / 1000,
    dtFrames: steps,
    time: now,
    shake,
    guide: guideOn,
  });
  shake *= 0.82;
  syncHud();

  requestAnimationFrame(loop);
}

function boot() {
  fit();
  new ResizeObserver(fit).observe(dom.stage);
  window.addEventListener('resize', fit);
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    acc = 0;
  });
  dom.mute.title = '音效已开启（M）';
  syncHud();
  requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(loop);
  });
}

boot();
