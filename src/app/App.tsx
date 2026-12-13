import { TarotTableScene } from '../scenes/TarotTableScene';
import { CandleOpening } from '../components/CandleOpening';
import { Hud } from '../components/Hud';
import { ScrollPanel } from '../components/ScrollPanel';
import { RitualFlow } from './RitualFlow';
import { Tutorial } from '../components/Tutorial';
import { useTarotStore } from '../store/tarotStore';
import styles from './App.module.css';

export function App(): JSX.Element {
  const phase = useTarotStore((s) => s.phase);
  const ritual = useTarotStore((s) => s.ritualStep);
  return (
    <div className={styles.stage}>
      {/* 牌桌始终挂载，在点烛等待期间静默加载 */}
      <TarotTableScene />
      {phase === 'opening' && <CandleOpening />}
      {phase === 'table' && (
        <>
          <ScrollPanel />
          {/* 洗牌是全屏浮层，牌桌 HUD 会与牌叠重叠，洗牌时不显示 */}
          {ritual !== 'shuffle' && ritual !== 'done' && <Hud />}
          {/* 设问后：洗牌 → 切牌 → 抽牌 → 解读（全屏独立场景） */}
          {ritual != null && <RitualFlow />}
          {/* 首次教程：不自动弹，HUD 上留入口 */}
          <Tutorial />
        </>
      )}
    </div>
  );
}
