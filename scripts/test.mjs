// 数据源完整性校验：不联网、不依赖 Cloudflare，直接检查 src/shared/data.json
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const d = JSON.parse(readFileSync(path.join(root, 'src/shared/data.json'), 'utf8'));
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const eq = (a, b, msg) => { assert.equal(a, b, msg); n++; };

const mIds = new Set(d.meridians.map((x) => x.id));
const aIds = new Set(d.acupoints.map((x) => x.id));
const cIds = new Set(d.conditions.map((x) => x.id));

eq(mIds.size, d.meridians.length, '经络 id 唯一');
eq(aIds.size, d.acupoints.length, '穴位 id 唯一');
eq(cIds.size, d.conditions.length, '病症 id 唯一');
eq(new Set(d.acupoints.map((a) => a.code)).size, d.acupoints.length, '穴位国际编码唯一');
eq(new Set(d.acupoints.map((a) => a.pinyin)).size, d.acupoints.length, '穴位拼音唯一');
ok(d.meridians.length >= 14, '至少覆盖十四正经');
ok(d.acupoints.length >= 60, '常用穴位不少于 60 个');
ok(d.conditions.length >= 12, '常见病症不少于 12 组');

// 经络字段与配色
for (const m of d.meridians) {
  ok(/^#[0-9a-f]{6}$/i.test(m.color), `${m.id} 颜色为合法 hex`);
  for (const k of ['name', 'short', 'yin_yang', 'element', 'description', 'flow']) ok(Boolean(m[k]), `${m.id}.${k} 非空`);
}
eq(new Set(d.meridians.map((x) => x.color)).size, d.meridians.length, '经络配色互不相同，便于图上区分');
ok(['rn', 'du', 'ex'].every((x) => mIds.has(x)), '含任脉、督脉与经外奇穴');

// 穴位字段、引用与坐标范围（SVG viewBox 0 0 200 420）
for (const a of d.acupoints) {
  ok(mIds.has(a.meridian), `${a.name} 的经络 ${a.meridian} 存在`);
  ok(['front', 'back'].includes(a.view), `${a.name} 视图合法`);
  ok(['both', 'mid'].includes(a.side), `${a.name} 侧别合法`);
  ok(a.x >= 10 && a.x <= 190 && a.y >= 5 && a.y <= 412, `${a.name} 坐标在人体图内`);
  if (a.side === 'mid') eq(a.x, 100, `${a.name} 正中穴 x=100`);
  for (const k of ['name', 'pinyin', 'code', 'location', 'indication', 'massage', 'moxa', 'caution']) {
    ok(typeof a[k] === 'string' && a[k].length > 0, `${a.name}.${k} 非空`);
  }
  ok(/[\u4e00-\u9fa5]/.test(a.name), `${a.id} 的 name 含中文，不能只写拼音`);
  ok(a.name !== a.pinyin, `${a.id} 的 name 不能与 pinyin 相同`);
  ok(a.code !== 'EX' && /^[A-Z]{2}(-[A-Z]+\d+)?\d*$/.test(a.code), `${a.name} 的国际编码规范（${a.code}）`);
  ok(Array.isArray(a.tags), `${a.name}.tags 为数组`);
  ok(a.pregnancy_risk === 0 || a.pregnancy_risk === 1, `${a.name} 孕期风险为 0/1`);
  ok(a.common === 0 || a.common === 1, `${a.name} 常用标记为 0/1`);
}
// 对称穴位应落在左半身，由前端镜像成对渲染
for (const a of d.acupoints.filter((x) => x.side === 'both')) ok(a.x < 100, `${a.name} 双侧穴标注在左侧`);
ok(d.acupoints.filter((a) => a.common).length >= 20, '常用穴足够支撑测验题库');

// 孕期禁忌穴必须是公认高风险穴
const preg = new Set(d.acupoints.filter((a) => a.pregnancy_risk).map((a) => a.id));
for (const id of ['hegu', 'sanyinjiao', 'jianjing', 'zhiyin', 'guanyuan']) ok(preg.has(id), `${id} 已标注孕妇风险`);
for (const id of ['zusanli', 'neiguan', 'shenmen']) ok(!preg.has(id), `${id} 未误标为孕妇禁忌`);

// 病症与配穴引用
for (const c of d.conditions) {
  for (const k of ['name', 'category', 'summary', 'symptoms', 'massage_guide', 'moxa_guide', 'caution']) {
    ok(typeof c[k] === 'string' && c[k].length > 0, `${c.name}.${k} 非空`);
  }
  ok(c.points.length >= 3 && c.points.length <= 6, `${c.name} 配穴 3-6 个`);
  eq(new Set(c.points.map((p) => p.id)).size, c.points.length, `${c.name} 配穴不重复`);
  for (const p of c.points) {
    ok(aIds.has(p.id), `${c.name} 配穴 ${p.id} 存在`);
    ok(Boolean(p.reason), `${c.name}/${p.id} 有取穴理由`);
  }
  ok(['就医','就诊','医师'].some((k) => c.caution.includes(k)), `${c.name} 含就医/就诊/医师提示`);
}
// 不宜灸的条目要显式给出理由
for (const c of d.conditions.filter((x) => !x.suitable_moxa)) ok(c.moxa_guide.length > 0, `${c.name} 不宜灸条目有说明`);

// 每个经络至少 2 个穴位，保证筛选器不出现空结果
for (const id of mIds) ok(d.acupoints.filter((a) => a.meridian === id).length >= 2, `${id} 至少 2 个穴位`);

// 免责声明必须完整覆盖关键安全边界
ok(d.meta.disclaimer.includes('不构成'), '免责声明声明不构成诊疗建议');
ok(d.meta.disclaimer.includes('就医'), '免责声明含就医提示');
ok(d.meta.disclaimer.includes('孕妇'), '免责声明含孕妇提示');
ok(d.meta.disclaimer.includes('示意图'), '免责声明说明坐标为示意图');

console.log(`[test] 数据源校验通过：${n} 项断言 | ${d.meridians.length} 经络 / ${d.acupoints.length} 穴位 / ${d.conditions.length} 病症`);
