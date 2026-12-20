import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './ScrollPanel.module.css';
import { useTarotStore } from '../store/tarotStore';
import {
  countCjk,
  isAdvisoryReason,
  isWithinCooldown,
  QUESTION_MAX_LEN,
  QUESTION_MIN_CJK,
  rewriteConcrete,
  rewriteYesNo,
  validateQuestion,
} from '../logic/deck';
import { requestSuggestions } from '../api/refine';
import { submitQuestion, track } from '../api/analytics';

const HINT_DEFAULT = '问题这样问说不定更好';

/** 同一问题短期不重问（规则 4）：十分钟内重复提问只提示、不再抽牌。 */
const COOLDOWN_MS = 10 * 60 * 1000;
const lastAsked: Record<string, number> = {};

const VERDICT_TEXT: Record<string, string> = {
  empty: '再多写几个字。牌听不懂这么短的问。',
  'too-short': '再多写几个字。牌听不懂这么短的问。',
  meaningless: '这句不太像在问事。写一件你正在为难的事。',
  'too-long': '一次问一件事。长的那个留给朋友听。',
  'yes-no': '是非题也能问——牌会讲它会怎么发展，不只答会或不会。',
  'yes-no-alt': '二选题也能问——牌会讲它说明了什么，不只替你判好坏。',
  concrete: '别问「去哪」「几点」「买哪个」——问这件事你该看重什么。',
  taboo: '这件事塔罗不下判断。想继续，就只问你自己这一侧。',
  crisis: '这句我先停一下。你现在需要的是能说话的人，不是牌。',
  cooldown: '同一件事，先让它沉淀——过一会儿再问，牌义才听得清。',
};

