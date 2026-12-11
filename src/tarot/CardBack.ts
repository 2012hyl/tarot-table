import { Texture } from 'pixi.js';
import { roundRectPath } from '../utils/canvas';

/**
 * 程序化牌背纹理（无外部素材，保持最终视觉方向）：
 * 深夜暖纸底 + 双层金箔描边 + 角钉 + 月牙纹章。
 */

const W = 280;
const H = 480;

const BASE = '#251F18';
const GOLD = '#C6A15B';
const GOLD_DIM = 'rgba(198,161,91,0.45)';

let cached: Texture | null = null;

export function createBackTexture(): Texture {
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const cx = W / 2;
  const cy = H / 2;

  // 底纸
  roundRectPath(ctx, 0, 0, W, H, 18);
  ctx.fillStyle = BASE;
  ctx.fill();

  // 纸纹噪点（金屑，极淡）
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(198,161,91,${Math.random() * 0.035})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 1, 1);
  }

  // 双层金箔描边
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  roundRectPath(ctx, 14, 14, W - 28, H - 28, 12);
  ctx.stroke();
  ctx.strokeStyle = GOLD_DIM;
  ctx.lineWidth = 1;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 8);
  ctx.stroke();

  // 四角金钉
  ctx.fillStyle = GOLD;
  const rivets = [
    [34, 34],
    [W - 34, 34],
    [34, H - 34],
    [W - 34, H - 34],
  ] as const;
  for (const [rx, ry] of rivets) {
    ctx.beginPath();
    ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央纹章：双环 + 月牙
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = GOLD_DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.arc(cx, cy - 6, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BASE;
  ctx.beginPath();
  ctx.arc(cx + 20, cy - 12, 34, 0, Math.PI * 2);
  ctx.fill();

  // 环上八枚金点（箔钉，非贴纸）
  ctx.fillStyle = GOLD;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  cached = Texture.from(canvas);
  return cached;
}
