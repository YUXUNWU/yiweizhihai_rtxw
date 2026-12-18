// 示意人体 SVG（viewBox 0 0 200 420）与穴位热点渲染
// 注意：这是学习用示意图，穴位坐标为示意标注，非精确解剖定位
import type { Acupoint, Meridian } from './types';

export const VIEW_W = 200;
export const VIEW_H = 420;

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** 生成人体轮廓：左右对称，front/back 用不同的躯干细节 */
export function bodySvg(view: 'front' | 'back'): string {
  const skin = view === 'front' ? '#f0e2cd' : '#ecdcc3';
  const line = '#b9a486';
  const detail = view === 'front'
    ? `<path class="body-line" d="M100 78 L100 226"/><path class="body-line" d="M84 112 Q100 120 116 112"/>
       <circle class="body-mark" cx="100" cy="175" r="3.4"/><path class="body-line" d="M78 148 Q100 156 122 148"/>`
    : `<path class="body-line" d="M100 76 L100 238"/><path class="body-line" d="M76 96 L124 96"/>
       <path class="body-line" d="M80 120 Q100 130 120 120"/><path class="body-line" d="M84 196 Q100 204 116 196"/>`;
  return `
<svg id="body-svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" xmlns="http://www.w3.org/2000/svg" aria-label="人体穴位示意图">
  <defs>
    <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${skin}"/><stop offset="1" stop-color="#e2cfb2"/>
    </linearGradient>
    <g id="half-body">
      <!-- 头颈肩与躯干（左半） -->
      <path class="body-fill" d="M100 10 C88 10 79 19 79 35 C79 51 87 61 92 64 L92 74 C80 76 68 80 66 92 L72 148 L78 200 L76 232 L100 232 Z"/>
      <!-- 手臂（左） -->
      <path class="body-fill" d="M68 82 C56 86 50 100 46 124 L34 186 L29 212 L31 218 L37 218 L42 208 L56 150 C60 132 66 110 72 96 Z"/>
      <!-- 腿（左） -->
      <path class="body-fill" d="M76 232 L73 292 L76 348 L73 398 C73 404 78 407 84 407 L88 407 C90 407 90 403 90 398 L90 348 L92 292 L100 240 Z"/>
      <!-- 足（左） -->
      <path class="body-fill" d="M73 398 C68 400 66 407 70 410 L88 410 C90 410 90 406 88 404 Z"/>
      <path class="body-line" d="M79 64 L79 35"/><path class="body-line" d="M79 35 C79 19 88 10 100 10"/>
      <path class="body-line" d="M66 92 L72 148 L78 200 L76 232"/>
      <path class="body-line" d="M46 124 L34 186 L29 212"/>
      <path class="body-line" d="M76 232 L73 292 L76 348 L73 398"/>
    </g>
  </defs>
  <g class="body">
    <use href="#half-body"/>
    <use href="#half-body" transform="translate(200,0) scale(-1,1)"/>
    ${detail}
  </g>
  <text class="body-label" x="100" y="418" text-anchor="middle">${view === 'front' ? '正面' : '背面'} · 示意</text>
  <g id="pt-layer"></g>
</svg>`;
}

export interface PointOptions {
  meridians: Meridian[];
  filterMeridian: string;
  highlight: string[];
  favorites: string[];
  onSelect: (id: string) => void;
}

/** 把穴位渲染成可点击热点；side=both 自动镜像成对显示 */
export function renderPoints(acupoints: Acupoint[], view: 'front' | 'back', opts: PointOptions): number {
  const layer = document.getElementById('pt-layer');
  if (!layer) return 0;
  const color = new Map(opts.meridians.map((m) => [m.id, m.color]));
  const hi = new Set(opts.highlight);
  const fav = new Set(opts.favorites);
  const parts: string[] = [];
  let count = 0;

  for (const a of acupoints) {
    if (a.view !== view) continue;
    const xs = a.side === 'mid' ? [a.x] : [a.x, VIEW_W - a.x];
    const cls = [
      'pt',
      opts.filterMeridian && a.meridian_id !== opts.filterMeridian ? 'is-dim' : '',
      hi.size && !hi.has(a.id) ? 'is-faded' : '',
      hi.has(a.id) ? 'is-active' : '',
      fav.has(a.id) ? 'is-fav' : '',
      a.pregnancy_risk ? 'is-risk' : '',
    ].filter(Boolean).join(' ');
    for (const x of xs) {
      parts.push(`<g class="${cls}" data-id="${esc(a.id)}" transform="translate(${x},${a.y})">
        <circle class="hit" r="11"/>
        ${hi.has(a.id) ? '<circle class="pulse" r="9"/>' : ''}
        <circle class="dot" r="4.6" fill="${color.get(a.meridian_id) ?? '#888'}"/>
        ${fav.has(a.id) ? '<circle class="fav-ring" r="7.4"/>' : ''}
        <title>${esc(a.name)} · ${esc(a.code)}</title>
      </g>`);
      count++;
    }
  }
  layer.innerHTML = parts.join('');
  layer.querySelectorAll<SVGGElement>('.pt').forEach((g) => {
    g.addEventListener('click', () => opts.onSelect(g.dataset.id ?? ''));
  });
  return count;
}
