import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './CandleOpening.module.css';
import { useTarotStore } from '../store/tarotStore';
import * as sound from '../lib/sound';
import { motionMs } from '../lib/motion';

const LIT_KEY = 'nightTarot.lit';

/** 开场节奏：首访完整走一遍，回访走短版；减少动态效果时统一压短。 */
const OPENING_TIMING = {
  first: { startDelay: 700, charge: 1100, leave: 1200, table: 2000, settle: 1600 },
  returning: { startDelay: 200, charge: 480, leave: 650, table: 1200, settle: 160 },
} as const;

/** 会话级：一支蜡烛的随机暖调（daily seed → 今天「恰好是这一支」）。 */
function waxTint(): string {
  const d = new Date();
  const seed = d.getFullYear() * 1000 + (d.getMonth() + 1) * 40 + d.getDate();
  const palette = ['rgba(255,196,120,0.10)', 'rgba(224,200,170,0.10)', 'rgba(255,208,150,0.09)', 'rgba(214,192,168,0.10)'];
  return palette[seed % palette.length];
}

/** 按时段给环境一层极淡的冷暖底（早晨偏冷、深夜更深）。 */
function hourTint(): { cls: string } {
  const h = new Date().getHours();
  if (h >= 6 && h < 9) return { cls: styles.tintDawn };
  if (h >= 9 && h < 17) return { cls: styles.tintDay };
  if (h >= 17 && h < 20) return { cls: styles.tintDusk };
  return { cls: styles.tintNight };
}

const DUST = Array.from({ length: 10 }, (_, i) => ({
  id: i,
  left: 8 + ((i * 47) % 84),
  delay: (i * 0.9) % 8,
  dur: 9 + (i % 6) * 2,
  size: 1.3 + (i % 3) * 0.7,
}));

