/**
 * 动效偏好工具：尊重系统「减少动态效果」。
 * 功能流程保持不变，只把动画时长压短。
 */
let reducedQuery: MediaQueryList | null = null;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    // 缓存 MediaQueryList：逐帧轮询不会反复创建对象，系统设置变化会自动同步
    if (!reducedQuery) reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    return reducedQuery.matches;
  } catch {
    return false;
  }
}

/** 动画时长：减少动效时压到很短，但保留状态推进。 */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? Math.min(ms, 80) : ms;
}

/** 平滑插值系数：把「每帧 60fps 的比例」折算为按 dt 的帧率无关系数。 */
export function frameRateFactor(perFrame: number, dt: number): number {
  const k = Math.max(0, Math.min(1, perFrame));
  return 1 - Math.pow(1 - k, dt * 60);
}
