import { useEffect, useRef } from 'react';
import styles from './TarotTableScene.module.css';
import { TarotTable } from '../tarot/TarotTable';
import { useTarotStore } from '../store/tarotStore';
import type { SceneApi } from '../types/tarot';

/**
 * TarotTableScene：Pixi 场景的 React 挂载壳。
 *
 * 单向同步：
 *  - React → Pixi：挂载时把 SceneApi 注册进 store（如「归位」命令）；
 *  - Pixi → React：场景只在状态转变时写 store（HUD 消费）。
 *  React 永远不进入 60fps 路径。
 */
export function TarotTableScene(): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let table: TarotTable | null = null;

    void (async () => {
      table = new TarotTable(host);
      await table.init();
      if (disposed) {
        table.destroy();
        return;
      }
      const api: SceneApi = { resetDeck: () => table?.resetDeck() };
      // 调试钩子：仅开发态可用（vite import.meta.env.DEV 才注入）
      if (import.meta.env.DEV) {
        (window as unknown as { __tarot?: TarotTable }).__tarot = table;
      }
      useTarotStore.getState().bindScene(api);
      useTarotStore.getState().setReady(true);
    })();

    return () => {
      disposed = true;
      useTarotStore.getState().bindScene(null);
      // 必须同时重置 ready，否则重新挂载时（StrictMode / 路由切换）
      // 新场景 init 完成前 HUD 会假就绪、归位按钮无响应。
      useTarotStore.getState().setReady(false);
      table?.destroy();
    };
  }, []);

  return <div ref={hostRef} className={styles.viewport} />;
}
