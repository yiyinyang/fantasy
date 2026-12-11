import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applySubmission,
  buildCommentBody,
  createLeaderboard,
  formatDuration,
  parseComment,
  parseComments,
  rankEntries,
} from '../web/leaderboard.js';

const comment = (body, id = 1) => ({ id, body, html_url: `https://github.com/x/y/issues/1#issuecomment-${id}` });

test('成绩评论：写进去再读回来是同一份数据', () => {
  const body = buildCommentBody({ name: '阿伟', points: 18, made: 7, rounds: 10, ms: 62340, at: '2026-12-11T10:00:00.000Z' });
  // 正文是给人看的
  assert.match(body, /阿伟/);
  assert.match(body, /总分 18/);
  assert.match(body, /命中 7\/10/);
  assert.match(body, /62\.3s/);
  // 数据藏在注释里
  assert.match(body, /<!-- text-shot-score \{/);

  const entry = parseComment(comment(body, 42));
  assert.deepEqual(entry, {
    id: 42,
    url: 'https://github.com/x/y/issues/1#issuecomment-42',
    name: '阿伟',
    points: 18,
    made: 7,
    rounds: 10,
    ms: 62340,
    at: '2026-12-11T10:00:00.000Z',
  });
});

test('不是成绩的评论一律忽略', () => {
  assert.equal(parseComment(comment('随便聊聊')), null);
  assert.equal(parseComment(comment('<!-- text-shot-score {坏掉的 json} -->')), null);
  assert.equal(parseComment(comment('<!-- text-shot-score {"made":11,"rounds":10,"ms":1000} -->')), null, '进球数不能超过球数');
  assert.equal(parseComment(comment('<!-- text-shot-score {"made":3,"rounds":10,"ms":0} -->')), null, '用时必须大于 0');
  assert.equal(parseComment(comment('<!-- text-shot-score {"made":5,"points":1,"rounds":10,"ms":1000} -->')), null, '进 5 球不可能只有 1 分');
  assert.equal(parseComment(comment('<!-- text-shot-score {"made":1,"points":99,"rounds":10,"ms":1000} -->')), null, '总分超过上限');
  assert.equal(parseComment(null), null);
  assert.equal(parseComment({}), null);

  const mixed = [comment('hello', 1), comment(buildCommentBody({ name: 'A', points: 10, made: 5, rounds: 10, ms: 30000 }), 2)];
  assert.equal(parseComments(mixed).length, 1);
  // 老数据没有 points 时按每球 2 分兜底
  const legacy = parseComment(comment('<!-- text-shot-score {"made":4,"rounds":10,"ms":5000} -->'));
  assert.equal(legacy.points, 8);
});

test('昵称会被清洗：去标签、截断、空名字变匿名', () => {
  const long = buildCommentBody({ name: '<script>alert(1)</script>一二三四五六七八九十', points: 2, made: 1, rounds: 10, ms: 1000 });
  assert.ok(!long.includes('<script>'), '标签要被洗掉');
  const entry = parseComment(comment(long));
  assert.ok(entry.name.length <= 16);
  assert.equal(parseComment(comment(buildCommentBody({ name: '   ', points: 2, made: 1, rounds: 10, ms: 1000 }))).name, '匿名');
});

test('排名：总分高的在前，同分比用时', () => {
  const entries = [
    { id: 1, name: 'A', points: 14, made: 6, rounds: 10, ms: 40000, at: '2026-01-02' },
    { id: 2, name: 'B', points: 21, made: 9, rounds: 10, ms: 90000, at: '2026-01-03' },
    { id: 3, name: 'C', points: 14, made: 6, rounds: 10, ms: 30000, at: '2026-01-04' },
    { id: 4, name: 'D', points: 21, made: 9, rounds: 10, ms: 70000, at: '2026-01-05' },
  ];
  assert.deepEqual(rankEntries(entries).map((e) => e.id), [4, 2, 3, 1]);
  assert.deepEqual(rankEntries(entries, 3).map((e) => e.id), [4, 2, 3], '取前三名');
  assert.deepEqual(rankEntries([]), []);
});

test('只留前 N 名：进不了榜就不记，被挤掉的会被列出来', () => {
  const keep = 3;
  const board = [
    { id: 1, name: 'A', points: 20, made: 8, rounds: 10, ms: 40000, at: '2026-01-01' },
    { id: 2, name: 'B', points: 18, made: 7, rounds: 10, ms: 40000, at: '2026-01-02' },
    { id: 3, name: 'C', points: 16, made: 6, rounds: 10, ms: 40000, at: '2026-01-03' },
  ];

  // 打得比榜尾还差 → 不进榜
  const bad = { id: null, name: 'X', points: 9, made: 3, rounds: 10, ms: 30000, at: '2026-01-09' };
  const denied = applySubmission(bad, board, keep);
  assert.equal(denied.qualified, false);
  assert.equal(denied.rank, 4);
  assert.deepEqual(denied.pruned, []);

  // 打了 22 分 → 进榜第 1，原来的第 3 名被挤掉
  const good = { id: null, name: 'Y', points: 22, made: 8, rounds: 10, ms: 60000, at: '2026-01-10' };
  const accepted = applySubmission(good, board, keep);
  assert.equal(accepted.qualified, true);
  assert.equal(accepted.rank, 1);
  assert.deepEqual(accepted.pruned.map((e) => e.id), [3]);

  // 榜单还没满时不会淘汰任何人
  const fresh = applySubmission(good, [board[0]], keep);
  assert.equal(fresh.qualified, true);
  assert.deepEqual(fresh.pruned, []);
});

test('用时格式化', () => {
  assert.equal(formatDuration(9900), '9.9s');
  assert.equal(formatDuration(59940), '59.9s');
  assert.equal(formatDuration(62340), '1:02.3');
  assert.equal(formatDuration(62400), '1:02.4');
  assert.equal(formatDuration(0), '0.0s');
  assert.equal(formatDuration(undefined), '0.0s');
});

const jsonResponse = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

test('浏览器里有 PAT 时直接调 GitHub API 写评论（静态托管也能记录）', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {} });
    if (String(url).includes('/search/issues')) {
      return jsonResponse({ items: [{ number: 1, title: '🏀 TEXT SHOT 排行榜', html_url: 'https://x/1' }] });
    }
    if (String(url).includes('/issues/1/comments')) {
      if (init.method === 'POST') {
        const body = buildCommentBody({ name: 'A', points: 10, made: 5, rounds: 10, ms: 30000 });
        return jsonResponse({ id: 7, body, html_url: 'https://x/c7' }, 201);
      }
      return jsonResponse([]);
    }
    return jsonResponse({}, 404);
  };

  const board = createLeaderboard({ owner: 'o', repo: 'r', getToken: () => 'tok123', fetchImpl });
  const result = await board.submit({ name: 'A', points: 10, made: 5, rounds: 10, ms: 30000 });

  assert.equal(result.ok, true);
  assert.equal(result.channel, 'pat');
  assert.equal(result.rank, 1);
  assert.equal(result.issue, 1);
  assert.equal(result.entry.id, 7);

  const posted = calls.find((call) => call.method === 'POST');
  assert.ok(posted.url.startsWith('https://api.github.com/repos/o/r/issues/1/comments'));
  assert.equal(posted.headers.authorization, 'Bearer tok123');
  assert.ok(!calls.some((call) => call.url.includes('/api/leaderboard')), '有 PAT 时不该再打本地接口');
});

