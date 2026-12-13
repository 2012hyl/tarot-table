/**
 * POST /api/beacon —— 前端的埋点入口。
 *
 * 只收「发生了什么」，不收用户输入的任何内容（问题原文、牌面都不存）。
 * 额度单独一个桶，给得很宽：埋点不能占解读、改写的额度，也不能因为多打一次就断。
 * 事件名走白名单，写库失败一律吞掉，永远不影响主流程。
 */

import { type Env, corsFor, guardLight, json, logEvent, preflight } from './_lib';

/** 自己的桶：足够宽，只防单个 IP 刷爆 D1。 */
const BEACON_LIMITS = { prefix: 'b', window: 60, day: 400, global: 5000 };

const ALLOWED = new Set([
  'ask_seal',
  'ask_blocked',
  'tip_click',
  'reading_ok',
  'reading_fail',
]);

interface BeaconBody {
  name?: string;
  step?: string;
  result?: string;
  reason?: string;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);

  const pre = preflight(request, env);
  if (pre) return pre;

  const gate = await guardLight(request, env, BEACON_LIMITS);
  if (!gate.ok) return gate.response;

  let body: BeaconBody;
  try {
    body = (await request.json()) as BeaconBody;
  } catch {
    return json({ ok: false, error: '请求体不是合法 JSON。' }, 400, cors);
  }

  const name = (body.name ?? '').trim();
  if (!ALLOWED.has(name)) {
    return json({ ok: false, error: '未知事件。' }, 400, cors);
  }

  await logEvent(env, name, { step: body.step, result: body.result, reason: body.reason });
  return json({ ok: true }, 200, cors);
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json(
    { ok: false, error: '请用 POST 调用 /api/beacon。' },
    405,
    corsFor(context.request, context.env),
  );
}
