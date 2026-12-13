import { Texture } from 'pixi.js';
import type { CardDef, Suit } from '../types/tarot';
import { roundRectPath } from '../utils/canvas';

/**
 * 程序化牌面占位纹理（无外部素材）：
 * 暖纸底 + 金箔描边 + 中央纹章（按花色绘制） + 牌名落款。
 * 未来替换为真实牌面图集时，仅需替换此工厂的实现。
 */

const W = 280;
const H = 480;

const PAPER = '#EFE6D4';
const GOLD = '#C6A15B';
const GOLD_DIM = 'rgba(198,161,91,0.5)';
const INK = '#3A2E22';
const INK_DIM = 'rgba(58,46,34,0.62)';

const cache = new Map<string, Texture>();

function drawSuitMark(
  ctx: CanvasRenderingContext2D,
  suit: Suit,
  x: number,
  y: number,
  size: number,
): void {
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 2.5;
  switch (suit) {
    case 'major': {
      // 月牙 + 一点
      ctx.beginPath();
      ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.arc(x + size * 0.26, y - size * 0.14, size * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x, y + size * 0.62, size * 0.09, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cups': {
      // 圣杯
      ctx.beginPath();
      ctx.arc(x, y - size * 0.1, size * 0.32, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - size * 0.32, y - size * 0.1);
      ctx.lineTo(x + size * 0.32, y - size * 0.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y - size * 0.1);
      ctx.lineTo(x, y + size * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - size * 0.2, y + size * 0.34);
      ctx.lineTo(x + size * 0.2, y + size * 0.34);
      ctx.stroke();
      break;
    }
    case 'wands': {
      // 权杖：杖身 + 两叶 + 杖头
      ctx.beginPath();
      ctx.moveTo(x, y - size * 0.5);
      ctx.lineTo(x, y + size * 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x - size * 0.16, y - size * 0.14, size * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + size * 0.16, y + size * 0.1, size * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(x, y - size * 0.5, size * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'swords': {
      // 宝剑：刃 + 护手 + 柄首
      ctx.beginPath();
      ctx.moveTo(x, y - size * 0.52);
      ctx.lineTo(x, y + size * 0.52);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - size * 0.3, y - size * 0.1);
      ctx.lineTo(x + size * 0.3, y - size * 0.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y + size * 0.52, size * 0.08, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'pentacles': {
      // 星币：圆币 + 圆心
      ctx.beginPath();
      ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, size * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
}

export function createFaceTexture(def: CardDef): Texture {
  const hit = cache.get(def.id);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const cx = W / 2;

  // 暖纸底
  roundRectPath(ctx, 0, 0, W, H, 18);
  ctx.fillStyle = PAPER;
  ctx.fill();

  // 纸纹（暖墨点，极淡）
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = `rgba(58,46,34,${Math.random() * 0.03})`;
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
  for (const [rx, ry] of [
    [34, 34],
    [W - 34, 34],
    [34, H - 34],
    [W - 34, H - 34],
  ] as const) {
    ctx.beginPath();
    ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央纹章
  ctx.strokeStyle = INK_DIM;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, H * 0.44, 96, 0, Math.PI * 2);
  ctx.stroke();
  drawSuitMark(ctx, def.suit, cx, H * 0.44, 90);

  // 落款：横线 + 牌名 + 序号
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 60, H - 108);
  ctx.lineTo(cx + 60, H - 108);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  // 牌名：按可用宽度自动缩字，长名（The Hierophant / Two of Pentacles）不会被切掉
  const nameMax = W - 52;
  let nameSize = 30;
  ctx.font = `600 ${nameSize}px Georgia, "Times New Roman", serif`;
  const nameW = ctx.measureText(def.name).width;
  if (nameW > nameMax) {
    nameSize = Math.max(16, Math.floor((nameSize * nameMax) / nameW));
    ctx.font = `600 ${nameSize}px Georgia, "Times New Roman", serif`;
  }
  ctx.fillText(def.name, cx, H - 74);

  ctx.fillStyle = INK_DIM;
  const suitLabel =
    def.suit === 'major' ? 'MAJOR ARCANA' : def.suit.toUpperCase();
  const sub = `${def.number} · ${suitLabel}`;
  let subSize = 17;
  ctx.font = `500 ${subSize}px Georgia, "Times New Roman", serif`;
  const subW = ctx.measureText(sub).width;
  if (subW > nameMax) {
    subSize = Math.max(12, Math.floor((subSize * nameMax) / subW));
    ctx.font = `500 ${subSize}px Georgia, "Times New Roman", serif`;
  }
  ctx.fillText(sub, cx, H - 46);

  const texture = Texture.from(canvas);
  cache.set(def.id, texture);
  return texture;
}
