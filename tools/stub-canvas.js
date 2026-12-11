// 测试专用的“录制型”假 Canvas：记录每次绘制调用，让 Node 里也能跑一遍画布代码。
const METHODS = [
  'save',
  'restore',
  'beginPath',
  'closePath',
  'moveTo',
  'lineTo',
  'arc',
  'arcTo',
  'ellipse',
  'rect',
  'fill',
  'stroke',
  'clip',
  'fillRect',
  'strokeRect',
  'clearRect',
  'translate',
  'rotate',
  'scale',
  'setTransform',
  'transform',
  'fillText',
  'strokeText',
  'bezierCurveTo',
  'quadraticCurveTo',
  'setLineDash',
  'drawImage',
];

const STYLE_PROPS = [
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'globalAlpha',
  'lineCap',
  'lineJoin',
  'shadowBlur',
  'shadowColor',
  'font',
  'textAlign',
];

export function createStubCanvasContext() {
  const calls = [];
  const gradient = { addColorStop: () => {} };
  const ctx = {
    calls,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: () => ({ width: 10 }),
  };
  for (const name of METHODS) ctx[name] = (...args) => calls.push({ name, args });
  // 记录样式赋值（fillStyle / strokeStyle / lineWidth …），这样测试能检查配色
  for (const property of STYLE_PROPS) {
    let value;
    Object.defineProperty(ctx, property, {
      enumerable: true,
      get: () => value,
      set(next) {
        value = next;
        calls.push({ name: `set:${property}`, args: [next] });
      },
    });
  }
  return ctx;
}

// canvas 外壳：只有 width/height/getContext
export function createStubCanvas() {
  const ctx = createStubCanvasContext();
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  return { canvas, ctx, calls: ctx.calls };
}
