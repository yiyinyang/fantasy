import { launchVelocity, predictTrail } from '../src/physics.js';
import { createProjector } from './world.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// 人物配色：纯黑剪影 + 一圈浅色轮廓光，保证在深色球馆里也能看清轮廓
export const FIGURE = {
  ink: '#05070d',
  rim: 'rgba(178,210,255,0.55)',
};

// 稳定的伪随机（同一个 i 永远得到同一个值），用来画观众席的点点，避免闪烁
function hash(i) {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function createParticles() {
  const items = [];
  return {
    items,
    burst(x, y, { count = 18, speed = 9, hue = 32, life = 0.9 } = {}) {
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const power = speed * (0.35 + Math.random() * 0.9);
        items.push({
          x,
          y,
          vx: Math.cos(angle) * power,
          vy: Math.sin(angle) * power * 0.5,
          ttl: life * (0.6 + Math.random() * 0.7),
          age: 0,
          hue: hue + (Math.random() - 0.5) * 60,
          size: 0.08 + Math.random() * 0.12,
        });
      }
    },
    update(dt) {
      for (let i = items.length - 1; i >= 0; i--) {
        const p = items[i];
        p.age += dt;
        if (p.age >= p.ttl) {
          items.splice(i, 1);
          continue;
        }
        p.vy += 16 * dt; // 世界单位/秒²
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    },
    clear() {
      items.length = 0;
    },
  };
}

export function createCourtRenderer({ canvas, world }) {
  const ctx = canvas.getContext('2d');
  const layout = world.layout;
  const particles = createParticles();

  let proj = createProjector({ world, cssWidth: 790 });
  let dpr = 1;
  let spin = 0;

  function resize(cssWidth, ratio = 1) {
    dpr = ratio || 1;
    proj = createProjector({ world, cssWidth: Math.max(240, cssWidth) });
    canvas.width = Math.round(proj.width * dpr);
    canvas.height = Math.round(proj.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return proj;
  }

  function drawBackground(game, time) {
    const W = proj.width;
    const groundY = proj.py(layout.groundY);

    // 夜空 / 馆顶
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, '#060a12');
    sky.addColorStop(0.62, '#0d1727');
    sky.addColorStop(1, '#182742');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, groundY);

    // 顶灯
    const lamp = ctx.createRadialGradient(W * 0.5, -proj.size(6), 0, W * 0.5, -proj.size(6), proj.size(46));
    lamp.addColorStop(0, 'rgba(150,200,255,0.16)');
    lamp.addColorStop(1, 'rgba(150,200,255,0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, W, groundY);

    // 远景观众席
    const crowdTop = groundY - proj.sizeY(8.4);
    const crowdBottom = groundY - proj.sizeY(6.4);
    ctx.fillStyle = 'rgba(10,18,30,0.9)';
    ctx.fillRect(0, crowdTop - proj.size(1.2), W, crowdBottom - crowdTop + proj.size(1.2));
    for (let i = 0; i < 260; i++) {
      const x = hash(i * 1.7) * W;
      const y = crowdTop + hash(i * 3.1 + 9) * (crowdBottom - crowdTop);
      const alpha = 0.05 + hash(i * 5.3 + 21) * 0.13;
      ctx.fillStyle = `rgba(150,190,255,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, proj.size(0.16), proj.size(0.16));
    }

    // 地板
    const floor = ctx.createLinearGradient(0, groundY, 0, proj.height);
    floor.addColorStop(0, '#4a2f1c');
    floor.addColorStop(0.5, '#33200f');
    floor.addColorStop(1, '#1d1108');
    ctx.fillStyle = floor;
    ctx.fillRect(0, groundY, W, proj.height - groundY);

    // 木板缝
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= world.width; x += 3.5) {
      ctx.beginPath();
      ctx.moveTo(proj.px(x), groundY);
      ctx.lineTo(proj.px(x) + proj.size(0.9), proj.height);
      ctx.stroke();
    }

    // 场地边线高光
    ctx.fillStyle = 'rgba(255,206,150,0.5)';
    ctx.fillRect(0, groundY - 1, W, Math.max(1.5, proj.size(0.07)));
    ctx.fillStyle = 'rgba(255,206,150,0.12)';
    ctx.fillRect(0, groundY, W, proj.size(0.4));

    // 三分弧（侧视角下画成地板上的一条浅弧）
    if (game.hoop) {
      ctx.strokeStyle = 'rgba(255,220,180,0.16)';
      ctx.lineWidth = Math.max(2, proj.size(0.1));
      ctx.beginPath();
      ctx.ellipse(proj.px(game.hoop.rimBackX), groundY, proj.size(24), proj.size(2), 0, 0, Math.PI);
      ctx.stroke();
    }

    // 地板上缓缓呼吸的暖光
    const glow = ctx.createRadialGradient(W * 0.62, groundY + proj.size(2), 0, W * 0.62, groundY + proj.size(2), proj.size(38));
    glow.addColorStop(0, `rgba(255,180,110,${(0.05 + Math.sin(time / 2400) * 0.015).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, groundY, W, proj.height - groundY);
  }

  // 进球瞬间网会抖一下
  function netSway(game) {
    if (game.phase !== 'result' || !game.ball?.scored) return 0;
    const decay = 1 - clamp(game.resultFrames / 22, 0, 1);
    return Math.sin(game.resultFrames * 1.1) * decay * proj.size(0.55);
  }

  function drawHoop(game) {
    const hoop = game.hoop;
    if (!hoop) return;
    const rimY = proj.py(hoop.rimY);
    const groundY = proj.py(layout.groundY);
    const tipX = proj.px(hoop.rimTipX);
    const backX = proj.px(hoop.rimBackX);
    const poleX = proj.px(hoop.poleX);
    const poleW = Math.max(4, proj.size(0.42));
    const armY = proj.py(hoop.rimY - 3);

    // 底座阴影
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(poleX, groundY, proj.size(2.2), proj.size(0.5), 0, 0, TAU);
    ctx.fill();

    // 立柱
    const poleGrad = ctx.createLinearGradient(poleX - poleW, 0, poleX + poleW, 0);
    poleGrad.addColorStop(0, '#243349');
    poleGrad.addColorStop(0.5, '#3c5578');
    poleGrad.addColorStop(1, '#1c2839');
    ctx.fillStyle = poleGrad;
    ctx.fillRect(poleX - poleW / 2, armY - poleW / 2, poleW, groundY - armY + poleW / 2);

    // 支臂 + 底座
    ctx.fillStyle = '#2c3d57';
    ctx.fillRect(backX - proj.size(0.2), armY - poleW / 2, poleX - backX + poleW / 2, poleW);
    ctx.fillStyle = '#182437';
    const baseW = proj.size(3.4);
    ctx.fillRect(poleX - baseW / 2, groundY - proj.size(0.45), baseW, proj.size(0.45));

    // 篮板（侧视角看过去就是一块竖着的板）
    const boardLeft = backX - proj.size(0.5);
    const boardW = Math.max(6, proj.size(1.1));
    const boardTop = proj.py(hoop.boardTop);
    const boardH = rimY - boardTop;
    ctx.fillStyle = 'rgba(214,235,255,0.13)';
    ctx.fillRect(boardLeft, boardTop, boardW, boardH);
    ctx.strokeStyle = 'rgba(224,242,255,0.85)';
    ctx.lineWidth = Math.max(2, proj.size(0.12));
    ctx.strokeRect(boardLeft, boardTop, boardW, boardH);
    // 篮板与篮圈相接处的一点高光
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(boardLeft, rimY - proj.size(0.1), boardW, Math.max(1.5, proj.size(0.1)));

    // 网
    const sway = netSway(game);
    const netTop = rimY + proj.size(0.15);
    const netBottom = rimY + proj.sizeY(2.4);
    const leftTop = tipX + proj.size(0.35);
    const rightTop = backX - proj.size(0.5);
    const leftBot = leftTop + proj.size(1.15) + sway;
    const rightBot = rightTop - proj.size(1.15) + sway;
    ctx.strokeStyle = 'rgba(226,240,255,0.5)';
    ctx.lineWidth = Math.max(1, proj.size(0.05));
    const strands = 7;
    for (let i = 0; i <= strands; i++) {
      const t = i / strands;
      ctx.beginPath();
      ctx.moveTo(lerp(leftTop, rightTop, t), netTop);
      ctx.lineTo(lerp(leftBot, rightBot, t), netBottom);
      ctx.stroke();
    }
    for (const t of [0.34, 0.67, 1]) {
      const y = lerp(netTop, netBottom, t);
      const shrink = proj.size(1.15) * t;
      ctx.beginPath();
      ctx.moveTo(leftTop + shrink, y);
      ctx.lineTo(rightTop - shrink, y);
      ctx.stroke();
    }

    // 篮圈
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ff8a3a';
    ctx.shadowColor = 'rgba(255,120,40,0.75)';
    ctx.shadowBlur = Math.max(6, proj.size(0.9));
    ctx.lineWidth = Math.max(3, proj.size(0.24));
    ctx.beginPath();
    ctx.moveTo(tipX, rimY);
    ctx.lineTo(backX - proj.size(0.15), rimY);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffb267';
    ctx.beginPath();
    ctx.arc(tipX, rimY, Math.max(2, proj.size(0.16)), 0, TAU);
    ctx.fill();
  }

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function limb(points, lineWidth, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  // 人物：纯黑剪影小人 —— 圆头 + 直筒身体 + 一样粗细的四肢，不带任何性别特征
  function drawPlayer(game) {
    const u = proj.unit;
    const cx = proj.px(layout.playerX + 1);
    const feet = proj.py(layout.groundY);
    // 尺寸都从脚底往上量，单位统一用 u（一列的像素宽），这样画出来是正圆
    const Y = (above) => feet - above * u;
    const X = (right) => cx + right * u;

    // 持球时双手举到球的两侧；出手后是跟随动作
    const holding = game.phase === 'ready' || game.phase === 'angle' || game.phase === 'power' || !game.ball;
    const hands = holding
      ? [
          [X(-0.42), Y(7.2)],
          [X(0.42), Y(7.2)],
        ]
      : [
          [X(-0.55), Y(6.6)],
          [X(0.5), Y(6)],
        ];

    const body = {
      headY: Y(6.05),
      headR: Math.max(3, u * 0.66),
      torso: { x: X(-0.65), y: Y(5.4), w: u * 1.3, h: Y(3) - Y(5.4), r: u * 0.28 },
      legW: Math.max(3, u * 0.34),
      armW: Math.max(3, u * 0.26),
      legs: [
        [
          [X(-0.28), Y(3.05)],
          [X(-0.32), Y(0.32)],
        ],
        [
          [X(0.28), Y(3.05)],
          [X(0.32), Y(0.32)],
        ],
      ],
      arms: [
        [
          [X(-0.6), Y(5.3)],
          [X(-1.05), Y(6.2)],
          hands[0],
        ],
        [
          [X(0.6), Y(5.3)],
          [X(1.05), Y(6.2)],
          hands[1],
        ],
      ],
      feet: [
        { x: X(-0.55), y: Y(0.32), w: u * 0.55, h: u * 0.32, r: u * 0.12 },
        { x: X(0), y: Y(0.32), w: u * 0.55, h: u * 0.32, r: u * 0.12 },
      ],
    };

    // 整套几何一次画完；grow 用来先画一圈略大的浅色描边，再压上黑色剪影
    function paint(color, grow) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, body.headY, body.headR + grow, 0, TAU);
      ctx.fill();

      roundRect(
        body.torso.x - grow,
        body.torso.y - grow,
        body.torso.w + grow * 2,
        body.torso.h + grow * 2,
        body.torso.r + grow,
      );
      ctx.fill();

      for (const leg of body.legs) limb(leg, body.legW + grow * 2, color);
      for (const arm of body.arms) limb(arm, body.armW + grow * 2, color);

      for (const foot of body.feet) {
        roundRect(foot.x - grow, foot.y - grow, foot.w + grow * 2, foot.h + grow * 2, foot.r + grow);
        ctx.fill();
      }
    }

    // 背光：深色球馆里给黑影留一圈轮廓感
    const halo = ctx.createRadialGradient(cx, Y(3.2), u * 0.6, cx, Y(3.2), u * 4.6);
    halo.addColorStop(0, 'rgba(130,175,255,0.16)');
    halo.addColorStop(1, 'rgba(130,175,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, Y(3.2), u * 4.6, 0, TAU);
    ctx.fill();

    // 地面影子
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, feet, u * 1.05, u * 0.24, 0, 0, TAU);
    ctx.fill();

    paint(FIGURE.rim, Math.max(1.5, u * 0.11));
    paint(FIGURE.ink, 0);
  }

  // 瞄准提示：只画到最高点之前，不泄露落点
  function drawGuide(game, opts) {
    if (opts.guide === false) return;
    if (game.phase === 'flight' || game.phase === 'result' || game.phase === 'over') return;
    const { vx, vy } = launchVelocity(game.angleDeg, game.power);
    const points = predictTrail({ x: layout.release.x, y: layout.release.y, vx, vy }, { ratio: 0.55 });
    const sx = proj.px(layout.release.x);
    const sy = proj.py(layout.release.y);

    // 角度弧
    const arcR = proj.size(1.9);
    ctx.strokeStyle = 'rgba(255,214,120,0.55)';
    ctx.lineWidth = Math.max(1.5, proj.size(0.07));
    ctx.beginPath();
    ctx.arc(sx, sy, arcR, -((game.angleDeg * Math.PI) / 180), 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx + arcR, sy);
    ctx.lineTo(sx + arcR - proj.size(0.18), sy - proj.size(0.3));
    ctx.stroke();

    // 虚线轨迹点
    for (let i = 0; i < points.length; i++) {
      const t = i / Math.max(1, points.length - 1);
      ctx.globalAlpha = 0.5 * (1 - t) + 0.08;
      ctx.fillStyle = '#ffd27d';
      ctx.beginPath();
      ctx.arc(proj.px(points[i].x), proj.py(points[i].y), Math.max(1.2, proj.size(0.07)), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawTrail(game) {
    const ball = game.ball;
    if (!ball || ball.trail.length < 2) return;
    const trail = ball.trail;
    const step = trail.length > 160 ? 3 : 2;
    for (let i = 0; i < trail.length - 1; i += step) {
      const t = i / trail.length;
      ctx.globalAlpha = 0.04 + 0.3 * t;
      ctx.fillStyle = '#ffab5e';
      ctx.beginPath();
      ctx.arc(proj.px(trail[i][0]), proj.py(trail[i][1]), Math.max(1, proj.size(0.05) + t * proj.size(0.06)), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function ballCenter(game, opts) {
    const ball = game.ball;
    if (!ball) return { x: layout.release.x, y: layout.release.y };
    const alpha = opts.alpha ?? 1;
    if (game.phase === 'flight' && opts.prev) {
      return { x: lerp(opts.prev.x, ball.x, alpha), y: lerp(opts.prev.y, ball.y, alpha) };
    }
    return { x: ball.x, y: ball.y };
  }

  function drawBall(game, opts) {
    const pos = ballCenter(game, opts);
    const r = Math.max(3.5, proj.size(0.6));
    const cx = proj.px(pos.x);
    const cy = proj.py(pos.y);

    // 光晕
    const halo = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2.4);
    halo.addColorStop(0, 'rgba(255,170,90,0.32)');
    halo.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.4, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);

    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.15, 0, 0, r);
    grad.addColorStop(0, '#ffd79a');
    grad.addColorStop(0.55, '#f08a2e');
    grad.addColorStop(1, '#b8501a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    // 缝线
    ctx.strokeStyle = 'rgba(70,26,10,0.75)';
    ctx.lineWidth = Math.max(1, r * 0.11);
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.55, r, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles.items) {
      const k = 1 - p.age / p.ttl;
      if (k <= 0) continue;
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.fillStyle = `hsl(${p.hue.toFixed(0)} 92% 62%)`;
      ctx.beginPath();
      ctx.arc(proj.px(p.x), proj.py(p.y), Math.max(1.2, proj.size(p.size)), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawScoreRing(game) {
    const ball = game.ball;
    if (!ball?.scored || game.phase !== 'result') return;
    const t = clamp(game.resultFrames / 20, 0, 1);
    if (t >= 1) return;
    const r = proj.size(1.2 + t * 4);
    ctx.globalAlpha = (1 - t) * 0.75;
    ctx.strokeStyle = '#7dffd4';
    ctx.lineWidth = Math.max(1.5, proj.size(0.22) * (1 - t) + 1);
    ctx.beginPath();
    ctx.ellipse(proj.px(game.hoop.rimBackX - 3), proj.py(game.hoop.rimY), r, r * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function draw(game, opts = {}) {
    const dt = opts.dt ?? 0;
    const shake = opts.shake ?? 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, proj.width, proj.height);
    // 背景不跟着抖，避免边缘露出空白
    drawBackground(game, opts.time ?? 0);

    ctx.save();
    if (shake > 0.2) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawHoop(game);
    drawPlayer(game);
    drawGuide(game, opts);
    drawTrail(game);
    drawBall(game, opts);
    drawScoreRing(game);
    particles.update(dt);
    drawParticles();
    ctx.restore();

    spin += (game.ball?.vx ?? 0) * (opts.dtFrames ?? 1) * 0.35;
  }

  return {
    resize,
    draw,
    particles,
    get projector() {
      return proj;
    },
  };
}
