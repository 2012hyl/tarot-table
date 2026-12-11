/**
 * 轻量弹簧力学（半隐式欧拉积分）。
 * 不用通用物理引擎：位置/旋转/缩放各自是一组独立的
 * 「stiffness（刚度）— damping（阻尼）」弹簧，外加速度初值，
 * 由此自然产生「惯性滑行 → 回弹 → 落定」的物理手感。
 */

export interface SpringParams {
  stiffness: number;
  damping: number;
}

export function springStep(
  pos: number,
  vel: number,
  target: number,
  p: SpringParams,
  dt: number,
): { pos: number; vel: number } {
  const acc = p.stiffness * (target - pos) - p.damping * vel;
  const v = vel + acc * dt;
  return { pos: pos + v * dt, vel: v };
}

/** 指数衰减：用于摩擦等非弹簧的耗散。 */
export function decay(vel: number, friction: number, dt: number): number {
  return vel * Math.exp(-friction * dt);
}

/** 预计算动画用的缓动（翻牌等一次性过渡）。 */
export function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

/** 位置弹簧：略欠阻尼，允许一次轻微过冲再回正（“有重量”）。 */
export const CARD_POSITION_SPRING: SpringParams = { stiffness: 130, damping: 21 };

/** 旋转弹簧：更柔，拖拽倾角回正时有自然的“纸片归位”。 */
export const CARD_ROTATION_SPRING: SpringParams = { stiffness: 46, damping: 13 };

/** 缩放弹簧（悬停/拖拽抬升）。 */
export const CARD_SCALE_SPRING: SpringParams = { stiffness: 90, damping: 17 };
