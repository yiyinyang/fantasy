// 排行榜：成绩存在 GitHub Issue 的评论里。
// 评论正文是给人看的文字，真正的数据藏在一条 HTML 注释里，解析时只认这条注释。
import { LEADERBOARD } from './config.js';

export const SCORE_MARK = 'text-shot-score';
const SCORE_RE = /<!--\s*text-shot-score\s*(\{[\s\S]*?\})\s*-->/;
const GITHUB_HEADERS = { accept: 'application/vnd.github+json' };

function cleanName(raw) {
  const text = String(raw ?? '').replace(/[<>\r\n\t]/g, ' ').trim();
  return text ? text.slice(0, 16) : '匿名';
}

// 生成评论正文
export function buildCommentBody({ name, made, rounds, ms, points, at }) {
  const safe = {
    v: 1,
    name: cleanName(name),
    made: Math.max(0, Math.round(Number(made) || 0)),
    rounds: Math.max(1, Math.round(Number(rounds) || LEADERBOARD.rounds)),
    ms: Math.max(0, Math.round(Number(ms) || 0)),
    points: Math.max(0, Math.round(Number(points) || 0)),
    at: typeof at === 'string' ? at : new Date().toISOString(),
  };
  const seconds = (safe.ms / 1000).toFixed(1);
  const rate = Math.round((safe.made / safe.rounds) * 100);
  // JSON 里的 "<" 转义掉，避免提前闭合 HTML 注释
  const payload = JSON.stringify(safe).replace(/</g, '\\u003c');
  return `**${safe.name}** · 总分 ${safe.points} · 命中 ${safe.made}/${safe.rounds} · ${seconds}s（命中率 ${rate}%）\n\n<!-- ${SCORE_MARK} ${payload} -->`;
}

// 从一条 issue 评论里解析成绩，不是成绩评论就返回 null
export function parseComment(comment) {
  const body = typeof comment?.body === 'string' ? comment.body : '';
  const match = SCORE_RE.exec(body);
  if (!match) return null;
  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return null;
  }
  const made = Number(data.made);
  const rounds = Number(data.rounds);
  const ms = Number(data.ms);
  if (!Number.isFinite(made) || !Number.isFinite(rounds) || !Number.isFinite(ms)) return null;
  if (rounds <= 0 || made < 0 || made > rounds || ms <= 0) return null;
  // 老数据可能没有 points：按“每球 2 分”兜底
  const rawPoints = Number(data.points);
  const points = Number.isFinite(rawPoints) ? Math.round(rawPoints) : Math.round(made) * 2;
  if (points < Math.round(made) * 2 || points > Math.round(rounds) * 3) return null; // 每球 2~3 分
  return {
    id: comment.id ?? null,
    url: comment.html_url ?? null,
    name: cleanName(data.name),
    points,
    made: Math.round(made),
    rounds: Math.round(rounds),
    ms: Math.round(ms),
    at: typeof data.at === 'string' ? data.at : (comment.created_at ?? null),
  };
}

export function parseComments(comments = []) {
  return (Array.isArray(comments) ? comments : []).map(parseComment).filter(Boolean);
}

// 排名：总分高的在前；同分比用时；再比谁先打出来
export function rankEntries(entries = [], limit = Infinity) {
  return [...entries]
    .sort((a, b) => b.points - a.points || b.made - a.made || a.ms - b.ms || String(a.at).localeCompare(String(b.at)))
    .slice(0, limit);
}

// 把一条新成绩并入已有成绩，算出名次，并给出要淘汰掉的旧成绩
export function applySubmission(candidate, entries = [], keep = LEADERBOARD.keep) {
  const ranked = rankEntries([...entries, candidate]);
  const index = ranked.indexOf(candidate);
  const rank = index + 1;
  const qualified = index >= 0 && rank <= keep;
  if (!qualified) return { rank, qualified, pruned: [] };
  const survivors = new Set(ranked.slice(0, keep));
  const pruned = entries.filter((item) => !survivors.has(item));
  return { rank, qualified, pruned };
}

