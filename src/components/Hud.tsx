import { useMemo } from 'react';
import { useTarotStore } from '../store/tarotStore';
import styles from './Hud.module.css';

const STATE_LABEL: Record<string, string> = {
  idle: '静置',
  hover: '轻触',
  pressed: '按下',
  dragging: '拖拽中',
  released: '松手',
  settling: '落定中',
};

/**
 * Hud：极简桌面 HUD（仅演示单向同步，不承担任何仪式流程）。
 * pointer-events 默认穿透；唯一可点的是「归位」。
 */
export function Hud(): JSX.Element {
  const ready = useTarotStore((s) => s.ready);
  const fps = useTarotStore((s) => s.fps);
  const deckCount = useTarotStore((s) => s.deckCount);
  const cards = useTarotStore((s) => s.cards);
  const events = useTarotStore((s) => s.events);
  const resetDeck = useTarotStore((s) => s.resetDeck);
  const ritualStep = useTarotStore((s) => s.ritualStep);
  const question = useTarotStore((s) => s.question);
  const reading = useTarotStore((s) => s.reading);
  const cutMode = useTarotStore((s) => s.cutMode);
  const setCutMode = useTarotStore((s) => s.setCutMode);
  const setTutorialOpen = useTarotStore((s) => s.setTutorialOpen);

  const hand = useMemo(
    () => Object.values(cards).find((c) => c.revealed || c.state !== 'idle') ?? null,
    [cards],
  );

  const GUIDE: Record<string, string> = {
    shuffle: '在牌堆上左右快速扫动洗牌 —— 牌被甩开、互相避让、停手聚拢回叠',
    cut: '按住牌堆向下拖开切牌（二分一刀 · 三分两刀）',
    turn: '按住牌堆左右拖动转向 —— 松手后会自动转正',
    draw: '拖起最上面的牌甩向中间 · 共 3 张',
    done: '三张已揭示 · 解读',
  };
  const stepText = ritualStep ? (GUIDE[ritualStep] ?? '') : '';

  if (!ready) {
    return (
      <div className={styles.boot}>
        <span className={styles.bootMark}>☾</span>
        <span className={styles.bootText}>正在点亮烛火…</span>
      </div>
    );
  }

  return (
    <div className={styles.hud}>
      <header className={styles.top}>
        <div>
          <h1 className={styles.title}>深夜塔罗</h1>
          <p className={styles.subtitle}>THE NIGHT TABLE · 静候</p>
        </div>
        <div className={styles.headActions}>
          <button type="button" className={styles.howTo} onClick={() => setTutorialOpen(true)}>
            ✦ 怎么玩
          </button>
          <button type="button" className={styles.reset} onClick={() => resetDeck()}>
            归位
          </button>
        </div>
      </header>

      <section className={styles.hand}>
        {ritualStep && stepText ? (
          <div className={styles.handInfo}>
            <span className={styles.guide}>{stepText}</span>
            {question ? <span className={styles.handState}>所问 · {question}</span> : null}
            {reading.length > 0 ? (
              <span className={styles.guideLine}>{reading.map((r) => `「${r}」`).join(' ')}</span>
            ) : null}
          </div>
        ) : hand ? (
          <div className={styles.handInfo}>
            <span className={styles.handName}>{hand.nameZh ?? hand.name}</span>
            <span className={styles.handState}>
              {STATE_LABEL[hand.state] ?? hand.state}
              {hand.revealed ? ` · ${hand.reversed ? '逆位' : '正位'}` : ''}
            </span>
          </div>
        ) : (
          <p className={styles.hint}>轻按住牌堆最上方 · 拖起一张牌</p>
        )}
      </section>

      {ritualStep === 'cut' && (
        <div className={styles.cutChips}>
          <span className={styles.cutLabel}>切法</span>
          <button
            type="button"
            className={`${styles.chip} ${cutMode === 'two' ? styles.chipOn : ''}`}
            onClick={() => setCutMode('two')}
          >
            二分 · 一刀两断
          </button>
          <button
            type="button"
            className={`${styles.chip} ${cutMode === 'three' ? styles.chipOn : ''}`}
            onClick={() => setCutMode('three')}
          >
            三分 · 亲手三摞
          </button>
        </div>
      )}

      <footer className={styles.bottom}>
        <span className={styles.stat}>牌堆 · {deckCount}</span>
        <span className={styles.event}>{events[0] ? events[0].label : '静候'}</span>
        <span className={styles.stat}>{fps} fps</span>
      </footer>
    </div>
  );
}
