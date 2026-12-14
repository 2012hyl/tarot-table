/**
 * 解读接口的公共防线：来源校验、短时令牌、按 IP 与全局的限额。
 *
 * 目标：这个接口只给「深夜塔罗」这一个网页用，别人的脚本刷不了、刷多了也会被挡住。
 *   - 来源：Origin/Referer 必须在允许列表里；
 *   - 令牌：/api/session 用服务端密钥签发 20 分钟有效的签名，请求必须带上；
 *   - 限额：解读与改写各自一个桶（互不占额度）；
 *   - 埋点：logEvent 写 D1，没库就静默跳过，不影响主流程。
 * 说明：这些手段挡的是「顺手刷」和「别人的页面借用」，不是对抗专业攻击者；
 * 所以每个花钱的接口都必须自己有桶——Origin 头是客户端自报的，不可当凭证。
 */

export interface Env {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
  DEEPSEEK_BASE?: string;
  TAROT_SESSION_SECRET?: string;
  /** 计数、埋点用 D1（强一致，原子自增）；没有时计数退回 KV，埋点直接丢掉。 */
  TAROT_DB?: D1Like;
  TAROT_KV?: KvLike;
  /** 逗号分隔，额外的允许来源（预览域名等）。 */
  ALLOWED_ORIGINS?: string;
}

interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}

interface D1Like {
  prepare(sql: string): D1Statement;
}

const SITE_ORIGINS = [
  'https://tarot-table-8u5.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

const TOKEN_TTL_MS = 20 * 60 * 1000;

const WINDOW_SECONDS = 600;
const DAY_SECONDS = 86_400;

/** 一个接口的额度：prefix 区分桶，window 是十分钟窗口，day 是单 IP 日上限，global 是全站日闸门。 */
export interface LimitRule {
  prefix: string;
  window: number;
  day: number;
  global: number;
}

/** 解读：贵、慢、用户真在看。 */
export const READING_LIMITS: LimitRule = { prefix: 'r', window: 6, day: 30, global: 600 };
/** 改写：也花 token，但一次只吐两行；额度给宽些，否则改两次问法就没额度了。 */
export const REFINE_LIMITS: LimitRule = { prefix: 'f', window: 20, day: 100, global: 2000 };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function allowedOrigins(env: Env): string[] {
  const extra = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...SITE_ORIGINS, ...extra];
}

/** 允许的站点本身 + 它自己的预览域名（<hash>.tarot-table-8u5.pages.dev）。 */
export function isAllowedOrigin(origin: string, env: Env): boolean {
  if (!origin) return false;
  if (allowedOrigins(env).includes(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.hostname.endsWith('.tarot-table-8u5.pages.dev');
  } catch {
    return false;
  }
}

export function callerOrigin(request: Request): string {
  const origin = request.headers.get('origin');
  if (origin) return origin;
  const referer = request.headers.get('referer');
  if (!referer) return '';
  try {
    return new URL(referer).origin;
  } catch {
    return '';
  }
}

/** 统一处理 CORS：只对允许的来源回 ACAO。 */
export function corsFor(request: Request, env: Env): Record<string, string> {
  const origin = callerOrigin(request);
  const headers: Record<string, string> = { vary: 'Origin' };
  if (origin && isAllowedOrigin(origin, env)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-headers'] = 'content-type, x-tarot-token';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-max-age'] = '86400';
  }
  return headers;
}

export function preflight(request: Request, env: Env): Response | null {
  if (request.method !== 'OPTIONS') return null;
  return new Response(null, { status: 204, headers: corsFor(request, env) });
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return hex(sig);
}

