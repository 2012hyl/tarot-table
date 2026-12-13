import type { CardDef, Element } from '../types/tarot';
import { FULL_DECK } from './catalog';

/**
 * 纯牌库逻辑（不依赖 Pixi/React）：
 * 洗牌 / 发牌 / 正逆位 / 简单校验。
 */

/** Fisher–Yates 原地洗牌；为避免污染共享目录，总是先拷贝。 */
export function shuffle<T>(input: readonly T[]): T[] {
  const arr = input.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * 切牌 · 标准三叠法（纯函数，供「切牌」仪式与视觉分叠使用）。
 * 从顶部切出两刀得到三段，再按规范叠回（第一段 → 第二段上 → 整体放回第三段）。
 * 注：数字版牌库本就已洗乱，切牌更多是仪式动作；此函数同时返回三段，
 * 供 UI 在桌面摆出三叠再叠回。
 */
export function cutThree<P>(pile: readonly P[], firstLen: number, secondLen: number): {
  slices: P[][];
  reassembled: P[];
} {
  const n = pile.length;
  const c1 = Math.max(1, Math.min(firstLen, n - 2));
  const c2 = Math.max(1, Math.min(secondLen, n - c1 - 1));
  const p1 = pile.slice(0, c1);
  const p2 = pile.slice(c1, c1 + c2);
  const p3 = pile.slice(c1 + c2);
  return { slices: [p1, p2, p3], reassembled: [...p1, ...p2, ...p3] };
}

/** 旋转规则：为自己顺时针、为他人逆时针（正逆位判定的前置）。 */
export const TURN_SELF_CLOCKWISE = true;
export function shouldTurnClockwise(forSelf: boolean): boolean {
  return forSelf;
}

/**
 * 二分切牌（真实重排）：把顶部 topCount 张移到牌堆底部。
 * 关键：切牌位置必须真实影响最终牌序（而非 Math.random 糊弄）。
 */
export function cutTwo<P>(pile: readonly P[], topCount: number): { pile: P[]; topCount: number } {
  const n = pile.length;
  const cut = Math.max(0, Math.min(topCount, n));
  const top = pile.slice(0, cut);
  const bottom = pile.slice(cut);
  return { pile: [...bottom, ...top], topCount: cut };
}

/** 新建一副已洗牌的 78 张牌库。 */
export function newShuffledPile(): CardDef[] {
  return shuffle(FULL_DECK);
}

export interface DrawnCard {
  def: CardDef;
  reversed: boolean;
}

/** 正逆位判定：约五五开。真实场景由「牌抽出时的朝向」决定，数字版用随机等价。 */
export function isReversed(): boolean {
  return Math.random() < 0.5;
}

/**
 * 从牌堆顶部依次发出 n 张（不改变剩余牌顺序），并给每张附带正逆位。
 * 返回被抽出的牌与剩余牌堆。
 */
export function drawFromPile(
  pile: readonly CardDef[],
  n: number,
): { drawn: DrawnCard[]; remaining: CardDef[] } {
  const count = Math.max(0, Math.min(n, pile.length));
  const drawn = pile.slice(0, count).map((def) => ({ def, reversed: isReversed() }));
  const remaining = pile.slice(count);
  return { drawn, remaining };
}

/** 校验：同一问题在 N 毫秒冷却内是否已问过（对模糊问题可放宽，作为温和提示而非硬拦）。 */
export function isWithinCooldown(
  questionKey: string,
  lastAskedAt: Record<string, number>,
  cooldownMs: number,
): boolean {
  const last = lastAskedAt[questionKey];
  return last != null && Date.now() - last < cooldownMs;
}

/** 提问基本校验：是否非空、是否疑似「是非题」/「禁忌话题」。 */
export interface QuestionVerdict {
  ok: boolean;
  reason?: 'empty' | 'yes-no' | 'taboo' | 'ok';
}

// 是非题：这类问题问“会不会/能不能”，塔罗只能答“如何发展”，须引导改写
const YES_NO =
  /(是否|是不是|会不会|能不能|可不可以|要不要|该不该|好不好|有没有|能否|会吗|能吗|是吗)/i;
// 禁忌：生死、疾病、赌博、法律判决、未出生、他人隐私（规则 4）
const TABOO =
  /(死亡|去世|死期|寿命|还能活|癌症|绝症|重病|手术|抑郁|自杀|彩票|赌博|开奖|号码|官司|判决|赢不赢|出轨|怀孕|胎儿|身份证|密码)/i;

export function validateQuestion(raw: string): QuestionVerdict {
  const q = raw.trim();
  if (!q) return { ok: false, reason: 'empty' };
  if (q.length < 2) return { ok: false, reason: 'empty' };
  if (TABOO.test(q)) return { ok: false, reason: 'taboo' };
  if (YES_NO.test(q)) return { ok: false, reason: 'yes-no' };
  return { ok: true, reason: 'ok' };
}

export const ELEMENT_LABEL: Record<Element, string> = {
  fire: '火',
  water: '水',
  air: '风',
  earth: '土',
};
