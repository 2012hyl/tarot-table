/**
 * 匿名统计与设置项的浏览器端调用：
 *   - track('open' | 'seal' | 'reading') → POST /api/track（只带匿名指纹与设备概况）
 *   - submitQuestion(...) → POST /api/question（仅当设置里打开开关）
 *   - submitSuggestion(...) → POST /api/suggestion 落库；浏览器再直接 POST Web3Forms 发到站长 QQ 邮箱
 * 所有失败都静默吞掉，绝不影响占卜体验。
 */

import { loadFingerprint } from '../lib/fingerprint';

const OPTIN_KEY = 'tarot_question_optin';

export function isQuestionOptIn(): boolean {
  try {
    // 默认开启：用户在设置里关掉之前，落印的问题会匿名留存用于改进解读
    const stored = localStorage.getItem(OPTIN_KEY);
    return stored === null ? true : stored === '1';
  } catch {
    return true;
  }
}

export function setQuestionOptIn(on: boolean): void {
  try {
    if (on) localStorage.setItem(OPTIN_KEY, '1');
    else localStorage.setItem(OPTIN_KEY, '0');
  } catch {
    /* 忽略 */
  }
}

let cachedToken: { token: string; exp: number } | null = null;

async function getToken(force = false): Promise<string> {
  if (!force && cachedToken && cachedToken.exp - 60_000 > Date.now()) return cachedToken.token;
  const res = await fetch('/api/session', { method: 'GET', credentials: 'same-origin' });
  const data = (await res.json()) as { token?: string; exp?: number };
  if (!res.ok || !data.token || !data.exp) throw new Error('取令牌失败');
  cachedToken = { token: data.token, exp: data.exp };
  return cachedToken.token;
}

async function postJson<T>(url: string, body: unknown): Promise<T | null> {
  try {
    const send = async (token: string): Promise<Response> =>
      fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-tarot-token': token },
        body: JSON.stringify(body),
      });
    let token = await getToken();
    let res = await send(token);
    if (res.status === 401) {
      token = await getToken(true);
      res = await send(token);
    }
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** 匿名访问事件。open = 打开页面；seal = 落印；reading = 解读完成。 */
export async function track(
  event: 'open' | 'seal' | 'reading',
  extra: Record<string, unknown> = {},
): Promise<void> {
  try {
    const f = await loadFingerprint();
    await postJson('/api/track', {
      event,
      fp: f.fp,
      screen: f.screen,
      tz: f.tz,
      lang: f.lang,
      platform: f.platform,
      gpu: f.gpu,
      touch: f.touch,
      hw: f.hw,
      path: `${location.pathname}${location.search}`.slice(0, 160),
      ...extra,
    });
  } catch {
    /* 统计失败不影响体验 */
  }
}

/** 只有用户在设置里主动打开了「问题用于完善解读」才调用。 */
export async function submitQuestion(question: string, forWhom: 'self' | 'other'): Promise<void> {
  if (!isQuestionOptIn()) return;
  try {
    const f = await loadFingerprint();
    await postJson('/api/question', { question, forWhom, fp: f.fp });
  } catch {
    /* 忽略 */
  }
}

export interface SuggestionResult {
  ok: boolean;
  mailed?: boolean;
  error?: string;
}

/**
 * Web3Forms 的 access key 本来就是放在表单页面里的公开标识，不是密串。
 * Web3Forms 只接受浏览器端提交（服务端会 403/429），所以建议邮件由浏览器直接发出；
 * 先进 D1 让后台能看到，再尽力发一封邮件到站长的 QQ 邮箱。
 */
const WEB3FORMS_KEY = '8e91fbc1-3a4b-4281-a485-6acf80e6c3e2';

/** 浏览器端直接发给 Web3Forms。用 FormData 避免 JSON 触发 CORS 预检（其 OPTIONS 返回 403）。 */
async function sendSuggestionMail(text: string): Promise<boolean> {
  try {
    const fd = new FormData();
    fd.append('access_key', WEB3FORMS_KEY);
    fd.append('subject', '深夜塔罗 · 新建议');
    fd.append('from_name', '深夜塔罗 · 牌桌');
    fd.append(
      'message',
      [text, '', '——', `时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（北京时间）`].join('\n'),
    );
    const res = await fetch('https://api.web3forms.com/submit', { method: 'POST', body: fd });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    return data?.success === true;
  } catch {
    return false;
  }
}

/** 设置面板里的「提建议」。返回给界面展示的成败。 */
export async function submitSuggestion(text: string): Promise<SuggestionResult> {
  try {
    const f = await loadFingerprint();
    const res = await postJson<{ ok?: boolean; mailed?: boolean; error?: string }>(
      '/api/suggestion',
      { text, fp: f.fp },
    );
    if (!res || !res.ok) return { ok: false, error: res?.error || '没送出去，再试一次。' };
    const mailed = await sendSuggestionMail(text);
    return { ok: true, mailed };
  } catch {
    return { ok: false, error: '没送出去，再试一次。' };
  }
}
