import { lazy, Suspense, useEffect, useState } from 'react';

// 洗牌演示层体量大（自带一套 pixi 场景），单独拆 chunk：主包不再背它，进洗牌时才加载
const ShuffleStage = lazy(() =>
  import('../shuffle-demo/main').then((m) => ({ default: m.ShuffleStage })),
);
import { useTarotStore } from '../store/tarotStore';
import { requestReading, toReadingCards } from '../api/reading';
import { track } from '../api/beacon';
import styles from './RitualFlow.module.css';
import './ritual-ui.css';

/**
 * 主站仪式：
 *   一·洗牌 —— 实装【演示页那套】全屏洗牌（滑动→散开→物理避让→聚拢成一叠）
 *   二·切牌 / 三·抽牌 —— 在全屏牌桌完成（拖开切牌→手动转向定朝向→连抽 3 张）
 *   解读 —— 三张揭晓后调用 /api/reading 生成逐张解读
 */

const SLOT_NAMES = ['过去', '现在', '未来'];

type Whisper =
  | { status: 'idle' | 'loading'; text: string }
  | { status: 'ok'; text: string }
  | { status: 'error'; text: string; error: string };

export function RitualFlow(): JSX.Element | null {
  const step = useTarotStore((s) => s.ritualStep);
  const setStep = useTarotStore((s) => s.setRitualStep);
  const question = useTarotStore((s) => s.question);
  const reading = useTarotStore((s) => s.reading);
  const readingFor = useTarotStore((s) => s.readingFor);

  const [whisper, setWhisper] = useState<Whisper>({ status: 'idle', text: '' });
  const [attempt, setAttempt] = useState(0);

  const readingKey = reading.join('|');

  useEffect(() => {
    if (step !== 'done' || reading.length === 0) return;

    let alive = true;
    setWhisper({ status: 'loading', text: '' });

    requestReading({
      question,
      cards: toReadingCards(reading),
      forWhom: readingFor,
    })
      .then((text) => {
        if (!alive) return;
        setWhisper({ status: 'ok', text });
        // 埋点只记结果，不记解读内容与问题原文。
        track('reading_ok', { step: 'reading', result: attempt > 0 ? 'retry' : 'first' });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setWhisper({
          status: 'error',
          text: '',
          error: err instanceof Error ? err.message : '解读失败',
        });
        track('reading_fail', { step: 'reading', result: 'error' });
      });

    return () => {
      alive = false;
    };
  }, [step, readingKey, reading.length, question, readingFor, attempt]);

  if (!step) return null;

  if (step === 'shuffle') {
    return (
      <div className={`${styles.overlay} ritualShell shuffleGhost`}>
        <header className={styles.top}>
          <span className={styles.stepName}>一 · 洗牌</span>
          {question && <span className={styles.question}>所问 · {question}</span>}
          <span className={styles.hint}>在牌堆上左右快速扫动 · 停手片刻自会聚拢</span>
        </header>
        <Suspense fallback={null}>
          <ShuffleStage transparent done={() => setStep('cut')} />
        </Suspense>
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
              <span className={styles.doneSlot}>{SLOT_NAMES[i] ?? ''}</span>
              <span className={styles.doneCard}>{r}</span>
            </li>
          ))}
        </ul>

        {whisper.status === 'loading' && (
          <p className={styles.whisperHint}>
            解牌人正在看这三张牌
            <span className={styles.dots}>…</span>
          </p>
        )}

        {whisper.status === 'error' && (
          <p className={styles.whisperError}>
            {whisper.error}
            <button className={styles.retryBtn} onClick={() => setAttempt((n) => n + 1)}>
              再试一次
            </button>
          </p>
        )}

        {whisper.status === 'ok' && (
          <div className={styles.whisper}>
            {whisper.text.split(/\n{2,}/).map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
        )}

        <p className={styles.disclaimer}>
          仅供自我梳理与娱乐 · 不构成医疗、法律或投资建议 · 问题不保存 · 决定权在你
        </p>

        <button className={styles.primaryBtn} onClick={() => setStep(null)}>
          回到牌桌
        </button>
      </div>
    </div>
  );
}
