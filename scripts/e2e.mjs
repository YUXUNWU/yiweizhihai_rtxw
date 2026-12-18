// 端到端模拟：用内存 Mock D1 + Mock ASSETS 跑 Worker 全部 API 路由
// 覆盖 首屏组装 / 搜索 / 详情反查 / 病症 / 测验 / 收藏 / 进度 / 静态兜底 / 404
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'src/shared/data.json'), 'utf8'));
const out = await build({
  entryPoints: [path.join(root, 'src/worker/index.ts')],
  bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022',
});
const bundlePath = path.join(path.dirname(root), '.tcm-e2e-bundle.mjs');
writeFileSync(bundlePath, out.outputFiles[0].text);
const worker = (await import(bundlePath)).default;

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.equal(a, b, m); n++; };

// ---- 内存 D1：按 SQL 前缀模拟真实查询语义 ----
const rows = {
  meridians: data.meridians.map((m, i) => ({ ...m, sort_order: i })),
  acupoints: data.acupoints.map((a) => ({ ...a, meridian_id: a.meridian, tags: JSON.stringify(a.tags) })),
  conditions: data.conditions.map((c, i) => ({ ...c, points: undefined, sort_order: i })),
  condition_points: data.conditions.flatMap((c) => c.points.map((p, i) => ({ condition_id: c.id, acupoint_id: p.id, sort_order: i, reason: p.reason }))),
  favorites: [],
  study_progress: [],
  site_meta: Object.entries(data.meta).map(([key, value]) => ({ key, value })),
};
const acuById = new Map(rows.acupoints.map((a) => [a.id, a]));

