import qrcode from 'qrcode-generator';
import { api } from './net';
import { bodySvg, renderPoints } from './body';
import { createBody3D, type Body3D } from './body3d';
import type { Bootstrap, Acupoint, Condition, QuizQuestion } from './types';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

let data: Bootstrap;
let view: 'front' | 'back' = 'front';
let mode: '3d' | '2d' = '3d';
let body3d: Body3D | null = null;
let filterMeridian = '';
let highlight: string[] = [];
let zoom = 1;
let favorites = new Set<string>();
let questions: QuizQuestion[] = [];
let answers: Record<string, string> = {};

// 免登录身份：仅用于收藏与学习进度同步，不存在账号体系
function clientId(): string {
  let id = localStorage.getItem('tcm_cid');
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
    id = 'tcm_' + crypto.randomUUID().replace(/-/g, '');
    localStorage.setItem('tcm_cid', id);
  }
  return id;
}
const cid = clientId();

function toast(msg: string): void {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout((t as any)._timer);
  (t as any)._timer = setTimeout(() => { t.hidden = true; }, 2200);
}

function shareUrl(params: Record<string, string> = {}): string {
  const u = new URL(location.pathname, location.origin);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

function showQr(params: Record<string, string> = {}, desc = '手机相机或微信扫一扫，点开即进入可视化学习界面'): void {
  const link = shareUrl(params);
  $('qr-desc').textContent = desc;
  $('invite-link').textContent = link;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    $('qr-box').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  } catch {
    $('qr-box').textContent = '二维码生成失败，请直接复制链接';
  }
  $('qr-modal').hidden = false;
}

async function copyLink(): Promise<void> {
  const link = $('invite-link').textContent ?? '';
  try {
    await navigator.clipboard.writeText(link);
    toast('链接已复制，发给好友即可进入');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = link; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    toast('链接已复制');
  }
}

// ---------- 人体图 ----------
function renderBody(): void {
  const inner = $('body-inner');
  const opts = {
    meridians: data.meridians,
    filterMeridian,
    highlight,
    favorites: [...favorites],
    onSelect: (id: string) => void openAcupoint(id),
  };
  let n = 0;

  if (mode === '3d') {
    if (!body3d) {
      inner.innerHTML = '';
      body3d = createBody3D(inner);
      if (body3d) body3d.setView(view);
    }
    if (body3d) {
      n = body3d.update(data.acupoints, view, opts);
      body3d.setZoom(zoom);
      inner.classList.add('is-3d');
      inner.style.transform = 'none';
    } else {
      mode = '2d';
    }
  }
  if (mode === '2d') {
    if (body3d) { body3d.dispose(); body3d = null; }
    inner.classList.remove('is-3d');
    inner.innerHTML = bodySvg(view);
    n = renderPoints(data.acupoints, view, opts);
    inner.style.transform = `scale(${zoom})`;
  }

  $('mode-switch').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('point-count').textContent = `${n} 个标注点`;
  $('zoom-label').textContent = `${Math.round(zoom * 100)}%`;
}

function setMode(m: '3d' | '2d'): void {
  if (mode === m) return;
  mode = m;
  renderBody();
}

function renderChips(): void {
  const all = `<button class="chip ${filterMeridian === '' ? 'active' : ''}" data-m="" style="${filterMeridian === '' ? 'background:var(--red)' : ''}">全部经络</button>`;
  const rest = data.meridians.map((m) =>
    `<button class="chip ${filterMeridian === m.id ? 'active' : ''}" data-m="${m.id}" style="${filterMeridian === m.id ? `background:${m.color}` : ''}"><i class="cdot" style="background:${m.color}"></i>${esc(m.short)}</button>`).join('');
  $('meridian-chips').innerHTML = all + rest;
  $('meridian-chips').querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => {
    b.onclick = () => {
      filterMeridian = b.dataset.m ?? '';
      highlight = [];
      renderChips(); renderBody();
    };
  });
}

function setView(v: 'front' | 'back'): void {
  view = v;
  $('view-switch').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  if (mode === '3d' && body3d) body3d.setView(v);
  else renderBody();
}

// ---------- 详情抽屉 ----------
function openSheet(html: string): void {
  $('sheet-content').innerHTML = html;
  $('detail-sheet').hidden = false;
  $('sheet-mask').hidden = false;
  $('detail-sheet').scrollTop = 0;
}
function closeSheet(): void {
  $('detail-sheet').hidden = true;
  $('sheet-mask').hidden = true;
}

