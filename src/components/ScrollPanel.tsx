import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './ScrollPanel.module.css';
import { useTarotStore } from '../store/tarotStore';
import {
  countCjk,
  isWithinCooldown,
  QUESTION_MAX_LEN,
  QUESTION_MIN_CJK,
  rewriteYesNo,
  validateQuestion,
} from '../logic/deck';
import { requestSuggestions } from '../api/refine';

const HINT_DEFAULT = '问题这样问说不定更好';

/** 同一问题短期不重问（规则 4）：十分钟内重复提问只提示、不再抽牌。 */
const COOLDOWN_MS = 10 * 60 * 1000;
const lastAsked: Record<string, number> = {};

const VERDICT_TEXT: Record<string, string> = {
  empty: '写下你要问的事——不必完美，先落在纸上。',
  'too-short': '再多写几个字——具体一点，牌才答得清楚。',
  meaningless: '这不像一个问题——写下你真正想弄明白的那件事。',
  'too-long': '问题太长了，留一句最想知道的就好。',
  'yes-no': '试着把「是不是」换成「会如何发展」，问题会更透亮。',
  taboo: '生死、输赢与司法之事，塔罗不涉——请换一个更贴近心意的问题。',
  cooldown: '同一件事，先让它沉淀——过一会儿再问，牌义才听得清。',
};

const WHO = [
  { id: 'self' as const, label: '替自己', note: '牌 · 顺时针转正' },
  { id: 'other' as const, label: '替他人', note: '牌 · 逆时针转正' },
];

/**
 * 设念 · 卷轴：上/下木杆 + 羊皮纸（承载所问）+ 火漆印章（确认）。
 * 问题一旦落印即视为锁定（对应「洗牌开始后不可更换问题」）。
 */
