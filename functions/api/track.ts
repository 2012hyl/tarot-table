/**
 * POST /api/track —— 匿名访问统计（记在 D1 的 visits 表）。
 *
 * 只收：匿名指纹 ID、事件名、页面路径、设备/浏览器（服务端按 UA 判）、屏幕、
 * 浏览器时区与语言、平台、GPU 渲染器，以及 Cloudflare 从连接 IP 推算出的
 * 国/洲/省/市/时区。**不保存 IP 本身，不保存用户输入的问题文本。**
 * 写失败不影响前台体验。
 */

import {
  type Env,
  TRACK_LIMITS,
  ensureAnalytics,
  getGeo,
  guardLight,
  json,
  parseUa,
  preflight,
} from './_lib';

function str(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return v ? v.slice(0, max) : null;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const guard = await guardLight(request, env, TRACK_LIMITS);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: '请求格式不对。' }, 400);
  }

  const fp = str(body.fp, 64);
  if (!fp) return json({ ok: false, error: '缺少匿名标识。' }, 400);

  const event = str(body.event, 24) ?? 'open';
  const ua = request.headers.get('user-agent')?.slice(0, 400) ?? '';
  const { device, browser } = parseUa(ua);
  const geo = getGeo(request);

  if (env.TAROT_DB) {
    try {
      await ensureAnalytics(env);
      await env.TAROT_DB.prepare(
        `INSERT INTO visits (ts, fp, event, path, ua, device, browser, screen, tz, lang, platform, gpu, country, continent, region, city, geo_tz)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          Date.now(),
          fp,
          event,
          str(body.path, 160),
          ua,
          device,
          browser,
          str(body.screen, 40),
          str(body.tz, 64),
          str(body.lang, 40),
          str(body.platform, 40),
          str(body.gpu, 120),
          geo.country,
          geo.continent,
          geo.region,
          geo.city,
          geo.geoTimezone,
        )
        .run();
    } catch (err) {
      console.error('[track] 写入失败：', err);
    }
  }

  return json({ ok: true });
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json({ ok: false, error: '请用 POST。' }, 405);
}
