import type { Env } from './env';

type Row = Record<string, any>;

interface Bootstrap {
  meridians: Row[];
  acupoints: Row[];
  conditions: Row[];
  meta: Row;
  counts: { meridians: number; acupoints: number; conditions: number; common: number };
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' },
  });
}

const CID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const TTL = 5 * 60 * 1000;
let cache: { data: Bootstrap; at: number } | null = null;

/** 一次读全库组装首屏数据；Worker 实例内做 5 分钟内存缓存，边缘响应不走 D1 */
async function bootstrap(env: Env): Promise<Bootstrap> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;

  const [mer, acu, con, cp, meta] = await Promise.all([
    env.DB.prepare('SELECT * FROM meridians ORDER BY sort_order').all<Row>(),
    env.DB.prepare('SELECT * FROM acupoints ORDER BY code').all<Row>(),
    env.DB.prepare('SELECT * FROM conditions ORDER BY sort_order').all<Row>(),
    env.DB.prepare('SELECT p.condition_id, p.acupoint_id, p.reason, a.name, a.code, a.meridian_id, a.view, a.side, a.x, a.y FROM condition_points p JOIN acupoints a ON a.id = p.acupoint_id ORDER BY p.condition_id, p.sort_order').all<Row>(),
    env.DB.prepare('SELECT key, value FROM site_meta').all<Row>(),
  ]);

  const acupoints = acu.results.map((a) => ({
    ...a,
    tags: typeof a.tags === 'string' ? JSON.parse(a.tags) : a.tags,
    pregnancy_risk: Boolean(a.pregnancy_risk),
    common: Boolean(a.common),
  }));
  const pointsByCondition = new Map<string, Row[]>();
  for (const p of cp.results) {
    if (!pointsByCondition.has(p.condition_id)) pointsByCondition.set(p.condition_id, []);
    pointsByCondition.get(p.condition_id)!.push(p);
  }
  const conditions = con.results.map((c) => ({
    ...c,
    suitable_moxa: Boolean(c.suitable_moxa),
    points: pointsByCondition.get(c.id) ?? [],
  }));
  const metaObj: Row = {};
  for (const m of meta.results) metaObj[m.key] = m.value;

  const data: Bootstrap = {
    meridians: mer.results,
    acupoints,
    conditions,
    meta: metaObj,
    counts: {
      meridians: mer.results.length,
      acupoints: acupoints.length,
      conditions: conditions.length,
      common: acupoints.filter((a: Row) => a.common).length,
    },
  };
  cache = { data, at: Date.now() };
  return data;
}

