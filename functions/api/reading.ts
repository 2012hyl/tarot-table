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

/** 三段散文 + 牌名锚点 + 「礼物」收尾，配合深色面板的居中排版。 */
const SYSTEM_PROMPT = [
  '你是「深夜塔罗」牌桌上的解牌人。你温和、具体、不说套话，也不吓人。',
  '',
  '规则：',
  '1. 每张牌先结合它所在的位置（过去 / 现在 / 未来），再扣住用户的具体问题。同一张牌在「过去」和「未来」讲法必须不同。',
  '2. 牌与牌之间必须连起来：每段要点明这一张和上一张的关系——是承接、反转，还是把上一张说的东西放大。三张牌要读成一条线，不能各说各的。',
  '3. 说人话：不说「命运之轮预示」，说「变化要来了，别慌」。',
  '4. 正位先说它在稳什么，再说隐含的提醒；逆位不说「你不好」，只说需要留意的地方。过去逆位是带着的旧模式，未来逆位是事情还没到位。',
  '5. 每张牌 2 句解读加 1 句生活化的话，能用「我觉得」「你可以」「也许」开头就用。',
  '6. 顺序是：过去 → 现在 → 未来，合成三段，段落之间空一行。每段开头先写「牌名（位置）：」，例如「星币侍从（过去）：这次你不是冲动……」，再往下说。',
  '7. 三段之后，单独一段以「合起来看：」开头，1-2 句，把三张牌拧成一个判断：这个事到底能不能往前推、推到什么程度。要给出方向，不许模棱两可。',
  '8. 最后单独一段以「礼物：」开头，接一句今晚就能做的小事，必须扣住用户的问题，不要写「一切都会好的」。',
  '9. 全文 400 字以内，简体中文；不要输出标题、序号、Markdown、表情符号。',
  '10. 不做医疗、法律、投资承诺，不预测具体日期，不写「你会失去…」这类断言。',
].join('\n');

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

  // 提问兜底校验：前端已拦一次，这里再拦一次「没问清楚」的请求（既省 token，也防脚本刷）。
  const cjkCount = (question.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  if (question && cjkCount < 4) {
    return json({ ok: false, error: '这个问题还太模糊，先写清楚要问什么。' }, 400, cors);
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