export function ScrollPanel(): JSX.Element | null {
  const question = useTarotStore((s) => s.question);
  const setQuestion = useTarotStore((s) => s.setQuestion);
  const readingFor = useTarotStore((s) => s.readingFor);
  const setReadingFor = useTarotStore((s) => s.setReadingFor);
  const ritualStep = useTarotStore((s) => s.ritualStep);

  const [open, setOpen] = useState(false); // 卷轴是否展开
  const [value, setValue] = useState('');
  const [verdict, setVerdict] = useState<string | null>(null);
  const [sealing, setSealing] = useState(false);
  const [tips, setTips] = useState<string[]>([]);
  const [improving, setImproving] = useState(false);
  const setTutorialOpen = useTarotStore((s) => s.setTutorialOpen);
  const [tutorialSeen, setTutorialSeen] = useState(() => {
    try {
      return localStorage.getItem('tarot_tutorial_seen') === '1';
    } catch {
      return false;
    }
  });
  const [hintText, setHintText] = useState('问题这样问说不定更好');
  const tipsCache = useRef<Map<string, string[]>>(new Map());
  const didAutoOpen = useRef(false);
  const sealTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (sealTimer.current) window.clearTimeout(sealTimer.current);
    },
    [],
  );

  // 首次进入：稍候自动展开卷轴（先等桌面淡入完成，再展示完整的展开动画）
  useEffect(() => {
    if (didAutoOpen.current) return;
    didAutoOpen.current = true;
    const t = setTimeout(() => {
      setValue('');
      setVerdict(null);
      setOpen(true);
    }, 650);
    return () => clearTimeout(t);
  }, []);

  const beginAsk = useCallback(() => {
    setValue(question ?? '');
    setVerdict(null);
    setOpen(true);
  }, [question]);

  // 边写边给改写建议（本地规则，不联网）
  useEffect(() => {
    if (!open) return;
    setHintText(HINT_DEFAULT);
    const text = value.trim();
    if (countCjk(text) < QUESTION_MIN_CJK) {
      setTips([]);
      return;
    }
    if (validateQuestion(text).ok) {
      setTips([]);
      return;
    }
    const local = rewriteYesNo(text);
    setTips(local ? [local] : []);
  }, [value, open]);

  /** 「问题这样问说不定更好」：用户主动点，才去问后端要改写建议。 */
  const improveAsk = useCallback(() => {
    const key = value.trim();
    if (!key || improving) return;
    setImproving(true);
    const local = rewriteYesNo(key);
    void requestSuggestions(key).then((remote) => {
      const merged = [...(local ? [local] : []), ...remote].filter(
        (t, i, arr) => arr.indexOf(t) === i,
      );
      if (merged.length === 0) {
        setHintText('暂时没有更好的问法');
        setTips([]);
      } else {
        setHintText(HINT_DEFAULT);
        setTips(merged.slice(0, 3));
      }
      setImproving(false);
    });
  }, [value, improving]);

  const submit = useCallback(() => {
    if (sealing) return; // 防重入：印章落下期间忽略连点
    const v = validateQuestion(value);
    if (!v.ok) {
      setVerdict(VERDICT_TEXT[v.reason ?? 'empty']);
      // 问法有问题：先给本地改写，再让后端补一条更像人会问的
      const key = value.trim();
      const local = rewriteYesNo(key);
      setTips(local ? [local] : []);
      if (key.length >= 4 && !tipsCache.current.has(key)) {
        void requestSuggestions(key).then((remote) => {
          tipsCache.current.set(key, remote);
          const merged = [...(local ? [local] : []), ...remote].filter(
            (t, i, arr) => arr.indexOf(t) === i,
          );
          setTips(merged.slice(0, 2));
        });
      }
      return;
    }
    const key = value.trim();
    if (isWithinCooldown(key, lastAsked, COOLDOWN_MS)) {
      setVerdict(VERDICT_TEXT.cooldown);
      return;
    }
    setTips([]);
    lastAsked[key] = Date.now();
    setVerdict(null);
    // 落印的一瞬：印章压下 → 收卷
    setSealing(true);
    setQuestion(key);
    if (sealTimer.current) window.clearTimeout(sealTimer.current);
    sealTimer.current = window.setTimeout(() => {
      setValue('');
      setOpen(false);
      setSealing(false);
      // 落印即开启新的一局：牌堆先彻底归位（重新洗牌、切牌次数清零），再进仪式
      const store = useTarotStore.getState();
      store.resetDeck(true);
      store.setRitualStep('shuffle');
    }, 420);
  }, [value, setQuestion, sealing]);

  // 仪式进行中（洗牌 / 切牌 / 抽牌）：卷轴完全收起，避免浮签与仪式头部重叠
  if (ritualStep != null) return null;

  // 已设问、卷轴收着 → 顶部小签（点开重问）
  if (!open && question) {
    return (
      <button type="button" className={styles.capsule} onClick={beginAsk}>
        <span className={styles.capsuleKicker}>所问</span>
        <span className={styles.capsuleText}>{question}</span>
        <span className={styles.capsuleTag}>{readingFor === 'self' ? '替自己' : '替他人'}</span>
        <span className={styles.capsuleHint}>点开重问</span>
      </button>
    );
  }

  // 未设问且卷轴收着 → 一个安静的开启小签
  if (!open) {
    return (
      <button type="button" className={`${styles.capsule} ${styles.capsuleIdle}`} onClick={beginAsk}>
        <span className={styles.capsuleKicker}>设念</span>
        <span className={styles.capsuleText}>先写下你要问的事</span>
      </button>
    );
  }

  const who = WHO.find((w) => w.id === readingFor) ?? WHO[0];

  // 边写边提示：不必等落印才知道这句话能不能用（移动端尤其重要）
  const liveVerdict = value.trim() ? validateQuestion(value) : null;
  const liveMsg = liveVerdict && !liveVerdict.ok ? (VERDICT_TEXT[liveVerdict.reason ?? 'empty'] ?? null) : null;
  const shownVerdict = verdict ?? liveMsg;
  // 问题本身合格、且当前没有建议时，才给「主动求建议」的入口
  const canImprove =
    !sealing &&
    tips.length === 0 &&
    countCjk(value.trim()) >= QUESTION_MIN_CJK &&
    Boolean(liveVerdict?.ok);

  return (
    <div className={styles.wrap}>
      {open && (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="收起"
          onClick={() => setOpen(false)}
        />
      )}
      <section
        className={`${styles.scroll} ${open ? styles.open : ''} ${sealing ? styles.sealing : ''}`}
        role="dialog"
        aria-label="设问"
      >
        <div className={`${styles.rod} ${styles.rodTop}`}>
          <span className={styles.rodCap} aria-hidden />
          <span className={`${styles.rodCap} ${styles.rodCapRight}`} aria-hidden />
        </div>

        <div className={styles.paper}>
          <span className={styles.paperNoise} aria-hidden />
          <span className={styles.paperCrease} aria-hidden />
          <span className={styles.paperCorner} aria-hidden />
          <span className={styles.paperFrame} aria-hidden />

          <p className={styles.ornEng}>THE QUESTION</p>
          <p className={styles.ornZh}>所 问</p>
          <span className={styles.rule} aria-hidden>
            <i />
          </span>

          <div className={styles.lineWrap}>
            <input
              className={styles.input}
              value={value}
              maxLength={QUESTION_MAX_LEN}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder="把藏在心里的事，轻轻写在纸上…"
              autoFocus
            />
            <span className={styles.inkLine} aria-hidden />
          </div>

          <p className={shownVerdict ? styles.verdict : styles.verdictEmpty} role="status">
            {shownVerdict ?? '\u00a0'}
          </p>

          {canImprove && (
            <button
              type="button"
              className={styles.improveHint}
              onClick={improveAsk}
              disabled={improving}
            >
              ✦ {hintText} ✦
            </button>
          )}

          {tips.length > 0 && (
            <div className={styles.tipsRow}>
              <span className={styles.tipsLabel}>换个问法</span>
              {tips.map((tip) => (
                <button
                  key={tip}
                  type="button"
                  className={styles.tipChip}
                  onClick={() => {
                    setValue(tip);
                    setVerdict(null);
                    setTips([]);
                  }}
                >
                  {tip}
                </button>
              ))}
            </div>
          )}

          <div className={styles.whoRow} role="group" aria-label="替谁占卜">
            <span className={styles.whoLabel}>替谁</span>
            {WHO.map((w) => (
              <button
                key={w.id}
                type="button"
                className={`${styles.whoChip} ${readingFor === w.id ? styles.whoChipOn : ''}`}
                onClick={() => setReadingFor(w.id)}
                aria-pressed={readingFor === w.id}
              >
                {w.label}
              </button>
            ))}
            <span className={styles.whoNote}>{who.note}</span>
          </div>

          <div className={styles.sealRow}>
            <button
              type="button"
              className={styles.seal}
              onClick={submit}
              aria-label="落印确认"
              title="落印确认"
            >
              <span className={styles.sealGlyph}>✳</span>
            </button>
            <span className={styles.sealHint}>落印 · 封卷</span>
          </div>

          <button
            type="button"
            className={styles.howTo}
            onClick={() => {
              setTutorialOpen(true);
              setTutorialSeen(true);
              try {
                localStorage.setItem('tarot_tutorial_seen', '1');
              } catch {
                /* 隐私模式下拿不到 localStorage，忽略即可 */
              }
            }}
          >
            {tutorialSeen ? '✦ 怎么玩' : '✦ 第一次来？怎么玩'}
          </button>
        </div>

        <div className={`${styles.rod} ${styles.rodBottom}`}>
          <span className={styles.rodCap} aria-hidden />
          <span className={`${styles.rodCap} ${styles.rodCapRight}`} aria-hidden />
        </div>
      </section>
    </div>
  );
}
