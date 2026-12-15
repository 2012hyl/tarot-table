import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { FULL_DECK } from '../logic/catalog';
import { createBackTexture } from '../tarot/CardBack';
import { drawFromPile, newShuffledPile } from '../logic/deck';
import type { DrawnCard } from '../logic/deck';
import { SPREADS } from '../logic/spreads';
import type { SpreadDef } from '../logic/spreads';
import type { CardDef } from '../types/tarot';
import './shuffle-demo.css';

/* ───────────────────────────
   独立演示：智谱 GLM 属性验证 + 手动洗牌（物理碰撞）
   ─────────────────────────── */

const DICT_MAJOR = '大阿卡纳 = 战略 / 主线任务 / 宏观决策（如升学、择业）';
const DICT_MINOR = '小阿卡纳 = 战术 / 日常执行 / 微观分析（如心情、短期计划）';

const ZHIPU_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';

function AttributeVerify(): JSX.Element {
  // 只接受当场输入：构建期密钥会被内联进公开 JS
  const [key, setKey] = useState('');
  const [cardId, setCardId] = useState<string>(FULL_DECK[0].id);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  const def: CardDef = FULL_DECK.find((c) => c.id === cardId) ?? FULL_DECK[0];

  const verify = async (): Promise<void> => {
    setError('');
    setResult('');
    const k = key.trim();
    if (!k) {
      setError('请先填入智谱 API Key（bigmodel.cn 免费额度）');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(ZHIPU_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${k}`,
        },
        body: JSON.stringify({
          model: 'glm-4-flash',
          temperature: 0.3,
          messages: [
            {
              role: 'system',
              content: '你是塔罗牌结构化助手。只返回四行：arcana: major|minor / level: 战略或战术 / element: … / note: 一句话作用。不要额外解释。',
            },
            {
              role: 'user',
              content: `${DICT_MAJOR}；${DICT_MINOR}。请判断这张牌的层级归属并给出作用：牌名 ${def.name}（${def.nameZh}），type=${def.type}${def.element ? `，element=${def.element}` : ''}`,
            },
          ],
        }),
      });
      if (!res.ok) {
        setError(`HTTP ${res.status}：${(await res.text()).slice(0, 200)}`);
        return;
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content ?? '（空返回）';
      setResult(content);
    } catch (e) {
      setError(`请求失败：${e instanceof Error ? e.message : String(e)}（浏览器跨域 CORS 若被拦，需经代理调用）`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="panel">
      <h2>① 属性验证 · 智谱 GLM（免费）</h2>
      <p className="muted">
        大阿卡纳=战略/主线/宏观（升学择业级）；小阿卡纳=战术/日常/微观（心情、短期计划级）。选一张牌，让 GLM 判定层级与作用。
      </p>
      <div className="row">
        <input
          type="password"
          className="key"
          placeholder="智谱 API Key（open.bigmodel.cn）"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
          {FULL_DECK.map((c) => (
            <option key={c.id} value={c.id}>
              {c.type === 'major' ? `【大】` : `【小】`} {c.nameZh} · {c.name}
            </option>
          ))}
        </select>
        <button onClick={verify} disabled={loading || !key.trim()}>
          {loading ? '验证中…' : '验证属性'}
        </button>
      </div>
      {error && <pre className="error">{error}</pre>}
      {result && <pre className="result">{result}</pre>}
      <p className="muted small">提示：若浏览器报 CORS 跨域错误，说明该接口拒绝浏览器直连，需要小代理转发——演示页会把原因原样显示。</p>
    </section>
  );
}

/* ── 手动洗牌：物理碰撞 ── */

const CARD_W = 92;
const CARD_H = 158;
const N = 10; // 演示用层数：够看出「一整副在洗」，又不至于散开时糊满屏幕

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hx: number;
  hy: number;
  rot: number;
  rv: number;
}

type Status = 'idle' | 'shuffling' | 'gathering' | 'settled';

export function ShuffleStage({
  done,
  transparent,
}: {
  /** done(strength)：洗牌结束，strength 0~1 是这轮搓洗的用力程度（决定翻面比例）。 */
  done?: (strength: number) => void;
  transparent?: boolean;
}): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [resetKey, setResetKey] = useState(0);
  const [endPile, setEndPile] = useState(false);
  const statusRef = useRef<Status>('idle');
  const endRef = useRef(false);
  endRef.current = endPile;

  const doneRef = useRef(done);
  doneRef.current = done;
  const strengthRef = useRef(0);
  useEffect(() => {
    if (status === 'settled') {
      const t = window.setTimeout(() => doneRef.current?.(strengthRef.current), 750);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [status]);

  const applyStatus = (s: Status): void => {
    if (statusRef.current === s) return;
    statusRef.current = s;
    setStatus(s);
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let app: Application | null = null;

    // 让画布随宿主铺满（全屏洗牌）：测量容器实际尺寸再建画布 → 与 CSS 尺寸 1:1，避免手机上被横向压扁
    const measure = (): { w: number; h: number } => {
      const r = host.getBoundingClientRect();
      return {
        w: Math.max(320, Math.floor(r.width)),
        h: Math.max(320, Math.floor(r.height)),
      };
    };
    let W = 900;
    let H = 420;

    void (async () => {
      const m = measure();
      W = m.w;
      H = m.h;
      app = new Application();
      await app.init({
        width: W,
        height: H,
        background: transparent ? 0x000000 : 0x171310,
        backgroundAlpha: transparent ? 0 : 1,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });
      if (disposed) {
        app.destroy(true, { children: true, texture: false });
        return;
      }
      host.appendChild(app.canvas);
      app.canvas.style.width = '100%';
      app.canvas.style.height = '100%';
      host.style.overflow = 'hidden';

      const stage = app.stage;
      stage.sortableChildren = true;

      // 牌背实体（归位目标 = 同一个堆心：结束后聚成一叠）
      const bodies: Body[] = [];
      const sprites: Sprite[] = [];
      const back = createBackTexture();
      const cx = W / 2;
      const cy = H * 0.48;

      for (let i = 0; i < N; i++) {
        // 仅 ±1px 的微观错位（视觉上仍是一叠）
        const hx = cx + Math.sin(i * 1.31) * 1.4;
        const hy = cy + Math.cos(i * 0.71) * 1.3;
        bodies.push({ x: hx, y: hy, vx: 0, vy: 0, hx, hy, rot: 0, rv: 0 });
        const s = new Sprite(back);
        s.anchor.set(0.5);
        s.width = CARD_W;
        s.height = CARD_H;
        s.x = hx;
        s.y = hy;
        s.zIndex = i;
        sprites.push(s);
        stage.addChild(s);
      }

      // 指针
      let dragging = false;
      let px = 0;
      let py = 0;
      let pvx = 0;
      let pvy = 0;
      let lastT = performance.now();
      let lastMoveAt = 0;
      let gathering = false;
      let releaseAt = 0;
      // 搓洗幅度累计：总滑过分米数 → 洗牌强度（0~1）
      let travel = 0;

      const onDown = (e: PointerEvent): void => {
        const rect = app!.canvas.getBoundingClientRect();
        const scaleX = W / rect.width;
        px = (e.clientX - rect.left) * scaleX;
        py = (e.clientY - rect.top) * scaleX;
        pvx = 0;
        pvy = 0;
        dragging = true;
        gathering = false;
        lastT = performance.now();
        lastMoveAt = lastT;
        cv.style.cursor = 'grabbing';
        try {
          app!.canvas.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      };

      const onMove = (e: PointerEvent): void => {
        if (!dragging) return;
        const rect = app!.canvas.getBoundingClientRect();
        const scaleX = W / rect.width;
        const now = performance.now();
        const dt = Math.max((now - lastT) / 1000, 0.001);
        lastT = now;
        lastMoveAt = now;
        const nx = (e.clientX - rect.left) * scaleX;
        const ny = (e.clientY - rect.top) * scaleX;
        pvx = Math.max(-1400, Math.min(1400, (nx - px) / dt));
        pvy = Math.max(-1400, Math.min(1400, (ny - py) / dt));
        travel += Math.hypot(nx - px, ny - py);
        px = nx;
        py = ny;

        applyStatus('shuffling');
        // 施力在固定子步里逐帧做，这里只记录指针位置与速度
      };

      const onUp = (): void => {
        dragging = false;
        pvx = 0;
        pvy = 0;
        cv.style.cursor = 'grab';
        // 松手即进入收敛（前提：确实洗过）
        if (statusRef.current === 'shuffling') {
          gathering = true;
          releaseAt = performance.now();
        }
      };

      const cv = app.canvas;
      cv.addEventListener('pointerdown', onDown);
      cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp);
      cv.addEventListener('pointercancel', onUp);
      cv.style.touchAction = 'none';
      cv.style.cursor = 'grab';

      // 固定子步：帧率高低都走同一套物理，观感更稳
      const STEP = 1 / 120;
      let acc = 0;
      let smVx = 0;
      let smVy = 0;

      const stepPhysics = (dt: number): void => {
        const now = performance.now();
        // 指针速度低通，事件间隔的抖动不直接打进牌里
        smVx += (pvx - smVx) * Math.min(1, dt * 14);
        smVy += (pvy - smVy) * Math.min(1, dt * 14);
        const activePointer = dragging && now - lastMoveAt < 180;
        const gatherNow = gathering && !dragging && now - releaseAt > 130;

        // 指针搅动：逐帧持续施力，不依赖 pointermove 事件频率
        if (activePointer) {
          for (let i = 0; i < N; i += 1) {
            const b = bodies[i];
            const dx = b.x - px;
            const dy = b.y - py;
            const d = Math.hypot(dx, dy);
            const R = 132;
            if (d >= R || d < 0.001) continue;
            const k = (1 - d / R) ** 2;
            b.vx += ((dx / d) * 260 * k + smVx * 0.16 * k) * dt;
            b.vy += ((dy / d) * 260 * k + smVy * 0.16 * k) * dt;
          }
        }

        // 牌与牌：软斥力，只推开、不瞬移
        for (let i = 0; i < N; i += 1) {
          for (let j = i + 1; j < N; j += 1) {
            const a = bodies[i];
            const b = bodies[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = Math.hypot(dx, dy);
            const minD = CARD_W * 0.72;
            if (d >= minD || d <= 0.001) continue;
            const push = ((minD - d) / minD) ** 2 * 520 * dt;
            const ax = (dx / d) * push;
            const ay = (dy / d) * push;
            a.vx -= ax;
            a.vy -= ay;
            b.vx += ax;
            b.vy += ay;
          }
        }

        const limX = Math.min(W * 0.28, 250);
        const limY = Math.min(H * 0.18, 170);
        let maxSpeed = 0;
        let maxHome = 0;
        for (let i = 0; i < N; i += 1) {
          const b = bodies[i];
          if (gatherNow) {
            // 临界阻尼弹簧：无过冲、不瞬移
            const k = 24;
            const c = 9.8;
            b.vx += ((b.hx - b.x) * k - b.vx * c) * dt;
            b.vy += ((b.hy - b.y) * k - b.vy * c) * dt;
          } else {
            const damp = Math.exp(-1.9 * dt);
            b.vx *= damp;
            b.vy *= damp;
          }

          // 软边界：越界只给回推力，不硬夹位置
          if (b.x < cx - limX) b.vx += (cx - limX - b.x) * 40 * dt;
          if (b.x > cx + limX) b.vx += (cx + limX - b.x) * 40 * dt;
          if (b.y < cy - limY) b.vy += (cy - limY - b.y) * 40 * dt;
          if (b.y > cy + limY) b.vy += (cy + limY - b.y) * 40 * dt;

          const sp = Math.hypot(b.vx, b.vy);
          if (sp > 420) {
            b.vx *= 420 / sp;
            b.vy *= 420 / sp;
          }
          b.x += b.vx * dt;
          b.y += b.vy * dt;

          // 轻微随速度倾斜，让牌像被推着走
          const targetRot = gatherNow ? 0 : Math.max(-0.28, Math.min(0.28, b.vx * 0.0008));
          b.rv += ((targetRot - b.rot) * 90 - b.rv * 12) * dt;
          b.rot += b.rv * dt;

          maxSpeed = Math.max(maxSpeed, sp);
          maxHome = Math.max(maxHome, Math.hypot(b.hx - b.x, b.hy - b.y));
        }

        // 收敛：到位且停稳才收束，不会半途突兀跳回
        if (gatherNow) {
          if (maxHome < 1.2 && maxSpeed < 40) {
            for (let i = 0; i < N; i += 1) {
              const b = bodies[i];
              b.x = b.hx;
              b.y = b.hy;
              b.vx = 0;
              b.vy = 0;
              b.rot = 0;
              b.rv = 0;
            }
            gathering = false;
            strengthRef.current = Math.max(0, Math.min(1, travel / 2400));
            applyStatus('settled');
          } else {
            applyStatus('gathering');
          }
        }
      };

      app.ticker.add((ticker) => {
        // 点了「结束」且未在拖拽 → 进入收敛
        if (endRef.current && !dragging && !gathering && statusRef.current !== 'settled') {
          gathering = true;
          releaseAt = performance.now();
        }
        acc += Math.min(ticker.deltaMS / 1000, 0.05);
        let steps = 0;
        while (acc >= STEP && steps < 5) {
          stepPhysics(STEP);
          acc -= STEP;
          steps += 1;
        }
        for (let i = 0; i < N; i += 1) {
          const b = bodies[i];
          const s = sprites[i];
          s.x = b.x;
          s.y = b.y;
          s.rotation = b.rot;
          s.zIndex = 1 + b.y;
        }
      });
    })();

    return () => {
      disposed = true;
      app?.destroy(true, { children: true, texture: false });
      app = null;
    };
  }, [resetKey]);

  const label: Record<Status, string> = {
    idle: '请滑动牌堆洗牌',
    shuffling: '继续滑动… 牌在互相避让',
    gathering: '停手了——牌正缓缓聚拢归堆',
    settled: '洗好了 · 已聚成一叠',
  };

  const onEnd = (): void => {
    setEndPile(true);
    if (statusRef.current !== 'settled') applyStatus('gathering');
  };

  const onReset = (): void => {
    setEndPile(false);
    setResetKey((k) => k + 1);
    applyStatus('idle');
  };

  return (
    <section className="panel">
      <h2>② 手动洗牌 · 物理碰撞（滑动 → 斥力避让 → 惯性 → 聚拢归堆）</h2>
      <div className="shuffleHead">
        <span className={`pill ${status}`}>{label[status]}</span>
      </div>
      <div ref={hostRef} className="canvasBox" />
      <div className="shuffleFoot">
        <button className="primary" onClick={onEnd} disabled={status === 'settled'}>
          结束 · 聚成一叠
        </button>
        <button onClick={onReset}>重新洗牌</button>
      </div>
      <p className="muted small">在牌堆上左右快速滑动：手经过的牌被拨开并互相避让；按「结束」或停手片刻，牌会聚拢回成一叠。</p>
    </section>
  );
}

/* ── 切牌：二分(拖拽+旋转) / 三分(倒三角+手动选叠序+聚拢+旋转) ── */

let clickCtx: AudioContext | null = null;
function clickSfx(): void {
  try {
    if (!clickCtx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      clickCtx = new AC();
    }
    if (clickCtx.state === 'suspended') void clickCtx.resume();
    const o = clickCtx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(1600, clickCtx.currentTime);
    o.frequency.exponentialRampToValueAtTime(500, clickCtx.currentTime + 0.08);
    const g = clickCtx.createGain();
    g.gain.setValueAtTime(0.0001, clickCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.05, clickCtx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, clickCtx.currentTime + 0.12);
    o.connect(g).connect(clickCtx.destination);
    o.start();
    o.stop(clickCtx.currentTime + 0.14);
  } catch {
    /* ignore */
  }
}

type CutPhase = 'idle' | 'drag' | 'hover' | 'merge' | 'back' | 'rotate' | 'choose' | 'gather' | 'done';

export function CutStage({ done }: { done?: () => void }): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'two' | 'three'>('two');
  const [msg, setMsg] = useState('把牌堆的上半部分向下拖，切开');
  const [resetKey, setResetKey] = useState(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const doneRef = useRef(done);
  doneRef.current = done;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let app: Application | null = null;

    // 切牌全屏：按宿主实际尺寸建画布（与 CSS 1:1，手机竖屏不压缩）
    const measureC = (): { w: number; h: number } => {
      const r = host.getBoundingClientRect();
      return { w: Math.max(320, Math.floor(r.width)), h: Math.max(320, Math.floor(r.height)) };
    };
    let W = 900;
    let H = 456;
    const CARD_W = 54;
    const CARD_H = 94;
    const N = 12;
    let cx = 450;
    let cy = 237;

    void (async () => {
      const m = measureC();
      W = m.w;
      H = m.h;
      cx = W / 2;
      cy = H * 0.52;
      app = new Application();
      await app.init({
        width: W,
        height: H,
        background: 0x171310,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });
      if (disposed) {
        app.destroy(true, { children: true, texture: false });
        return;
      }
      host.appendChild(app.canvas);
      app.canvas.style.width = '100%';
      app.canvas.style.height = '100%';
      host.style.overflow = 'hidden';

      const stage = app.stage;
      stage.sortableChildren = true;
      const deck = new Container();
      deck.sortableChildren = true;
      // 旋转绕「堆心」而非画布原点：pivot/position 都设为中心，避免 90° 后飞出屏幕
      deck.pivot.set(cx, cy);
      deck.position.set(cx, cy);
      stage.addChild(deck);
      // 手柄触发不到内部，用一段指示线（归到 stage，避免被 pivot 偏移）
      const line = new Graphics();
      stage.addChild(line);
      line.zIndex = 9999;

      const back = createBackTexture();
      // 每张牌记录归属组：two 时 0=下 1=上；three 时 slot:0/1/2
      const cards: Array<{ s: Sprite; hmx: number; hmy: number; slot: number }> = [];
      const HOME = (i: number) => ({ x: cx, y: cy + (i - (N - 1) / 2) * 1.1 });
      for (let i = 0; i < N; i++) {
        const s = new Sprite(back);
        s.anchor.set(0.5);
        s.width = CARD_W;
        s.height = CARD_H;
        s.zIndex = i;
        const h = HOME(i);
        s.x = h.x;
        s.y = h.y;
        deck.addChild(s);
        cards.push({ s, hmx: h.x, hmy: h.y, slot: 0 });
      }

      // 三分斜阶梯（倒三角）槽位
      const SLOTS = [
        { x: cx - 130, y: cy - 40 },
        { x: cx + 130, y: cy - 40 },
        { x: cx, y: cy + 70 },
      ];

      let phase: CutPhase = 'idle';
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let offX = 0;
      let offY = 0;
      let phaseT0 = 0;
      let chosen: number[] = [];
      let hoverTimerDone = false;
      let splitDone = 0; // 三分：已亲手切出的摞数

      const topK = Math.ceil(N / 2);
      const third = Math.floor(N / 3);
      const isTop = (i: number): boolean => i < topK;
      const threshold = 0.28 * CARD_H; // 最小切分行程（防误触）
      // 每张牌的基准位（中心堆叠）；三分后已摆放的牌 would 吸附到槽位
      const homes = cards.map((_c, i) => HOME(i));
      // placements[i]：三分中该牌已摆到哪个槽（-1 = 仍在中心）
      const placements = cards.map(() => -1);

      let movingA = 0;
      let movingB = 0; // 三分：本次拖动的下标区间

      const setCards = (): void => {
        for (let i = 0; i < N; i++) {
          const c = cards[i];
          const h = homes[i];
          let tx = h.x;
          let ty = h.y;
          if (modeRef.current === 'three') {
            const z = placements[i];
            if (z >= 0) {
              const s = SLOTS[z];
              tx = s.x;
              ty = s.y;
            }
          } else if (isTop(i)) {
            // 二分：上半叠整体随拖动移动（任意方向）
            tx = h.x + offX;
            ty = h.y + offY;
          }
          if (modeRef.current === 'three' && i >= movingA && i < movingB) {
            tx += offX;
            ty += offY;
          }
          c.s.x = tx;
          c.s.y = ty;
        }
      };

      const resetDeck = (): void => {
        phase = 'idle';
        offX = 0;
        offY = 0;
        chosen = [];
        hoverTimerDone = false;
        splitDone = 0;
        movingA = 0;
        movingB = 0;
        for (let i = 0; i < N; i++) {
          cards[i].s.x = homes[i].x;
          cards[i].s.y = homes[i].y;
          placements[i] = -1;
          cards[i].slot = modeRef.current === 'two' ? (isTop(i) ? 1 : 0) : -1;
        }
        deck.rotation = 0;
        line.clear();
        deck.scale.set(1);
      };
      resetDeck();

      const onDown = (e: PointerEvent): void => {
        const rect = app!.canvas.getBoundingClientRect();
        const sx = (e.clientX - rect.left) * (W / rect.width);
        const sy = (e.clientY - rect.top) * (W / rect.width);

        if (modeRef.current === 'two') {
          if (Math.hypot(sx - cx, sy - cy) > 150) return;
          dragging = true;
          startX = sx;
          startY = sy;
          offX = 0;
          offY = 0;
          phase = 'drag';
          try {
            app!.canvas.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        } else if (phase === 'choose') {
          // 三分：点选叠放顺序（从下到上）
          let hit = -1;
          SLOTS.forEach((t, idx) => {
            if (Math.hypot(sx - t.x, sy - t.y) < CARD_H * 0.7) hit = idx;
          });
          if (hit >= 0 && !chosen.includes(hit)) {
            chosen.push(hit);
            clickSfx();
            setMsg(`已选第 ${chosen.length} 摞 · 还剩 ${3 - chosen.length} 摞（从下往上叠）`);
            if (chosen.length === 3) {
              phase = 'gather';
              phaseT0 = performance.now();
              setMsg('三摞正向中心聚拢…');
            }
          }
        } else if (phase === 'idle' && splitDone < 3) {
          // 三分：亲手拖出一摞
          dragging = true;
          startX = sx;
          startY = sy;
          offX = 0;
          offY = 0;
          movingA = Math.min(splitDone * third, N);
          movingB = Math.min((splitDone + 1) * third, N);
          phase = 'drag';
          setMsg(`第 ${splitDone + 1} 摞：拖到一处摆开（左/右/下方均可）`);
          try {
            app!.canvas.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
      };

      const onMove = (e: PointerEvent): void => {
        if (!dragging) return;
        const rect = app!.canvas.getBoundingClientRect();
        const sx = (e.clientX - rect.left) * (W / rect.width);
        const sy = (e.clientY - rect.top) * (W / rect.width);
        offX = sx - startX;
        offY = sy - startY;
        const cap = 220;
        offX = Math.max(-cap, Math.min(cap, offX));
        offY = Math.max(-cap, Math.min(cap, offY));
        setCards();
        // 超过阈值 → 切缝光亮
        if (Math.hypot(offX, offY) > threshold) {
          line.clear();
          line.rect(cx - 60, cy - 1, 120, 3);
          line.fill({ color: 0xe6c069, alpha: 0.7 });
          line.rect(cx - 60, cy + 3, 120, 16);
          line.fill({ color: 0x000000, alpha: 0.3 });
        } else {
          line.clear();
        }
      };

      const onUp = (): void => {
        if (!dragging) return;
        dragging = false;
        const travel = Math.hypot(offX, offY);

        if (modeRef.current === 'two') {
          if (travel > threshold) {
            // 二分确认：悬停 0.3s 后叠回（automatic merge 在 ticker）
            phase = 'hover';
            phaseT0 = performance.now();
            hoverTimerDone = false;
          } else {
            phase = 'back';
            phaseT0 = performance.now();
          }
        } else {
          // 三分
          if (travel > threshold && splitDone < 3) {
            // 该摞落到对应槽：按拖动方向选槽（左→0 右→1 下→2，否则就近）
            setMsg('已摆好第 ' + (splitDone + 1) + ' 摞');
            const z = Math.abs(offX) > Math.abs(offY) ? (offX < 0 ? 0 : 1) : 2;
            for (let i = movingA; i < movingB; i++) placements[i] = z;
            splitDone++;
            offX = 0;
            offY = 0;
            setCards();
            if (splitDone === 3) {
              phase = 'choose';
              setMsg('三分齐了：请按「从下到上」点选三摞的叠放顺序');
            } else {
              // 关键：phase 复位为 idle，允许下一次亲手拖动分第二/三摞
              phase = 'idle';
              setMsg(`第 ${splitDone + 1} 摞：拖到一处摆开（左/右/下方均可）`);
            }
          } else {
            // 未达阈值回弹，并把 phase 复位，允许重试
            offX = 0;
            offY = 0;
            setCards();
            phase = 'idle';
            setMsg(`第 ${splitDone + 1} 摞：拖到一处摆开（左/右/下方均可）`);
          }
        }
      };

      const cv = app.canvas;
      cv.addEventListener('pointerdown', onDown);
      cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp);
      cv.addEventListener('pointercancel', onUp);
      cv.style.touchAction = 'none';
      cv.style.cursor = 'grab';

      const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);
      const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

      app.ticker.add((_ticker) => {
        const now = performance.now();
        if (phase === 'hover') {
          // 悬停 0.3s → 叠回
          if (!hoverTimerDone && now - phaseT0 > 300) {
            hoverTimerDone = true;
            clickSfx();
            phase = 'merge';
            phaseT0 = now;
          }
        } else if (phase === 'merge') {
          const t = Math.min((now - phaseT0) / 300, 1);
          const e = easeInOut(t);
          const k = 1 - e;
          const bounce = Math.abs(Math.sin(e * Math.PI * 1.2)) * (1 - e) * 24;
          const oldOY = offY;
          offX = offX * k;
          offY = offY * k + (oldOY !== 0 ? bounce * Math.sign(oldOY) : 0);
          setCards();
          if (t >= 1) {
            offX = 0;
            offY = 0;
            setCards();
            phase = 'rotate';
            phaseT0 = now;
            setMsg('叠好 —— 顺时针旋转 90°');
          }
        } else if (phase === 'rotate') {
          const t = Math.min((now - phaseT0) / 650, 1);
          deck.rotation = easeOut(t) * (Math.PI / 2);
          if (t >= 1) {
            phase = 'done';
            setMsg('切牌完成 · 已顺时针旋转 90°（为自己占卜）');
            doneRef.current?.();
          }
        } else if (phase === 'gather') {
          const t = Math.min((now - phaseT0) / 600, 1);
          const e = easeInOut(t);
          for (let i = 0; i < N; i++) {
            const c = cards[i];
            const h = homes[i];
            const from = placements[i] >= 0 ? SLOTS[placements[i]] : h;
            c.s.x = from.x + (h.x - from.x) * e;
            c.s.y = from.y + (h.y - from.y) * e;
          }
          if (t >= 1) {
            for (let i = 0; i < N; i++) {
              placements[i] = -1;
              cards[i].s.x = homes[i].x;
              cards[i].s.y = homes[i].y;
            }
            phase = 'rotate';
            phaseT0 = now;
            setMsg('聚拢完成 —— 顺时针旋转 90°');
          }
        } else if (phase === 'back') {
          const t = Math.min((now - phaseT0) / 240, 1);
          offX = (1 - easeInOut(t)) * offX;
          offY = (1 - easeInOut(t)) * offY;
          setCards();
          if (t >= 1) {
            offX = 0;
            offY = 0;
            setCards();
            line.clear();
            phase = 'idle';
          }
        } else if (phase === 'drag') {
          // 已由 onMove 处理
        }
      });

      return () => {
        disposed = true;
        app?.destroy(true, { children: true, texture: false });
        app = null;
      };
    })();

    return () => {
      disposed = true;
      app?.destroy(true, { children: true, texture: false });
      app = null;
    };
  }, [resetKey]);

  const modeLabel: Record<'two' | 'three', string> = {
    two: '二分切牌（拖拽 / 是一刀两断）',
    three: '三分切牌（身心灵 / 倒三角 + 手动叠序）',
  };

  return (
    <section className="panel">
      <h2>③ 切牌 · {modeLabel[mode]}</h2>
      <div className="shuffleHead">
        <span className="pill">{msg}</span>
      </div>
      <div className="row">
        <label className="modeToggle">
          <input
            type="radio"
            name="cutmode"
            checked={mode === 'two'}
            onChange={() => {
              setMode('two');
              setMsg('二分：按住牌堆沿任意方向拖开（左/右/上/下均可），超过阈值见切缝光亮，松手叠回');
              setResetKey((k) => k + 1);
            }}
          />
          二分
        </label>
        <label className="modeToggle">
          <input
            type="radio"
            name="cutmode"
            checked={mode === 'three'}
            onChange={() => {
              setMode('three');
              setMsg('三分：亲手拖 3 次，把牌分别摆到左 / 右 / 下三个位置 → 再按从下到上点选叠放顺序');
              setResetKey((k) => k + 1);
            }}
          />
          三分
        </label>
        <button
          onClick={() => {
            setResetKey((k) => k + 1);
          }}
        >
          重置
        </button>
      </div>
      <div ref={hostRef} className="canvasBox" />
      <p className="muted small">
        二分：按住牌堆任意方向拖开 → 超过阈值见切缝光亮 → 松手：悬停 0.3s → 啪嗒+回弹叠回 → 整体 ease-out
        旋转 90°（绕堆心，不再飞出屏幕）。（拖不够 → 回弹还原，不旋转）。
        <br />
        三分：你真的亲手拖 3 次，把三摞分别摆到左 / 右 / 下 → 再按「从下到上」点选叠放顺序（顺序即潜意识排序，
        绝不随机）→ 三摞向中心聚拢 → 再旋转 90°。没有自动摆摞的按钮，一切由你完成。
      </p>
    </section>
  );
}

/* ── 抽牌 · 摆阵 · 翻牌（规则前置：先定问题+牌阵，再抽牌） ── */

const SUIT_DOT: Record<string, string> = {
  wands: '#b0563a',
  cups: '#3a5f8a',
  swords: '#7a848c',
  pentacles: '#5a7648',
  major: '#c6a15b',
};

export function DrawStage({ finish }: { finish?: (summary: string[]) => void }): JSX.Element {
  const [spreadId, setSpreadId] = useState<string>(SPREADS[0].id);
  const [drawn, setDrawn] = useState<DrawnCard[]>([]);
  const [revealed, setRevealed] = useState<boolean[]>([]);
  const [step, setStep] = useState<'choose' | 'layout' | 'flipped'>('choose');

  const spread: SpreadDef = SPREADS.find((s) => s.id === spreadId) ?? SPREADS[0];
  const byDraw = [...spread.positions].sort((a, b) => a.drawOrder - b.drawOrder);
  const byRead = [...spread.positions].sort((a, b) => a.readOrder - b.readOrder);

  const toSummary = (): string[] =>
    byDraw.slice(0, drawn.length).map((_, i) => `${drawn[i].def.nameZh ?? drawn[i].def.name}（${drawn[i].reversed ? '逆' : '正'}位）`);

  const start = (): void => {
    // 规则：先确定牌阵 → 再从洗好的牌序抽对应张数（不重复、不可换）
    const pile = newShuffledPile();
    const { drawn: d } = drawFromPile(pile, spread.size);
    setDrawn(d);
    setRevealed(new Array(spread.size).fill(false));
    setStep('layout');
  };

  const flip = (idx: number): void => setRevealed((r) => r.map((v, i) => (i === idx ? true : v)));
  const revealAll = (): void => setRevealed(new Array(spread.size).fill(true));
  const reset = (): void => {
    setDrawn([]);
    setRevealed([]);
    setStep('choose');
  };

  const slotFill = (id: string): { card: DrawnCard; idx: number } | null => {
    const idx = byDraw.findIndex((p) => p.id === id);
    if (idx < 0 || idx >= drawn.length) return null;
    return { card: drawn[idx], idx };
  };

  return (
    <section className="panel">
      <h2>④ 抽牌 · 摆阵 · 翻牌（先定问题与牌阵 → 抽牌 → 摆位 → 左右翻开）</h2>

      {/* 规则前置：选牌阵（问题已在上一步设念确认） */}
      <div className="spreadPick">
        {SPREADS.map((s) => (
          <label key={s.id} className={s.id === spread.id ? 'active' : ''}>
            <input type="radio" name="spread" checked={s.id === spread.id} onChange={() => setSpreadId(s.id)} />
            {s.name}（{s.size}）
          </label>
        ))}
      </div>
      <p className="muted small">{spread.description} · 抽取序 / 解读序分开编排，摆牌用抽取序，读牌用解读序。</p>

      <div className="row">
        {step === 'choose' ? (
          <button className="primary" onClick={start}>
            确定牌阵 · 开始抽牌（{spread.size} 张）
          </button>
        ) : (
          <>
            <button onClick={revealAll}>全部翻开</button>
            <button onClick={reset}>重新选阵</button>
            <button className="primary" onClick={() => finish?.(toSummary())} disabled={drawn.length === 0}>
              完成 · 看解读
            </button>
            <span className="pill">已抽 {drawn.length} 张 · 按位置摆好</span>
          </>
        )}
      </div>

      {step !== 'choose' && (
        <>
          <div className="orderLine">
            <span className="k">抽取序</span>
            <code>{byDraw.map((p, i) => `${i + 1}:${p.label}`).join('  →  ')}</code>
          </div>
          <div className="orderLine">
            <span className="k">解读序</span>
            <code>{byRead.map((p, i) => `${i + 1}:${p.label}`).join('  →  ')}</code>
          </div>

          <div className="board dark">
            {spread.positions.map((p) => {
              const f = slotFill(p.id);
              const idx = f ? f.idx : -1;
              const isFace = f && revealed[idx];
              return (
                <div
                  key={p.id}
                  className={`dfSlot ${p.horizontal ? 'h' : ''}`}
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                  title={`${p.label}：${p.meaning}`}
                >
                  {f ? (
                    <button type="button" className="dfCard" onClick={() => flip(idx)}>
                      {isFace ? (
                        <span className={`dfFace ${f.card.reversed ? 'rev' : ''}`}>
                          <b>{f.card.def.nameZh}</b>
                          <small>{f.card.def.name}</small>
                          <em>{f.card.reversed ? '逆位' : '正位'}</em>
                        </span>
                      ) : (
                        <span className="dfBack">
                          <i style={{ color: SUIT_DOT[f.card.def.suit] ?? '#c6a15b' }} />
                        </span>
                      )}
                    </button>
                  ) : (
                    <span className="dfEmpty">{p.label}</span>
                  )}
                  <span className="slotNo">{idx + 1}</span>
                </div>
              );
            })}
          </div>
          <p className="muted small">点牌卡左右翻开（对应"左右翻开不改变正逆位"）；摆位用抽取序，读牌走解读序；抽牌凭直觉、不换牌。</p>
        </>
      )}
    </section>
  );
}

function DemoApp(): JSX.Element {
  return (
    <div className="page">
      <h1 className="title">
        洗牌 / 切牌 · 属性验证
        <span className="hint">独立演示（未接入主流程）</span>
      </h1>
      <AttributeVerify />
      <ShuffleStage />
      <CutStage />
      <DrawStage />
    </div>
  );
}

// 仅「演示页 URL」才自行挂载；被主站当作组件 import 时不做任何副作用
if (window.location.pathname.includes('shuffle-demo')) {
  const root = document.getElementById('root');
  if (root) {
    // 延迟到 React 可用后挂载，避免与主站同时抢 #root
    setTimeout(() => createRoot(root).render(<DemoApp />), 0);
  }
}
