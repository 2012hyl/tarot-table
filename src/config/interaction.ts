/**
 * 交互阈值集中在这里，方便真机调参。
 * 长度单位均为场景坐标（CSS 像素，即 1× 逻辑像素）。
 */
export const INTERACTION = {
  /** 按下后几乎没移动 → 视为轻点，而不是拖拽。 */
  tapThreshold: 18,
  /** 松手时，离某个空位在此距离以内 → 牌会被吸进这个位置。 */
  dropRadius: 96,
  /** 拖动经过空位附近时，提前给出位置提示并轻微牵引的范围（比松手吸附更大）。 */
  dropGuideRadius: 132,
  /** 每帧（60fps 基准）向目标位置偏移的比例（0~1）；越小牵引越轻。 */
  dropBias: 0.1,
  /** 触屏拖动时，牌相对手指上移的距离，避免牌面被手指盖住。 */
  touchLift: 44,
  /** 同一步骤里连续失败多少次后，给出更明确的提示。 */
  clearerHintAfter: 2,
} as const;

export type InteractionConfig = typeof INTERACTION;
