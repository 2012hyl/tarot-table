/**
 * 牌阵数据（依据使用规则）：
 * 每张牌位建模为 positions[]：{ index(抽取序), coordinate(归一化坐标),
 * meaning(位置含义), read_order(解读序，可与抽取序不同，如六芒星) }。
 * 坐标以 0..1 归一化，供 UI 按布局区域换算实际像素。
 */

export interface SpreadPosition {
  /** 牌位 id（稳定，如 'past' / 'future'） */
  id: string;
  /** 位置名（中文） */
  label: string;
  /** 位置含义 */
  meaning: string;
  /** 归一化坐标（相对牌阵区域左上角，0..1） */
  x: number;
  y: number;
  /** 抽取顺序（1 起） */
  drawOrder: number;
  /** 解读顺序（1 起；可与抽取序不同） */
  readOrder: number;
  /** 横放（如凯尔特十字的「挑战」横压在中心） */
  horizontal?: boolean;
}

export interface SpreadDef {
  id: string;
  name: string;
  /** 所需张数 */
  size: number;
  /** 适用层级（与"不是越多越准，越匹配越准"对应） */
  tier: 'daily' | 'core' | 'detail' | 'deep';
  description: string;
  positions: SpreadPosition[];
}

/** 单张：每日运势 / 当下指引 / 简单是非（高度浓缩） */
const SINGLE: SpreadDef = {
  id: 'single',
  name: '单张 · 当下指引',
  size: 1,
  tier: 'daily',
  description: '每日运势 / 简单的是非 / 当下核心指引或灵感。',
  positions: [
    { id: 'guide', label: '指引', meaning: '当下核心指引 / 灵感', x: 0.5, y: 0.5, drawOrder: 1, readOrder: 1 },
  ],
};

/** 一字 3 张：过去-现在-未来 */
const SANCTUARY: SpreadDef = {
  id: 'sanctuary-triangle',
  name: '圣三角 · 时间流',
  size: 3,
  tier: 'core',
  description: '最基础：过去 → 现在 → 未来。',
  positions: [
    { id: 'past', label: '过去', meaning: '形成眼下局面的原因 / 基础 / 已经发生的事', x: 0.12, y: 0.55, drawOrder: 1, readOrder: 1 },
    { id: 'now', label: '现在', meaning: '当下的处境与核心张力', x: 0.5, y: 0.55, drawOrder: 2, readOrder: 2 },
    { id: 'future', label: '未来', meaning: '如果眼下这些条件继续，事情可能怎么发展（条件性，不是定局）', x: 0.88, y: 0.55, drawOrder: 3, readOrder: 3 },
  ],
};

/** 四元素 4 张：火土风水（可方形或横排，此处横排） */
const FOUR_ELEMENTS: SpreadDef = {
  id: 'four-elements',
  name: '四元素',
  size: 4,
  tier: 'detail',
  description: '火 / 土 / 风 / 水 四领域。',
  positions: [
    { id: 'fire', label: '火', meaning: '行动 / 目标 / 信心', x: 0.14, y: 0.5, drawOrder: 1, readOrder: 1 },
    { id: 'earth', label: '土', meaning: '物质 / 财务 / 健康', x: 0.38, y: 0.5, drawOrder: 2, readOrder: 2 },
    { id: 'air', label: '风', meaning: '思维 / 决策 / 沟通', x: 0.62, y: 0.5, drawOrder: 3, readOrder: 3 },
    { id: 'water', label: '水', meaning: '情感 / 人际 / 创意', x: 0.86, y: 0.5, drawOrder: 4, readOrder: 4 },
  ],
};

/** 二择一 5 张（Y 形）＋ 可选第 6 张建议 */
const TWO_PATHS: SpreadDef = {
  id: 'two-paths',
  name: '二择一',
  size: 5,
  tier: 'detail',
  description: 'A/B 抉择对比。',
  positions: [
    { id: 'self', label: '现状', meaning: '当事人现状 / 选择标准', x: 0.5, y: 0.86, drawOrder: 1, readOrder: 1 },
    { id: 'a-now', label: 'A · 近期', meaning: '选择 A 的近期状况', x: 0.3, y: 0.5, drawOrder: 2, readOrder: 2 },
    { id: 'a-end', label: 'A · 结果', meaning: '选择 A 的最终结果', x: 0.3, y: 0.16, drawOrder: 3, readOrder: 3 },
    { id: 'b-now', label: 'B · 近期', meaning: '选择 B 的近期状况', x: 0.7, y: 0.5, drawOrder: 4, readOrder: 4 },
    { id: 'b-end', label: 'B · 结果', meaning: '选择 B 的最终结果', x: 0.7, y: 0.16, drawOrder: 5, readOrder: 5 },
  ],
};

/** 六芒星 7 张（含第 7 张指示牌）；解读顺序：7 → 4 → 1 → 2 → 5 → 3 → 6 */
const HEXAGRAM: SpreadDef = {
  id: 'hexagram',
  name: '六芒星',
  size: 7,
  tier: 'deep',
  description: '关系 / 决策细节；先看指示牌，再按因果解读。',
  positions: [
    { id: 'p1', label: '过去', meaning: '过去', x: 0.28, y: 0.5, drawOrder: 1, readOrder: 3 },
    { id: 'p2', label: '现在', meaning: '现在', x: 0.5, y: 0.3, drawOrder: 2, readOrder: 4 },
    { id: 'p3', label: '未来', meaning: '未来', x: 0.72, y: 0.5, drawOrder: 3, readOrder: 5 },
    { id: 'p4', label: '根源', meaning: '原因 / 根源', x: 0.5, y: 0.7, drawOrder: 4, readOrder: 2 },
    { id: 'p5', label: '环境', meaning: '环境 / 影响因素', x: 0.22, y: 0.74, drawOrder: 5, readOrder: 6 },
    { id: 'p6', label: '对策', meaning: '对策 / 解决办法', x: 0.78, y: 0.74, drawOrder: 6, readOrder: 7 },
    { id: 'significator', label: '指示', meaning: '问卜者心态', x: 0.5, y: 0.5, drawOrder: 7, readOrder: 1 },
  ],
};

