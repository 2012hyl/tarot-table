/**
 * POST /api/reading —— 深夜塔罗的「解读」后端（Cloudflare Pages Function）。
 *
 * 为什么放在服务端：
 *   1. DeepSeek 的 key 只存在 Pages 的环境变量里（secret_text），前端拿不到；
 *   2. 系统提示词与温度等参数留在这里，浏览器改不了；
 *   3. 同源调用 + 令牌 + 限额（见 _lib.ts），只给本站用。
 */

import { type Env, corsFor, guard, json, preflight } from './_lib';

type Orientation = '正位' | '逆位';

interface ReadingCard {
  name: string;
  orientation: Orientation;
  position: string;
}

interface ReadingBody {
  question?: string;
  cards?: ReadingCard[];
  forWhom?: 'self' | 'other';
}

const SYSTEM_PROMPT = `你是「深夜塔罗」牌桌上的解牌人。你说话克制、具体、不说套话，也不吓人。

规则：
1. 只针对用户提出的问题解牌，不要复述问题原文。
2. 按顺序逐张解读：先说这一张在「过去 / 现在 / 未来」这个位置上意味着什么，再把它和用户的问题扣在一起。每张 2 到 3 句话，写成一整段，不要用「首先/其次」这类词。
3. 牌面以正位或逆位给出，逆位不是坏事，只是同一股力量向内、延迟或被挡住。
4. 最后单独写一段整体判断与一条可执行的小建议（一句具体动作，例如「这周先约一次试探性的谈话」），不要写「保持积极心态」这种空话。
5. 不做医疗、法律、投资承诺；不预测具体日期；不出现「亲爱的」「宝子」这类称呼。
6. 全文控制在 400 字以内，用简体中文，段落之间空一行，不要输出 Markdown 标题或列表符号。`;

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);

  const pre = preflight(request, env);
  if (pre) return pre;

  const gate = await guard(request, env);
  if (!gate.ok) return gate.response;

  if (!env.DEEPSEEK_API_KEY) {
    return json({ ok: false, error: '后端还没配置 DEEPSEEK_API_KEY。' }, 500, cors);
  }

  let body: ReadingBody;
  try {
    body = (await request.json()) as ReadingBody;
  } catch {
    return json({ ok: false, error: '请求体不是合法 JSON。' }, 400, cors);
  }

  const question = (body.question ?? '').trim().slice(0, 200);
  const cards = Array.isArray(body.cards) ? body.cards.slice(0, 10) : [];
  const forWhom = body.forWhom === 'other' ? '他人' : '自己';

  if (cards.length === 0) {
    return json({ ok: false, error: '缺少牌面。' }, 400, cors);
  }

  const cardLines = cards
    .map(
      (card, i) =>
        `${i + 1}. 位置「${card.position || ['过去', '现在', '未来'][i] || '牌位'}」：${
          card.name
        }（${card.orientation === '逆位' ? '逆位' : '正位'}）`,
    )
    .join('\n');

  const userPrompt = [
    `提问者是为「${forWhom}」占卜。`,
    question ? `所问：${question}` : '所问：没有明说，只写了「此刻的处境」。',
    '抽到的牌：',
    cardLines,
    '请按系统要求给出解读。',
  ].join('\n');

  const base = (env.DEEPSEEK_BASE || 'https://api.deepseek.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL || 'deepseek-chat',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 1.15,
        max_tokens: 900,
        stream: false,
      }),
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      return json({ ok: false, error: `解读服务返回 ${res.status}`, detail }, 502, cors);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';

    if (!text) {
      return json({ ok: false, error: '解读服务返回了空内容。' }, 502, cors);
    }

    return json({ ok: true, text }, 200, cors);
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return json(
      { ok: false, error: aborted ? '解读超时，请再试一次。' : '解读服务暂时不可用。' },
      504,
      cors,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json(
    { ok: false, error: '请用 POST 调用 /api/reading。' },
    405,
    corsFor(context.request, context.env),
  );
}
