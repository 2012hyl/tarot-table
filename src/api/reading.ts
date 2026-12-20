/**
 * 解读接口的浏览器端调用。
 * 后端在 functions/api/reading.ts（Cloudflare Pages Function），同源 /api/reading。
 * 请求要先从 /api/session 拿一张短时令牌，接口只认带令牌的、且来源是本站的请求。
 */

import { FULL_DECK } from '../logic/catalog';
import { getSpread } from '../logic/spreads';
import type { CardDef, Element, Suit } from '../types/tarot';

export type CardOrientation = 'upright' | 'reversed';

export interface ReadingCard {
  /** 目录里的稳定 id（如 major-0 / minor-wands-10），用来核对是哪张牌。 */
  cardId: string | null;
  /** 英文名；找不到目录时退回原标签。 */
  name: string;
  /** 中文名。 */
  nameZh: string;
  arcana: 'major' | 'minor' | null;
  suit: Suit | null;
  element: Element | null;
  number: number | null;
  orientation: CardOrientation;
  position: string;
  positionId: string | null;
  positionMeaning: string;
}

const SLOTS = ['过去', '现在', '未来'] as const;

const POSITION_MEANING_FALLBACK: Record<string, string> = {
  过去: '原因 / 基础 / 已经发生',
  现在: '现状 / 核心矛盾',
  未来: '如果眼下条件继续，可能的发展（条件性，不是定局）',
};

/** 主流程目前只有这一种牌阵；牌位含义从 spreads.ts 取。 */
export const READING_SPREAD_ID = 'sanctuary-triangle';

function findDef(name: string): CardDef | undefined {
  return FULL_DECK.find((d) => d.nameZh === name || d.name === name);
}

/**
 * 把场景给出的「正义（正位）」这类标签拆成后端要的结构，
 * 并补全牌 id、类别、花色、元素、牌位含义——解读 prompt 需要这些上下文。
 */
export function toReadingCards(labels: string[]): ReadingCard[] {
  const positions = getSpread(READING_SPREAD_ID)?.positions ?? [];
  return labels.map((label, i) => {
    const m = /^(.*?)[（(]\s*(正位|逆位)\s*[）)]\s*$/.exec(label);
    const name = (m ? m[1] : label).trim();
    const def = findDef(name);
    const pos = positions[i];
    const position = pos?.label ?? SLOTS[i] ?? `第 ${i + 1} 张`;
    return {
      cardId: def?.id ?? null,
      name: def?.name ?? name,
      nameZh: def?.nameZh ?? name,
      arcana: def?.type ?? null,
      suit: def?.suit ?? null,
      element: def?.element ?? null,
      number: def?.number ?? null,
      orientation: m && m[2] === '逆位' ? 'reversed' : 'upright',
      position,
      positionId: pos?.id ?? null,
      positionMeaning: pos?.meaning ?? POSITION_MEANING_FALLBACK[position] ?? '这个位置的含义',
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
  const send = async (token: string): Promise<{ res: Response; data: ApiEnvelope }> => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => controller.abort(),
      Number(import.meta.env.VITE_TAROT_TIMEOUT_MS) || 30_000,
    );
    try {
      const res = await fetch('/api/reading', {
        method: 'POST',
        signal: controller.signal,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-tarot-token': token },
        body: JSON.stringify({ ...payload, spreadId: READING_SPREAD_ID }),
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
