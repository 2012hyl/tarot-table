/**
 * GET /api/admin —— 后台数据（口令走环境变量 TAROT_ADMIN_KEY，请求头 x-admin-key）。
 *
 * 只读汇总：使用人数/时间、地区/设备分布、最近访客、上传播的问题、建议。
 * 不返回 IP（本来也没存）。口令错误一律 401，且后台请求也走 ADMIN_LIMITS 限速。
 */

import {
  type Env,
  ADMIN_LIMITS,
  checkLimits,
  corsFor,
  ensureAnalytics,
  json,
  safeEqual,
} from './_lib';

const DAY = 86_400_000;
const TZ = 8 * 3_600_000; // Asia/Shanghai

function dayKey(ts: number): string {
  return new Date(ts + TZ).toISOString().slice(0, 10);
}

function hourOf(ts: number): number {
  return new Date(ts + TZ).getUTCHours();
}

interface Row {
  [k: string]: unknown;
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);

  const key = request.headers.get('x-admin-key');
  if (!env.TAROT_ADMIN_KEY || !safeEqual(key ?? undefined, env.TAROT_ADMIN_KEY)) {
    return json({ ok: false, error: '口令不对。' }, 401, cors);
  }

  const limit = await checkLimits(request, env, ADMIN_LIMITS);
  if (!limit.ok) {
    return json({ ok: false, error: limit.reason ?? '太快了。' }, 429, {
      ...cors,
      'retry-after': String(limit.retryAfter ?? 600),
    });
  }

  if (!env.TAROT_DB) {
    return json({ ok: false, error: '后台还没接上 D1（TAROT_DB）。' }, 500, cors);
  }

  const db = env.TAROT_DB;
  const action = new URL(request.url).searchParams.get('action') || 'stats';
  await ensureAnalytics(env);

  if (action === 'questions') {
    const q = await db
      .prepare('SELECT ts, question, fp, forwhom FROM questions ORDER BY ts DESC LIMIT 500')
      .all<Row>();
    return json({ ok: true, questions: q.results }, 200, cors);
  }

  if (action === 'suggestions') {
    const s = await db
      .prepare('SELECT ts, text, fp FROM suggestions ORDER BY ts DESC LIMIT 300')
      .all<Row>();
    return json({ ok: true, suggestions: s.results }, 200, cors);
  }

  if (action !== 'stats') {
    return json({ ok: false, error: '未知的 action。' }, 400, cors);
  }

  const now = Date.now();
  const todayStart = Math.floor((now + TZ) / DAY) * DAY - TZ;
  const since = todayStart - 13 * DAY;

  const totals = await db
    .prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT fp) AS v FROM visits')
    .first<{ n: number; v: number }>();
  const today = await db
    .prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT fp) AS v FROM visits WHERE ts >= ?')
    .bind(todayStart)
    .first<{ n: number; v: number }>();
  const qCount = await db.prepare('SELECT COUNT(*) AS n FROM questions').first<{ n: number }>();
  const sCount = await db.prepare('SELECT COUNT(*) AS n FROM suggestions').first<{ n: number }>();

  const recent = await db
    .prepare(
      `SELECT ts, fp, event, path, device, browser, screen, tz, lang, gpu, country, region, city
       FROM visits ORDER BY ts DESC LIMIT 150`,
    )
    .all<Row>();

  const spanRows = await db
    .prepare('SELECT ts, fp, event FROM visits WHERE ts >= ?')
    .bind(since)
    .all<{ ts: number; fp: string; event: string }>();

  const byDay = new Map<string, { visits: number; set: Set<string> }>();
  const byHour = new Array<number>(24).fill(0);
  for (let i = 13; i >= 0; i -= 1) {
    const k = dayKey(todayStart - i * DAY);
    byDay.set(k, { visits: 0, set: new Set() });
  }
  for (const r of spanRows.results) {
    const d = byDay.get(dayKey(r.ts));
    if (d) {
      d.visits += 1;
      d.set.add(r.fp);
    }
    if (r.event === 'open') byHour[hourOf(r.ts)] += 1;
  }
  const days = [...byDay.entries()].map(([date, d]) => ({
    date,
    visits: d.visits,
    visitors: d.set.size,
  }));

  const deviceRows = await db
    .prepare(
      `SELECT device, browser, COUNT(*) AS n, COUNT(DISTINCT fp) AS v
       FROM visits WHERE event = 'open' GROUP BY device, browser ORDER BY n DESC`,
    )
    .all<{ device: string; browser: string; n: number; v: number }>();

  const geoRows = await db
    .prepare(
      `SELECT country, region, city, COUNT(*) AS n, COUNT(DISTINCT fp) AS v
       FROM visits WHERE event = 'open' GROUP BY country, region, city ORDER BY v DESC`,
    )
    .all<{ country: string | null; region: string | null; city: string | null; n: number; v: number }>();

  const eventRows = await db
    .prepare(
      `SELECT event, COUNT(*) AS n, COUNT(DISTINCT fp) AS v
       FROM visits GROUP BY event ORDER BY n DESC`,
    )
    .all<{ event: string; n: number; v: number }>();

  // 把「国家/省/市」分别聚合（一条记录可能是 中国/广东/深圳）
  const bucket = (
    keyFn: (r: (typeof geoRows.results)[number]) => string | null,
  ): { name: string; visitors: number; visits: number }[] => {
    const m = new Map<string, { visitors: number; visits: number }>();
    for (const r of geoRows.results) {
      const k = keyFn(r) || '未知';
      const cur = m.get(k) ?? { visitors: 0, visits: 0 };
      cur.visitors += Number(r.v) || 0;
      cur.visits += Number(r.n) || 0;
      m.set(k, cur);
    }
    return [...m.entries()]
      .map(([name, v]) => ({ name, visitors: v.visitors, visits: v.visits }))
      .sort((a, b) => b.visitors - a.visitors)
      .slice(0, 20);
  };

  return json(
    {
      ok: true,
      totals: {
        visitors: Number(totals?.v ?? 0),
        visits: Number(totals?.n ?? 0),
        todayVisitors: Number(today?.v ?? 0),
        todayVisits: Number(today?.n ?? 0),
        questions: Number(qCount?.n ?? 0),
        suggestions: Number(sCount?.n ?? 0),
      },
      days,
      hours: byHour,
      devices: deviceRows.results,
      countries: bucket((r) => r.country),
      regions: bucket((r) => r.region),
      cities: bucket((r) => r.city),
      events: eventRows.results,
      recent: recent.results,
      serverTime: now,
    },
    200,
    cors,
  );
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsFor(request, env) });
  }
  if (request.method !== 'GET') {
    return json({ ok: false, error: '请用 GET。' }, 405, corsFor(request, env));
  }
  return onRequestGet(context);
}
