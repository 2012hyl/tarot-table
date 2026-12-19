/**
 * POST /api/question —— 用户主动打开「问题用于完善解读」开关后，落印时上传的问题。
 *
 * 只写 D1（questions 表），不开发邮件、不返回给前台。
 * 未开开关的前端不会调用这个接口；服务端只收 4–160 字的文本。
 */

import {
  type Env,
  QUESTION_LIMITS,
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
  const guard = await guardLight(request, env, QUESTION_LIMITS);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: '请求格式不对。' }, 400);
  }

  const raw = typeof body.question === 'string' ? body.question.trim() : '';
  const question = raw.slice(0, 160);
  if (question.length < 4) return json({ ok: false, error: '问题太短。' }, 400);

  const fp = typeof body.fp === 'string' ? body.fp.trim().slice(0, 64) : null;
  const forwhom =
    body.forWhom === 'other' ? 'other' : body.forWhom === 'self' ? 'self' : null;

  if (env.TAROT_DB) {
    try {
      await ensureAnalytics(env);
      await env.TAROT_DB.prepare(
        'INSERT INTO questions (ts, question, fp, forwhom) VALUES (?, ?, ?, ?)',
      )
        .bind(Date.now(), question, fp, forwhom)
        .run();
    } catch (err) {
      console.error('[question] 写入失败：', err);
      return json({ ok: false, error: '这次没记下来。' }, 500);
    }
  }

  return json({ ok: true });
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json({ ok: false, error: '请用 POST。' }, 405);
}