/** 凯尔特十字 10 张：左十字 + 右列 */
const CELTIC_CROSS: SpreadDef = {
  id: 'celtic-cross',
  name: '凯尔特十字',
  size: 10,
  tier: 'deep',
  description: '复杂课题 / 重大决策。',
  positions: [
    { id: 'c1', label: '现状', meaning: '现状 / 核心问题', x: 0.3, y: 0.5, drawOrder: 1, readOrder: 1 },
    { id: 'c2', label: '挑战', meaning: '挑战 / 阻碍 / 助力', x: 0.3, y: 0.5, drawOrder: 2, readOrder: 2, horizontal: true },
    { id: 'c3', label: '理想', meaning: '理想 / 目标 / 主观愿望', x: 0.3, y: 0.16, drawOrder: 3, readOrder: 3 },
    { id: 'c4', label: '基础', meaning: '基础 / 根源 / 潜意识', x: 0.3, y: 0.84, drawOrder: 4, readOrder: 4 },
    { id: 'c5', label: '过去', meaning: '过去 / 近期经历', x: 0.06, y: 0.5, drawOrder: 5, readOrder: 5 },
    { id: 'c6', label: '未来', meaning: '未来 / 短期趋势', x: 0.54, y: 0.5, drawOrder: 6, readOrder: 6 },
    { id: 'c7', label: '自我', meaning: '自我 / 态度 / 内在状况', x: 0.82, y: 0.84, drawOrder: 7, readOrder: 7 },
    { id: 'c8', label: '环境', meaning: '环境 / 他人影响', x: 0.82, y: 0.62, drawOrder: 8, readOrder: 8 },
    { id: 'c9', label: '希望与恐惧', meaning: '希望 / 恐惧 / 心理预期', x: 0.82, y: 0.4, drawOrder: 9, readOrder: 9 },
    { id: 'c10', label: '结果', meaning: '最终结果 / 长远发展', x: 0.82, y: 0.18, drawOrder: 10, readOrder: 10 },
  ],
};

/** 钻石阵 4 张：现状 / 环境 / 建议 / 结果 */
const DIAMOND: SpreadDef = {
  id: 'diamond',
  name: '钻石阵',
  size: 4,
  tier: 'detail',
  description: '职场决策 / 复合可能等需"环境因素"的分析。',
  positions: [
    { id: 'd-now', label: '现状', meaning: '当下状况 / 问题核心', x: 0.5, y: 0.74, drawOrder: 1, readOrder: 1 },
    { id: 'd-hidden', label: '隐藏', meaning: '环境 / 隐藏影响', x: 0.2, y: 0.5, drawOrder: 2, readOrder: 2 },
    { id: 'd-advice', label: '建议', meaning: '对策 / 应关注的面向', x: 0.8, y: 0.5, drawOrder: 3, readOrder: 3 },
    { id: 'd-result', label: '结果', meaning: '发展 / 结果', x: 0.5, y: 0.26, drawOrder: 4, readOrder: 4 },
  ],
};

/** 恋爱十字 5 张 */
const LOVE_CROSS: SpreadDef = {
  id: 'love-cross',
  name: '恋爱十字',
  size: 5,
  tier: 'detail',
  description: '两人关系：自己 / 对方 / 关系 / 阻碍 / 结果。',
  positions: [
    { id: 'l-me', label: '自己', meaning: '自己的心态与立场', x: 0.16, y: 0.5, drawOrder: 1, readOrder: 1 },
    { id: 'l-them', label: '对方', meaning: '对方的心态与立场', x: 0.84, y: 0.5, drawOrder: 2, readOrder: 2 },
    { id: 'l-now', label: '关系', meaning: '关系的现状与互动', x: 0.5, y: 0.72, drawOrder: 3, readOrder: 3 },
    { id: 'l-block', label: '阻碍', meaning: '阻碍 / 症结', x: 0.5, y: 0.92, drawOrder: 4, readOrder: 4 },
    { id: 'l-outcome', label: '结果', meaning: '建议与走向', x: 0.5, y: 0.28, drawOrder: 5, readOrder: 5 },
  ],
};

export const SPREADS: readonly SpreadDef[] = [
  SINGLE,
  SANCTUARY,
  DIAMOND,
  FOUR_ELEMENTS,
  LOVE_CROSS,
  TWO_PATHS,
  HEXAGRAM,
  CELTIC_CROSS,
];

export function getSpread(id: string): SpreadDef | undefined {
  return SPREADS.find((s) => s.id === id);
}

/** 抽牌数量在洗切之前按"问题复杂度"决定：简单→少、复杂→多、不确定→3 张保底。 */
export type QuestionTier = 'daily' | 'core' | 'detail' | 'deep' | 'unknown';

export function recommendSpread(tier: QuestionTier): SpreadDef {
  switch (tier) {
    case 'daily':
      return SINGLE; // 每日运势 / 简单是非 / 当下指引
    case 'core':
      return SANCTUARY; // 三张 · 过去/现在/未来（80% 日常场景）
    case 'detail':
      return DIAMOND; // 4–5 张：需环境/隐藏维度
    case 'deep':
      return CELTIC_CROSS; // 7+：重大议题 / 深层探索
    case 'unknown':
      return SANCTUARY; // 不确定 → 3 张保底
  }
}
