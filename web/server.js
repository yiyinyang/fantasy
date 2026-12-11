#!/usr/bin/env node
// 零依赖静态服务器：npm run web
// 之所以需要它，是因为浏览器不允许从 file:// 里 import ES module，
// 而且 web/main.js 要复用项目根目录的 src/ 模块。
import { exec } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function parseArgs(argv) {
  const options = { port: Number(process.env.PORT) || 5173, open: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      const next = Number(argv[i + 1]);
      if (Number.isInteger(next) && next > 0) {
        options.port = next;
        i += 1;
      }
    } else if (arg === '--no-open') {
      options.open = false;
    } else if (arg === '-h' || arg === '--help') {
      console.log('用法: node web/server.js [--port 5173] [--no-open]');
      process.exit(0);
    }
  }
  return options;
}

async function resolveRequest(rawUrl) {
  const path = decodeURIComponent((rawUrl || '/').split('?')[0]);
  if (path === '/' || path === '') return { redirect: '/web/' };
  const target = resolve(ROOT, `.${path}`);
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return { status: 403 };
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      if (!path.endsWith('/')) return { redirect: `${path}/` };
      const index = join(target, 'index.html');
      await stat(index);
      return { file: index };
    }
    return { file: target };
  } catch {
    return { status: 404 };
  }
}

const server = createServer(async (req, res) => {
  const resolved = await resolveRequest(req.url);
  if (resolved.redirect) {
    res.writeHead(302, { location: resolved.redirect });
    res.end();
    return;
  }
  if (!resolved.file) {
    const code = resolved.status ?? 404;
    res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(code === 403 ? '403 Forbidden' : '404 Not Found');
    return;
  }
  try {
    const body = await readFile(resolved.file);
    res.writeHead(200, {
      'content-type': MIME[extname(resolved.file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('500 Internal Server Error');
  }
});

const options = parseArgs(process.argv.slice(2));

function openBrowser(url) {
  const command =
    process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(command, () => {
    /* 打不开就算了，用户自己点链接 */
  });
}

function listen(port, remaining = 12) {
  const onError = (error) => {
    if (error.code === 'EADDRINUSE' && remaining > 0) {
      listen(port + 1, remaining - 1);
      return;
    }
    console.error(`启动失败：${error.message}`);
    process.exit(1);
  };
  server.once('error', onError);
  server.listen(port, '127.0.0.1', () => {
    server.off('error', onError);
    const url = `http://127.0.0.1:${port}/web/`;
    console.log('');
    console.log('  TEXT SHOT · Canvas 版投篮');
    console.log(`  球场地址：\x1b[96m${url}\x1b[0m`);
    console.log('  Ctrl+C 停止服务');
    console.log('');
    if (options.open) openBrowser(url);
  });
}

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 400);
});

listen(options.port);