// 62.4s / 1:02.4
export function formatDuration(ms) {
  const seconds = Math.max(0, Number(ms) || 0) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

// 浏览器端：读排行榜 / 提交成绩
// 两种写入通道，按优先级自动选：
//   1) 浏览器里有 PAT（存 localStorage，或本地 local-secret.json 预填）→ 直接调 GitHub API，静态托管也能记录
//   2) 没有 PAT → POST 给本地服务 /api/leaderboard（token 在服务端）
export function createLeaderboard({
  owner = LEADERBOARD.owner,
  repo = LEADERBOARD.repo,
  titleKeyword = 'TEXT SHOT',
  apiBase = '/api/leaderboard',
  getToken = () => '',
  fetchImpl = (input, init) => fetch(input, init),
} = {}) {
  let cache = null; // { at, value }

  function authHeaders(token) {
    return token ? { ...GITHUB_HEADERS, authorization: `Bearer ${token}` } : GITHUB_HEADERS;
  }

  async function githubApi(path, { token, method = 'GET', body } = {}) {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      method,
      cache: 'no-store',
      headers: {
        ...authHeaders(token),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw Object.assign(new Error(data?.message ? `${data.message}（HTTP ${res.status}）` : `HTTP ${res.status}`), {
        status: res.status,
      });
    }
    return data;
  }

  // 优先走本地服务（它能带 token，且能自动建 issue）
  async function loadFromServer() {
    const res = await fetchImpl(apiBase, { cache: 'no-store', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`本地接口 ${res.status}`);
    const data = await res.json();
    return {
      issue: data.issue ?? null,
      url: data.url ?? null,
      entries: Array.isArray(data.entries) ? data.entries : [],
      note: data.note ?? null,
      source: 'server',
    };
  }

  // 静态托管时的兜底：直接用 GitHub 公开 API 读（只读，不需要 token；带 token 可以抬配额）
  async function findIssue(token = '') {
    if (LEADERBOARD.issueNumber > 0) {
      const res = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}/issues/${LEADERBOARD.issueNumber}`, {
        cache: 'no-store',
        headers: authHeaders(token),
      });
      if (!res.ok) throw new Error(`GitHub issue ${res.status}`);
      const issue = await res.json();
      return { number: issue.number, url: issue.html_url };
    }
    const query = encodeURIComponent(`repo:${owner}/${repo} is:issue in:title "${titleKeyword}"`);
    const res = await fetchImpl(`https://api.github.com/search/issues?q=${query}&per_page=5`, {
      cache: 'no-store',
      headers: authHeaders(token),
    });
    if (!res.ok) throw new Error(`GitHub 搜索 ${res.status}`);
    const data = await res.json();
    const hit = (data.items ?? []).find((item) => typeof item.title === 'string' && item.title.includes(titleKeyword));
    return hit ? { number: hit.number, url: hit.html_url } : null;
  }

  async function loadComments(number, token = '') {
    const all = [];
    for (let page = 1; page <= 3; page += 1) {
      // GitHub 的评论列表带 Cache-Control: max-age=60，不加 no-store + 时间戳会读到旧列表
      const res = await fetchImpl(
        `https://api.github.com/repos/${owner}/${repo}/issues/${number}/comments?per_page=100&page=${page}&_=${Date.now()}`,
        { cache: 'no-store', headers: authHeaders(token) },
      );
      if (!res.ok) throw new Error(`GitHub 评论 ${res.status}`);
      const batch = await res.json();
      all.push(...batch);
      if (batch.length < 100) break;
    }
    return all;
  }

  async function loadFromGithub() {
    const issue = await findIssue(getToken());
    if (!issue) return { issue: null, url: null, entries: [], note: '还没有成绩记录', source: 'github' };
    const comments = await loadComments(issue.number, getToken());
    return { issue: issue.number, url: issue.url, entries: parseComments(comments), note: null, source: 'github' };
  }

  // 找到（或创建）排行榜 issue —— 走浏览器直连
  async function ensureIssue(token, { create = false } = {}) {
    const found = await findIssue(token);
    if (found) return found;
    if (!create) return null;
    const created = await githubApi(`/repos/${owner}/${repo}/issues`, {
      token,
      method: 'POST',
      body: {
        title: LEADERBOARD.issueTitle,
        body: `每局 ${LEADERBOARD.rounds} 球，按「总分降序 → 用时升序」排名，只保留前 ${LEADERBOARD.keep} 名。\n每条评论由 TEXT SHOT 自动生成，里面的隐藏数据请不要手改。`,
      },
    });
    return { number: created.number, url: created.html_url };
  }

  // 用浏览器里的 PAT 直接写 GitHub（静态托管也能记录）
  async function submitDirect(payload, token) {
    const issue = await ensureIssue(token, { create: true });
    const entries = parseComments(await loadComments(issue.number, token));
    const candidate = { id: null, ...payload };
    const { rank, qualified, pruned } = applySubmission(candidate, entries, LEADERBOARD.keep);
    const keep = LEADERBOARD.keep;

    if (!qualified) {
      return {
        ok: false,
        qualified: false,
        rank,
        keep,
        issue: issue.number,
        url: issue.url,
        error: `只记录前 ${keep} 名，这局排第 ${rank}`,
      };
    }

    const created = await githubApi(`/repos/${owner}/${repo}/issues/${issue.number}/comments`, {
      token,
      method: 'POST',
      body: { body: buildCommentBody(candidate) },
    });

    let removed = 0;
    if (LEADERBOARD.prune) {
      for (const old of pruned) {
        if (!old.id) continue;
        try {
          await githubApi(`/repos/${owner}/${repo}/issues/comments/${old.id}`, { token, method: 'DELETE' });
          removed += 1;
        } catch {
          /* 删不掉就留着 */
        }
      }
    }

    cache = null;
    return {
      ok: true,
      qualified: true,
      rank,
      keep,
      removed,
      issue: issue.number,
      url: created.html_url,
      entry: parseComment(created),
      channel: 'pat',
    };
  }

  // 交给本地服务写（token 在服务端）
  async function submitViaServer(payload) {
    const res = await fetchImpl(apiBase, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, qualified: false, error: data.error ?? `HTTP ${res.status}` };
    cache = null;
    return {
      ok: data.ok !== false,
      qualified: data.qualified !== false,
      rank: data.rank ?? null,
      keep: data.keep ?? LEADERBOARD.keep,
      removed: data.removed ?? 0,
      error: data.error ?? null,
      entry: data.entry ?? null,
      issue: data.issue ?? null,
      url: data.url ?? null,
      channel: 'server',
    };
  }

  return {
    async load({ force = false } = {}) {
      if (!force && cache && Date.now() - cache.at < 60_000) return cache.value;
      let value;
      try {
        value = await loadFromServer();
      } catch {
        try {
          value = await loadFromGithub();
        } catch (error) {
          value = { issue: null, url: null, entries: [], source: 'none', error: String(error?.message ?? error) };
        }
      }
      cache = { at: Date.now(), value };
      return value;
    },

    // 一局结束后提交：{ name, points, made, rounds, ms }
    async submit({ name, points, made, rounds = LEADERBOARD.rounds, ms }) {
      const payload = { name: cleanName(name), points, made, rounds, ms, at: new Date().toISOString() };
      const token = String(getToken() ?? '').trim();
      try {
        if (token) return await submitDirect(payload, token);
        return await submitViaServer(payload);
      } catch (error) {
        return { ok: false, qualified: false, channel: token ? 'pat' : 'server', error: String(error?.message ?? error) };
      }
    },
  };
}
