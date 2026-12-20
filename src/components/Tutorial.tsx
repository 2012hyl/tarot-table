import { useEffect } from 'react';
import { useTarotStore } from '../store/tarotStore';
import styles from './Tutorial.module.css';

const STEPS: { n: string; title: string; text: string; key: string }[] = [
  {
    n: '一',
    title: '点烛',
    text: '光会自己聚拢，等它亮起来就好——不用按住什么。想快一点，右上角可以跳过烛光。',
    key: 'candle',
  },
  {
    n: '二',
    title: '写问',
    text: '在羊皮纸上写一句「会如何发展」的问句。拿不准时，点输入框下面那行小字，会给你两三个更透亮的问法。',
    key: 'question',
  },
  {
    n: '三',
    title: '洗、切、转',
    text: '搓牌（搓得急，牌就翻得多）→ 按住牌堆向下拖开切牌 → 按住牌堆转一圈：替自己顺时针，替他人逆时针。',
    key: 'table',
  },
  {
    n: '四',
    title: '挑三张',
    text: '轻点牌堆抽一张；也可以拖起最上面的牌，拖到发亮的空位附近松手，一共三张。三张牌落在过去 / 现在 / 未来，解读逐句给出；决定权在你。',
    key: 'draw',
  },
];

/**
 * 首次教程：不自动弹，只在 HUD 上留一个「怎么玩」的入口。
 * 手机上是底部抽片，桌面上是居中小卡。
 */
export function Tutorial(): JSX.Element | null {
  const open = useTarotStore((s) => s.tutorialOpen);
  const setOpen = useTarotStore((s) => s.setTutorialOpen);
  const ritualStep = useTarotStore((s) => s.ritualStep);
  const currentKey =
    ritualStep === 'shuffle' || ritualStep === 'cut' || ritualStep === 'turn'
      ? 'table'
      : ritualStep === 'draw' || ritualStep === 'done'
        ? 'draw'
        : null;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  // 从牌桌点进来时，直接定位到当前正在做的那一步
  useEffect(() => {
    if (!open || !currentKey) return;
    document.getElementById(`tut-${currentKey}`)?.scrollIntoView({ block: 'center' });
  }, [open, currentKey]);

  if (!open) return null;

  return (
    <div className={styles.wrap} role="dialog" aria-modal="true" aria-label="怎么玩">
      <button
        type="button"
        className={styles.backdrop}
        aria-label="关闭教程"
        onClick={() => setOpen(false)}
      />
      <section className={styles.sheet}>
        <header className={styles.head}>
          <div>
            <p className={styles.eng}>HOW TO PLAY</p>
            <h2 className={styles.title}>怎么玩</h2>
          </div>
          <button type="button" className={styles.close} onClick={() => setOpen(false)}>
            关闭
          </button>
        </header>

        <ol className={styles.list}>
          {STEPS.map((s) => (
            <li
              key={s.n}
              id={`tut-${s.key}`}
              className={`${styles.step} ${currentKey === s.key ? styles.stepCurrent : ''}`}
            >
              <span className={styles.num}>{s.n}</span>
              <div className={styles.body}>
                <span className={styles.stepTitle}>{s.title}</span>
                <span className={styles.stepText}>{s.text}</span>
              </div>
            </li>
          ))}
        </ol>

        <footer className={styles.foot}>
          <p className={styles.note}>整套动作对应一次真实占卜：洗牌 → 切牌 → 转向 → 抽牌。</p>
          <button type="button" className={styles.ok} onClick={() => setOpen(false)}>
            知道了
          </button>
        </footer>
      </section>
    </div>
  );
}
