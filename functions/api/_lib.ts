/**
 * 解读接口的公共防线：来源校验、短时令牌、按 IP 与全局的限额。
 *
 * 目标：这个接口只给「深夜塔罗」这一个网页用，别人的脚本刷不了、刷多了也会被挡住。
 *   - 来源：Origin/Referer 必须在允许列表里；
 *   - 令牌：/api/session 用服务端密钥签发 20 分钟有效的签名，请求必须带上；
 *   - 限额：同一 IP 每 10 分钟 6 次、每天 30 次；全站每天 600 次封顶（成本闸门）。
 * 说明：这些手段挡的是「顺手刷」和「别人的页面借用」，不是对抗专业攻击者。
 */

export interface Env {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
  DEEPSEEK_BASE?: string;
  TAROT_SESSION_SECRET?: string;
  /** 计数用 D1（强一致，原子自增）；没有时退回 KV（最终一致，够用但会漏）。 */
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

const PER_IP_WINDOW_LIMIT = 6; // 10 分钟内最多几次
const PER_IP_DAY_LIMIT = 30; // 一天最多几次
const GLOBAL_DAY_LIMIT = 600; // 全站一天总闸门

const WINDOW_SECONDS = 600;
const DAY_SECONDS = 86_400;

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

/** 按 IP 的十分钟窗口 + 日限额，再叠一层全站日闸门。 */
export async function checkLimits(request: Request, env: Env): Promise<LimitResult> {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const bucket = Math.floor(now / (WINDOW_SECONDS * 1000));

  const keys = {
    window: { k: `w:${ip}:${bucket}`, exp: now + (WINDOW_SECONDS + 60) * 1000 },
    ipDay: { k: `d:${ip}:${day}`, exp: now + DAY_SECONDS * 1000 },
    global: { k: `g:${day}`, exp: now + DAY_SECONDS * 1000 },
  };

  if (env.TAROT_DB) {
    try {
      const windowCount = await hit(env.TAROT_DB, keys.window.k, keys.window.exp);
      if (windowCount > PER_IP_WINDOW_LIMIT) {
        return { ok: false, reason: '这个地址问得太急了，十分钟后再来。', retryAfter: WINDOW_SECONDS };
      }
      const dayCount = await hit(env.TAROT_DB, keys.ipDay.k, keys.ipDay.exp);
      if (dayCount > PER_IP_DAY_LIMIT) {
        return { ok: false, reason: '今天已经问到 30 次了，明天再坐回牌桌吧。', retryAfter: 3600 };
      }
      const globalCount = await hit(env.TAROT_DB, keys.global.k, keys.global.exp);
      if (globalCount > GLOBAL_DAY_LIMIT) {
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
  if (windowCount > PER_IP_WINDOW_LIMIT) {
    return { ok: false, reason: '这个地址问得太急了，十分钟后再来。', retryAfter: WINDOW_SECONDS };
  }
  const dayCount = await bump(env.TAROT_KV, keys.ipDay.k, DAY_SECONDS);
  if (dayCount > PER_IP_DAY_LIMIT) {
    return { ok: false, reason: '今天已经问到 30 次了，明天再坐回牌桌吧。', retryAfter: 3600 };
  }
  const globalCount = await bump(env.TAROT_KV, keys.global.k, DAY_SECONDS);
  if (globalCount > GLOBAL_DAY_LIMIT) {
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

  const limit = await checkLimits(request, env);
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
 * 只校验来源与令牌，**不占限额**。
 * 给 /api/refine 这类「改写建议」的轻接口用：它不花解读额度，
 * 否则用户改两次问法就把 6 次/10 分钟的解读额度吃光了。
 */
export async function guardLight(
  request: Request,
  env: Env,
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

  return { ok: true };
}