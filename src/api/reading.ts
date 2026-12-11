/**
 * 解读接口的浏览器端调用。
 * 后端在 functions/api/reading.ts（Cloudflare Pages Function），同源 /api/reading。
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

/** 生成解读；失败时抛出可直接展示给用户的中文错误。 */
export async function requestReading(payload: ReadingPayload): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetch('/api/reading', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const raw = await res.text();
    let data: { ok?: boolean; text?: string; error?: string } | null = null;
    try {
      data = JSON.parse(raw) as { ok?: boolean; text?: string; error?: string };
    } catch {
      // 这个地址没有接后端（例如 GitHub Pages 镜像、或本地 npm run dev）。
      console.warn('[reading] /api/reading 没有返回 JSON：本地请用 wrangler pages dev dist。');
      throw new Error('这个地址没有接解读后端。');
    }

    if (!res.ok || !data || !data.ok || !data.text) {
      throw new Error(data?.error || `解读失败（HTTP ${res.status}）`);
    }

    return data.text;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('解读超时了，再试一次。');
    }
    throw err instanceof Error ? err : new Error('解读失败');
  } finally {
    window.clearTimeout(timer);
  }
}
