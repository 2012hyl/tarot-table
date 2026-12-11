import {
  Application,
  Assets,
  Container,
  FederatedPointerEvent,
  Sprite,
  TilingSprite,
  Texture,
} from 'pixi.js';
import { Deck } from './Deck';
import { TarotCard, SettleMode } from './TarotCard';
import { createBackTexture } from './CardBack';
import { createFaceTexture } from './CardFace';
import type { CardDef } from '../types/tarot';
import { FULL_DECK } from '../logic/catalog';
import { isReversed, newShuffledPile, cutTwo } from '../logic/deck';
import {
  createCandleGlowTexture,
  createContactShadowTexture,
  createDeckRingTexture,
  createMoonlightTexture,
  createNoiseTexture,
  createVignetteTexture,
} from './atmosphere';
import { useTarotStore } from '../store/tarotStore';
import { clamp, dist, lerp } from '../physics/vec2';

  /** 切牌后转向的吸附时长（ms）：松手后缓动到 ±90°。 */
const TURN_SNAP_MS = 260;

  /** 已有真实卡图可投放的牌（文件在 public/cards/，见该目录 README）。 */
const REAL_IMAGE_BY_NAME: Record<string, string> = {
  'The Fool': 'card-fool.jpg',
  'The Moon': 'card-moon.jpg',
  'Ace of Cups': 'card-ace-cups.jpg',
  'Knight of Wands': 'card-knight-wands.jpg',
};

/**
 * TarotTable：深夜牌桌场景。
 *
 * 职责：
 *  - 挂载 Pixi Application 与氛围层（丝绒底 / 烛光 / 月银 / 暗角 / 噪点）；
 *  - 管理牌堆与自由牌；
 *  - 拖拽判定：松手后「远」入揭示位，否则「回堆」；
 *  - 低频（仅状态转变时）向 store 同步，绝不逐帧同步；
 *  - 帧率监控（自适应降级的数据源，本批先埋点）。
 */
export class TarotTable {
  private app!: Application;
  private root!: Container;
  private deck!: Deck;
  /** 当前牌库（一副已洗的 78 张，决定抽牌顺序）。 */
  private pile: CardDef[] = [];
  private freeCards: TarotCard[] = [];
  private faceTextures = new Map<string, Texture>();

  private candle!: Sprite;
  private moonlight!: Sprite;
  private noise!: TilingSprite;
  private vignette!: Sprite;
  private deckShadow!: Sprite;
  private deckRing!: Sprite;

  private vw = 0;
  private vh = 0;
  private cardW = 140;
  private cardH = 240;

  private ro: ResizeObserver | null = null;
  private fpsEma = 0.016;
  private lastFpsPush = 0;
  private deckHovered = false;
  private candleBoost = 0;
  /** 新手光引：首次交互前，金环呼吸 + 顶牌轻轻抬起演示。 */
  private hasInteracted = false;
  private ringBaseScale = 1;

  /** 仪式整合（设问 → 洗牌 → 切牌 → 转向 → 抽牌/揭示）。 */
  private drawIdx = 0; // 当前抽到的第几张（默认三张：过去/现在/未来）
  private cutActive = false;
  private cutStartY = 0;
  private cutDrag = 0;
  /** 交互状态锁：切牌、转向等过渡阶段置 true，禁止一切牌堆拔牌操作。 */
  private interactionLock = false;
  /** 转向：切好后用户拖动牌堆转向（松手后吸附到 ±90°）。 */
  private awaitingTurn = false;
  private turnStartX = 0;
  private turnStartRot = 0;
  private turnDragging = false;
  /** 转向吸附补间（牌在 update 里自己缓动，Deck 的牌不走物理循环）。 */
  private turnAnim: { from: number; to: number; t0: number } | null = null;
  /** 三分：已切的次数（三分三份，需切两刀）。 */
  private cutTimes = 0;

  constructor(private host: HTMLElement) {}

