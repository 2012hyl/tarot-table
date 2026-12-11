/**
 * 解读接口的浏览器端调用。
 * 后端在 functions/api/reading.ts（Cloudflare Pages Function），同源 /api/reading。
 * 请求要先从 /api/session 拿一张短时令牌，接口只认带令牌的、且来源是本站的请求。
 */

export interface ReadingCard {
  name: string;
  orientation: '正位' | '逆位';
  position: string;
}

const SLOTS = ['过去', '现在', '未来'] as const;

/** 把场景给出的「正义（正位）」这类标签拆成后端要的结构。 */
export function toReadingCards(labels: string[]): ReadingCard[] {
  return labels.map((label, i) => {
    const m = /^(.*?)[（(]\s*(正位|逆位)\s*[）)]\s*$/.exec(label);
    return {
      name: (m ? m[1] : label).trim(),
      orientation: m && m[2] === '逆位' ? '逆位' : '正位',
      position: SLOTS[i] ?? `第 ${i + 1} 张`,
    };
  });
}

export interface ReadingPayload {
  question: string | null;
  cards: ReadingCard[];
  forWhom: 'self' | 'other';
}

interface ApiEnvelope {
  ok?: boolean;
  text?: string;
  error?: string;
  code?: string;
  token?: string;
  exp?: number;
}

let session: { token: string; exp: number } | null = null;

async function readJson(res: Response): Promise<ApiEnvelope> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as ApiEnvelope;
  } catch {
    // 这个地址没有接后端（例如 GitHub Pages 镜像、或本地 npm run dev）。
    console.warn('[reading] 接口没有返回 JSON：本地请用 wrangler pages dev dist。');
    throw new Error('这个地址没有接解读后端。');
  }
}

async function getToken(force = false): Promise<string> {
  const fresh = session && session.exp - 60_000 > Date.now();
  if (!force && fresh) return session!.token;

  const res = await fetch('/api/session', { method: 'GET', credentials: 'same-origin' });
  const data = await readJson(res);
  if (!res.ok || !data.token || !data.exp) {
    throw new Error(data.error || `取令牌失败（HTTP ${res.status}）`);
  }
  session = { token: data.token, exp: data.exp };
  return session.token;
}

/** 生成解读；失败时抛出可直接展示给用户的中文错误。 */
export async function requestReading(payload: ReadingPayload): Promise<string> {
  /** 调试用：地址带 ?variant=a|b 可以切两版提示词对比。 */
  const variant = new URLSearchParams(window.location.search).get('variant');

  const send = async (token: string): Promise<{ res: Response; data: ApiEnvelope }> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch('/api/reading', {
        method: 'POST',
        signal: controller.signal,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-tarot-token': token },
        body: JSON.stringify(variant ? { ...payload, variant } : payload),
      });
      return { res, data: await readJson(res) };
    } finally {
      window.clearTimeout(timer);
    }
  };

  try {
    let token = await getToken();
    let { res, data } = await send(token);

    // 令牌过期：换一张再试一次。
    if (res.status === 401 && data.code === 'token') {
      token = await getToken(true);
      ({ res, data } = await send(token));
    }

    if (!res.ok || !data.ok || !data.text) {
      throw new Error(data.error || `解读失败（HTTP ${res.status}）`);
    }
    return data.text;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('解读超时了，再试一次。');
    }
    throw err instanceof Error ? err : new Error('解读失败');
  }
}
