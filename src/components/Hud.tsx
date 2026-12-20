import { useEffect, useMemo, useState } from 'react';
import { useTarotStore } from '../store/tarotStore';
import styles from './Hud.module.css';
import { INTERACTION } from '../config/interaction';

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
  const setSettingsOpen = useTarotStore((s) => s.setSettingsOpen);
  const readingFor = useTarotStore((s) => s.readingFor);
  const stepFails = useTarotStore((s) => s.stepFails);
  // 头三个会话里，在切牌页给一个「不会？点这里看」的小入口
  const [showHelp] = useState(() => {
    try {
      return Number(localStorage.getItem('tarot_visits') ?? '0') < 3;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      const n = Number(localStorage.getItem('tarot_visits') ?? '0');
      localStorage.setItem('tarot_visits', String(n + 1));
    } catch {
      /* 隐私模式下忽略 */
    }
  }, []);

  const hand = useMemo(
    () => Object.values(cards).find((c) => c.revealed || c.state !== 'idle') ?? null,
    [cards],
  );

  const GUIDE: Record<string, string> = {
    shuffle: '搓得急，牌就翻得多。停手，它们自己会拢。',
    cut: '按住牌堆向下拖开切牌（二分一刀两断 · 三分亲手三摞）',
    turn:
      readingFor === 'self'
        ? '顺时针，把这一叠推向你这边。'
        : '逆时针。牌要转到对面那个人手上。',
    draw: '三张，你挑。手停在哪张，就是哪张。',
    done: '牌已摆好，读的是你问的那件事。',
  };
  const GUIDE_FAIL: Record<string, string> = {
    shuffle: '左右来回搓，手快一点，松手就停。',
    cut: '按住牌堆往下拖足够深，再松手。',
    turn:
      readingFor === 'self'
        ? '往右拖，松手自动转正。'
        : '往左拖，松手自动转正。',
    draw: '拖近那个发亮的空位再松手；也可以直接轻点牌堆。',
    done: '',
  };
  const stepFail = stepFails >= INTERACTION.clearerHintAfter;
  const stepText = ritualStep
    ? stepFail
      ? GUIDE_FAIL[ritualStep] ?? GUIDE[ritualStep] ?? ''
      : GUIDE[ritualStep] ?? ''
    : '';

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
          <button type="button" className={styles.howTo} onClick={() => setSettingsOpen(true)}>
            设置
          </button>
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
            {ritualStep === 'draw' && !stepFail ? (
              <span className={styles.guideDetail}>轻点牌堆，也能抽一张。</span>
            ) : null}
            {question ? <span className={styles.handState}>所问 · {question}</span> : null}
            {ritualStep === 'cut' && showHelp && (
              <button
                type="button"
                className={styles.helpLink}
                onClick={() => setTutorialOpen(true)}
              >
                不会？点这里看
              </button>
            )}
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