function matchAcupoint(a: Row, q: string): boolean {
  if (!q) return true;
  const hay = [a.name, a.pinyin, a.code, a.location, a.indication, ...(a.tags ?? [])].join(' ').toLowerCase();
  return hay.includes(q);
}

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 学习小测：给定位与主治，4 选 1 猜穴位；答案一并下发（学习工具，不防作弊） */
function makeQuiz(acupoints: Row[], n: number): Row[] {
  const pool = shuffled(acupoints.filter((a) => a.common));
  const allNames = acupoints.map((a) => ({ id: a.id, name: a.name }));
  return pool.slice(0, Math.min(n, 8)).map((a) => ({
    id: a.id,
    stem: `「${a.location}」——主治：${a.indication}`,
    options: shuffled([{ id: a.id, name: a.name }, ...shuffled(allNames.filter((x) => x.id !== a.id)).slice(0, 3)]),
    answer: a.id,
    location: a.location,
  }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);

    try {
      if (path === '/api/health' && request.method === 'GET') {
        return json({ ok: true, service: 'tcm-acupoints', time: Date.now() });
      }

      // 首屏一次拿全量（经络 / 穴位 / 病症 / 配穴 / 免责声明）
      if (path === '/api/bootstrap' && request.method === 'GET') {
        return json(await bootstrap(env));
      }

      // 搜索与筛选
      if (path === '/api/search' && request.method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 40);
        const meridian = url.searchParams.get('meridian') ?? '';
        const view = url.searchParams.get('view') ?? '';
        const onlyCommon = url.searchParams.get('common') === '1';
        const b = await bootstrap(env);
        const items = b.acupoints.filter((a) =>
          matchAcupoint(a, q) &&
          (!meridian || a.meridian_id === meridian) &&
          (!view || a.view === view || a.side === 'mid') &&
          (!onlyCommon || a.common));
        return json({ items, total: items.length });
      }

      // 穴位详情 + 反查所属病症
      const acu = path.match(/^\/api\/acupoints\/([A-Za-z0-9_-]+)$/);
      if (acu && request.method === 'GET') {
        const b = await bootstrap(env);
        const item = b.acupoints.find((a) => a.id === acu[1]);
        if (!item) return json({ error: '穴位不存在' }, 404);
        const meridian = b.meridians.find((m) => m.id === item.meridian_id) ?? null;
        const conditions = b.conditions
          .filter((c) => c.points.some((p: Row) => p.acupoint_id === item.id))
          .map((c) => ({ id: c.id, name: c.name, reason: c.points.find((p: Row) => p.acupoint_id === item.id)?.reason ?? '' }));
        return json({ acupoint: item, meridian, conditions });
      }

      if (path === '/api/conditions' && request.method === 'GET') {
        const b = await bootstrap(env);
        return json({ conditions: b.conditions });
      }

      const con = path.match(/^\/api\/conditions\/([a-z]+)$/);
      if (con && request.method === 'GET') {
        const b = await bootstrap(env);
        const item = b.conditions.find((c) => c.id === con[1]);
        if (!item) return json({ error: '病症条目不存在' }, 404);
        return json({ condition: item });
      }

      if (path === '/api/quiz' && request.method === 'GET') {
        const n = Math.max(1, Math.min(8, Number(url.searchParams.get('n')) || 5));
        return json({ questions: makeQuiz((await bootstrap(env)).acupoints, n) });
      }

      // 免登录收藏
      if (path === '/api/favorites' && request.method === 'GET') {
        const cid = url.searchParams.get('cid') ?? '';
        if (!CID_RE.test(cid)) return json({ error: 'clientId 不合法' }, 400);
        const { results } = await env.DB.prepare(
          'SELECT f.acupoint_id, a.name, a.code, f.created_at FROM favorites f JOIN acupoints a ON a.id = f.acupoint_id WHERE f.client_id = ? ORDER BY f.created_at DESC',
        ).bind(cid).all<Row>();
        return json({ favorites: results });
      }

      if (path === '/api/favorites' && ['POST', 'DELETE'].includes(request.method)) {
        const body = (await request.json().catch(() => ({}))) as { cid?: string; id?: string };
        const cid = body.cid ?? '';
        const id = (body.id ?? '').slice(0, 64);
        if (!CID_RE.test(cid) || !id) return json({ error: '参数不合法' }, 400);
        if (request.method === 'POST') {
          await env.DB.prepare('INSERT OR IGNORE INTO favorites (client_id, acupoint_id, created_at) VALUES (?, ?, ?)')
            .bind(cid, id, Date.now()).run();
        } else {
          await env.DB.prepare('DELETE FROM favorites WHERE client_id = ? AND acupoint_id = ?').bind(cid, id).run();
        }
        const { results } = await env.DB.prepare('SELECT acupoint_id FROM favorites WHERE client_id = ?').bind(cid).all<Row>();
        return json({ favorites: results.map((r) => r.acupoint_id) });
      }

      // 学习进度：只记录最好成绩，不做账号体系
      if (path === '/api/progress' && request.method === 'GET') {
        const cid = url.searchParams.get('cid') ?? '';
        if (!CID_RE.test(cid)) return json({ error: 'clientId 不合法' }, 400);
        const row = await env.DB.prepare('SELECT quiz_best, learned, updated_at FROM study_progress WHERE client_id = ?').bind(cid).first<Row>();
        return json({ progress: row ?? { quiz_best: 0, learned: 0, updated_at: 0 } });
      }

      if (path === '/api/progress' && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as { cid?: string; score?: number };
        const cid = body.cid ?? '';
        const score = Math.max(0, Math.min(100, Math.round(Number(body.score) || 0)));
        if (!CID_RE.test(cid)) return json({ error: 'clientId 不合法' }, 400);
        await env.DB.prepare(
          'INSERT INTO study_progress (client_id, quiz_best, learned, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET quiz_best = MAX(quiz_best, excluded.quiz_best), updated_at = excluded.updated_at',
        ).bind(cid, score, 0, Date.now()).run();
        const row = await env.DB.prepare('SELECT quiz_best, learned, updated_at FROM study_progress WHERE client_id = ?').bind(cid).first<Row>();
        return json({ progress: row });
      }

      return json({ error: 'Not Found' }, 404);
    } catch (err) {
      console.error('[api]', err);
      return json({ error: '服务开小差了，请稍后重试' }, 500);
    }
  },
};
