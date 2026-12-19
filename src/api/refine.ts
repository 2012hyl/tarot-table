/**
 * 提问改写的浏览器端调用（POST /api/refine）。
 * 和 reading 共用一张短时令牌；失败不抛给用户，只当「没有更聪明的建议」。
 */

interface ApiEnvelope {
  ok?: boolean;
  suggestions?: string[];
  error?: string;
}

let cachedToken: { token: string; exp: number } | null = null;

async function getToken(): Promise<string> {
  if (cachedToken && cachedToken.exp - 60_000 > Date.now()) return cachedToken.token;
  const res = await fetch('/api/session', { method: 'GET', credentials: 'same-origin' });
  const data = (await res.json()) as { token?: string; exp?: number };
  if (!data.token || !data.exp) throw new Error('取令牌失败');
  cachedToken = { token: data.token, exp: data.exp };
  return cachedToken.token;
}

/** 请后端把问题改写成塔罗答得清的问法；失败返回空数组（调用方自行降级）。 */
export async function requestSuggestions(question: string): Promise<string[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    Number(import.meta.env.VITE_TAROT_REFINE_TIMEOUT_MS) || 9_000,
  );
  try {
    const token = await getToken();
    const res = await fetch('/api/refine', {
      method: 'POST',
      signal: controller.signal,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-tarot-token': token },
      body: JSON.stringify({ question }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as ApiEnvelope;
    return Array.isArray(data.suggestions) ? data.suggestions.slice(0, 2) : [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}
