/**
 * 浏览器指纹：只用于匿名访问统计（首次生成后存 localStorage 复用）。
 * 参考 1ms.dog 的指纹项目，采集 canvas / WebGL 渲染器 / 屏幕 / 时区 / 语言等，
 * 在本地哈希成 16 位 ID 再上报——服务端只收到这个 ID 与设备概况，收不到原始特征，也收不到 IP。
 */

export interface Fingerprint {
  /** 16 位十六进制匿名 ID */
  fp: string;
  screen: string;
  tz: string;
  lang: string;
  platform: string;
  gpu: string;
  touch: number;
  hw: number;
}

const STORAGE_KEY = 'tarot_fp';

function fnv1a(str: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function canvasHash(): string {
  try {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 60;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    ctx.textBaseline = 'top';
    ctx.font = '14px "Noto Serif SC", serif';
    ctx.fillStyle = '#f60';
    ctx.fillRect(0, 0, 80, 20);
    ctx.fillStyle = '#c15';
    ctx.fillText('深夜塔罗·fingerprint', 4, 24);
    return c.toDataURL();
  } catch {
    return '';
  }
}

function gpuInfo(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') as WebGLRenderingContext | null;
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      return `${String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))}|${String(
        gl.getParameter(ext.UNMASKED_VENDOR_WEBGL),
      )}`;
    }
    return `${String(gl.getParameter(gl.RENDERER))}|${String(gl.getParameter(gl.VENDOR))}`;
  } catch {
    return '';
  }
}

let cached: Promise<Fingerprint> | null = null;

async function build(): Promise<Fingerprint> {
  const screenText = `${window.screen.width}x${window.screen.height}@${window.devicePixelRatio || 1}`;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown';
  const lang = navigator.language || 'unknown';
  const platform = navigator.platform || 'unknown';
  const gpu = gpuInfo();
  const touch = navigator.maxTouchPoints || 0;
  const hw = navigator.hardwareConcurrency || 0;

  let fp = '';
  try {
    fp = localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    /* 隐私模式下拿不到 localStorage，退回每次现算 */
  }

  if (!fp) {
    const source = [
      screenText,
      tz,
      lang,
      platform,
      gpu,
      String(touch),
      String(hw),
      navigator.userAgent,
      canvasHash(),
      String(navigator.cookieEnabled),
    ].join('|');
    fp = fnv1a(source, 0x811c9dc5) + fnv1a(source, 0x1234567);
    try {
      localStorage.setItem(STORAGE_KEY, fp);
    } catch {
      /* 忽略 */
    }
  }

  return { fp, screen: screenText, tz, lang, platform, gpu, touch, hw };
}

export function loadFingerprint(): Promise<Fingerprint> {
  if (!cached) cached = build();
  return cached;
}
