import { useEffect } from 'react';
import { useTarotStore } from '../store/tarotStore';
import styles from './Tutorial.module.css';

const STEPS: { n: string; title: string; text: string }[] = [
  { n: '一', title: '点烛', text: '光会自己聚拢，等它亮起来就好——不用按住什么。' },
  {
    n: '二',
    title: '设问',
    text: '在羊皮纸上写一句「会如何发展」的问句。拿不准时，点输入框下面那行小字，会给你两三个更透亮的问法。',
  },
  {
    n: '三',
    title: '洗牌',
    text: '手指在牌堆上左右快速扫动，牌会被拨开；停手片刻它们自会聚拢，然后按「结束 · 聚成一叠」。',
  },
  {
    n: '四',
    title: '切牌',
    text: '按住牌堆向下拖：二分切一刀，三分切两刀。切完逐摞点选，先点的那摞压在最上面。',
  },
  {
    n: '五',
    title: '转向',
    text: '按住牌堆左右拖动：替自己顺时针、替他人逆时针。松手后它自己会转正，旋完就定下了朝向。',
  },
  { n: '六', title: '抽牌', text: '拖起最上面的牌，甩向中间，一共三张。' },
  {
    n: '七',
    title: '解读',
    text: '三张牌分别落在「过去 / 现在 / 未来」，解读会逐句给出。仅供自我梳理与娱乐，决定权在你。',
  },
];

/**
 * 首次教程：不自动弹，只在 HUD 上留一个「怎么玩」的入口。
 * 手机上是底部抽片，桌面上是居中小卡。
 */
export function Tutorial(): JSX.Element | null {
  const open = useTarotStore((s) => s.tutorialOpen);
  const setOpen = useTarotStore((s) => s.setTutorialOpen);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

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
            <li key={s.n} className={styles.step}>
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