class Stmt {
  constructor(sql) { this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  async all() { return { results: select(this.sql, this.args) }; }
  async first() { return select(this.sql, this.args)[0] ?? null; }
  async run() { write(this.sql, this.args); return { success: true }; }
}
function select(sql, args) {
  if (sql.includes('FROM meridians')) return [...rows.meridians].sort((a, b) => a.sort_order - b.sort_order);
  if (sql.includes('FROM acupoints ORDER BY code')) return [...rows.acupoints].sort((a, b) => String(a.code).localeCompare(String(b.code)));
  if (sql.includes('FROM conditions ORDER BY sort_order')) return [...rows.conditions].sort((a, b) => a.sort_order - b.sort_order).map(({ points, ...c }) => c);
  if (sql.includes('FROM condition_points p JOIN')) return rows.condition_points.slice().sort((a, b) => a.condition_id.localeCompare(b.condition_id) || a.sort_order - b.sort_order).map((p) => {
    const a = acuById.get(p.acupoint_id);
    return { ...p, name: a.name, code: a.code, meridian_id: a.meridian_id, view: a.view, side: a.side, x: a.x, y: a.y };
  });
  if (sql.includes('FROM site_meta')) return rows.site_meta;
  if (sql.includes('FROM favorites f JOIN')) return rows.favorites.filter((f) => f.client_id === args[0]).map((f) => ({ acupoint_id: f.acupoint_id, name: acuById.get(f.acupoint_id).name, code: acuById.get(f.acupoint_id).code, created_at: f.created_at }));
  if (sql.includes('SELECT acupoint_id FROM favorites')) return rows.favorites.filter((f) => f.client_id === args[0]).map((f) => ({ acupoint_id: f.acupoint_id }));
  if (sql.includes('FROM study_progress')) return rows.study_progress.filter((p) => p.client_id === args[0]).map((p) => ({ quiz_best: p.quiz_best, learned: p.learned, updated_at: p.updated_at }));
  return [];
}
function write(sql, args) {
  if (sql.includes('INSERT OR IGNORE INTO favorites')) {
    const [cid, id, at] = args;
    if (acuById.has(id) && !rows.favorites.some((f) => f.client_id === cid && f.acupoint_id === id)) rows.favorites.push({ client_id: cid, acupoint_id: id, created_at: at });
  } else if (sql.includes('DELETE FROM favorites')) {
    rows.favorites = rows.favorites.filter((f) => !(f.client_id === args[0] && f.acupoint_id === args[1]));
  } else if (sql.includes('INSERT INTO study_progress')) {
    const [cid, score, learned, at] = args;
    const cur = rows.study_progress.find((p) => p.client_id === cid);
    if (cur) { cur.quiz_best = Math.max(cur.quiz_best, score); cur.updated_at = at; }
    else rows.study_progress.push({ client_id: cid, quiz_best: score, learned, updated_at: at });
  }
}
const DB = { prepare: (sql) => new Stmt(sql) };
const ASSETS = { fetch: async () => new Response('STATIC_ASSET', { status: 200 }) };
const env = { DB, ASSETS };
const CID = 'tcm_testclient0001';

const call = async (url, init) => worker.fetch(new Request(`https://tcm.example.com${url}`, init), env);
const getJson = async (url) => (await call(url)).json();
const postJson = async (url, body, method = 'POST') => (await call(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

// 1. 健康检查
const health = await getJson('/api/health');
eq(health.service, 'tcm-acupoints', '健康检查返回服务名');
ok(health.ok, '健康检查 ok=true');

// 2. 首屏 bootstrap（一次拿全量）
const b = await getJson('/api/bootstrap');
eq(b.meridians.length, data.meridians.length, '经络全量返回');
eq(b.acupoints.length, data.acupoints.length, '穴位全量返回');
eq(b.conditions.length, data.conditions.length, '病症全量返回');
eq(b.counts.acupoints, data.acupoints.length, '计数与数据一致');
ok(Array.isArray(b.acupoints[0].tags), 'tags 由 JSON 字符串还原为数组');
eq(typeof b.acupoints[0].pregnancy_risk, 'boolean', '孕期风险还原为布尔');
ok(b.meta.disclaimer.includes('不构成'), '免责声明由 site_meta 下发');
ok(b.conditions.every((c) => c.points.length >= 3), '每个病症都带配穴');
ok(b.conditions[0].points[0].name, '配穴 JOIN 出穴位名');
eq(typeof b.conditions[0].suitable_moxa, 'boolean', '适宜灸标记还原为布尔');

// 3. 搜索：名称 / 拼音 / 编码 / 主治 / 经络 / 常用
eq((await getJson('/api/search?q=足三里')).total, 1, '按名称精确命中');
eq((await getJson('/api/search?q=zusanli')).total, 1, '按拼音命中');
eq((await getJson('/api/search?q=ST36')).total, 1, '按国际编码命中');
ok((await getJson('/api/search?q=失眠')).total >= 3, '按主治命中多个安神穴');
eq((await getJson('/api/search?q=hegu')).items[0].id, 'hegu', '拼音命中结果正确');
const byMer = await getJson('/api/search?q=&meridian=st');
const stTotal = data.acupoints.filter((a) => a.meridian === 'st').length;
ok(byMer.total === stTotal && byMer.items.every((a) => a.meridian_id === 'st'), '经络筛选只返回该经穴位');
const common = await getJson('/api/search?q=&common=1');
ok(common.total >= 20 && common.items.every((a) => a.common), '常用穴筛选生效');
eq((await getJson('/api/search?q=不存在的词xyz')).total, 0, '无匹配返回 0');

// 4. 穴位详情 + 反查关联病症
const detail = await getJson('/api/acupoints/shenmen');
eq(detail.acupoint.name, '神门', '详情返回正确穴位');
eq(detail.meridian.id, 'ht', '带出所属经络');
ok(detail.conditions.some((c) => c.id === 'insomnia'), '反查到失眠配穴');
ok(detail.conditions.find((c) => c.id === 'insomnia').reason.length > 0, '配穴理由非空');
eq((await call('/api/acupoints/not_exist')).status, 404, '不存在穴位返回 404');

// 5. 病症
eq((await getJson('/api/conditions')).conditions.length, data.conditions.length, '病症列表全量');
const cond = await getJson('/api/conditions/insomnia');
eq(cond.condition.name, '失眠', '病症详情正确');
ok(cond.condition.points.some((p) => p.acupoint_id === 'shenmen'), '失眠配穴含神门');
ok(cond.condition.massage_guide.includes('神门'), '按摩方案引用配穴');
eq((await call('/api/conditions/not_exist')).status, 404, '不存在病症返回 404');

// 6. 测验生成
const quiz = await getJson('/api/quiz?n=5');
eq(quiz.questions.length, 5, '生成 5 道题');
for (const q of quiz.questions) {
  eq(q.options.length, 4, '每题 4 个选项');
  ok(q.options.some((o) => o.id === q.answer), '正确项在选项中');
  ok(q.stem.includes(q.location), '题干含定位描述');
}
eq((await getJson('/api/quiz?n=99')).questions.length, 8, '题数上限 8');

// 7. 免登录收藏完整流程
eq((await getJson(`/api/favorites?cid=${CID}`)).favorites.length, 0, '初始收藏为空');
const added = await postJson('/api/favorites', { cid: CID, id: 'zusanli' });
ok(added.favorites.includes('zusanli'), '收藏写入 D1');
await postJson('/api/favorites', { cid: CID, id: 'shenmen' });
const favs = await getJson(`/api/favorites?cid=${CID}`);
eq(favs.favorites.length, 2, '收藏列表含两条并 JOIN 出名称');
ok(favs.favorites.every((f) => f.name), '收藏项带穴位名');
const removed = await postJson('/api/favorites', { cid: CID, id: 'zusanli' }, 'DELETE');
ok(!removed.favorites.includes('zusanli'), '取消收藏生效');
eq((await call(`/api/favorites?cid=bad`)).status, 400, '非法 clientId 拒绝');
eq((await postJson('/api/favorites', { cid: CID, id: 'not_exist' })).favorites.length, 1, '不存在穴位不会被收藏');

// 8. 学习进度只保留最好成绩
eq((await getJson(`/api/progress?cid=${CID}`)).progress.quiz_best, 0, '初始最好成绩 0');
eq((await postJson('/api/progress', { cid: CID, score: 80 })).progress.quiz_best, 80, '首次记录 80');
eq((await postJson('/api/progress', { cid: CID, score: 40 })).progress.quiz_best, 80, '低分不覆盖最好成绩');
eq((await postJson('/api/progress', { cid: CID, score: 100 })).progress.quiz_best, 100, '高分更新最好成绩');
eq((await postJson('/api/progress', { cid: CID, score: 999 })).progress.quiz_best, 100, '分数上限钳制为 100');

// 9. 静态资源兜底与未知 API
eq(await (await call('/index.html')).text(), 'STATIC_ASSET', '非 /api/ 路径交给 ASSETS');
eq(await (await call('/?p=hegu')).text(), 'STATIC_ASSET', '深链进入也由静态资源接管');
eq((await call('/api/unknown')).status, 404, '未知 API 返回 404');
eq((await call('/api/bootstrap', { method: 'POST' })).status, 404, '错误方法不误命中路由');

console.log(`[e2e] Worker API 端到端模拟通过：${n} 项断言`);
