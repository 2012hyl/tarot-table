import { lazy, Suspense, useEffect, useState } from 'react';

// 洗牌演示层体量大（自带一套 pixi 场景），单独拆 chunk：主包不再背它，进洗牌时才加载
const ShuffleStage = lazy(() =>
  import('../shuffle-demo/main').then((m) => ({ default: m.ShuffleStage })),
);
import { useTarotStore } from '../store/tarotStore';
import { requestReading, toReadingCards } from '../api/reading';
import { track } from '../api/analytics';
import styles from './RitualFlow.module.css';
import './ritual-ui.css';

/**
 * 主站仪式：
 *   一·洗牌 —— 实装【演示页那套】全屏洗牌（滑动→散开→物理避让→聚拢成一叠）
 *   二·切牌 / 三·抽牌 —— 在全屏牌桌完成（拖开切牌→手动转向定朝向→连抽 3 张）
 *   解读 —— 三张揭晓后调用 /api/reading 生成逐张解读
 */

const SLOT_NAMES = ['过去', '现在', '未来'];

/** 「权杖王后（逆位）」→「过去 · 权杖王后 逆位」；牌名小标由前端按数据配，不让模型生成。 */
function cardLabel(index: number, labels: string[]): string | null {
  const raw = labels[index];
  if (!raw) return null;
  const m = /^(.*?)[（(]\s*(正位|逆位)\s*[）)]/.exec(raw);
  const name = (m ? m[1] : raw).trim();
  const orient = m ? ` ${m[2]}` : '';
  return `${SLOT_NAMES[index] ?? ''} · ${name}${orient}`.trim();
}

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
        if (alive) {
          setWhisper({ status: 'ok', text });
          void track('reading');
        }
      })
      .catch((err: unknown) => {
        if (alive) {
          setWhisper({
            status: 'error',
            text: '',
            error: err instanceof Error ? err.message : '解读失败',
          });
        }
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
          <span className={styles.hint}>搓得急，牌就翻得多。停手，它们自己会拢。</span>
        </header>
        <Suspense fallback={null}>
          <ShuffleStage
            transparent
            done={(strength) => {
              // 洗牌的用力程度决定这副牌翻面的比例（逆位多少）
              useTarotStore.getState().setShuffleStrength(strength);
              setStep('cut');
            }}
          />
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
          <div className={styles.whisperHintWrap}>
            <div className={styles.skeleton} aria-hidden>
              <span />
              <span />
              <span />
            </div>
            <p className={styles.whisperHint}>
              读牌人在看这三张牌
              <span className={styles.dots}>…</span>
            </p>
          </div>
        )}

        {whisper.status === 'error' && (
          <p className={styles.whisperError}>
            这回没读出来。牌还在，点一下再试。
            <button className={styles.retryBtn} onClick={() => setAttempt((n) => n + 1)}>
              重读
            </button>
          </p>
        )}

        {whisper.status === 'ok' && (() => {
          const paras = whisper.text
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter((p) => p.length > 0);
          const LABEL_RE = /^([^：:]{1,14})[：:]\s*(.*)$/;
          const POS_RE = /（(过去|现在|未来)）/;
          // 只有「合起来看：」「礼物：」这类段首标签单独成小标；牌段 = 其余所有段
          const isSection = (t: string): string | null => {
            const m = LABEL_RE.exec(t);
            if (m && !POS_RE.test(m[1]) && /^(合起来看|礼物)$/.test(m[1])) return m[1];
            return null;
          };
          const cardParas: number[] = [];
          paras.forEach((t, i) => {
            if (!isSection(t)) cardParas.push(i);
          });
          const n = Math.min(reading.length, cardParas.length);
          const cardOf = new Map<number, number>();
          const offset = cardParas.length - n; // 开头若多出一段总起，就把小标对齐到后面的牌段
          for (let k = 0; k < n; k += 1) cardOf.set(cardParas[offset + k], k);

          return (
            <div className={styles.whisper}>
              {paras.map((t, i) => {
                const cardIdx = cardOf.get(i);
                if (cardIdx != null) {
                  const card = cardLabel(cardIdx, reading);
                  const m = LABEL_RE.exec(t);
                  // 旧式「牌名（过去）：正文」只留正文；其余牌段整段保留
                  const body = m && POS_RE.test(m[1]) ? m[2] : t;
                  return (
                    <p key={i}>
                      {card ? <span className={styles.cardLabel}>{card}</span> : null}
                      {body}
                    </p>
                  );
                }
                const section = isSection(t);
                if (section) {
                  const m = LABEL_RE.exec(t);
                  return (
                    <p key={i}>
                      <span className={styles.paraLabel}>{section}</span>
                      {m ? m[2] : t}
                    </p>
                  );
                }
                return <p key={i}>{t}</p>;
              })}
            </div>
          );
        })()}

        <p className={styles.disclaimer}>这局到此 · 决定权在你</p>
        <p className={styles.disclaimerSub}>
          仅供自我梳理与娱乐 · 不构成医疗、法律或投资建议
        </p>

        <div className={styles.footBar}>
          <button
            type="button"
            className={styles.textBtn}
            onClick={() => {
              const el = document.querySelector('[class*="doneGhost"] > div');
              if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            重看牌面
          </button>
          <button type="button" className={styles.textBtn} onClick={() => setStep(null)}>
            回到牌桌
          </button>
        </div>
      </div>
    </div>
  );
}
