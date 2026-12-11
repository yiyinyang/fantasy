import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

import { createStubCanvasContext } from '../tools/stub-canvas.js';
import { ROOT, build, buildBundle, parseModule } from '../tools/build-web.js';

const ENTRY = join(ROOT, 'web', 'main.js');

// 一个够用的“浏览器”：假 DOM + 假 rAF，把打包产物丢进 vm 里真跑一遍
function createBrowserLikeEnv() {
  const ctx = createStubCanvasContext();
  const elements = new Map();
  const windowHandlers = {};
  const documentHandlers = {};
  const frames = [];
  let now = 0;

  const makeElement = (id) => {
    const el = {
      id,
      textContent: '',
      title: '',
      className: '',
      clientWidth: 960,
      clientHeight: 640,
      width: 0,
      height: 0,
      style: { setProperty() {} },
      classList: { toggle() {}, add() {}, remove() {} },
      listeners: {},
      addEventListener(type, fn) {
        (el.listeners[type] ||= []).push(fn);
      },
      setAttribute() {},
      getContext: () => ctx,
    };
    return el;
  };

  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement(id));
      return elements.get(id);
    },
    addEventListener(type, fn) {
      (documentHandlers[type] ||= []).push(fn);
    },
  };

  const window = {
    devicePixelRatio: 2,
    addEventListener(type, fn) {
      (windowHandlers[type] ||= []).push(fn);
    },
  };

  const sandbox = {
    document,
    window,
    console,
    performance: { now: () => now },
    requestAnimationFrame(cb) {
      frames.push(cb);
      return frames.length;
    },
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    ResizeObserver: class {
      observe() {}
    },
  };
  vm.createContext(sandbox);

  return {
    elements,
    ctx,
    frames,
    run: (code) => vm.runInContext(code, sandbox, { filename: 'text-shot.bundle.js' }),
    press() {
      for (const handler of windowHandlers.keydown ?? []) {
        handler({ code: 'Space', key: ' ', repeat: false, preventDefault() {} });
      }
    },
    step(count) {
      for (let i = 0; i < count; i += 1) {
        const cb = frames.shift();
        if (!cb) return;
        now += 16.7;
        cb(now);
      }
    },
  };
}

test('parseModule 抽出 import，且不留下 import/export 关键字', async () => {
  const source = await readFile(ENTRY, 'utf8');
  const { code, imports, exports } = parseModule(source);

  assert.deepEqual(
    imports.map((item) => item.spec),
    ['../src/game.js', '../src/physics.js', './config.js', './leaderboard.js', './render.js', './sfx.js', './world.js'],
  );
  assert.deepEqual(
    imports[0].bindings.map((b) => b.local),
    ['FPS', 'action', 'createGame', 'elapsedMs', 'tick'],
  );
  assert.equal(exports.length, 0, 'main.js 不导出任何东西');
  assert.ok(!/^import\s/m.test(code));
  assert.ok(!/^export\s/m.test(code));
});

test('各种 export 写法都能识别（含别名）', () => {
  const { code, exports } = parseModule(
    'export const A = 1;\nexport function b() {}\nexport async function c() {}\nexport class D {}\nexport { A as E };\n',
  );
  assert.deepEqual(exports, [
    { exported: 'A', local: 'A' },
    { exported: 'b', local: 'b' },
    { exported: 'c', local: 'c' },
    { exported: 'D', local: 'D' },
    { exported: 'E', local: 'A' },
  ]);
  assert.ok(!/export/.test(code));
  assert.match(code, /^const A = 1;/m);
  assert.match(code, /^async function c\(\) \{\}/m);
});

test('遇到不支持的语法直接报错，不产出坏包', () => {
  assert.throws(() => parseModule('export default 1;'), /export default/);
  assert.throws(() => parseModule("import x from './y.js';"), /import/);
  assert.throws(() => parseModule('export * from "./y.js";'), /export \*/);
  assert.throws(() => parseModule('const a = import("./y.js");'), /动态 import/);
});

test('打包结果：无 import/export，且依赖排在前面', () => {
  const js = buildBundle(ENTRY);
  assert.ok(js.startsWith('(function () {'));
  assert.ok(!/^\s*import\s/m.test(js));
  assert.ok(!/^\s*export\s/m.test(js));

  const order = [...js.matchAll(/\/\* ===== (.+?) ===== \*\//g)].map((match) => match[1]);
  assert.equal(order[0], 'src/physics.js', '没有依赖的模块最先出现');
  assert.equal(order[order.length - 1], 'web/main.js', '入口最后出现');
  assert.ok(order.indexOf('src/layout.js') < order.indexOf('web/world.js'));
  assert.ok(order.indexOf('web/world.js') < order.indexOf('web/render.js'));
  assert.ok(order.indexOf('web/render.js') < order.indexOf('web/main.js'));
});

test('打包产物能在“浏览器”里真正跑起来：启动 → 锁角度 → 出手 → 出结果', () => {
  const js = buildBundle(ENTRY);
  const env = createBrowserLikeEnv();

  assert.doesNotThrow(() => env.run(js));
  assert.equal(env.frames.length, 1, 'boot() 应该注册了第一帧');

  env.step(2);
  const canvas = env.elements.get('court');
  assert.ok(
    canvas.width > 1000 && canvas.height > 500,
    `画布按 devicePixelRatio 放大（实际 ${canvas.width}x${canvas.height}）`,
  );
  assert.ok(env.ctx.calls.length > 50, '第一帧就该画了不少东西');
  assert.match(env.elements.get('hint').textContent, /开始 10 球挑战/);

  env.press(); // ready -> angle
  assert.match(env.elements.get('hint').textContent, /角度/);
  env.step(10);
  env.press(); // angle -> power
  assert.match(env.elements.get('hint').textContent, /力度/);
  env.step(10);
  env.press(); // power -> flight
  assert.match(env.elements.get('hint').textContent, /球在空中/);

  env.step(400);
  assert.match(env.elements.get('stat-made').textContent, /^\d+\/10$/, '命中显示成 x/10');
  assert.match(env.elements.get('stat-round').textContent, /^([1-9]|10)\/10$/, '应该至少打完一球');
  assert.match(env.elements.get('banner').className, /(good|bad)/, '投完应该给出结果提示');
  assert.ok(env.ctx.calls.length > 5000, '整个过程应该持续在画');
});

test('dist/index.html 是自包含单文件：样式脚本全内联、没有外部引用', async () => {
  const outDir = join(tmpdir(), `text-shot-dist-${process.pid}`);
  const { file, bytes } = await build({ outDir });
  const html = await readFile(file, 'utf8');

  assert.ok(html.startsWith('<!doctype html>'), 'doctype 必须在最前面，否则浏览器会进怪异模式');
  assert.ok(html.includes('<style>') && html.includes('.meter-marker'), 'CSS 应该被内联');
  assert.ok(html.includes('<script>') && html.includes('createCourtRenderer'), '脚本应该被内联');
  assert.ok(!html.includes('type="module"'), '打包后是普通 script，file:// 也能跑');
  assert.ok(!html.includes('./style.css') && !html.includes('./main.js'));
  assert.ok(!html.includes('../src/'), '不能残留跨目录引用');
  assert.ok(bytes > 20000, `单文件应该有几十 KB，实际 ${bytes}`);

  await rm(outDir, { recursive: true, force: true });
});

