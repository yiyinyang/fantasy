#!/usr/bin/env node
// 零依赖静态服务器：npm run web
// 之所以需要它，是因为浏览器不允许从 file:// 里 import ES module，
// 而且 web/main.js 要复用项目根目录的 src/ 模块。
import { exec } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEADERBOARD } from './config.js';
import { applySubmission, buildCommentBody, parseComment, parseComments } from './leaderboard.js';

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

// ---------- 排行榜 API：把成绩写进 GitHub Issue，并从里面读回来 ----------
const GITHUB_API = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const REPO_PATH = `/repos/${LEADERBOARD.owner}/${LEADERBOARD.repo}`;
let issueCache = null;

function ghHeaders() {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'text-shot-dev-server' };
  if (TOKEN) headers.authorization = `Bearer ${TOKEN}`;
  return headers;
}

async function ghJson(path, init = {}) {
  const res = await fetch(`${GITHUB_API}${path}`, { ...init, headers: { ...ghHeaders(), ...(init.headers ?? {}) } });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = data?.message ? `${data.message}（HTTP ${res.status}）` : `GitHub API HTTP ${res.status}`;
    throw Object.assign(new Error(message), { status: res.status === 404 ? 404 : 502 });
  }
  return data;
}

// 用标题找排行榜 issue；找不到且允许创建时新建一个
async function resolveIssue({ create = false } = {}) {
  if (issueCache) return issueCache;
  if (LEADERBOARD.issueNumber > 0) {
    // 配置里指定了编号，直接用
    const issue = await ghJson(`${REPO_PATH}/issues/${LEADERBOARD.issueNumber}`);
    issueCache = { number: issue.number, url: issue.html_url };
    return issueCache;
  }
  const query = encodeURIComponent(`repo:${LEADERBOARD.owner}/${LEADERBOARD.repo} is:issue in:title "TEXT SHOT" state:open`);
  const found = await ghJson(`/search/issues?q=${query}&per_page=5`);
  const hit = (found.items ?? []).find((item) => typeof item.title === 'string' && item.title.includes('TEXT SHOT'));
  if (hit) {
    issueCache = { number: hit.number, url: hit.html_url };
    return issueCache;
  }
  if (!create) return null;
  if (!TOKEN) throw Object.assign(new Error('需要配置 GITHUB_TOKEN 才能自动创建排行榜 issue'), { status: 503 });
  const created = await ghJson(`${REPO_PATH}/issues`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: LEADERBOARD.issueTitle,
      body: `每局 ${LEADERBOARD.rounds} 球，按「命中数降序、用时升序」排名。\n每条评论由 TEXT SHOT 自动生成，里面的隐藏数据请不要手改。`,
    }),
  });
  issueCache = { number: created.number, url: created.html_url };
  console.log(`  已创建排行榜 issue #${created.number}: ${created.html_url}`);
  return issueCache;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw Object.assign(new Error('请求体太大'), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('请求体不是合法 JSON'), { status: 400 });
  }
}

// __HANDLE_LEADERBOARD__
async function handleLeaderboard(req, res) {
  try {
    if (req.method === 'GET') {
      const issue = await resolveIssue();
      if (!issue) {
        sendJson(res, 200, { issue: null, url: null, entries: [], keep: LEADERBOARD.keep, note: '还没有成绩记录' });
        return;
      }
      const comments = await ghJson(`${REPO_PATH}/issues/${issue.number}/comments?per_page=100&sort=created&direction=desc`);
      sendJson(res, 200, { issue: issue.number, url: issue.url, entries: parseComments(comments), keep: LEADERBOARD.keep });
      return;
    }
    if (req.method === 'POST') {
      if (!TOKEN) {
        sendJson(res, 503, { error: '服务端没配置 GITHUB_TOKEN，只能读不能写' });
        return;
      }
      const input = await readJsonBody(req);
      const made = Math.round(Number(input.made));
      const rounds = Math.round(Number(input.rounds) || LEADERBOARD.rounds);
      const ms = Math.round(Number(input.ms));
      const points = Math.round(Number(input.points));
      const valid =
        Number.isFinite(made) &&
        Number.isFinite(rounds) &&
        Number.isFinite(ms) &&
        Number.isFinite(points) &&
        rounds > 0 &&
        made >= 0 &&
        made <= rounds &&
        ms > 0 &&
        points >= made * 2 && // 每进一球至少 2 分
        points <= rounds * 3; // 一球最多 3 分
      if (!valid) {
        sendJson(res, 400, { error: '成绩参数不合法' });
        return;
      }

      const issue = await resolveIssue({ create: true });
      const existing = parseComments(
        await ghJson(`${REPO_PATH}/issues/${issue.number}/comments?per_page=100&sort=created&direction=desc`),
      );
      const candidate = { id: null, name: input.name, made, rounds, ms, points, at: new Date().toISOString() };
      const { rank, qualified, pruned } = applySubmission(candidate, existing, LEADERBOARD.keep);

      // 只记录前 keep 名：没进榜就不写
      if (!qualified) {
        sendJson(res, 200, {
          ok: false,
          qualified: false,
          rank,
          keep: LEADERBOARD.keep,
          issue: issue.number,
          url: issue.url,
          error: `只记录前 ${LEADERBOARD.keep} 名，这局排第 ${rank}`,
        });
        return;
      }

      const created = await ghJson(`${REPO_PATH}/issues/${issue.number}/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: buildCommentBody(candidate) }),
      });

      // 被挤出前 keep 名的旧成绩删掉，保证 issue 里只有榜内成绩
      let removed = 0;
      if (LEADERBOARD.prune) {
        for (const old of pruned) {
          if (!old.id) continue;
          try {
            await ghJson(`${REPO_PATH}/issues/comments/${old.id}`, { method: 'DELETE' });
            removed += 1;
          } catch {
            /* 删不掉就留着，下次提交再清 */
          }
        }
      }

      sendJson(res, 201, {
        ok: true,
        qualified: true,
        rank,
        keep: LEADERBOARD.keep,
        removed,
        issue: issue.number,
        url: created.html_url,
        entry: parseComment(created),
      });
      return;
    }
    sendJson(res, 405, { error: '只支持 GET / POST' });
  } catch (error) {
    sendJson(res, error.status ?? 500, { error: error.message ?? String(error) });
  }
}

const server = createServer(async (req, res) => {
  const pathname = (() => {
    try {
      return new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return '/';
    }
  })();
  if (pathname === '/api/leaderboard') {
    await handleLeaderboard(req, res);
    return;
  }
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
    console.log(`  排行榜：${LEADERBOARD.owner}/${LEADERBOARD.repo}「${LEADERBOARD.issueTitle}」`);
    console.log(
      `  GITHUB_TOKEN：${TOKEN ? '\x1b[92m已配置\x1b[0m（能把成绩写进 issue）' : '\x1b[93m未配置\x1b[0m（只能读排行榜，不会写入）'}`,
    );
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
