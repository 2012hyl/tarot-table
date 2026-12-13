/**
 * 浏览器端埋点（POST /api/beacon）。
 *
 * 只报「发生了什么」，不报用户写了什么、抽到什么牌。
 * 即发即弃：await 没人等，失败一律吞掉，绝不阻塞仪式。
 * 令牌逻辑与 refine 一致（各自缓存，避免多一次 /api/session）。
 */

type TrackFields = { step?: string; result?: string; reason?: string };

let cachedToken: { token: string; exp: number } | null = null;

async function getToken(): Promise<string | null> {
  if (cachedToken && cachedToken.exp - 60_000 > Date.now()) return cachedToken.token;
  try {
    const res = await fetch('/api/session', { method: 'GET', credentials: 'same-origin' });
    const data = (await res.json()) as { token?: string; exp?: number };
    if (!data.token || !data.exp) return null;
    cachedToken = { token: data.token, exp: data.exp };
    return cachedToken.token;
  } catch {
    return null;
  }
}

/** 打一个事件。不返回 Promise，调用方不需要也不应该等它。 */
export function track(name: string, fields: TrackFields = {}): void {
  void (async () => {
    try {
      const token = await getToken();
      if (!token) return;
      await fetch('/api/beacon', {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-tarot-token': token },
        body: JSON.stringify({ name, ...fields }),
      });
    } catch {
      /* 埋点失败不影响任何事 */
    }
  })();
}
