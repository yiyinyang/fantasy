// 投篮物理：横版抛物线 + 篮圈/篮板/地面碰撞。
// 坐标系：x 向右（单位=终端列），y 向下（单位=终端行）。

export const GRAVITY = 0.12; // 每帧竖直加速度（行/帧²）
export const ASPECT = 0.5; // 竖直方向缩放：屏幕上 45° 的出手角在数据里 vy 只有 vx 的一半
export const SPEED_MAX = 3.6; // 力度 1.0 时的速度（列/帧）
export const ANGLE_MIN = 20;
export const ANGLE_MAX = 80;
export const POWER_MIN = 0.6;
export const POWER_MAX = 1.0;

export const BALL_RADIUS = 0.5;
export const RIM_WIDTH = 6; // 篮圈从排头到篮板占的列数
export const RIM_THICKNESS = 0.35; // 篮圈“横梁”的半厚度
export const SUBSTEPS = 8; // 每帧物理细分数，避免高速穿透
export const MAX_FLIGHT_FRAMES = 400;

export function angleFromT(t) {
  return ANGLE_MIN + (ANGLE_MAX - ANGLE_MIN) * clamp01(t);
}

export function powerFromT(t) {
  return POWER_MIN + (POWER_MAX - POWER_MIN) * clamp01(t);
}

export function angleToT(angleDeg) {
  return clamp01((angleDeg - ANGLE_MIN) / (ANGLE_MAX - ANGLE_MIN));
}

