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

/**
 * 牌堆里的一张牌：牌面定义 + 朝向。
 * 朝向随牌走：洗牌时定下，切牌/抽牌只是搬运，不再重新掷一次。
 */
export interface PileCard {
  def: CardDef;
  reversed: boolean;
}

/**
 * 新建一副已洗牌的 78 张牌库。
 * flipRate = 洗牌时每张牌被翻过去的概率（0~1）：搓得越急，翻面越多、逆位越多。
 */
export function newShuffledPile(flipRate = 0.5): PileCard[] {
  const rate = Math.max(0, Math.min(1, flipRate));
  return shuffle(FULL_DECK).map((def) => ({ def, reversed: Math.random() < rate }));
}

/** 转向·替他人：整副牌朝向取反（从对面看，正逆互换）。 */
export function turnPile(pile: readonly PileCard[]): PileCard[] {
  return pile.map((p) => ({ def: p.def, reversed: !p.reversed }));
}

export interface DrawnCard {
  def: CardDef;
  reversed: boolean;
}

/**
 * 从牌堆顶部依次发出 n 张（不改变剩余牌顺序）。
 * 正逆位直接取自牌堆里那张牌的朝向——牌抽出来是什么朝向，就是什么朝向。
 */
export function drawFromPile(
  pile: readonly PileCard[],
  n: number,
): { drawn: DrawnCard[]; remaining: PileCard[] } {
  const count = Math.max(0, Math.min(n, pile.length));
  const drawn = pile.slice(0, count).map((p) => ({ def: p.def, reversed: p.reversed }));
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

/** 提问基本校验：非空、不是乱码、短到问不清、疑似「是非题」/「事实型」/「禁忌话题」。 */
export interface QuestionVerdict {
  ok: boolean;
  reason?:
    | 'empty'
    | 'too-short'
    | 'meaningless'
    | 'too-long'
    | 'yes-no'
    | 'yes-no-alt'
    | 'concrete'
    | 'taboo'
    | 'crisis'
    | 'ok';
}

/** 至少要有的汉字数：少于此数说明没问清楚（"111" 之类直接判无效）。 */
export const QUESTION_MIN_CJK = 4;
/** 提问长度上限，与卷轴输入框一致。 */
export const QUESTION_MAX_LEN = 40;

const CJK = /[\u4e00-\u9fa5]/g;

/** 统计汉字个数，用来区分「真在提问」和「随手敲了几个字符」。 */
export function countCjk(text: string): number {
  return (text.match(CJK) ?? []).length;
}

// 是非题：这类问题问“会不会/能不能”，塔罗只能答“如何发展”，须引导改写
const YES_NO_CORE =
  /(是否|是不是|会不会|能不能|可不可以|要不要|该不该|好不好|有没有|能否|会吗|能吗|是吗)/i;
// 二选一的评判（好还是坏 / 是A还是B）：要的是裁决，同样要改问法；提示语用另一句
const YES_NO_ALT = /(是.{1,8}还是|好还是坏|行还是不行)/i;
const YES_NO = new RegExp(`${YES_NO_CORE.source}|${YES_NO_ALT.source}`, 'i');
// 事实型：问的是「去哪 / 几点 / 买哪个」这类具体答案，牌给不出，须引导改写（规则 4）
const CONCRETE =
  /(该去哪|该去哪里|去哪儿|去哪里|去哪好|该去|买哪个|买什么|选哪个|挑哪个|哪个好|哪一个好|该选|几点|什么时候|哪天|多少钱|叫什么|住哪)/i;
// 禁忌：生死、疾病、赌博、法律判决、未出生、他人隐私（规则 4）
const TABOO =
  /(死亡|去世|死期|寿命|还能活|癌症|绝症|重病|手术|抑郁|彩票|赌博|开奖|号码|官司|判决|赢不赢|出轨|怀孕|胎儿|身份证|密码)/i;
// 自伤/自尽这类话题不放进禁忌筐：要有单独的停顿与求助提示
const CRISIS = /(自杀|自伤|想死|不想活|活不下去|了结自己|结束生命|轻生)/i;

export function validateQuestion(raw: string): QuestionVerdict {
  const q = raw.trim().replace(/\s+/g, ' ');
  if (!q) return { ok: false, reason: 'empty' };
  if (q.length < 2) return { ok: false, reason: 'empty' };
  if (q.length > QUESTION_MAX_LEN) return { ok: false, reason: 'too-long' };

  const cjk = countCjk(q);
  // 一个汉字都没有：纯数字、纯字母、纯符号（111 / asdf / ？？？）
  if (cjk === 0) return { ok: false, reason: 'meaningless' };
  // 有汉字但太短：问不清（你好 / 转岗）
  if (cjk < QUESTION_MIN_CJK) return { ok: false, reason: 'too-short' };
  // 复读机：整句只有一两种字符反复出现（哈哈哈哈哈哈）
  if (q.length >= 4 && new Set(q.split('')).size <= 2) {
    return { ok: false, reason: 'meaningless' };
  }

  if (CRISIS.test(q)) return { ok: false, reason: 'crisis' };
  if (TABOO.test(q)) return { ok: false, reason: 'taboo' };
  // 二选一评判（好还是坏 / 是A还是B）单独给理由，提示语不同
  if (YES_NO_ALT.test(q)) return { ok: false, reason: 'yes-no-alt' };
  // 是非题先判：它命中后能本地改写，不通往事实型
  if (YES_NO.test(q)) return { ok: false, reason: 'yes-no' };
  if (CONCRETE.test(q)) return { ok: false, reason: 'concrete' };
  return { ok: true, reason: 'ok' };
}

/**
 * 「问法建议」≠「硬拦」：是非题与二选一可以照常问，
 * 牌会在解读里展开「它会怎么发展」，改写只是可选的提示。
 */
export function isAdvisoryReason(reason: string | null | undefined): boolean {
  return reason === 'yes-no' || reason === 'yes-no-alt';
}

/**
 * 本地把「是非题」改写成开放问句——不联网也能给建议。
 * 只做词形替换，不编新信息；改不出来就返回 null，交给后端再试。
 */
export function rewriteYesNo(raw: string): string | null {
  const q = raw.trim().replace(/[?？。!！,，、\s]+$/g, '');
  if (!q) return null;
  // 只接经典的是非结构；「A 还是 B」这类裁决题交给后端模型改，本地硬套模板会改歪
  if (!YES_NO_CORE.test(q)) return null;

  // 「我要不要离职」→ 去掉主语与助动词，留下事情本身
  const core = q
    .replace(/^(我|我们|你|他|她|它)?(到底|究竟)?(是否|是不是|会不会|能不能|可不可以|要不要|该不该|好不好|有没有|能否)/, '')
    .replace(/^(要|能|会|该|可以)/, '')
    .replace(/(会吗|能吗|是吗|吗|呢)$/, '')
    .replace(/^[，,、\s]+|[，,、\s]+$/g, '')
    .trim();

  if (countCjk(core) < 2) return null;
  // 太长的原句不硬塞模板
  if (core.length > 22) return `${core.slice(0, 22)}……接下来会怎样发展`;

  return `${core}，接下来会怎样发展`;
}

const TIME_WORD = /(今天|明天|今晚|后天|这周|这周末|周末|下周)/;
const CONCRETE_PHRASE =
  /(该去哪|该去哪里|去哪儿|去哪里|去哪好|该去|买哪个|买什么|选哪个|挑哪个|哪个好|哪一个好|该选|几点|什么时候|哪天|多少钱|叫什么|住哪)/g;

/**
 * 本地把「事实型」问题（明天该去哪 / 几点 / 买哪个）改写成牌能答的问句。
 * 只换问法：剥掉「去哪 / 哪个 / 几点」这类要具体答案的词，留下事情本身；
 * 事情被剥光的（纯「我明天该去哪」），把时间词留下来做落点。
 */
export function rewriteConcrete(raw: string): string | null {
  const q = raw.trim().replace(/[?？。!！,，、\s]+$/g, '');
  if (!q || !CONCRETE.test(q)) return null;

  const time = (q.match(TIME_WORD) ?? [])[0] ?? '';
  const core = q
    .replace(/^(我|我们|你|他|她|它)/, '')
    .replace(CONCRETE_PHRASE, '')
    .replace(TIME_WORD, '')
    .replace(/^[，,、的\s]+|[，,、的\s]+$/g, '')
    .trim();

  if (countCjk(core) >= 2) {
    const head = core.length > 20 ? `${core.slice(0, 20)}……` : core;
    return `${head}这件事，我该看重什么`;
  }
  return time ? `${time}的安排，我该看重什么` : '这件事上，我该看重什么';
}

export const ELEMENT_LABEL: Record<Element, string> = {
  fire: '火',
  water: '水',
  air: '风',
  earth: '土',
};