async function openAcupoint(id: string, focus = true): Promise<void> {
  const r = await api.acupoint(id).catch(() => null);
  if (!r) { toast('穴位信息加载失败'); return; }
  const a = r.acupoint;
  const m = r.meridian;
  if (focus) {
    highlight = [id];
    if (a.view !== view) setView(a.view); else renderBody();
    switchTab('body');
  }
  const isFav = favorites.has(id);
  const conds = r.conditions.map((c) => `<button class="tag" data-cond="${esc(c.id)}">${esc(c.name)}</button>`).join('') || '<span class="meta">暂无关联病症</span>';
  openSheet(`
    <h2>${esc(a.name)}</h2>
    <div class="sub">${esc(a.pinyin)} · ${esc(a.code)} · ${esc(a.location)}</div>
    ${m ? `<span class="badge meridian" style="background:${m.color}">${esc(m.name)}</span>` : ''}
    <span class="badge" style="background:#f0ece2;color:#6b6156">${a.side === 'mid' ? '正中单穴' : '左右双侧'}</span>
    ${a.common ? '<span class="badge" style="background:#f0ece2;color:#6b6156">常用穴</span>' : ''}
    ${a.pregnancy_risk ? '<span class="badge risk">⚠ 孕妇禁用 / 慎用</span>' : ''}
    <h4>定位</h4><p>${esc(a.location)}</p>
    <h4>主治</h4><p>${esc(a.indication)}</p>
    <h4>按摩手法</h4><p>${esc(a.massage)}</p>
    <h4>艾灸方法</h4><p>${esc(a.moxa)}</p>
    <h4>相关病症配穴</h4><p>${conds}</p>
    <div class="warn"><b>禁忌与注意：</b>${esc(a.caution)}<br>坐标为示意标注，取穴以文字定位与专业医师指导为准；本节仅供科普学习，不构成诊疗建议。</div>
    <div class="sheet-actions">
      <button id="sheet-fav">${isFav ? '<span class="fav-star">★</span> 已收藏' : '☆ 收藏穴位'}</button>
      <button id="sheet-share" class="primary">扫码分享此穴</button>
    </div>
  `);
  $('sheet-content').querySelectorAll<HTMLButtonElement>('[data-cond]').forEach((b) => {
    b.onclick = () => void openCondition(b.dataset.cond!);
  });
  $('sheet-fav').onclick = () => void toggleFav(id);
  $('sheet-share').onclick = () => showQr({ p: id, view: a.view }, `扫码直达「${a.name}」穴位详情`);
}

function openCondition(id: string): void {
  const c: Condition | undefined = data.conditions.find((x) => x.id === id);
  if (!c) return;
  const pts = c.points.map((p) =>
    `<button class="tag" data-acu="${esc(p.acupoint_id)}">${esc(p.name)} · ${esc(p.reason)}</button>`).join('');
  openSheet(`
    <h2>${esc(c.name)}</h2>
    <div class="sub">${esc(c.category)} · ${c.points.length} 穴配伍</div>
    <h4>辨证要点</h4><p>${esc(c.summary)}</p>
    <h4>常见表现</h4><p>${esc(c.symptoms)}</p>
    <h4>推荐配穴</h4><p>${pts}</p>
    <h4>按摩方案</h4><p>${esc(c.massage_guide)}</p>
    <h4>艾灸方案</h4><p>${c.suitable_moxa ? esc(c.moxa_guide) : '本条目不建议自行施灸，请由专业医师辨证处理。'}</p>
    <div class="warn"><b>注意与就医提示：</b>${esc(c.caution)}</div>
    <div class="sheet-actions">
      <button id="sheet-highlight">在人体图高亮</button>
      <button id="sheet-share" class="primary">分享此病症</button>
    </div>
  `);
  $('sheet-content').querySelectorAll<HTMLButtonElement>('[data-acu]').forEach((b) => {
    b.onclick = () => void openAcupoint(b.dataset.acu!);
  });
  $('sheet-highlight').onclick = () => {
    highlight = c.points.map((p) => p.acupoint_id);
    const views = new Set(c.points.map((p) => p.view));
    setView(views.has('back') ? 'back' : 'front');
    filterMeridian = ''; renderChips();
    renderBody(); closeSheet(); switchTab('body');
    toast(`已在人体图高亮 ${c.points.length} 个配穴`);
  };
  $('sheet-share').onclick = () => showQr({ c: id }, `扫码直达「${c.name}」疗法方案`);
}

