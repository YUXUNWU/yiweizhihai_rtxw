// 从唯一数据源 src/shared/data.json 生成 migrations/0002_seed.sql
// 运行：npm run seed:gen （改完数据后重新生成并提交 SQL，wrangler d1 migrations apply 会灌入 D1）
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(root, 'src/shared/data.json'), 'utf8'));
const q = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;
const out = [];
out.push('-- 自动生成，请勿手工编辑；源数据：src/shared/data.json，生成命令：npm run seed:gen');
out.push('-- 使用 INSERT OR IGNORE，可随 migrations 重复执行而不产生重复数据');
out.push('');

for (const [i, m] of data.meridians.entries()) {
  out.push(`INSERT OR IGNORE INTO meridians (id,name,short,color,yin_yang,element,description,flow,sort_order) VALUES (${[m.id,m.name,m.short,m.color,m.yin_yang,m.element,m.description,m.flow,i].map(q).join(',')});`);
}
out.push('');
for (const a of data.acupoints) {
  out.push(`INSERT OR IGNORE INTO acupoints (id,name,pinyin,code,meridian_id,view,side,x,y,location,indication,massage,moxa,caution,pregnancy_risk,common,tags) VALUES (${[a.id,a.name,a.pinyin,a.code,a.meridian,a.view,a.side,a.x,a.y,a.location,a.indication,a.massage,a.moxa,a.caution,a.pregnancy_risk,a.common,JSON.stringify(a.tags)].map(q).join(',')});`);
}
out.push('');
for (const [i, c] of data.conditions.entries()) {
  out.push(`INSERT OR IGNORE INTO conditions (id,name,category,summary,symptoms,massage_guide,moxa_guide,caution,suitable_moxa,sort_order) VALUES (${[c.id,c.name,c.category,c.summary,c.symptoms,c.massage_guide,c.moxa_guide,c.caution,c.suitable_moxa,i].map(q).join(',')});`);
}
out.push('');
for (const c of data.conditions) {
  for (const [i, p] of c.points.entries()) {
    out.push(`INSERT OR IGNORE INTO condition_points (condition_id,acupoint_id,sort_order,reason) VALUES (${[c.id,p.id,i,p.reason].map(q).join(',')});`);
  }
}
out.push('');
for (const [k, v] of Object.entries(data.meta)) {
  out.push(`INSERT OR IGNORE INTO site_meta (key,value) VALUES (${[k,v].map(q).join(',')});`);
}
out.push('');

await writeFile(path.join(root, 'migrations/0002_seed.sql'), out.join('\n'));
console.log(`[seed] 已生成 migrations/0002_seed.sql：${data.meridians.length} 经络 / ${data.acupoints.length} 穴位 / ${data.conditions.length} 病症`);
