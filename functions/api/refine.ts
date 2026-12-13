/**
 * POST /api/refine —— 把用户写下的问题，改写成塔罗答得清的问法。
 *
 * 为什么放服务端：和 reading 一样，key 不进前端；同源 + 令牌 + 限额复用的是同一套。
 * 输出限死：1–2 条、每条 24 字内，只要问句本身，不要解释。
 */

import { type Env, corsFor, guardLight, json, preflight } from './_lib';

interface RefineBody {
  question?: string;
}

const SYSTEM_PROMPT = [
  '你是一个把「模糊问题」改写成「塔罗能答的问题」的编辑。',
  '',
  '规则：',
  '1. 是非题（是不是 / 要不要 / 会不会 / 该不该）改写成「会如何发展 / 会带来什么 / 我该怎么面对」这类开放问句。',
  '2. 问题里如果有人名、公司名、具体日期，保留它们，不要编造新信息。',
  '3. 不要回答这个问题，只改写问法。',
  '4. 每条不超过 24 个汉字，口语化，像一个人真的会问出口的话。',
  '5. 输出 1 到 2 条，一行一条，不要序号、不要引号、不要解释、不要标点以外的多余字符。',
].join('\n');

const CJK = /[\u4e00-\u9fa5]/g;

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);

  const pre = preflight(request, env);
  if (pre) return pre;

  const gate = await guardLight(request, env);
  if (!gate.ok) return gate.response;

  if (!env.DEEPSEEK_API_KEY) {
    return json({ ok: false, error: '后端还没配置 DEEPSEEK_API_KEY。' }, 500, cors);
  }

  let body: RefineBody;
  try {
    body = (await request.json()) as RefineBody;
  } catch {
    return json({ ok: false, error: '请求体不是合法 JSON。' }, 400, cors);
  }

  const question = (body.question ?? '').trim().slice(0, 200);
  if ((question.match(CJK) ?? []).length < 2) {
    return json({ ok: false, error: '至少写两个字，我才好帮你改。' }, 400, cors);
  }

  const base = (env.DEEPSEEK_BASE || 'https://api.deepseek.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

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
          { role: 'user', content: `原问题：${question}\n请改写。` },
        ],
        temperature: 0.6,
        max_tokens: 120,
        stream: false,
      }),
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      return json({ ok: false, error: `改写服务返回 ${res.status}`, detail }, 502, cors);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const raw = data.choices?.[0]?.message?.content?.trim() ?? '';
    const suggestions = raw
      .split('\n')
      .map((line) => line.replace(/^[\s\-•·\d.、)）]+/, '').replace(/["“”'']/g, '').trim())
      .filter((line) => line.length >= 4 && line.length <= 40)
      .slice(0, 2);

    if (suggestions.length === 0) {
      return json({ ok: false, error: '这次没改出来，换个写法再试。' }, 502, cors);
    }
    return json({ ok: true, suggestions }, 200, cors);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'unknown';
    return json({ ok: false, error: '改写超时了。', detail }, 502, cors);
  } finally {
    clearTimeout(timer);
  }
}