test('没有 PAT 时退回本地服务接口', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET' });
    return jsonResponse({ ok: true, qualified: true, rank: 2, keep: 10, issue: 1, entry: null });
  };
  const board = createLeaderboard({ owner: 'o', repo: 'r', getToken: () => '', fetchImpl });
  const result = await board.submit({ name: 'B', points: 8, made: 4, rounds: 10, ms: 20000 });

  assert.equal(result.channel, 'server');
  assert.equal(calls[0].url, '/api/leaderboard');
  assert.equal(calls[0].method, 'POST');
});

test('读取评论要禁用缓存（否则写入后 60 秒内看不到新成绩）', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), cache: init.cache });
    if (String(url).includes('/search/issues')) {
      return jsonResponse({ items: [{ number: 1, title: '🏀 TEXT SHOT 排行榜', html_url: 'u' }] });
    }
    if (String(url).includes('/comments')) {
      const body = buildCommentBody({ name: 'A', points: 10, made: 5, rounds: 10, ms: 30000 });
      return jsonResponse([{ id: 1, body, html_url: 'u' }]);
    }
    return jsonResponse({}, 404);
  };

  const board = createLeaderboard({ owner: 'o', repo: 'r', getToken: () => 't', fetchImpl });
  const data = await board.load({ force: true });

  assert.equal(data.entries.length, 1, '应该能读到刚写入的成绩');
  const commentCall = calls.find((call) => call.url.includes('/comments'));
  assert.equal(commentCall.cache, 'no-store', '评论请求必须禁用浏览器缓存');
  assert.match(commentCall.url, /[?&]_=\d+/, '要带时间戳破掉 CDN 的 60 秒缓存');
});

test('PAT 权限不够时把 GitHub 的报错原样带回来', async () => {
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('/search/issues')) return jsonResponse({ items: [{ number: 1, title: 'TEXT SHOT', html_url: 'u' }] });
    if (String(url).includes('/comments') && init.method === 'POST') {
      return jsonResponse({ message: 'Resource not accessible by personal access token' }, 403);
    }
    return jsonResponse([]);
  };
  const board = createLeaderboard({ owner: 'o', repo: 'r', getToken: () => 'bad', fetchImpl });
  const result = await board.submit({ name: 'C', points: 6, made: 3, rounds: 10, ms: 10000 });

  assert.equal(result.ok, false);
  assert.match(result.error, /Resource not accessible/);
});
