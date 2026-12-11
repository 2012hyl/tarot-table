import { Texture } from 'pixi.js';

/**
 * 氛围纹理（全部预烘焙，运行期零成本）：
 * 烛光暖晕 / 接触阴影 / 月银天光 / 暗角 / 纸张噪点。
 * 只允许暖调与银调，绝无紫色与霓虹。
 */

const cache = new Map<string, Texture>();

function cached(key: string, build: () => HTMLCanvasElement): Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const texture = Texture.from(build());
  cache.set(key, texture);
  return texture;
}

/** 暖烛光晕：中心暖琥珀 → 透明。 */
export function createCandleGlowTexture(): Texture {
  return cached('glow', () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2,
    );
    grad.addColorStop(0, 'rgba(232,182,112,0.55)');
    grad.addColorStop(0.35, 'rgba(220,164,96,0.22)');
    grad.addColorStop(0.7, 'rgba(210,150,86,0.06)');
    grad.addColorStop(1, 'rgba(210,150,86,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  });
}

/** 接触阴影：中心深墨 → 透明（用于牌下与牌堆下）。 */
export function createContactShadowTexture(): Texture {
  return cached('shadow', () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2,
    );
    grad.addColorStop(0, 'rgba(6,4,2,0.6)');
    grad.addColorStop(0.55, 'rgba(6,4,2,0.28)');
    grad.addColorStop(1, 'rgba(6,4,2,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  });
}

/** 月银天光：顶部一线银光 → 透明（牌的边缘光来源）。 */
export function createMoonlightTexture(): Texture {
  return cached('moon', () => {
    const w = 512;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(168,176,184,0.14)');
    grad.addColorStop(0.35, 'rgba(168,176,184,0.05)');
    grad.addColorStop(1, 'rgba(168,176,184,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return canvas;
  });
}

/** 暗角：中心透明 → 四缘深墨（聚拢视线到牌）。 */
export function createVignetteTexture(): Texture {
  return cached('vignette', () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(
      size / 2, size / 2, size * 0.32,
      size / 2, size / 2, size / 2,
    );
    grad.addColorStop(0, 'rgba(8,6,4,0)');
    grad.addColorStop(0.7, 'rgba(8,6,4,0.22)');
    grad.addColorStop(1, 'rgba(8,6,4,0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  });
}

/** 纸张噪点（平铺）：暖灰微尘，极淡。 */
export function createNoiseTexture(): Texture {
  return cached('noise', () => {
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 700; i++) {
      const warm = Math.random() > 0.72;
      ctx.fillStyle = warm
        ? `rgba(198,161,91,${0.02 + Math.random() * 0.05})`
        : `rgba(237,228,214,${0.015 + Math.random() * 0.03})`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
    }
    return canvas;
  });
}

/** 牌堆金环（新手光引）：细金圆环 + 一圈极淡外晕。 */
export function createDeckRingTexture(): Texture {
  return cached('deck-ring', () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    // 外晕
    ctx.strokeStyle = 'rgba(198,161,91,0.10)';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, 196, 0, Math.PI * 2);
    ctx.stroke();

    // 主环
    ctx.strokeStyle = 'rgba(198,161,91,0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 196, 0, Math.PI * 2);
    ctx.stroke();

    return canvas;
  });
}