// ---------- 收藏 ----------
async function toggleFav(id: string): Promise<void> {
  const had = favorites.has(id);
  if (had) favorites.delete(id); else favorites.add(id);
  localStorage.setItem('tcm_fav', JSON.stringify([...favorites]));
  try {
    const r = had ? await api.delFavorite(cid, id) : await api.addFavorite(cid, id);
    favorites = new Set(r.favorites);
    localStorage.setItem('tcm_fav', JSON.stringify([...favorites]));
  } catch { toast('云端同步失败，已存本机'); }
  renderBody(); renderFav();
  toast(had ? '已取消收藏' : '已收藏');
  // 同步更新抽屉按钮
  const btn = $('sheet-content').querySelector('#sheet-fav');
  if (btn) btn.innerHTML = favorites.has(id) ? '<span class="fav-star">★</span> 已收藏' : '☆ 收藏穴位';
}

function renderFav(): void {
  const list = data.acupoints.filter((a) => favorites.has(a.id));
  $('fav-list').innerHTML = list.length
    ? list.map((a) => `<button class="card list-btn" data-id="${esc(a.id)}"><h3>${esc(a.name)} <span class="meta">${esc(a.code)}</span></h3><p class="meta">${esc(a.location)}</p></button>`).join('')
    : '<div class="card"><p class="meta">还没有收藏。在人体图上点开任意穴位，点「收藏穴位」即可。</p></div>';
  $('fav-list').querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) => {
    b.onclick = () => void openAcupoint(b.dataset.id!);
  });
}

// ---------- 常见病 ----------
function renderConditions(): void {
  $('condition-list').innerHTML = data.conditions.map((c) => `
    <button class="card list-btn" data-id="${esc(c.id)}">
      <h3>${esc(c.name)} <span class="tag plain">${esc(c.category)}</span></h3>
      <p class="meta">${esc(c.summary)}</p>
      <p>${c.points.map((p) => esc(p.name)).join(' · ')}</p>
    </button>`).join('');
  $('condition-list').querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) => {
    b.onclick = () => openCondition(b.dataset.id!);
  });
}

// ---------- 测一测 ----------
async function loadQuiz(): Promise<void> {
  const r = await api.quiz(5).catch(() => null);
  const p = await api.progress(cid).catch(() => null);
  if (p) $('quiz-meta').textContent = `最好成绩：${p.progress.quiz_best} 分 · 共 ${questions.length || 5} 题`;
  if (!r) { $('quiz-box').innerHTML = '<div class="card"><p>题目加载失败，请检查网络后重新切换本页。</p></div>'; return; }
  questions = r.questions; answers = {};
  $('quiz-box').innerHTML = questions.map((q, i) => `
    <div class="card q-item" data-q="${i}">
      <div class="q-stem">${i + 1}. ${esc(q.stem)}</div>
      <div class="q-opts">${q.options.map((o) => `<button data-opt="${esc(o.id)}">${esc(o.name)}</button>`).join('')}</div>
    </div>`).join('') + '<button class="primary" id="quiz-submit" style="width:100%;padding:12px">交卷查看结果</button>';
  $('quiz-box').querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => {
    b.onclick = () => {
      const item = b.closest<HTMLElement>('.q-item')!;
      item.querySelectorAll('button').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      answers[item.dataset.q!] = b.dataset.opt!;
    };
  });
  $('quiz-submit').onclick = () => void submitQuiz();
}

async function submitQuiz(): Promise<void> {
  if (Object.keys(answers).length < questions.length) { toast('还有题目没选哦'); return; }
  let right = 0;
  $('quiz-box').querySelectorAll<HTMLElement>('.q-item').forEach((item) => {
    const i = Number(item.dataset.q);
    const q = questions[i];
    item.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = null;
      if (b.dataset.opt === q.answer) b.classList.add('right');
      else if (b.dataset.opt === answers[i]) b.classList.add('wrong');
    });
  });
  questions.forEach((q, i) => { if (answers[i] === q.answer) right++; });
  const score = Math.round(right / questions.length * 100);
  const old = await api.saveProgress(cid, score).catch(() => null);
  $('quiz-meta').textContent = `最好成绩：${old?.progress.quiz_best ?? score} 分 · 共 ${questions.length} 题`;
  const box = $('quiz-box');
  box.querySelector('#quiz-submit')?.remove();
  const res = document.createElement('div');
  res.className = 'card quiz-result';
  res.innerHTML = `本次答对 ${right} / ${questions.length}，得分 <b style="color:var(--red);font-size:22px">${score}</b><div class="result-list"><button class="primary" id="quiz-again" style="width:100%;padding:10px">再来一组</button></div>`;
  box.appendChild(res);
  $('quiz-again').onclick = () => void loadQuiz();
  toast(score >= 80 ? '不错，经络功底扎实！' : '继续看看穴位详情，再来一次～');
}

