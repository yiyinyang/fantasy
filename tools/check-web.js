// 临时自检脚本：起静态服务器，请求页面依赖的关键资源，确认都能拿到
import { spawn } from 'node:child_process';

const PORT = 5299;
const child = spawn(process.execPath, ['web/server.js', '--no-open', '--port', String(PORT)], { stdio: 'ignore' });

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await wait(900);

const urls = [
  [`http://127.0.0.1:${PORT}/`, 200],
  [`http://127.0.0.1:${PORT}/web/`, 200],
  [`http://127.0.0.1:${PORT}/web/style.css`, 200],
  [`http://127.0.0.1:${PORT}/web/main.js`, 200],
  [`http://127.0.0.1:${PORT}/web/render.js`, 200],
  [`http://127.0.0.1:${PORT}/src/game.js`, 200],
  [`http://127.0.0.1:${PORT}/src/physics.js`, 200],
  [`http://127.0.0.1:${PORT}/web/missing.js`, 404],
  [`http://127.0.0.1:${PORT}/package.json`, 200], // 项目根目录本身就在服务范围内
  // URL 会被客户端先规范化，这里实际落到 /secret.txt；服务端另有 403 兜底判断
  [`http://127.0.0.1:${PORT}/%2e%2e/%2e%2e/secret.txt`, 404],
];

let failed = 0;
for (const [url, expected] of urls) {
  try {
    const res = await fetch(url);
    const body = await res.text();
    const ok = res.status === expected;
    if (!ok) failed += 1;
    console.log(`${ok ? 'OK ' : 'FAIL'} ${res.status} ${res.headers.get('content-type') ?? '-'} ${body.length}B ${url}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${url} ${error.message}`);
  }
}

// 排行榜接口：没有 token 时也应该能读（返回 200 + entries: []）
try {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/leaderboard`);
  const data = await res.json();
  const ok = res.status === 200 && Array.isArray(data.entries);
  if (!ok) failed += 1;
  const detail = data.error ? ` error=${data.error}` : ` entries=${data.entries?.length ?? '?'} issue=${data.issue ?? 'none'}`;
  console.log(`${ok ? 'OK ' : 'FAIL'} ${res.status} application/json${detail} /api/leaderboard`);
} catch (error) {
  failed += 1;
  console.log(`FAIL /api/leaderboard ${error.message}`);
}

child.kill();
console.log(failed === 0 ? 'ALL OK' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