export function CandleOpening(): JSX.Element | null {
  const phase = useTarotStore((s) => s.phase);
  const setPhase = useTarotStore((s) => s.setPhase);

  const [charging, setCharging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [lit, setLit] = useState(false);
  const [leave, setLeave] = useState(false);
  // muted 表示「已静音」：初值取反，图标与 aria 才和实际状态一致
  const [muted, setMuted] = useState(!sound.isSoundEnabled());
  // 旧客：上次点燃过 → 蜡烛呈「刚熄灭、留余温」的延续感，而非一支全新蜡烛
  const [returning] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem(LIT_KEY) === '1');
  // 首访建立镜头：宽视角 → 缓慢聚焦到蜡烛（重复到访时更短）
  const [settled, setSettled] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const chargingRef = useRef(false);
  const startRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const doneRef = useRef(false);

  const timing = returning ? OPENING_TIMING.returning : OPENING_TIMING.first;
  const chargeMs = motionMs(timing.charge);

  const stopCharge = useCallback(() => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    timerRef.current = null;
    rafRef.current = null;
  }, []);

  const loop = useCallback(() => {
    if (!chargingRef.current || doneRef.current) return;
    const now = performance.now();
    const p = Math.min((now - startRef.current) / chargeMs, 1);
    stageRef.current?.style.setProperty('--charge', p.toFixed(3));
    if (p >= 1) return;
    rafRef.current = requestAnimationFrame(loop);
  }, [chargeMs]);

  const ignite = useCallback(() => {
    doneRef.current = true;
    chargingRef.current = false;
    setLit(true);
    setCharging(false);
    try {
      localStorage.setItem(LIT_KEY, '1');
    } catch {
      /* ignore */
    }
    stopCharge();
    sound.ignite();
    window.setTimeout(() => setLeave(true), motionMs(timing.leave));
    window.setTimeout(() => setPhase('table'), motionMs(timing.table));
  }, [setPhase, stopCharge, timing]);

  /** 无需手势：入场片刻后烛光自行聚拢、点燃。也可以点「跳过烛光」直接上桌。 */
  const beginCharge = useCallback(() => {
    if (doneRef.current || chargingRef.current) return;
    chargingRef.current = true;
    setCharging(true);
    startRef.current = performance.now();
    stageRef.current?.style.setProperty('--charge', '0');
    timerRef.current = window.setTimeout(ignite, chargeMs);
    rafRef.current = requestAnimationFrame(loop);
  }, [ignite, loop, chargeMs]);

  const toggleMute = useCallback(() => {
    const nextMuted = !muted;
    sound.setSoundEnabled(!nextMuted);
    setMuted(nextMuted);
  }, [muted]);

  // 首访：宽视角建立镜头 → 缓慢聚焦到蜡烛（重复到访只需短促过渡）
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), motionMs(timing.settle));
    return () => window.clearTimeout(t);
  }, [timing.settle]);

  // 不用手点：入场片刻后，烛光自行聚拢并点燃
  useEffect(() => {
    if (phase !== 'opening') return;
    const t = window.setTimeout(beginCharge, motionMs(timing.startDelay));
    return () => window.clearTimeout(t);
  }, [phase, beginCharge, timing.startDelay]);

  useEffect(() => () => stopCharge(), [stopCharge]);

  if (phase !== 'opening') return null;

  const tint = hourTint();
  const rootCls = [
    styles.root,
    lit ? styles.lit : '',
    leave ? styles.leave : '',
    charging ? styles.pressing : '',
    settled ? styles.settled : '',
    returning ? styles.returning : '',
  ]
    .filter(Boolean)
    .join(' ');
  const stageCls = [styles.stage, hovered ? styles.stageHover : ''].filter(Boolean).join(' ');

  const rootStyle = { ['--waxTint' as string]: waxTint() } as React.CSSProperties;

  return (
    <div className={rootCls} style={rootStyle}>
      {/* 背景叙事：书本/窗/木纹（可交互性 = 0，只提供空间密度） */}
      <div className={styles.bgScene} aria-hidden>
        <span className={styles.bgWood} />
        <span className={styles.bgBook} />
        <span className={styles.bgWindow} />
      </div>
      <span className={`${styles.tint} ${tint.cls}`} aria-hidden />
      <span className={styles.ambientBreath} aria-hidden />

      <div className={styles.dustLayer} aria-hidden>
        {DUST.map((d) => (
          <i
            key={d.id}
            className={styles.dust}
            style={{
              left: `${d.left}%`,
              width: d.size,
              height: d.size,
              animationDuration: `${d.dur}s`,
              animationDelay: `${d.delay}s`,
            }}
          />
        ))}
      </div>

      <header className={styles.topbar}>
        <span className={styles.productName}>深夜塔罗</span>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.skip}
            onClick={ignite}
            aria-label="跳过烛光，直接上桌"
          >
            跳过烛光 →
          </button>
          <button type="button" className={styles.mute} onClick={toggleMute} aria-label={muted ? '打开声音' : '静音'}>
            {muted ? '✕' : '◐'}
          </button>
        </div>
      </header>

      <div className={styles.layout}>
        <span className={styles.desk} aria-hidden />
        <div className={styles.stageWrap}>
          <div
            ref={stageRef}
            className={stageCls}
            onPointerEnter={() => setHovered(true)}
            onPointerOut={() => setHovered(false)}
          >
            <span className={styles.ambientGlow} aria-hidden />
            <span className={styles.glowPool} aria-hidden />
            <span className={styles.chargeRing} aria-hidden />
            <span className={styles.chargeGlow} aria-hidden />

            <span className={styles.candleRig}>
              <span className={styles.candle}>
                <span className={styles.candleShadow} aria-hidden />
                <svg className={styles.waxSvg} viewBox="0 0 120 240" aria-hidden>
                  <defs>
                    <linearGradient id="waxBody" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0" stopColor="#a97e4c" />
                      <stop offset="0.16" stopColor="#f6ead0" />
                      <stop offset="0.5" stopColor="#f1e2c2" />
                      <stop offset="0.84" stopColor="#dcc39a" />
                      <stop offset="1" stopColor="#bd9668" />
                    </linearGradient>
                    <radialGradient id="melt" cx="0.5" cy="0" r="1.2">
                      <stop offset="0" stopColor="#ffdc9a" stopOpacity="0.95" />
                      <stop offset="0.6" stopColor="#f7c57a" stopOpacity="0.28" />
                      <stop offset="1" stopColor="#f7c57a" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  {/* 略收腰的蜡体（更粗壮） */}
                  <path
                    d="M40 30 L40 210 Q40 224 60 224 Q80 224 80 210 L80 30 Q80 18 60 18 Q40 18 40 30 Z"
                    fill="url(#waxBody)"
                    className={styles.waxRect}
                  />
                  {/* 熔顶一圈 + 熔滴 */}
                  <ellipse cx="60" cy="22" rx="20" ry="7" fill="#f3e2c0" />
                  <path d="M50 42 q0 10 -4 10 q-4 0 -4 -10 z" fill="url(#waxBody)" opacity="0.95" />
                  <path d="M74 38 q0 12 -4 12 q-4 0 -4 -12 z" fill="url(#waxBody)" opacity="0.92" />
                  <path d="M44 60 q0 7 -3.4 7 q-3.4 0 -3.4 -7 z" fill="url(#waxBody)" opacity="0.88" />
                  <path d="M78 70 q0 10 -4 10 q-4 0 -4 -10 z" fill="url(#waxBody)" opacity="0.85" />
                  {/* 点燃后顶部蜡池发光 */}
                  <ellipse cx="60" cy="22" rx="20" ry="7" fill="url(#melt)" className={styles.waxMelt} />
                </svg>
                <span className={styles.waxTint} aria-hidden />
                <span className={styles.pool} aria-hidden />

                <span className={styles.wick} aria-hidden />
                <span className={styles.ember} aria-hidden />
                <span className={styles.smoke} aria-hidden />
                <span className={`${styles.flame} ${styles.flameA}`} aria-hidden>
                  <i className={styles.flameInner} />
                  <i className={styles.flameCore} />
                </span>
              </span>

              {/* 烛台：承托蜡体的杯 + 立柱 + 底座 */}
              <span className={styles.stand} aria-hidden>
                <i className={styles.standCup} />
                <i className={styles.standStem} />
                <i className={styles.standBase} />
              </span>
            </span>

            <span className={styles.hint}>
              {lit ? '' : charging ? '光 · 正在聚拢…' : '烛 · 静候自燃'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