// ---------- 搜索 ----------
let searchTimer = 0;
async function doSearch(): Promise<void> {
  const q = $<HTMLInputElement>('search-input').value.trim();
  const box = $('search-results');
  if (!q) {
    box.hidden = true; box.innerHTML = '';
    highlight = []; renderBody();
    return;
  }
  const r = await api.search(q, filterMeridian, '', false).catch(() => null);
  if (!r) return;
  box.hidden = false;
  box.innerHTML = `<div class="section-title"><h2 style="font-size:15px">搜索结果 · ${r.total} 个穴位</h2></div>` +
    (r.items.length ? r.items.map((a) => `<button class="card list-btn" data-id="${esc(a.id)}"><h3>${esc(a.name)} <span class="meta">${esc(a.code)}</span></h3><p class="meta">${esc(a.location)}</p></button>`).join('') : '<div class="card"><p class="meta">没有匹配的穴位，换个关键词试试。</p></div>');
  box.querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) => {
    b.onclick = () => void openAcupoint(b.dataset.id!);
  });
  highlight = r.items.slice(0, 30).map((a) => a.id);
  renderBody();
}

// ---------- Tab ----------
function switchTab(name: string): void {
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['body', 'conditions', 'quiz', 'fav'].forEach((t) => { $(`tab-${t}`).hidden = t !== name; });
  if (name === 'quiz' && !questions.length) void loadQuiz();
  if (name === 'fav') renderFav();
}

// ---------- 启动 ----------
async function main(): Promise<void> {
  try {
    data = await api.bootstrap();
  } catch {
    $('statbar').textContent = '数据加载失败，请刷新页面重试';
    return;
  }
  const c = data.counts;
  $('statbar').textContent = `${c.meridians} 条经络 · ${c.acupoints} 个穴位 · ${c.conditions} 组常见病症疗法 · 免登录免费`;
  $('disclaimer-text').textContent = data.meta.disclaimer + '\n\n' + data.meta.source_note;

  try { favorites = new Set(JSON.parse(localStorage.getItem('tcm_fav') ?? '[]')); } catch { /* ignore */ }
  try {
    const r = await api.favorites(cid);
    favorites = new Set(r.favorites.map((f) => f.acupoint_id));
    localStorage.setItem('tcm_fav', JSON.stringify([...favorites]));
  } catch { /* 离线时用本机收藏 */ }

  renderChips(); renderBody(); renderConditions(); renderFav();
  void api.progress(cid).then((p) => { $('quiz-meta').textContent = `最好成绩：${p.progress.quiz_best} 分 · 共 5 题`; }).catch(() => {});

  // 事件绑定
  $('mode-switch').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.onclick = () => setMode(b.dataset.mode as '3d' | '2d');
  });
  $('view-switch').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.onclick = () => setView(b.dataset.view as 'front' | 'back');
  });
  $('zoom-in').onclick = () => { zoom = Math.min(2, +(zoom + .25).toFixed(2)); renderBody(); };
  $('zoom-out').onclick = () => { zoom = Math.max(1, +(zoom - .25).toFixed(2)); renderBody(); };
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab!); });
  $('btn-clear-search').onclick = () => { $<HTMLInputElement>('search-input').value = ''; void doSearch(); };
  $('search-input').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void doSearch(), 220) as unknown as number;
  });
  $('btn-qr').onclick = () => showQr();
  $('btn-copy').onclick = () => void copyLink();
  $('btn-qr-close').onclick = () => { $('qr-modal').hidden = true; };
  $('qr-modal').onclick = (e) => { if (e.target === $('qr-modal')) $('qr-modal').hidden = true; };
  $('btn-sheet-close').onclick = closeSheet;
  $('sheet-mask').onclick = closeSheet;
  $('btn-disclaimer').onclick = () => { $('disclaimer-modal').hidden = false; };
  $('btn-disclaimer-close').onclick = () => { $('disclaimer-modal').hidden = true; };

  // 深链：?p=穴位 / ?c=病症 / ?view=back，扫码或链接进入直达对应知识
  const params = new URLSearchParams(location.search);
  if (params.get('view') === 'back') setView('back');
  const p = params.get('p'), cc = params.get('c');
  if (p && data.acupoints.some((a) => a.id === p)) void openAcupoint(p);
  else if (cc && data.conditions.some((x) => x.id === cc)) openCondition(cc);
}

void main();
