import { ShuffleStage } from '../shuffle-demo/main';
import { useTarotStore } from '../store/tarotStore';
import styles from './RitualFlow.module.css';
import './ritual-ui.css';

/**
 * 主站仪式：
 *   一·洗牌 —— 实装【演示页那套】全屏洗牌（滑动→散开→物理避让→聚拢成一叠）
 *   二·切牌 / 三·抽牌 —— 在全屏牌桌完成（拖开切牌→手动转向定朝向→连抽 3 张）
 *   解读 —— 弹层收尾
 */
export function RitualFlow(): JSX.Element | null {
  const step = useTarotStore((s) => s.ritualStep);
  const setStep = useTarotStore((s) => s.setRitualStep);
  const question = useTarotStore((s) => s.question);
  const reading = useTarotStore((s) => s.reading);

  if (!step) return null;

  if (step === 'shuffle') {
    return (
      <div className={`${styles.overlay} ritualShell shuffleGhost`}>
        <header className={styles.top}>
          <span className={styles.stepName}>一 · 洗牌</span>
          {question && <span className={styles.question}>所问 · {question}</span>}
          <span className={styles.hint}>在牌堆上左右快速扫动 · 停手片刻自会聚拢</span>
        </header>
        <ShuffleStage transparent done={() => setStep('cut')} />
      </div>
    );
  }

  if (step !== 'done') return null; // 切牌 / 抽牌在牌桌上

  return (
    <div className={`${styles.overlay} ${styles.doneGhost} ritualShell`}>
      <div className={styles.done}>
        <p className={styles.doneTitle}>{question ? `所问 · ${question}` : '此局'}</p>
        <ul className={styles.doneList}>
          {reading.map((r, i) => (
            <li key={i}>
              <span className={styles.doneSlot}>{['过去', '现在', '未来'][i] ?? ''}</span>
              {r}
            </li>
          ))}
        </ul>
        <p className={styles.muted}>三张已按「过去 / 现在 / 未来」入位。逐句解读文案是下一步内容。</p>
        <button className={styles.primaryBtn} onClick={() => setStep(null)}>
          回到牌桌
        </button>
      </div>
    </div>
  );
}