function safeEqual(a: string | undefined, b: string | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 令牌与来源绑定：换个域名签发/使用都无法复用。 */
export async function issueToken(env: Env, origin: string): Promise<{ token: string; exp: number }> {
  const exp = Date.now() + TOKEN_TTL_MS;
  const mac = await sign(env.TAROT_SESSION_SECRET || '', `${exp}|${origin}`);
  return { token: `${exp}.${mac}`, exp };
}

export async function verifyToken(
  token: string | null,
  env: Env,
  origin: string,
): Promise<boolean> {
  if (!token || !env.TAROT_SESSION_SECRET) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expRaw, mac] = parts;
  if (!expRaw || !mac) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = await sign(env.TAROT_SESSION_SECRET, `${exp}|${origin}`);
  return safeEqual(mac, expected);
}

export interface LimitResult {
  ok: boolean;
  reason?: string;
  retryAfter?: number;
}

async function bump(kv: KvLike, key: string, ttl: number): Promise<number> {
  const raw = await kv.get(key);
  const next = (raw ? Number(raw) : 0) + 1;
  await kv.put(key, String(next), { expirationTtl: ttl });
  return next;
}

let schemaReady = false;

/** D1 里的原子自增：一条 upsert 拿回新值，强一致，不会像 KV 那样读到旧值。 */
async function hit(db: D1Like, key: string, exp: number): Promise<number> {
  if (!schemaReady) {
    await db
      .prepare('CREATE TABLE IF NOT EXISTS hits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL)')
      .run();
    schemaReady = true;
  }

  // 顺带清理过期行（不是每次都清，省写操作）。
  if (Math.random() < 0.03) {
    await db.prepare('DELETE FROM hits WHERE exp < ?').bind(Date.now() - 60_000).run();
  }

  const row = await db
    .prepare(
      'INSERT INTO hits (k, n, exp) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n',
    )
    .bind(key, exp)
    .first<{ n: number }>();

  return Number(row?.n ?? 1);
}

/** 按 IP 的十分钟窗口 + 日限额，再叠一层全站日闸门。不同 rule 之间互不干扰。 */
export async function checkLimits(
  request: Request,
  env: Env,
  rule: LimitRule = READING_LIMITS,
): Promise<LimitResult> {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const bucket = Math.floor(now / (WINDOW_SECONDS * 1000));

  const keys = {
    window: { k: `${rule.prefix}:w:${ip}:${bucket}`, exp: now + (WINDOW_SECONDS + 60) * 1000 },
    ipDay: { k: `${rule.prefix}:d:${ip}:${day}`, exp: now + DAY_SECONDS * 1000 },
    global: { k: `${rule.prefix}:g:${day}`, exp: now + DAY_SECONDS * 1000 },
  };

  if (env.TAROT_DB) {
    try {
      const windowCount = await hit(env.TAROT_DB, keys.window.k, keys.window.exp);
      if (windowCount > rule.window) {
        return { ok: false, reason: '这个地址问得太急了，十分钟后再来。', retryAfter: WINDOW_SECONDS };
      }
      const dayCount = await hit(env.TAROT_DB, keys.ipDay.k, keys.ipDay.exp);
      if (dayCount > rule.day) {
        return { ok: false, reason: `今天已经问到 ${rule.day} 次了，明天再坐回牌桌吧。`, retryAfter: 3600 };
      }
      const globalCount = await hit(env.TAROT_DB, keys.global.k, keys.global.exp);
      if (globalCount > rule.global) {
        return { ok: false, reason: '今晚牌桌太挤了，明天再来。', retryAfter: 3600 };
      }
      return { ok: true };
    } catch (err) {
      // 计数库出问题时不连坐：放行这次请求，但把错误留在日志里。
      console.error('[limits] D1 计数失败，已放行：', err);
      return { ok: true };
    }
  }

  if (!env.TAROT_KV) return { ok: true }; // 本地联调没有存储，先放行

  const windowCount = await bump(env.TAROT_KV, keys.window.k, WINDOW_SECONDS + 60);
  if (windowCount > rule.window) {
    return { ok: false, reason: '这个地址问得太急了，十分钟后再来。', retryAfter: WINDOW_SECONDS };
  }
  const dayCount = await bump(env.TAROT_KV, keys.ipDay.k, DAY_SECONDS);
  if (dayCount > rule.day) {
    return { ok: false, reason: `今天已经问到 ${rule.day} 次了，明天再坐回牌桌吧。`, retryAfter: 3600 };
  }
  const globalCount = await bump(env.TAROT_KV, keys.global.k, DAY_SECONDS);
  if (globalCount > rule.global) {
    return { ok: false, reason: '今晚牌桌太挤了，明天再来。', retryAfter: 3600 };
  }
  return { ok: true };
}

