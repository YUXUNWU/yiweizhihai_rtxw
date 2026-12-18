import type { Bootstrap, QuizQuestion, Acupoint, Meridian, Condition } from './types';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`请求失败 ${res.status}`);
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`请求失败 ${res.status}`);
  return res.json() as Promise<T>;
}

export const api = {
  bootstrap: () => get<Bootstrap>('/api/bootstrap'),
  health: () => get<{ ok: boolean; service: string }>('/api/health'),
  search: (q: string, meridian: string, view: string, common: boolean) =>
    get<{ items: Acupoint[]; total: number }>(
      `/api/search?q=${encodeURIComponent(q)}&meridian=${encodeURIComponent(meridian)}&view=${encodeURIComponent(view)}${common ? '&common=1' : ''}`),
  acupoint: (id: string) =>
    get<{ acupoint: Acupoint; meridian: Meridian | null; conditions: { id: string; name: string; reason: string }[] }>(`/api/acupoints/${encodeURIComponent(id)}`),
  condition: (id: string) => get<{ condition: Condition }>(`/api/conditions/${encodeURIComponent(id)}`),
  quiz: (n = 5) => get<{ questions: QuizQuestion[] }>(`/api/quiz?n=${n}`),
  favorites: (cid: string) => get<{ favorites: { acupoint_id: string; name: string; code: string }[] }>(`/api/favorites?cid=${encodeURIComponent(cid)}`),
  addFavorite: (cid: string, id: string) => post<{ favorites: string[] }>('/api/favorites', { cid, id }),
  delFavorite: (cid: string, id: string) => post<{ favorites: string[] }>('/api/favorites', { cid, id }, 'DELETE'),
  progress: (cid: string) => get<{ progress: { quiz_best: number; learned: number } }>(`/api/progress?cid=${encodeURIComponent(cid)}`),
  saveProgress: (cid: string, score: number) => post<{ progress: { quiz_best: number } }>('/api/progress', { cid, score }),
};