export function powerToT(power) {
  return clamp01((power - POWER_MIN) / (POWER_MAX - POWER_MIN));
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

// 出手角（屏幕上看到的度数）+ 力度 → 速度分量
export function launchVelocity(angleDeg, power) {
  const rad = (angleDeg * Math.PI) / 180;
  const speed = SPEED_MAX * power;
  return {
    vx: speed * Math.cos(rad),
    vy: -speed * Math.sin(rad) * ASPECT,
  };
}

// 篮筐几何：rimTipX 是靠近投篮者的一端（前沿），rimBackX 是贴着篮板的一端。
// 篮圈被拆成“前沿短梁 + 篮板侧短梁”两个有厚度的方块，中间的开口才是能进球的通道。
export function createHoop({ distance, releaseX, rimY, boardTop }) {
  const rimTipX = Math.round(releaseX + distance);
  const rimBackX = rimTipX + RIM_WIDTH;
  const gapLeft = rimTipX + 1;
  const gapRight = rimBackX - 1;
  const band = { y0: rimY - RIM_THICKNESS, y1: rimY + RIM_THICKNESS };
  return {
    distance,
    rimTipX,
    rimBackX,
    rimY,
    boardTop,
    poleX: rimBackX + 2,
    gapLeft,
    gapRight,
    frontRim: { x0: rimTipX - 0.5, x1: gapLeft - 0.5, ...band },
    backRim: { x0: gapRight + 0.5, x1: rimBackX + 0.5, ...band },
  };
}

// 圆 vs 轴对齐方块：把球推到表面外，并按法线/切线分解速度做反弹。
function collideBox(ball, box, { restitution = 0.5, friction = 0.9 } = {}) {
  const cx = Math.min(Math.max(ball.x, box.x0), box.x1);
  const cy = Math.min(Math.max(ball.y, box.y0), box.y1);
  let dx = ball.x - cx;
  let dy = ball.y - cy;
  let dist = Math.hypot(dx, dy);
  if (dist > BALL_RADIUS) return false;

  if (dist < 1e-6) {
    // 球心已经在方块内部：沿最小穿透方向推出
    const depth = [
      { d: ball.y - box.y0, nx: 0, ny: -1 },
      { d: box.y1 - ball.y, nx: 0, ny: 1 },
      { d: ball.x - box.x0, nx: -1, ny: 0 },
      { d: box.x1 - ball.x, nx: 1, ny: 0 },
    ].sort((a, b) => a.d - b.d)[0];
    dx = depth.nx;
    dy = depth.ny;
  } else {
    dx /= dist;
    dy /= dist;
  }

  ball.x = cx + dx * (BALL_RADIUS + 0.01);
  ball.y = cy + dy * (BALL_RADIUS + 0.01);

  const vn = ball.vx * dx + ball.vy * dy;
  if (vn >= 0) return false;

  const tx = -dy;
  const ty = dx;
  const vt = ball.vx * tx + ball.vy * ty;
  const newVn = -vn * restitution;
  const newVt = vt * friction;
  ball.vx = dx * newVn + tx * newVt;
  ball.vy = dy * newVn + ty * newVt;
  return true;
}

export function createShot({ angleDeg, power, release, hoop }) {
  const { vx, vy } = launchVelocity(angleDeg, power);
  return {
    x: release.x,
    y: release.y,
    vx,
    vy,
    angleDeg,
    power,
    hoop,
    trail: [[release.x, release.y]],
    scored: false,
    touchedRim: false,
    touchedBoard: false,
    bounces: 0,
    frames: 0,
    done: false,
  };
}

export const courtEnv = (layout) => ({ groundY: layout.groundY, width: layout.width });

// 推进一帧（内部再细分 SUBSTEPS 次），就地修改 ball。
export function stepShot(ball, env) {
  if (ball.done) return ball;
  const hoop = ball.hoop;
  const h = 1 / SUBSTEPS;
  ball.frames += 1;

  for (let i = 0; i < SUBSTEPS; i++) {
    const prevX = ball.x;
    const prevY = ball.y;

    ball.vy += GRAVITY * h;
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;

    // 1) 篮板：垂直平面，从左侧撞上去就弹回来
    const boardPlane = hoop.rimBackX - 0.5;
    if (ball.y > hoop.boardTop - BALL_RADIUS && ball.y < hoop.rimY && ball.x + BALL_RADIUS > boardPlane) {
      ball.x = boardPlane - BALL_RADIUS;
      ball.vx = -Math.abs(ball.vx) * 0.55;
      ball.vy *= 0.92;
      ball.touchedBoard = true;
    }

    // 2) 穿过篮圈平面：用插值算穿越点，判断是否在篮圈开口内
    if (!ball.scored && prevY < hoop.rimY && ball.y >= hoop.rimY && ball.vy > 0) {
      const span = ball.y - prevY;
      const t = span === 0 ? 0 : (hoop.rimY - prevY) / span;
      const crossX = prevX + (ball.x - prevX) * t;
      if (crossX > hoop.gapLeft && crossX < hoop.gapRight) ball.scored = true;
    }

    // 3) 篮圈：前沿短梁 + 篮板侧短梁
    const hitRim =
      collideBox(ball, hoop.frontRim, { restitution: 0.45, friction: 0.8 }) |
      collideBox(ball, hoop.backRim, { restitution: 0.45, friction: 0.8 });
    if (hitRim) {
      ball.touchedRim = true;
      // 擦筐后偶尔会被弹得很高、冲出画面，这里压一下上冲速度，保证画面里看得见球
      if (ball.vy < -1.25) ball.vy = -1.25;
    }

    // 4) 地面：弹两下就停
    if (ball.y > env.groundY - BALL_RADIUS) {
      ball.y = env.groundY - BALL_RADIUS;
      ball.vy = -Math.abs(ball.vy) * 0.42;
      ball.vx *= 0.7;
      ball.bounces += 1;
      if (ball.bounces >= 2 || Math.abs(ball.vy) < 0.25) ball.done = true;
    }

    // 5) 画面顶端的“天花板”，防止球飞出可视区域
    if (ball.y < 0.5) {
      ball.y = 0.5;
      ball.vy = Math.abs(ball.vy) * 0.5;
    }

    // 6) 进球后让球落到地面就收手，不必等它再弹
    if (ball.scored && ball.y >= env.groundY - BALL_RADIUS - 0.01) ball.done = true;

    // 7) 出界
    if (ball.x < -3 || ball.x > env.width + 3 || ball.y > env.groundY + 2) ball.done = true;
    if (ball.frames > MAX_FLIGHT_FRAMES) ball.done = true;

    ball.trail.push([ball.x, ball.y]);
    if (ball.trail.length > 600) ball.trail.shift();
    if (ball.done) break;
  }

  return ball;
}

// 预览轨迹：只算到最高点附近，用来给玩家一点手感提示。
export function predictTrail({ x, y, vx, vy }, { gravity = GRAVITY, ratio = 0.55 } = {}) {
  const points = [];
  if (vy >= 0) return points;
  const apexFrames = Math.abs(vy) / gravity; // 到最高点的帧数
  const frames = Math.max(2, Math.round(apexFrames * ratio * 2));
  for (let i = 1; i <= frames; i++) {
    points.push({
      x: x + vx * i,
      y: y + vy * i + 0.5 * gravity * i * i,
    });
  }
  return points;
}

// 轨迹是否真的能进（给测试和 demo 用的暴力搜索）
export function findScoringShot(layout, hoop, { angleStep = 1, powerStep = 0.01, requireClean = false } = {}) {
  const env = courtEnv(layout);
  let fallback = null;
  for (let angle = ANGLE_MIN; angle <= ANGLE_MAX + 1e-9; angle += angleStep) {
    for (let power = POWER_MIN; power <= POWER_MAX + 1e-9; power += powerStep) {
      const shot = createShot({ angleDeg: angle, power, release: layout.release, hoop });
      let guard = 0;
      while (!shot.done && guard++ < MAX_FLIGHT_FRAMES) stepShot(shot, env);
      if (!shot.scored) continue;
      const clean = !shot.touchedRim && !shot.touchedBoard;
      const candidate = { angleDeg: angle, power: Number(power.toFixed(3)), clean };
      if (!requireClean) return candidate;
      if (clean) return candidate;
      fallback ??= candidate;
    }
  }
  return fallback;
}