const WHO = [
  { id: 'self' as const, label: '替自己', note: '顺转 · 牌面朝你' },
  { id: 'other' as const, label: '替他人', note: '逆转 · 牌面朝对方' },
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
  const [verdictReason, setVerdictReason] = useState<string | null>(null);
  const [sealing, setSealing] = useState(false);
  const [tips, setTips] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [improving, setImproving] = useState(false);
  const setTutorialOpen = useTarotStore((s) => s.setTutorialOpen);
  const setSettingsOpen = useTarotStore((s) => s.setSettingsOpen);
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
    setNotice(null);
    const text = value.trim();
    if (countCjk(text) < QUESTION_MIN_CJK) {
      setTips([]);
      return;
    }
    if (validateQuestion(text).ok) {
      setTips([]);
      return;
    }
    const local = rewriteYesNo(text) ?? rewriteConcrete(text);
    setTips(local ? [local] : []);
  }, [value, open]);

  /** 「问题这样问说不定更好」：用户主动点，才去问后端要改写建议。 */
  const improveAsk = useCallback(() => {
    const key = value.trim();
    if (!key || improving) return;
    setImproving(true);
    const local = rewriteYesNo(key) ?? rewriteConcrete(key);
    void requestSuggestions(key).then((remote) => {
      const merged = [...(local ? [local] : []), ...remote].filter(
        (t, i, arr) => arr.indexOf(t) === i,
      );
      if (merged.length === 0) {
        // 原句已经够清楚：不给建议条，只留一行
        setHintText(HINT_DEFAULT);
        setNotice('这句已经够清楚了，直接落印。');
        setTips([]);
      } else {
        setHintText(HINT_DEFAULT);
        setNotice(null);
        setTips(merged.slice(0, 3));
      }
      setImproving(false);
    });
  }, [value, improving]);

  const submit = useCallback(() => {
    if (sealing) return; // 防重入：印章落下期间忽略连点
    const v = validateQuestion(value);
    // 是非题 / 二选一：只给可选建议，不再硬拦（牌会在解读里展开「怎么发展」）
    if (!v.ok && !isAdvisoryReason(v.reason)) {
      setVerdict(VERDICT_TEXT[v.reason ?? 'empty']);
      setVerdictReason(v.reason ?? 'empty');
      // 自伤这类话题不给「换个问法」，只留下停顿和求助提示
      if (v.reason === 'crisis') {
        setTips([]);
        return;
      }
      // 问法有问题：先给本地改写，再让后端补一条更像人会问的
      const key = value.trim();
      const local = rewriteYesNo(key) ?? rewriteConcrete(key);
      setTips(local ? [local] : []);
      if (key.length >= 4 && !tipsCache.current.has(key)) {
        void requestSuggestions(key).then((remote) => {
          tipsCache.current.set(key, remote);
          const merged = [...(local ? [local] : []), ...remote].filter(
            (t, i, arr) => arr.indexOf(t) === i,
          );
          if (merged.length === 0) {
            setNotice('这句已经够清楚了，直接落印。');
            setTips([]);
          } else {
            setNotice(null);
            setTips(merged.slice(0, 2));
          }
        });
      }
      return;
    }
    const key = value.trim();
    if (isWithinCooldown(key, lastAsked, COOLDOWN_MS)) {
      setVerdict(VERDICT_TEXT.cooldown);
      setVerdictReason('cooldown');
      return;
    }
    setTips([]);
    lastAsked[key] = Date.now();
    // 匿名统计：落印事件；仅在用户打开「问题用于改进解读」开关时上传问题原文
    void track('seal');
    void submitQuestion(key, readingFor);
    setVerdict(null);
    setVerdictReason(null);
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
      // 「仅正位」在洗牌开始前定下快照，整局一致（中途改设置不影响这一局）
      store.snapshotUprightOnly();
      store.resetDeck(true);
      store.setRitualStep('shuffle');
    }, 420);
  }, [value, setQuestion, sealing, readingFor]);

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
  const shownReason = verdict ? verdictReason : (liveVerdict && !liveVerdict.ok ? (liveVerdict.reason ?? null) : null);
  const crisis = shownReason === 'crisis';
  // 是非题 / 二选一只是「问法建议」，用更轻的提示色，不当作错误
  const advisoryHint = shownReason != null && isAdvisoryReason(shownReason);
  // 问题合格（或只是问法要改，不是禁忌/自伤）、且当前没有建议时，才给「主动求建议」的入口
  const canImprove =
    !sealing &&
    !crisis &&
    tips.length === 0 &&
    countCjk(value.trim()) >= QUESTION_MIN_CJK &&
    Boolean(
      liveVerdict?.ok ||
        liveVerdict?.reason === 'yes-no' ||
        liveVerdict?.reason === 'yes-no-alt' ||
        liveVerdict?.reason === 'concrete',
    );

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

          <button
            type="button"
            className={styles.paperSettings}
            onClick={() => setSettingsOpen(true)}
            aria-label="设置"
          >
            ✦ 设置
          </button>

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

          <p
            className={
              shownVerdict
                ? advisoryHint
                  ? styles.verdictHint
                  : styles.verdict
                : styles.verdictEmpty
            }
            role="status"
          >
            {shownVerdict ?? '\u00a0'}
          </p>

          {crisis && (
            <p className={styles.crisisNote}>
              如果你此刻有伤害自己的念头，请拨打 12356 心理援助热线，或立刻联系身边一个能陪你的人。
            </p>
          )}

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

          {tips.length > 0 && !crisis && (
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
                    setNotice(null);
                  }}
                >
                  {tip}
                </button>
              ))}
            </div>
          )}

          {notice && !crisis && <p className={styles.noTips}>{notice}</p>}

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

          <div className={styles.paperLinks}>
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
          <p className={styles.footNote}>写了，落了印，就不再改。</p>
        </div>

        <div className={`${styles.rod} ${styles.rodBottom}`}>
          <span className={styles.rodCap} aria-hidden />
          <span className={`${styles.rodCap} ${styles.rodCapRight}`} aria-hidden />
        </div>
      </section>
    </div>
  );
}