/** 每次请求的统一入口检查：来源 → 令牌 → 限额。 */
export async function guard(
  request: Request,
  env: Env,
): Promise<{ ok: true; origin: string } | { ok: false; response: Response }> {
  const origin = callerOrigin(request);
  const cors = corsFor(request, env);

  if (!isAllowedOrigin(origin, env)) {
    return {
      ok: false,
      response: json({ ok: false, error: '这个来源不允许调用解读接口。' }, 403, cors),
    };
  }

  if (!(await verifyToken(request.headers.get('x-tarot-token'), env, origin))) {
    return {
      ok: false,
      response: json({ ok: false, error: '令牌无效或已过期。', code: 'token' }, 401, cors),
    };
  }

  const limit = await checkLimits(request, env, READING_LIMITS);
  if (!limit.ok) {
    return {
      ok: false,
      response: json(
        { ok: false, error: limit.reason, code: 'rate' },
        429,
        { ...cors, 'retry-after': String(limit.retryAfter ?? 600) },
      ),
    };
  }

  return { ok: true, origin };
}

/**
 * 只校验来源与令牌的轻接口。
 * 传了 rule 就按该接口自己的额度计数（不复用解读的桶）；不传则完全不计。
 */
export async function guardLight(
  request: Request,
  env: Env,
  rule?: LimitRule,
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const origin = callerOrigin(request);
  const cors = corsFor(request, env);

  if (!isAllowedOrigin(origin, env)) {
    return {
      ok: false,
      response: json({ ok: false, error: '这个来源不允许调用接口。' }, 403, cors),
    };
  }

  if (!(await verifyToken(request.headers.get('x-tarot-token'), env, origin))) {
    return {
      ok: false,
      response: json({ ok: false, error: '令牌无效或已过期。', code: 'token' }, 401, cors),
    };
  }

  if (rule) {
    const limit = await checkLimits(request, env, rule);
    if (!limit.ok) {
      return {
        ok: false,
        response: json(
          { ok: false, error: limit.reason, code: 'rate' },
          429,
          { ...cors, 'retry-after': String(limit.retryAfter ?? 600) },
        ),
      };
    }
  }

  return { ok: true };
}

let eventsReady = false;

export interface EventFields {
  step?: string;
  result?: string;
  reason?: string;
}

/**
 * 埋点：写 D1 的 events 表。
 * 不存任何用户输入，只存「发生了什么」。写失败一律吞掉，绝不因为埋点拖垮请求。
 */
export async function logEvent(env: Env, name: string, fields: EventFields = {}): Promise<void> {
  if (!env.TAROT_DB) return;
  try {
    if (!eventsReady) {
      await env.TAROT_DB.prepare(
        'CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, name TEXT NOT NULL, step TEXT, result TEXT, reason TEXT)',
      ).run();
      eventsReady = true;
    }
    await env.TAROT_DB.prepare(
      'INSERT INTO events (ts, name, step, result, reason) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(
        Date.now(),
        name.slice(0, 40),
        fields.step?.slice(0, 40) ?? null,
        fields.result?.slice(0, 40) ?? null,
        fields.reason?.slice(0, 40) ?? null,
      )
      .run();
  } catch (err) {
    console.error('[event] 写入失败：', err);
  }
}
