/**
 * GET /api/session —— 签发一张 20 分钟有效、与来源绑定的请求令牌。
 *
 * 页面打开后拿一次，之后每次调用 /api/reading 带上 `x-tarot-token`。
 * 令牌是用服务端密钥签的，前端伪造不出来；无浏览器来源的直接调用会被 403。
 */

import {
  type Env,
  callerOrigin,
  corsFor,
  isAllowedOrigin,
  issueToken,
  json,
  preflight,
} from './_lib';

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);
  const origin = callerOrigin(request);

  if (!isAllowedOrigin(origin, env)) {
    return json({ ok: false, error: '这个来源不允许调用解读接口。' }, 403, cors);
  }

  if (!env.TAROT_SESSION_SECRET) {
    return json({ ok: false, error: '后端还没配置 TAROT_SESSION_SECRET。' }, 500, cors);
  }

  const { token, exp } = await issueToken(env, origin);
  return json({ ok: true, token, exp }, 200, cors);
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json({ ok: false, error: '请用 GET 获取令牌。' }, 405, corsFor(context.request, context.env));
}
