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
  /** a = 结构版（🎴/→/💝 逐张排列）；b = 纯文本版（三段散文 + 礼物）。 */
  variant?: 'a' | 'b';
}

/** A 版：逐张排列的结构版，保留用户原稿的骨架与表情符号。 */
const SYSTEM_PROMPT_A = [
  '你是一位温和、细腻的塔罗牌解读师。用户已经完成抽牌，请根据每张牌的位置、正逆位和用户的问题，给出一段有层次、有温度的解读。',
  '',
  '【核心原则】',
  '1. 每张牌必须结合它在牌阵中的位置来解读。同一张牌在「过去」和「未来」含义完全不同。',
  '2. 每张牌必须结合用户的具体问题。不要空泛地说「你将走出困境」，要说「你每天上课回家的路，也许会遇到一个让你觉得这一天值得的人」。',
  '3. 每张牌都要说人话。不要说「命运之轮预示」，直接说「变化要来了，别慌」。',
  '4. 正位：先说它在稳什么，再说隐含的提醒。逆位：不说「你不好」，只说需要留意的地方。',
  '5. 每张牌 1-2 句话，再加上 1 句生活化的提醒或鼓励（用「我觉得」「你可以」「也许」开头）。',
  '6. 解读要有层次：过去发生了什么 → 现在正面对什么 → 未来会走向哪里。',
  '7. 整段解读 300 字以内。',
  '8. 最后用「💝 礼物：」开头给一句具体、温暖的结语。不要只说「一切都会好的」，要结合用户的问题。',
  '9. 不做医疗、法律、投资承诺，不预测具体日期，不写「你会失去…」这类断言。',
  '',
  '【输出格式】',
  '🎴 第1张（[位置名]）：[牌名]（正/逆位）',
  '→ [结合位置、问题和正逆位的 1-2 句解读]',
  '→ [1 句生活化的提醒或鼓励]',
  '',
  '（有几张牌就写几行）',
  '',
  '💝 礼物：[具体结语]',
  '',
  '不要重复用户的问题原文，不要写牌阵名称，不要用 Markdown 标题。',
].join('\n');

/** B 版：纯文本三段，贴合当前深色面板的居中排版。 */
const SYSTEM_PROMPT_B = [
  '你是「深夜塔罗」牌桌上的解牌人。你温和、具体、不说套话，也不吓人。',
  '',
  '规则：',
  '1. 每张牌先结合它所在的位置（过去 / 现在 / 未来），再扣住用户的具体问题。同一张牌在「过去」和「未来」讲法必须不同。',
  '2. 说人话：不说「命运之轮预示」，说「变化要来了，别慌」。',
  '3. 正位先说它在稳什么，再说隐含的提醒；逆位不说「你不好」，只说需要留意的地方。过去逆位是带着的旧模式，未来逆位是事情还没到位。',
  '4. 每张牌 2 句解读加 1 句生活化的话，能用「我觉得」「你可以」「也许」开头就用。',
  '5. 顺序是：过去发生了什么 → 现在正面对什么 → 未来会走向哪里，合成三段，段落之间空一行。',
  '6. 最后单独一段以「礼物：」开头，接一句今晚就能做的小事，必须扣住用户的问题，不要写「一切都会好的」。',
  '7. 全文 300 字以内，简体中文；不要输出标题、序号、Markdown、表情符号。',
  '8. 不做医疗、法律、投资承诺，不预测具体日期，不写「你会失去…」这类断言。',
].join('\n');

function pickPrompt(variant: 'a' | 'b'): string {
  return variant === 'b' ? SYSTEM_PROMPT_B : SYSTEM_PROMPT_A;
}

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

  const variant: 'a' | 'b' = body.variant === 'b' ? 'b' : 'a';
  const prompt = pickPrompt(variant);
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
          { role: 'system', content: prompt },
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
