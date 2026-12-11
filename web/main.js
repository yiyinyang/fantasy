import { FPS, action, createGame, elapsedMs, tick } from '../src/game.js';
import { angleToT, powerToT } from '../src/physics.js';
import { LEADERBOARD } from './config.js';
import { createLeaderboard, formatDuration, rankEntries } from './leaderboard.js';
import { createCourtRenderer } from './render.js';
import { createSfx } from './sfx.js';
import { createWebWorld } from './world.js';

const world = createWebWorld();
const sfx = createSfx();

// 记录成绩用的 token：优先用浏览器里的 PAT（静态托管也能写），否则交给本地服务
let token = '';
const board = createLeaderboard({ owner: LEADERBOARD.owner, repo: LEADERBOARD.repo, getToken: () => token });

const TOKEN_KEY = 'text-shot:token';
const NAME_KEY = 'text-shot:name';

function readStored(key) {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, String(value ?? ''));
  } catch {
    /* 隐私模式 / 无 localStorage，忽略 */
  }
}

// 依次尝试：localStorage → 本地 local-secret.json（不会被提交/发布）→ 一次性链接 ?token=
async function loadPrefilledToken() {
  let value = readStored(TOKEN_KEY);
  if (!value) {
    try {
      const res = await fetch('./local-secret.json', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.token) {
          value = String(data.token).trim();
          writeStored(TOKEN_KEY, value);
        }
      }
    } catch {
      /* 没有这个文件就算了 */
    }
  }
  if (!value) {
    try {
      const url = new URL(window.location.href);
      const fromHash = url.hash.startsWith('#token=') ? url.hash.slice('#token='.length) : '';
      const fromQuery = url.searchParams.get('token') ?? '';
      if (fromHash || fromQuery) {
        value = (fromHash || fromQuery).trim();
        writeStored(TOKEN_KEY, value);
        url.searchParams.delete('token');
        url.hash = '';
        window.history.replaceState(null, '', url.toString()); // 从地址栏抹掉
      }
    } catch {
      /* 环境不支持就算了 */
    }
  }
  return value;
}

const dom = {
  stage: document.getElementById('stage'),
  canvas: document.getElementById('court'),
  banner: document.getElementById('banner'),
  hint: document.getElementById('hint'),
  round: document.getElementById('stat-round'),
  points: document.getElementById('stat-points'),
  made: document.getElementById('stat-made'),
  time: document.getElementById('stat-time'),
  distance: document.getElementById('stat-distance'),
  angleMeter: document.getElementById('meter-angle'),
  angleValue: document.getElementById('value-angle'),
  powerMeter: document.getElementById('meter-power'),
  powerValue: document.getElementById('value-power'),
  mute: document.getElementById('mute'),
  boardList: document.getElementById('board-list'),
  boardIssue: document.getElementById('board-issue'),
  boardNote: document.getElementById('board-note'),
  playerName: document.getElementById('player-name'),
  playerToken: document.getElementById('player-token'),
  result: document.getElementById('result'),
  resultPoints: document.getElementById('result-points'),
  resultMade: document.getElementById('result-made'),
  resultTime: document.getElementById('result-time'),
  resultRank: document.getElementById('result-rank'),
  resultStatus: document.getElementById('result-status'),
};

let game = createGame({ layout: world.layout });
const renderer = createCourtRenderer({ canvas: dom.canvas, world });

let guideOn = true;
let shake = 0;
let bannerTimer = 0;
let prevBall = { x: world.layout.release.x, y: world.layout.release.y };

const HINTS = {
  ready: '按 空格 / 点击球场　开始 10 球挑战',
  angle: '角度指针在扫动，看准了按 空格 锁定',
  power: '看准力度，再按 空格 出手',
  flight: '球在空中…',
  result: '空格 继续下一球（稍后自动继续）',
  over: '10 球结束，按 空格 再来一局',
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
  const seconds = (elapsedMs(game) / 1000).toFixed(1);
  const key = [game.round, game.points, game.made, game.distance, seconds, deg, pct, game.phase].join('|');
  if (key === hudKey) return;
  hudKey = key;

  dom.round.textContent = `${Math.max(1, game.round)}/${game.rounds}`;
  dom.points.textContent = String(game.points);
  dom.made.textContent = `${game.made}/${game.rounds}`;
  dom.time.textContent = `${seconds}s`;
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
  if (wasFlight && (game.phase === 'result' || game.phase === 'over')) {
    onShotEnd();
    if (game.phase === 'over') onGameOver();
  }
}

// ---------- 一局结束：结算 + 记录成绩 ----------
function currentName() {
  const raw = dom.playerName?.value ?? '';
  return String(raw).trim() || '匿名';
}

