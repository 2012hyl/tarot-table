/**
 * POST /api/suggestion —— 设置里的「提建议」。
 *
 * 只负责写 D1（suggestions 表），供 /admin 查看；
 * 邮件由浏览器端直接 POST 到 Web3Forms（Web3Forms 只接受客户端提交）。
 */

import {
  type Env,
  SUGGESTION_LIMITS,
  ensureAnalytics,
  guardLight,
  json,
  preflight,
} from './_lib';

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const guard = await guardLight(request, env, SUGGESTION_LIMITS);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: '请求格式不对。' }, 400);
  }

  const raw = typeof body.text === 'string' ? body.text.trim() : '';
  const text = raw.slice(0, 600);
  if (text.length < 2) return json({ ok: false, error: '再多写一句吧。' }, 400);

  const fp = typeof body.fp === 'string' ? body.fp.trim().slice(0, 64) : null;

  if (env.TAROT_DB) {
    try {
      await ensureAnalytics(env);
      await env.TAROT_DB.prepare('INSERT INTO suggestions (ts, text, fp) VALUES (?, ?, ?)')
        .bind(Date.now(), text, fp)
        .run();
    } catch (err) {
      console.error('[suggestion] 写入失败：', err);
    }
  }

  return json({ ok: true });
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json({ ok: false, error: '请用 POST。' }, 405);
}
