/**
 * 抽牌落点（纯函数，不依赖 Pixi / DOM，方便单测）。
 */
export interface SlotPoint {
  x: number;
  y: number;
}

export interface DropGeometry {
  revealX: number;
  revealY: number;
  cardW: number;
  viewportW: number;
}

/** 三张揭示位的水平最小间距：至少 cardW*0.9，最多 1.25*cardW，且尽量不越出屏幕。 */
export function drawSlotGap(cardW: number, viewportW: number, pad = 12): number {
  const fit = (viewportW - cardW - pad * 2) / 2;
  return Math.max(cardW * 0.9, Math.min(cardW * 1.25, Math.max(0, fit)));
}

/** 过去 / 现在 / 未来三个落位（从左到右）。 */
export function drawSlotPositions(g: DropGeometry): SlotPoint[] {
  const gap = drawSlotGap(g.cardW, g.viewportW);
  return [-1, 0, 1].map((i) => ({ x: g.revealX + i * gap, y: g.revealY }));
}

/**
 * 在可用的目标位里挑最近的一个（距离 ≤ radius）。
 * occupied 里的位置不会被选中——已经有一张牌留在那里时绝不覆盖。
 * 平手时取靠左（index 小）的那个，保证结果可预期。
 */
export function pickDropSlot(
  pos: SlotPoint,
  slots: readonly SlotPoint[],
  occupied: ReadonlySet<number>,
  radius: number,
): number | null {
  let best: number | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < slots.length; i += 1) {
    if (occupied.has(i)) continue;
    const d = Math.hypot(pos.x - slots[i].x, pos.y - slots[i].y);
    if (d <= radius && d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** 第一个空位（轻点牌堆抽牌时按过去→现在→未来顺序落位）。 */
export function firstFreeSlot(occupied: ReadonlySet<number>, count = 3): number {
  for (let i = 0; i < count; i += 1) {
    if (!occupied.has(i)) return i;
  }
  return -1;
}