function showResultCard() {
  dom.resultPoints.textContent = String(game.points);
  dom.resultMade.textContent = `${game.made}/${game.rounds}`;
  dom.resultTime.textContent = formatDuration(game.finalMs);
  dom.resultRank.textContent = '';
  dom.resultStatus.textContent = '正在记录成绩…';
  dom.resultStatus.className = 'result-status';
  dom.result.hidden = false;
  requestAnimationFrame(() => dom.result.classList.add('show'));
}

function hideResultCard() {
  dom.result.classList.remove('show');
  setTimeout(() => {
    if (!dom.result.classList.contains('show')) dom.result.hidden = true;
  }, 240);
}

async function onGameOver() {
  showResultCard();
  const played = { name: currentName(), points: game.points, made: game.made, rounds: game.rounds, ms: game.finalMs };
  try {
    const result = await board.submit(played);
    await refreshBoard();

    if (result.rank) dom.resultRank.textContent = `第 ${result.rank} 名`;

    if (result.ok) {
      const via = result.channel === 'pat' ? '（本机 PAT）' : '';
      dom.resultStatus.textContent = `已记到 GitHub${result.issue ? ` Issue #${result.issue}` : ''}${via}`;
      dom.resultStatus.className = 'result-status ok';
    } else if (result.qualified === false) {
      dom.resultStatus.textContent = `只留前 ${result.keep ?? LEADERBOARD.keep} 名，这局排第 ${result.rank ?? '-'}，没有记录`;
      dom.resultStatus.className = 'result-status warn';
    } else {
      const hint =
        !token && /404|Failed to fetch|NetworkError|Load failed/i.test(String(result.error))
          ? '：静态托管没有后端，在下面「记录用 PAT」填一枚 Issues 读写的 token 即可（只存在这台浏览器）'
          : '';
      dom.resultStatus.textContent = `没能记录：${result.error}${hint}`;
      dom.resultStatus.className = 'result-status err';
    }
  } catch (error) {
    dom.resultStatus.textContent = `没能记录：${error?.message ?? error}`;
    dom.resultStatus.className = 'result-status err';
  }
}

// ---------- 排行榜 UI ----------
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function renderBoard(list) {
  if (!list.length) {
    dom.boardList.innerHTML = '<li class="board-empty">还没有成绩，打完一局就会出现在这里</li>';
    return;
  }
  dom.boardList.innerHTML = list
    .map((item, index) => {
      const isTop = index === 0 ? ' class="top1"' : '';
      const rank = String(index + 1).padStart(2, '0');
      return `<li${isTop}><span class="board-rank">${rank}</span><span class="board-name">${escapeHtml(item.name)}</span><span class="board-points">${item.points} 分</span><span class="board-made">${item.made}/${item.rounds}</span><span class="board-time">${formatDuration(item.ms)}</span></li>`;
    })
    .join('');
}

async function refreshBoard() {
  const data = await board.load({ force: true });
  const ranked = rankEntries(data.entries);
  renderBoard(ranked.slice(0, LEADERBOARD.topN));
  dom.boardIssue.textContent = data.issue ? `· Issue #${data.issue}` : '';
  dom.boardNote.textContent = data.error
    ? `读取失败：${data.error}`
    : data.note ??
      `每局 ${LEADERBOARD.rounds} 球，按总分降序、用时升序排名，只记录前 ${LEADERBOARD.keep} 名（显示前 ${LEADERBOARD.topN}）。记录方式：${
        token ? '本机 PAT（只存在这台浏览器）' : '本地服务 npm run web（静态托管下只读）'
      }`;
  return ranked;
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
  if (before === 'over') {
    renderer.particles.clear();
    shake = 0;
    dom.banner.className = 'banner';
    hideResultCard();
  }
  syncHud();
}

function restart() {
  game = createGame({ layout: world.layout });
  prevBall = { x: world.layout.release.x, y: world.layout.release.y };
  renderer.particles.clear();
  clearTimeout(bannerTimer);
  dom.banner.className = 'banner';
  hideResultCard();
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

  // 昵称记在本机
  const savedName = readStored(NAME_KEY);
  if (savedName) dom.playerName.value = savedName;
  dom.playerName.addEventListener('input', () => writeStored(NAME_KEY, dom.playerName.value.trim()));

  // 记录用 PAT：改了立刻生效（存本机，不上传）
  dom.playerToken.addEventListener('change', () => {
    token = dom.playerToken.value.trim();
    writeStored(TOKEN_KEY, token);
    refreshBoard();
  });

  // 开局先读一次排行榜
  refreshBoard();

  // 本机若有预置 token（local-secret.json 或 ?token= 链接），填进输入框再读一次
  loadPrefilledToken()
    .then((value) => {
      if (!value) return;
      token = value;
      dom.playerToken.value = value;
      refreshBoard();
    })
    .catch(() => {});

  requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(loop);
  });
}

boot();
