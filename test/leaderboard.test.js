import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCommentBody,
  formatDuration,
  parseComment,
  parseComments,
  rankEntries,
} from '../web/leaderboard.js';

const comment = (body, id = 1) => ({ id, body, html_url: `https://github.com/x/y/issues/1#issuecomment-${id}` });

test('成绩评论：写进去再读回来是同一份数据', () => {
  const body = buildCommentBody({ name: '阿伟', made: 7, rounds: 10, ms: 62340, at: '2026-12-11T10:00:00.000Z' });
  // 正文是给人看的
  assert.match(body, /阿伟/);
  assert.match(body, /7\/10/);
  assert.match(body, /62\.3s/);
  // 数据藏在注释里
  assert.match(body, /<!-- text-shot-score \{/);

  const entry = parseComment(comment(body, 42));
  assert.deepEqual(entry, {
    id: 42,
    url: 'https://github.com/x/y/issues/1#issuecomment-42',
    name: '阿伟',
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
  assert.equal(parseComment(null), null);
  assert.equal(parseComment({}), null);

  const mixed = [comment('hello', 1), comment(buildCommentBody({ name: 'A', made: 5, rounds: 10, ms: 30000 }), 2)];
  assert.equal(parseComments(mixed).length, 1);
});

test('昵称会被清洗：去标签、截断、空名字变匿名', () => {
  const long = buildCommentBody({ name: '<script>alert(1)</script>一二三四五六七八九十', made: 1, rounds: 10, ms: 1000 });
  assert.ok(!long.includes('<script>'), '标签要被洗掉');
  const entry = parseComment(comment(long));
  assert.ok(entry.name.length <= 16);
  assert.equal(parseComment(comment(buildCommentBody({ name: '   ', made: 1, rounds: 10, ms: 1000 }))).name, '匿名');
});

test('排名：命中多的在前，同命中比用时', () => {
  const entries = [
    { id: 1, name: 'A', made: 6, rounds: 10, ms: 40000, at: '2026-01-02' },
    { id: 2, name: 'B', made: 9, rounds: 10, ms: 90000, at: '2026-01-03' },
    { id: 3, name: 'C', made: 6, rounds: 10, ms: 30000, at: '2026-01-04' },
    { id: 4, name: 'D', made: 9, rounds: 10, ms: 70000, at: '2026-01-05' },
  ];
  assert.deepEqual(rankEntries(entries).map((e) => e.id), [4, 2, 3, 1]);
  assert.deepEqual(rankEntries(entries, 3).map((e) => e.id), [4, 2, 3], '取前三名');
  assert.deepEqual(rankEntries([]), []);
});

test('用时格式化', () => {
  assert.equal(formatDuration(9900), '9.9s');
  assert.equal(formatDuration(59940), '59.9s');
  assert.equal(formatDuration(62340), '1:02.3');
  assert.equal(formatDuration(62400), '1:02.4');
  assert.equal(formatDuration(0), '0.0s');
  assert.equal(formatDuration(undefined), '0.0s');
});