  /**
   * 宽屏（横向桌面）布局：
   *  - 牌堆与揭示位围绕画面中心对称展开，构成一张虚拟「桌面」；
   *  - half = min(宽度一半, 高度×0.85) 封顶：超宽屏时桌带不无限拉宽，
   *    两侧保留安静的丝绒留白（克制即奢侈）。
   */
  private get isLandscape(): boolean {
    return this.vw > this.vh * 1.2;
  }

  private get tableHalf(): number {
    // ×0.85 收紧整张“桌面”构图：牌堆与揭示位更靠中间、整体变窄
    return Math.min(this.vw * 0.5, this.vh * 0.85) * 0.85;
  }

  get deckSlot(): { x: number; y: number } {
    if (!this.isLandscape) return { x: this.vw / 2, y: this.vh * 0.78 };
    return { x: this.vw / 2 + this.tableHalf * 0.62, y: this.vh * 0.55 };
  }

  get revealSlot(): { x: number; y: number } {
    if (!this.isLandscape) return { x: this.vw / 2, y: this.vh * 0.34 };
    return { x: this.vw / 2 - this.tableHalf * 0.55, y: this.vh * 0.5 };
  }

  async init(): Promise<void> {
    this.app = new Application();
    await this.app.init({
      background: 0x171310,
      antialias: true,
      resolution: clamp(window.devicePixelRatio || 1, 1, 2),
      autoDensity: true,
      powerPreference: 'high-performance',
    });
    this.host.appendChild(this.app.canvas);

    this.root = new Container();
    this.root.sortableChildren = true;
    this.app.stage.addChild(this.root);

    this.buildAtmosphere();
    await this.buildDeck();

    const rect = this.host.getBoundingClientRect();
    this.resize(rect.width, rect.height);

    this.ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) this.resize(entry.contentRect.width, entry.contentRect.height);
    });
    this.ro.observe(this.host);

    // 兜底：个别环境下 RO 首报可能给 0 尺寸/不触发，窗口与可见性变化时强刷一次
    window.addEventListener('resize', this.onWindowResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.app.ticker.add((ticker) => {
      const dt = Math.min(ticker.deltaMS / 1000, 0.05);
      this.update(dt);
    });
  }

  private onWindowResize = (): void => {
    const rect = this.host.getBoundingClientRect();
    this.resize(rect.width, rect.height);
  };

  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') this.onWindowResize();
  };

  resetDeck(): void {
    this.cutActive = false;
    this.interactionLock = false; // 重置时彻底解锁
    window.removeEventListener('pointermove', this.onCutMove);
    window.removeEventListener('pointerup', this.onCutUp);
    window.removeEventListener('pointercancel', this.onCutUp);
    // 清理转向拖拽监听
    window.removeEventListener('pointermove', this.onTurnDragMove);
    window.removeEventListener('pointerup', this.onTurnDragEnd);
    window.removeEventListener('pointercancel', this.onTurnDragEnd);
    this.turnDragging = false;
    this.awaitingTurn = false;
    this.turnAnim = null;
    this.drawIdx = 0;
    this.cutTimes = 0;
    const store = useTarotStore.getState();
    store.setRitualStep(null);
    store.setReading([]);
    for (const card of this.freeCards) {
      this.root.removeChild(card);
      card.detachEvents();
      card.destroyCard();
    }
    this.freeCards = [];
    // 重建一副全新洗牌的牌库（归位 = 重来一副）
    void this.buildDeck();
  }

  destroy(): void {
    this.ro?.disconnect();
    this.ro = null;
    window.removeEventListener('resize', this.onWindowResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointermove', this.onCutMove);
    window.removeEventListener('pointerup', this.onCutUp);
    window.removeEventListener('pointercancel', this.onCutUp);
    // 清理转向拖拽监听
    window.removeEventListener('pointermove', this.onTurnDragMove);
    window.removeEventListener('pointerup', this.onTurnDragEnd);
    window.removeEventListener('pointercancel', this.onTurnDragEnd);
    this.turnDragging = false;
    // init 可能尚未完成（组件快速卸载 / StrictMode 双重挂载），
    // 此时 app / deck 仍为 undefined，必须防御。
    if (!this.app) return;
    for (const card of this.freeCards) card.destroyCard();
    this.freeCards = [];
    this.deck?.destroyDeck();
    this.app.destroy(true, { children: true, texture: false });
  }

  // ── 场景搭建 ─────────────────────────────────────────

  private buildAtmosphere(): void {
    this.candle = new Sprite(createCandleGlowTexture());
    this.candle.anchor.set(0.5);
    this.candle.alpha = 0.42;
    this.candle.zIndex = 0;
    this.root.addChild(this.candle);

    this.moonlight = new Sprite(createMoonlightTexture());
    this.moonlight.anchor.set(0.5, 0);
    this.moonlight.zIndex = 0;
    this.root.addChild(this.moonlight);

    this.noise = new TilingSprite({
      texture: createNoiseTexture(),
      width: 10,
      height: 10,
    });
    this.noise.alpha = 0.5;
    this.noise.zIndex = 0;
    this.root.addChild(this.noise);

    this.deckShadow = new Sprite(createContactShadowTexture());
    this.deckShadow.anchor.set(0.5);
    this.deckShadow.alpha = 0.5;
    this.deckShadow.zIndex = 2;
    this.root.addChild(this.deckShadow);

    this.deckRing = new Sprite(createDeckRingTexture());
    this.deckRing.anchor.set(0.5);
    this.deckRing.alpha = 0;
    this.deckRing.zIndex = 2.5;
    this.deckRing.eventMode = 'none'; // 纯视觉装饰，绝不拦截指针事件
    this.root.addChild(this.deckRing);

    this.vignette = new Sprite(createVignetteTexture());
    this.vignette.anchor.set(0.5);
    this.vignette.alpha = 0.85;
    this.vignette.zIndex = 4;
    this.root.addChild(this.vignette);
  }

  /** 重建（或首次创建）一副 78 张的洗牌牌库。init 与 resetDeck 共用。 */
  private async buildDeck(): Promise<void> {
    // 重建前先拆除旧牌堆（首次调用时 deck 尚未创建，需防御）
    if (this.deck) {
      this.root.removeChild(this.deck);
      this.deck.destroyDeck();
      this.deck.removeAllListeners();
    }
    await this.ensureFaceTextures();
    this.pile = newShuffledPile();
    this.deck = new Deck(
      this.app.canvas,
      this.pile,
      createBackTexture(),
      this.faceTextures,
    );
    this.deck.zIndex = 3;
    // 归位/重置重建时也把牌堆放回牌位（init 阶段 vw/vh 为 0 没关系，resize 会再校正）
    this.deck.position.set(this.deckSlot.x, this.deckSlot.y);
    this.deck.setPullHandler((card, x, y, e) => this.onDeckPull(card, x, y, e));
    this.deck.setCardCreatedHandler((card) => this.onCardCreated(card));
    // PC：悬停牌堆时烛光微亮（光引式回应，零文案）
    this.deck.on('pointerover', () => {
      this.deckHovered = true;
    });
    this.deck.on('pointerout', () => {
      this.deckHovered = false;
    });
    this.root.addChild(this.deck);
    this.deck.build();
    // 重建后 resize 不会再跑：新牌堆的 cardW/cardH 仍是 0，必须立刻套上当前尺寸，
    // 否则 78 张牌都是 0×0（归位后牌堆“消失”的元凶）。
    this.deck.setDisplaySize(this.cardW, this.cardH);
    useTarotStore.getState().setDeckCount(this.deck.count);
  }

  /** 78 张牌面纹理：只在首次全量生成一次并缓存。 */
  private async ensureFaceTextures(): Promise<void> {
    if (this.faceTextures.size > 0) return;
    for (const def of FULL_DECK) {
      this.faceTextures.set(def.id, await this.loadCardFace(def));
    }
  }

  /**
   * 真实牌面资源管线：仅在 public/cards/ 下存在对应文件时用真实图，
   * 否则回退程序化占位（工程健壮，不依赖外部资源）。
   */
  private async loadCardFace(def: CardDef): Promise<Texture> {
    const file = REAL_IMAGE_BY_NAME[def.name];
    if (file) {
      try {
        const tex = await Assets.load(`/cards/${file}`);
        if (tex && tex.width > 0 && tex.height > 0) return tex;
      } catch {
        /* 缺失或解码失败 → 回退 */
      }
    }
    return createFaceTexture(def);
  }

  private onCardCreated(card: TarotCard): void {
    card.setCallbacks({
      onState: (c, state) => this.syncCardState(c, state),
      onRelease: (c) => this.decideSettle(c),
      onSettled: (c, mode) => this.onCardSettled(c, mode),
    });
    useTarotStore.getState().syncCardMeta({
      id: card.def.id,
      name: card.def.name,
      nameZh: card.def.nameZh,
      state: 'idle',
      revealed: false,
      reversed: false,
    });
  }

  private onDeckPull(card: TarotCard, x: number, y: number, e: FederatedPointerEvent): void {
    const step = useTarotStore.getState().ritualStep;
    this.hasInteracted = true;

    // 转向模式：按住牌堆拖动即转向（不拔牌）
    if (this.awaitingTurn) {
      this.beginTurnDrag(card, e);
      return;
    }

    // 状态锁：切牌拖动等过渡阶段，禁止拔牌，牌直接放回
    if (this.interactionLock) {
      this.deck.returnCard(card, this.deck.cardRotation);
      return;
    }
    if (step === 'cut') {
      // 切牌：把刚弹出的牌放回，进入「向下拖开 → 阈值 → 真实切牌」
      this.beginCutGesture(card, e);
      return;
    }
    if (step === 'shuffle') {
      // 洗牌：由桌面级手势接管（任意处滑动都算洗），此处把牌放回、避免双重触发
      this.deck.returnCard(card, this.deck.cardRotation);
      return;
    }
    // 只有 draw 状态才允许抽牌；其它状态一拔就立刻放回
    if (step !== 'draw') {
      this.deck.returnCard(card, this.deck.cardRotation);
      return;
    }
    // 抽满 3 张后禁止再抽（牌堆总数不再减少）
    if (this.drawIdx >= 3) {
      this.deck.returnCard(card, this.deck.cardRotation);
      return;
    }

    // draw 状态：正常抽牌 → 抓起 → 跟手
    card.place(x, y);
    this.root.addChild(card);
    card.zIndex = 10;
    card.attachEvents();
    // 立刻进入自由层：拖拽跟手与落定弹簧都依赖 update() 每帧驱动。
    // 不进 freeCards 则牌永远不会移动（此前“抓取光标但拖不动”的根因）
    this.freeCards.push(card);
    card.beginDrag(e);
    useTarotStore.getState().setDeckCount(this.deck.count);
    useTarotStore.getState().pushEvent('pull', `${card.def.nameZh ?? card.def.name} 离堆`);
  }

  // ── 切牌：拖开二分（真实 cutTwo 重排 + 顺时针 90°）──

  private beginCutGesture(card: TarotCard, e: FederatedPointerEvent): void {
    this.interactionLock = true; // 切牌开始即锁，防止转向/切牌期间误拔牌
    card.flip(false, true);
    this.deck.returnCard(card, this.deck.cardRotation); // 切牌不是抽牌：放回原处
    this.cutActive = true;
    this.cutStartY = e.clientY;
    this.cutDrag = 0;
    window.addEventListener('pointermove', this.onCutMove);
    window.addEventListener('pointerup', this.onCutUp);
    window.addEventListener('pointercancel', this.onCutUp);
  }

  private onCutMove = (e: PointerEvent): void => {
    if (!this.cutActive) return;
    const dy = e.clientY - this.cutStartY;
    this.cutDrag = Math.max(0, dy);
    // 拖拽时牌堆跟着手下移（不超过阈值），作为“正在切开”的反馈
    this.deck.y = this.deckSlot.y + Math.min(this.cutDrag * 0.62, this.cardH * 0.3);
  };

  private onCutUp = (): void => {
    if (!this.cutActive) return;
    this.cutActive = false;
    window.removeEventListener('pointermove', this.onCutMove);
    window.removeEventListener('pointerup', this.onCutUp);
    window.removeEventListener('pointercancel', this.onCutUp);
    this.deck.y = this.deckSlot.y;
    const store = useTarotStore.getState();
    if (this.cutDrag < Math.max(50, this.cardH * 0.22)) {
      this.interactionLock = false; // 未够深放弃：解锁，允许重新切
      store.pushEvent('return', '切牌未够深，已还回');
      return;
    }
    // 按拖深真实切分：cutTwo 把顶部 topCount 移到底部
    const mode = useTarotStore.getState().cutMode;
    const n = this.pile.length;
    const frac = Math.max(0.1, Math.min(0.9, this.cutDrag / 150));
    // 三分：第一刀 ~1/3，第二刀对剩余再切约一半，实为三份
    const needSecond = mode === 'three' && this.cutTimes === 0;
    const topCount = needSecond
      ? Math.max(1, Math.min(n - 1, Math.round(n * 0.34)))
      : Math.max(1, Math.min(n - 1, Math.round(n * frac)));
    const r = cutTwo(this.pile, topCount);
    this.pile = r.pile;
    this.rebuildDeckFromPile();
    this.cutTimes++;

    if (needSecond) {
      // 三分第一刀：解锁，等用户拖第二刀
      this.interactionLock = false;
      store.pushEvent('settle', `三分 · 第 ${this.cutTimes} 份已切（再拖一次切第二刀）`);
      return;
    }

    // 切好了，进入「转向」：按住牌堆左右拖动，让每张牌绕自己中心转，
    // 松手后吸附到 ±90°（替自己顺时针 / 替他人逆时针）。
    this.awaitingTurn = true;
    this.turnStartRot = this.deck.cardRotation;
    store.setRitualStep('turn');
    store.pushEvent('settle', '已切好 · 按住牌堆左右拖动，把牌转向');
  };

  // ── 切牌后：拖动牌堆转向（每张牌绕自己中心转，松手吸附 ±90°）──

  private beginTurnDrag(card: TarotCard, e: FederatedPointerEvent): void {
    // 转向不是抽牌：把拔出的牌放回牌堆，并保持当前角度不变
    this.deck.returnCard(card, this.deck.cardRotation);
    this.turnAnim = null; // 拖动优先于吸附动画
    this.turnDragging = true;
    this.turnStartX = e.clientX;
    this.turnStartRot = this.deck.cardRotation;
    window.addEventListener('pointermove', this.onTurnDragMove);
    window.addEventListener('pointerup', this.onTurnDragEnd);
    window.addEventListener('pointercancel', this.onTurnDragEnd);
  }

  private onTurnDragMove = (e: PointerEvent): void => {
    if (!this.turnDragging) return;
    const dx = e.clientX - this.turnStartX;
    // 限幅 ±100°，避免手感一抖转出太多
    const rot = Math.max(-1.75, Math.min(1.75, this.turnStartRot + dx * 0.008));
    // 关键：不转牌堆容器，让每张牌绕自己中心转 → 永远不会甩出屏
    this.deck.setCardRotation(rot, true);
  };

  private onTurnDragEnd = (): void => {
    if (!this.turnDragging) return;
    this.turnDragging = false;
    window.removeEventListener('pointermove', this.onTurnDragMove);
    window.removeEventListener('pointerup', this.onTurnDragEnd);
    window.removeEventListener('pointercancel', this.onTurnDragEnd);

    // 按原设定：替自己顺时针、替他人逆时针，最终一定是 90°（不允许停在哪儿算哪儿）。
    const dir = useTarotStore.getState().readingFor === 'other' ? -1 : 1;
    this.turnAnim = {
      from: this.deck.cardRotation,
      to: (dir * Math.PI) / 2,
      t0: performance.now(),
    };
    useTarotStore
      .getState()
      .pushEvent('settle', dir > 0 ? '牌堆顺时针归位。' : '牌堆逆时针归位。');
  };

  /** 吸附完成 → 解锁并进入抽牌。 */
  private finishTurn(): void {
    this.turnAnim = null;
    this.awaitingTurn = false;
    this.interactionLock = false;
    this.drawIdx = 0;
    const store = useTarotStore.getState();
    store.setRitualStep('draw');
    store.pushEvent('settle', '朝向已定 · 请抽牌');
  }

  /** 用当前 pile（已 cutTwo 重排）重建牌堆，不重新洗牌。 */
  private rebuildDeckFromPile(): void {
    if (!this.deck) return;
    this.root.removeChild(this.deck);
    this.deck.destroyDeck();
    this.deck.removeAllListeners();
    this.deck = new Deck(this.app.canvas, this.pile, createBackTexture(), this.faceTextures);
    this.deck.zIndex = 3;
    this.deck.setPullHandler((c, x2, y2, e) => this.onDeckPull(c, x2, y2, e));
    this.deck.setCardCreatedHandler((c) => this.onCardCreated(c));
    this.deck.on('pointerover', () => {
      this.deckHovered = true;
    });
    this.deck.on('pointerout', () => {
      this.deckHovered = false;
    });
    this.root.addChild(this.deck);
    this.deck.position.set(this.deckSlot.x, this.deckSlot.y);
    this.deck.build();
    // 与 buildDeck 同理：新牌堆需立即套用当前尺寸，否则切牌后整叠 0×0 消失
    this.deck.setDisplaySize(this.cardW, this.cardH);
    useTarotStore.getState().setDeckCount(this.deck.count);
  }

  /** 抽牌第 idx 张的目标位（默认三张：过去/现在/未来 横向一排）。 */
  private drawSlot(idx: number): { x: number; y: number } {
    return { x: this.revealSlot.x + (idx - 1) * this.cardW * 1.5, y: this.revealSlot.y };
  }

  private decideSettle(card: TarotCard): { mode: SettleMode; x: number; y: number } {
    // 点击（几乎没移动）不算拖拽：牌安静地回到牌堆，避免误触飞出
    if (card.dragDistance < 18) {
      return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
    }
    const step = useTarotStore.getState().ritualStep;

    // 洗牌阶段牌堆被藏起，这里只做兜底：任何拖动都安静归堆
    if (step === 'shuffle') {
      return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
    }

    const d = dist(card.posX, card.posY, this.deckSlot.x, this.deckSlot.y);
    const speed = Math.hypot(card.velX, card.velY);
    const farEnough = d > Math.max(150, this.vw * 0.2) || speed > 950;
    if (farEnough) {
      if (step === 'draw' && this.drawIdx < 3) {
        const s = this.drawSlot(this.drawIdx);
        return { mode: 'slot', x: s.x, y: s.y };
      }
      return { mode: 'slot', x: this.revealSlot.x, y: this.revealSlot.y };
    }
    return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
  }

  private onCardSettled(card: TarotCard, mode: SettleMode): void {
    const store = useTarotStore.getState();
    const label = card.def.nameZh ?? card.def.name;
    if (mode === 'slot') {
      card.revealed = true;
      card.setReversed(isReversed());
      card.flip(true);
      if (store.ritualStep === 'draw' && this.drawIdx < 3) {
        // 每张抽出就落账：之前只在第三张才 setReading，前两张的记录会丢掉，
        // 解读页只剩一张。
        const reading = store.reading.slice();
        reading.push(`${label}（${card.reversed ? '逆' : '正'}位）`);
        this.drawIdx++;
        useTarotStore.getState().setReading(reading);
        if (this.drawIdx >= 3) {
          useTarotStore.getState().setRitualStep('done');
          store.pushEvent('reveal', '三张已揭示 · 进入解读');
          return;
        }
      }
      store.pushEvent('reveal', `${label}（${card.reversed ? '逆' : '正'}位）揭示`);
    } else {
      if (card.revealed) {
        card.revealed = false;
        // 归位后卡牌进入 deck、不再逐帧 update，翻牌动画无法推进；
        // 必须用 instant 模式直接切到牌背，否则牌面永远朝上。
        card.flip(false, true);
      }
      // 先离开自由层（否则 update() 继续驱动它，与牌堆局部坐标冲突）
      this.freeCards = this.freeCards.filter((c) => c !== card);
      this.root.removeChild(card);
      card.detachEvents();
      this.deck.returnCard(card, this.deck.cardRotation);
      store.setDeckCount(this.deck.count);
      if (store.ritualStep !== 'shuffle') {
        store.pushEvent('return', `${label} 归位`);
      }
    }
  }

  private syncCardState(card: TarotCard, state: TarotCard['state']): void {
    useTarotStore.getState().syncCardMeta({
      id: card.def.id,
      name: card.def.name,
      nameZh: card.def.nameZh,
      state,
      revealed: card.revealed,
      reversed: card.reversed,
    });
  }

  // ── 布局与帧循环 ─────────────────────────────────────

  private resize(w: number, h: number): void {
    // 兜底：首帧可能拿到 0 尺寸（布局未稳定），退回窗口尺寸，避免牌堆落到 (0,0) 左上角
    if (!w || !h) {
      w = window.innerWidth;
      h = window.innerHeight;
    }
    this.vw = w;
    this.vh = h;
    this.app.renderer.resize(w, h);
    useTarotStore.getState().setViewport({
      width: w,
      height: h,
      dpr: clamp(window.devicePixelRatio || 1, 1, 2),
    });

    // 卡片尺寸：实际牌显示得比“参照卡宽”更小（用户要求：牌变小）。
    // 参照卡宽 refW/refH 只决定烛光/金环/阴影等氛围（背景不变），
    // 不随卡牌缩小而缩。fitMax 保证 3 张揭示横排 + 转 90° 后的牌堆在任意视口内都不越界。
    const refW = this.isLandscape
      ? clamp(this.vh * 0.22, 118, 200)
      : clamp(Math.min(w, h * 0.68) * 0.28, 104, 150);
    const refH = refW * (12 / 7);
    const PAD = 16;
    const turnFrac = (12 / 7) / 2; // cardH/2 相对 cardW 的系数（牌堆转 90° 后的半宽）
    const fitMax = Math.max(
      44,
      Math.min(
        (this.deckSlot.x - PAD) / turnFrac, // 牌堆（横放时）右侧不越出右缘
        (w - PAD - this.deckSlot.x) / turnFrac, // 牌堆左侧不越出左边界
        (this.revealSlot.x - PAD) / 2, // 最左揭示牌不越出左边界
        (w - PAD - this.revealSlot.x) / 2, // 最右揭示牌不越出右边界
      ),
    );
    // 牌显示尺寸 = 参照尺寸的 ~62%（明显更小），并受视口约束封顶
    const cardCap = Math.min(fitMax, this.isLandscape ? 150 : 130);
    this.cardW = clamp(refW * 0.62, 40, Math.max(40, cardCap));
    this.cardH = this.cardW * (12 / 7);
    this.deck.setDisplaySize(this.cardW, this.cardH);
    for (const card of this.freeCards) {
      card.setDisplaySize(this.cardW, this.cardH);
      // 正在 settle 的牌：窗口尺寸变化后 slot 位置已变，需把目标位跟到新坐标
      const mode = card.currentSettleMode;
      if (mode === 'slot') {
        card.retargetSettle(this.revealSlot.x, this.revealSlot.y);
      } else if (mode === 'deck') {
        card.retargetSettle(this.deckSlot.x, this.deckSlot.y);
      }
    }

    // 氛围层跟随：用“参照尺寸”（refW/refH）计算 → 烛光/金环/阴影保持不变，背景不随牌变小
    this.candle.position.set(this.deckSlot.x, this.deckSlot.y + refH * 0.6);
    this.candle.scale.set((refH * 3.4) / 512);
    this.deckShadow.position.set(this.deckSlot.x, this.deckSlot.y + refH * 0.1);
    this.deckShadow.scale.set(Math.max((refW * 1.7) / 512, (refH * 0.52) / 512));
    this.ringBaseScale = (refW * 2.4) / 512;
    this.deckRing.position.set(this.deckSlot.x, this.deckSlot.y);
    this.deckRing.scale.set(this.ringBaseScale);
    this.moonlight.position.set(w / 2, 0);
    this.moonlight.width = w;
    this.moonlight.height = h * 0.6;
    this.noise.width = w;
    this.noise.height = h;
    this.vignette.position.set(w / 2, h / 2);
    this.vignette.scale.set((Math.max(w, h) / 512) * 1.5);

    // 牌堆与揭示位（不再重复 scale，避免与呼吸动画冲突）
    this.deck.position.set(this.deckSlot.x, this.deckSlot.y);
  }

  private update(dt: number): void {
    const now = performance.now();
    // 洗牌在全屏“透明”层上进行：藏起桌底的牌叠与光引，只留老背景（丝绒/烛光）
    const hideTableDeck = useTarotStore.getState().ritualStep === 'shuffle';
    if (hideTableDeck) {
      this.deck.visible = false;
      this.deckRing.alpha = 0;
    } else if (!this.deck.visible) {
      this.deck.visible = true;
    }

    // 牌堆呼吸：4s 周期，极轻微。
    const breathe = 1 + Math.sin(now / 4000) * 0.0035;
    this.deck.scale.set(breathe);

    // 烛火微扰 + 悬停回应（PC 悬停牌堆时烛光渐亮）
    this.candleBoost = lerp(this.candleBoost, this.deckHovered ? 1 : 0, 0.08);
    this.candle.alpha =
      0.42 + Math.sin(now / 900) * 0.02 + Math.sin(now / 311) * 0.015 + this.candleBoost * 0.1;

    // 新手光引：首次交互前，金环呼吸 + 顶牌轻轻抬起（演示「可以拿起」）
    const showDemo = !hideTableDeck && !this.hasInteracted && !this.deckHovered && this.deck.count > 0;
    if (showDemo) {
      const pulse = Math.abs(Math.sin(now / 900));
      this.deckRing.alpha = 0.14 + pulse * 0.2;
      this.deckRing.scale.set(this.ringBaseScale * (1 + pulse * 0.045));
      const top = this.deck.top;
      if (top) top.y = top.posY - pulse * 12;
    } else {
      this.deckRing.alpha = lerp(this.deckRing.alpha, 0, 0.06);
      const top = this.deck.top;
      if (top) top.y = top.posY;
    }

    for (const card of this.freeCards) card.update(dt);

    // 转向吸附：松手后牌堆缓动到 ±90°（牌不在 freeCards 里、没有自己的物理循环，
    // 所以这段补间必须由桌面驱动）。
    if (this.turnAnim) {
      const t = Math.min((now - this.turnAnim.t0) / TURN_SNAP_MS, 1);
      const k = 1 - Math.pow(1 - t, 3); // ease-out cubic
      const rot = this.turnAnim.from + (this.turnAnim.to - this.turnAnim.from) * k;
      if (t >= 1) {
        this.deck.setCardRotation(this.turnAnim.to, false);
        this.finishTurn();
      } else {
        this.deck.setCardRotation(rot, true);
      }
    }

    // 帧率监控（自适应质量的数据源，本批仅埋点上报）
    this.fpsEma = lerp(this.fpsEma, dt, 0.06);
    if (now - this.lastFpsPush > 500) {
      this.lastFpsPush = now;
      const fps = this.fpsEma > 0 ? Math.round(1 / this.fpsEma) : 0;
      useTarotStore.getState().setFps(Math.min(fps, 120));
    }
  }
}
