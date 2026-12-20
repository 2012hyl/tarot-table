import { describe, it, expect } from 'vitest';
import {
  drawSlotGap,
  drawSlotPositions,
  pickDropSlot,
  firstFreeSlot,
} from './dropTargets';

describe('抽牌落点', () => {
  const geo = { revealX: 400, revealY: 300, cardW: 100, viewportW: 1200 };

  it('三个落位等距、以揭示位为中心', () => {
    const slots = drawSlotPositions(geo);
    expect(slots).toHaveLength(3);
    const gap = drawSlotGap(geo.cardW, geo.viewportW);
    expect(slots[1]).toEqual({ x: 400, y: 300 });
    expect(slots[0].x).toBeCloseTo(400 - gap);
    expect(slots[2].x).toBeCloseTo(400 + gap);
  });

  it('间距在 cardW*0.9 与 cardW*1.25 之间，窄屏不会越界', () => {
    expect(drawSlotGap(100, 1200)).toBeCloseTo(125);
    expect(drawSlotGap(100, 400)).toBeCloseTo(125);
    const narrow = drawSlotPositions({ revealX: 170, revealY: 300, cardW: 100, viewportW: 340 });
    expect(narrow[0].x).toBeGreaterThanOrEqual(12 + 50 - 0.001);
    expect(narrow[2].x).toBeLessThanOrEqual(340 - 12 - 50 + 0.001);
  });

  it('pickDropSlot 取半径内最近的空位，已占位的不选', () => {
    const slots = [
      { x: 300, y: 300 },
      { x: 400, y: 300 },
      { x: 500, y: 300 },
    ];
    expect(pickDropSlot({ x: 420, y: 310 }, slots, new Set(), 96)).toBe(1);
    expect(pickDropSlot({ x: 420, y: 310 }, slots, new Set([1]), 96)).toBe(2);
    expect(pickDropSlot({ x: 700, y: 300 }, slots, new Set(), 96)).toBeNull();
  });

  it('平手时取靠左的', () => {
    const slots = [
      { x: 300, y: 300 },
      { x: 400, y: 300 },
    ];
    expect(pickDropSlot({ x: 350, y: 300 }, slots, new Set(), 96)).toBe(0);
  });

  it('firstFreeSlot 按过去→现在→未来找第一个空位', () => {
    expect(firstFreeSlot(new Set())).toBe(0);
    expect(firstFreeSlot(new Set([0]))).toBe(1);
    expect(firstFreeSlot(new Set([0, 1, 2]))).toBe(-1);
  });
});
