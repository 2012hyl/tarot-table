import {
  Application,
  Assets,
  Container,
  FederatedPointerEvent,
  Graphics,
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
import { newShuffledPile, turnPile } from '../logic/deck';
import type { PileCard } from '../logic/deck';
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
import { INTERACTION } from '../config/interaction';
import { drawSlotPositions, firstFreeSlot, pickDropSlot } from './dropTargets';
import { frameRateFactor, motionMs, prefersReducedMotion } from '../lib/motion';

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
  /** 当前牌库（一副已洗的 78 张，决定抽牌顺序与每张牌的朝向）。 */
  private pile: PileCard[] = [];
  private freeCards: TarotCard[] = [];
  /** 已经落桌的牌：可以随手再挪，不再计入抽牌数 */
  private placed = new Set<TarotCard>();
  private zSeq = 0;
  private faceTextures = new Map<string, Texture>();

  private candle!: Sprite;
  private moonlight!: Sprite;
  private noise!: TilingSprite;
  private vignette!: Sprite;
  private deckShadow!: Sprite;
  private deckRing!: Sprite;

  private vw = 0;
  private vh = 0;
  private refW = 0;
  private refH = 0;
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
  private turnPointerId = -1;
  /** 转向吸附补间（牌在 update 里自己缓动，Deck 的牌不走物理循环）。 */
  private turnAnim: { from: number; to: number; t0: number } | null = null;
  /** 转向落定后的节拍计时（此局已定 → 停 0.3s → 抽牌）。 */
  private beatTimer = 0;
  /** 切牌阶段：每摞张数（按牌序从底到顶），空数组＝未进入切牌。 */
  private cutSegments: number[] = [];
  /** 三分：点选叠序（先后＝从上到下）。 */
  private cutPick: number[] = [];
  /** 切牌热区（每摞一个），比牌面略大，方便点按。 */
  private cutHits: Graphics[] = [];
  private cutLayer!: Container;
  /** 当前正在切的那一摞。 */
  private cutTarget = -1;
  private cutPointerId = -1;
  private unsubStep: (() => void) | null = null;

  /** 空位提示：拖动抽牌时在最近的三张落位之一上亮起淡淡的轮廓。 */
  private slotHint!: Graphics;
  /** 在途牌对落位的预占（抽牌落定前就把位置认下来，避免两张抢同一个位置）。 */
  private slotClaims = new Map<TarotCard, number>();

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
    // 竖屏把牌堆抬高一点：底部要给「切法」胶囊和状态栏让位，牌不能压住按钮
    if (!this.isLandscape) return { x: this.vw / 2, y: this.vh * 0.62 };
    return { x: this.vw / 2 + this.tableHalf * 0.62, y: this.vh * 0.55 };
  }

  get revealSlot(): { x: number; y: number } {
    if (!this.isLandscape) return { x: this.vw / 2, y: this.vh * 0.32 };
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

    // 切牌热区层：压在牌堆与暗角之上，只承载“按摞拖开 / 点选叠序”
    this.cutLayer = new Container();
    this.cutLayer.zIndex = 7;
    this.root.addChild(this.cutLayer);

    // 仪式步骤变化：进入切牌就摆好牌摞，离开就清掉热区
    this.unsubStep = useTarotStore.subscribe((s, prev) => {
      if (s.ritualStep === prev.ritualStep) return;
      if (s.ritualStep === 'cut') this.enterCutStage();
      else this.clearCutHits();
    });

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
    if (this.beatTimer) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = 0;
    }
    this.drawIdx = 0;
    this.cutSegments = [];
    this.cutPick = [];
    this.cutTarget = -1;
    this.cutDrag = 0;
    this.slotClaims.clear();
    if (this.slotHint) this.slotHint.alpha = 0;
    this.clearCutHits();
    const store = useTarotStore.getState();
    store.setRitualStep(null);
    store.setReading([]);
    for (const card of this.freeCards) {
      this.root.removeChild(card);
      card.detachEvents();
      card.destroyCard();
    }
    this.freeCards = [];
    this.placed.clear();
    // 重建一副全新洗牌的牌库（归位 = 重来一副）
    void this.buildDeck();
  }

  destroy(): void {
    this.unsubStep?.();
    this.unsubStep = null;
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
    if (this.beatTimer) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = 0;
    }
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

    // 落位提示：拖动抽牌时在最近的空位上亮起一个淡淡的牌形轮廓
    this.slotHint = new Graphics();
    this.slotHint.alpha = 0;
    this.slotHint.zIndex = 2.6;
    this.slotHint.eventMode = 'none';
    this.root.addChild(this.slotHint);

    this.vignette = new Sprite(createVignetteTexture());
    this.vignette.anchor.set(0.5);
    this.vignette.alpha = 0.85;
    this.vignette.zIndex = 4;
    this.root.addChild(this.vignette);
  }

  /** 洗牌强度 → 翻面比例：搓得轻翻得少，搓得急翻得多（0.25~0.75）；仅正位时恒为 0。 */
  private flipRate(): number {
    const s = useTarotStore.getState();
    if (s.activeUprightOnly) return 0;
    return clamp(0.25 + s.shuffleStrength * 0.5, 0.25, 0.75);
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
    this.pile = newShuffledPile(this.flipRate());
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
      // 切牌由 cutLayer 的分摞热区接管；这里是热区外的兜底：安静放回
      this.deck.returnCard(card, this.deck.cardRotation);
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
    // 抽满 3 张后禁止再抽：按“已离堆”的牌数判断（落桌才算数的旧逻辑会漏掉空中的牌）
    if (this.freeCards.length >= 3) {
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

  // ── 切牌：真实分摞（二分一刀 / 三分两刀），三分再逐摞点选叠序 ──

  /** 进入切牌：按刚洗完的强度重排一副牌（洗牌这一步真正决定牌序与翻面），整副先是一摞。 */
  private enterCutStage(): void {
    if (this.beatTimer) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = 0;
    }
    this.pile = newShuffledPile(this.flipRate());
    this.rebuildDeckFromPile();
    this.slotClaims.clear();
    if (this.slotHint) this.slotHint.alpha = 0;
    this.cutSegments = [this.deck.size];
    this.cutPick = [];
    this.cutTarget = -1;
    this.interactionLock = false;
    this.layoutCutPiles();
  }

  /** 二分一刀 / 三分两刀。 */
  private get cutsNeeded(): number {
    return useTarotStore.getState().cutMode === 'three' ? 2 : 1;
  }

  private get pileGap(): number {
    // 三摞要整整齐齐落在屏内：留 12px 边距，不贴边、不切角。
    const fit = (this.vw - this.cardW - 24) / 2;
    return Math.max(this.cardW * 0.86, Math.min(this.cardW * 1.18, fit));
  }

  /** 牌堆落影：一摞是一团，分成多摞时改成一条横贯的浅影。 */
  private layoutDeckShadow(): void {
    const refW = this.refW || this.cardW;
    const refH = this.refH || this.cardH;
    const pileCount = Math.max(1, this.cutSegments.length);
    const span = this.cardW + (pileCount - 1) * this.pileGap;
    const shW = this.isLandscape ? refW * 1.7 : span * (pileCount > 1 ? 1.24 : 2.6);
    const shH = this.isLandscape ? refH * 0.52 : this.cardH * (pileCount > 1 ? 0.5 : 1.0);
    this.deckShadow.alpha = pileCount > 1 ? 0.32 : 0.5;
    this.deckShadow.position.set(
      this.deckSlot.x,
      this.deckSlot.y + (this.isLandscape ? refH * 0.1 : this.cardH * (pileCount > 1 ? 0.42 : 0.55)),
    );
    this.deckShadow.scale.set(shW / 512, shH / 512);
  }

  /** 按 cutSegments 把整副牌摆成多摞；liftIndex/liftDy 让被拖的那摞跟着手走。 */
  private layoutCutPiles(liftIndex = -1, liftDy = 0): void {
    const segs = this.cutSegments;
    const n = segs.length;
    const gap = this.pileGap;
    let index = 0;
    for (let p = 0; p < n; p += 1) {
      const count = segs[p];
      const x = (p - (n - 1) / 2) * gap;
      const lifted = p === liftIndex ? liftDy : 0;
      const picked = this.cutPick.includes(p) ? -10 : 0;
      // 分摞后同摞的牌完全重合：只留最上面那张可见，一摞就是一张干净的牌。
      for (let j = 0; j < count; j += 1) {
        this.deck.placeCardAt(index, x, lifted + picked, p * 100 + j);
        this.deck.setCardVisible(index, j === count - 1);
        this.deck.setCardShadow(index, false);
        index += 1;
      }
    }
    this.refreshCutHits();
    this.layoutDeckShadow();
  }

  /** 每摞一个热区：切牌阶段用来“按住某一摞拖开 / 点选叠序”。 */
  private refreshCutHits(): void {
    for (const g of this.cutHits) {
      this.cutLayer.removeChild(g);
      g.destroy();
    }
    this.cutHits = [];
    const segs = this.cutSegments;
    if (segs.length === 0) return;
    const gap = this.pileGap;
    const baseY = this.deckSlot.y;
    for (let p = 0; p < segs.length; p += 1) {
      const x = this.deckSlot.x + (p - (segs.length - 1) / 2) * gap;
      const top = baseY - this.cardH / 2 - 16;
      const bottom = baseY + this.cardH / 2 + 16;
      const g = new Graphics();
      g.roundRect(x - this.cardW / 2 - 8, top, this.cardW + 16, bottom - top, 12);
      g.fill({ color: 0x000000, alpha: 0.001 });
      g.eventMode = 'static';
      g.cursor = this.cutPick.length >= segs.length - 1 ? 'pointer' : 'grab';
      const pi = p;
      g.on('pointerdown', (e: FederatedPointerEvent) => this.onPilePointerDown(pi, e));
      this.cutLayer.addChild(g);
      this.cutHits.push(g);
    }
  }

  private clearCutHits(): void {
    for (const g of this.cutHits) {
      this.cutLayer.removeChild(g);
      g.destroy();
    }
    this.cutHits = [];
  }

  private onPilePointerDown(pile: number, e: FederatedPointerEvent): void {
    if (useTarotStore.getState().ritualStep !== 'cut') return;
    // 已经切够刀数：点选决定叠放顺序（先点的那摞压在上面）
    if (this.cutSegments.length - 1 >= this.cutsNeeded) {
      this.choosePile(pile);
      return;
    }
    this.beginCutGesture(pile, e);
  }

  private beginCutGesture(pile: number, e: FederatedPointerEvent): void {
    this.interactionLock = true;
    this.cutActive = true;
    this.cutTarget = pile;
    this.cutPointerId = (e.nativeEvent as PointerEvent).pointerId ?? e.pointerId;
    this.cutStartY = e.global.y;
    this.cutDrag = 0;
    window.addEventListener('pointermove', this.onCutMove);
    window.addEventListener('pointerup', this.onCutUp);
    window.addEventListener('pointercancel', this.onCutCancel);
  }

  private onCutMove = (e: PointerEvent): void => {
    if (!this.cutActive || e.pointerId !== this.cutPointerId) return;
    this.cutDrag = Math.max(0, e.clientY - this.cutStartY);
    this.layoutCutPiles(this.cutTarget, Math.min(this.cutDrag * 0.62, this.cardH * 0.3));
  };

  private releaseCutListeners(): void {
    window.removeEventListener('pointermove', this.onCutMove);
    window.removeEventListener('pointerup', this.onCutUp);
    window.removeEventListener('pointercancel', this.onCutCancel);
  }

  /** 系统取消手势：不算切成功，把牌摆回去。 */
  private onCutCancel = (): void => {
    if (!this.cutActive) return;
    this.cutActive = false;
    this.releaseCutListeners();
    this.cutDrag = 0;
    this.interactionLock = false;
    this.layoutCutPiles();
    useTarotStore.getState().pushEvent('return', '切牌被打断，已还回');
  };

  private onCutUp = (e: PointerEvent): void => {
    if (!this.cutActive || e.pointerId !== this.cutPointerId) return;
    this.cutActive = false;
    this.releaseCutListeners();
    const store = useTarotStore.getState();
    const target = this.cutTarget;
    const count = this.cutSegments[target] ?? 0;

    if (count < 2 || this.cutDrag < Math.max(50, this.cardH * 0.22)) {
      this.cutDrag = 0;
      this.interactionLock = false;
      this.layoutCutPiles();
      store.noteStepFail();
      store.pushEvent('return', '切牌未够深，已还回');
      return;
    }

    // 真实切开：这一摞按拖深分成两摞（上摞 = 手拖走的那部分）
    const frac = Math.max(0.12, Math.min(0.88, this.cutDrag / (this.cardH * 0.9)));
    const top = Math.max(1, Math.min(count - 1, Math.round(count * frac)));
    this.cutSegments.splice(target, 1, top, count - top);
    this.cutDrag = 0;
    this.interactionLock = false;

    if (this.cutSegments.length - 1 < this.cutsNeeded) {
      this.layoutCutPiles();
      store.pushEvent('settle', `已切 ${this.cutSegments.length - 1} 刀 · 再拖一刀切成三摞`);
      return;
    }

    if (this.cutMode === 'three') {
      this.layoutCutPiles();
      store.pushEvent('settle', '三摞已分开 · 逐摞点选，先点的那摞压在最上面');
      return;
    }

    // 二分：切下来的上半摞压回下面（即“一刀两断”后重新叠成一摞）
    this.assemblePiles([1, 0]);
  };

  private get cutMode(): 'two' | 'three' {
    return useTarotStore.getState().cutMode;
  }

  /** 逐摞点选叠序：先点＝最上面。 */
  private choosePile(pile: number): void {
    if (this.cutPick.includes(pile)) return;
    this.cutPick.push(pile);
    this.layoutCutPiles();
    if (this.cutPick.length < this.cutSegments.length) {
      useTarotStore
        .getState()
        .pushEvent('settle', `已选 ${this.cutPick.length}/${this.cutSegments.length} 摞 · 再点一摞决定先后`);
      return;
    }
    this.assemblePiles([...this.cutPick]);
  }

  /** 按叠序把多摞并回一摞（order 从上到下），然后进入转向。 */
  private assemblePiles(order: number[]): void {
    const segs = this.cutSegments;
    const ranges: { start: number; count: number }[] = [];
    let acc = 0;
    for (let i = 0; i < segs.length; i += 1) {
      ranges.push({ start: acc, count: segs[i] });
      acc += segs[i];
    }
    // pile 的存储顺序是「从底到顶」，而点选顺序是「从上到下」，所以要倒着拼
    const next: PileCard[] = [];
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const r = ranges[order[i]];
      for (let j = 0; j < r.count; j += 1) next.push(this.pile[r.start + j]);
    }
    this.pile = next;
    this.cutSegments = [this.pile.length];
    this.cutPick = [];
    this.clearCutHits();
    this.rebuildDeckFromPile();
    this.enterTurnStage();
  }

  private enterTurnStage(): void {
    this.awaitingTurn = true;
    this.turnStartRot = this.deck.cardRotation;
    this.interactionLock = false;
    const store = useTarotStore.getState();
    store.setRitualStep('turn');
    store.pushEvent('settle', '按住牌堆，转一圈');
  }

  // ── 切牌后：拖动牌堆转向（每张牌绕自己中心转，松手吸附 ±90°）──

  private beginTurnDrag(card: TarotCard, e: FederatedPointerEvent): void {
    if (this.turnDragging) return;
    // 转向不是抽牌：把拔出的牌放回牌堆，并保持当前角度不变
    this.deck.returnCard(card, this.deck.cardRotation);
    this.turnAnim = null; // 拖动优先于吸附动画
    this.turnDragging = true;
    this.turnPointerId = (e.nativeEvent as PointerEvent).pointerId ?? e.pointerId;
    this.turnStartX = e.clientX;
    this.turnStartRot = this.deck.cardRotation;
    window.addEventListener('pointermove', this.onTurnDragMove);
    window.addEventListener('pointerup', this.onTurnDragEnd);
    window.addEventListener('pointercancel', this.onTurnDragEnd);
  }

  private onTurnDragMove = (e: PointerEvent): void => {
    if (!this.turnDragging || e.pointerId !== this.turnPointerId) return;
    const dx = e.clientX - this.turnStartX;
    // 限幅 ±100°，避免手感一抖转出太多
    const rot = Math.max(-1.75, Math.min(1.75, this.turnStartRot + dx * 0.008));
    // 关键：不转牌堆容器，让每张牌绕自己中心转 → 永远不会甩出屏
    this.deck.setCardRotation(rot, true);
  };

  private onTurnDragEnd = (e: PointerEvent): void => {
    if (!this.turnDragging) return;
    if (e.type !== 'pointercancel' && e.pointerId !== this.turnPointerId) return;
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
    useTarotStore.getState().pushEvent('settle', '已转 · 前方落定');
  };

  /** 吸附完成 → 朝向定局 → 0.3 秒节拍后进入抽牌。 */
  private finishTurn(): void {
    this.turnAnim = null;
    this.awaitingTurn = false;
    this.drawIdx = 0;
    this.slotClaims.clear();
    if (this.slotHint) this.slotHint.alpha = 0;
    const store = useTarotStore.getState();
    // 转向决定朝向：替自己＝保持洗牌时的朝向；替他人＝整副取反（从对面看，正逆互换）
    if (store.readingFor === 'other') {
      this.pile = turnPile(this.pile);
      this.deck.flipAll();
    }
    // 光先起 → 0.35s 出字「此局已定」→ 停 0.6s → 0.95s 淡出、抽牌引导接手 → 1.2s 可交互
    this.deckRing.alpha = 0.42;
    this.interactionLock = true;
    this.beatTimer = window.setTimeout(() => {
      this.beatTimer = 0;
      useTarotStore.getState().pushEvent('settle', '此局已定');
      this.beatTimer = window.setTimeout(() => {
        this.beatTimer = 0;
        useTarotStore.getState().pushEvent('settle', '三张，你挑。');
        this.beatTimer = window.setTimeout(() => {
          this.beatTimer = 0;
          this.interactionLock = false;
          useTarotStore.getState().setRitualStep('draw');
        }, motionMs(250));
      }, motionMs(600));
    }, motionMs(350));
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


  /** 摆牌：把位置收回桌面内，别让牌半个身子悬在屏幕外 */
  private clampToTable(x: number, y: number): { x: number; y: number } {
    const padX = this.cardW * 0.5 + 20;
    // 竖屏 HUD 更矮、底部按钮更少，留边也收一点，否则牌堆位置会被顶到画面上半部
    const top = this.isLandscape ? 132 : 96;
    const bottomPad = this.isLandscape ? 84 : 56;
    const bottom = this.vh - this.cardH * 0.5 - bottomPad;
    // 窗口极矮时 top/bottom 会反转：取上下界，宁可稍微压住 HUD 也别让牌飞出可视区
    const lo = Math.min(top, bottom);
    const hi = Math.max(top, bottom);
    return {
      x: Math.max(padX, Math.min(this.vw - padX, x)),
      y: Math.max(lo, Math.min(hi, y)),
    };
  }

  /** 过去 / 现在 / 未来三个落位（从左到右）。 */
  private revealSlots(): { x: number; y: number }[] {
    return drawSlotPositions({
      revealX: this.revealSlot.x,
      revealY: this.revealSlot.y,
      cardW: this.cardW,
      viewportW: this.vw,
    });
  }

  /** 已被预占的落位（在途的和已落定的都算）。 */
  private occupiedSlots(exclude?: TarotCard): Set<number> {
    const occupied = new Set<number>();
    for (const [c, idx] of this.slotClaims) {
      if (c !== exclude) occupied.add(idx);
    }
    return occupied;
  }

  /** 为一张牌认领第一个空位；认领成功返回落位下标。 */
  private claimSlot(card: TarotCard): number {
    const existing = this.slotClaims.get(card);
    if (existing !== undefined) return existing;
    const idx = firstFreeSlot(this.occupiedSlots(card), 3);
    if (idx >= 0) this.slotClaims.set(card, idx);
    return idx;
  }

  /** 把「拖动中的牌」往最近空位牵引，并更新空位轮廓提示。 */
  private updateSlotFeedback(card: TarotCard): void {
    const step = useTarotStore.getState().ritualStep;
    const active =
      step === 'draw' &&
      card.isDragging &&
      !this.placed.has(card) &&
      this.drawIdx < 3;
    if (!active) {
      this.slotHint.alpha = lerp(this.slotHint.alpha, 0, 0.18);
      return;
    }
    const slots = this.revealSlots();
    const occupied = this.occupiedSlots(card);
    const pos = { x: card.centerX, y: card.centerY };
    const guide = pickDropSlot(pos, slots, occupied, INTERACTION.dropGuideRadius);
    const target = guide !== null ? guide : firstFreeSlot(occupied, 3);
    if (target >= 0) {
      const s = slots[target];
      this.drawSlotHint(s.x, s.y);
      if (guide !== null || Math.hypot(pos.x - s.x, pos.y - s.y) < INTERACTION.dropGuideRadius) {
        card.biasToward(s.x, s.y, frameRateFactor(INTERACTION.dropBias, 1 / 60));
      }
    } else {
      this.slotHint.alpha = lerp(this.slotHint.alpha, 0, 0.18);
    }
  }

  /** 在某个落位画一圈淡金轮廓（位置反馈）。 */
  private drawSlotHint(x: number, y: number): void {
    const g = this.slotHint;
    g.clear();
    const w = this.cardW * 0.94;
    const h = this.cardH * 0.94;
    g.roundRect(x - w / 2, y - h / 2, w, h, 10);
    g.stroke({ width: 1.5, color: 0xe8c884, alpha: 0.55 });
    g.alpha = lerp(g.alpha, 1, 0.16);
  }

  private decideSettle(card: TarotCard): { mode: SettleMode; x: number; y: number } {
    // 已经落桌的牌：随手挪，落在哪就是哪（不参与抽牌计数）
    if (this.placed.has(card)) {
      const t = this.clampToTable(card.posX, card.posY);
      return { mode: 'slot', x: t.x, y: t.y };
    }
    const step = useTarotStore.getState().ritualStep;

    // 轻点牌堆 = 抽一张：沿用抽牌动作与牌堆里的朝向，自动落到第一个空位
    if (
      step === 'draw' &&
      this.drawIdx < 3 &&
      card.dragDistance < INTERACTION.tapThreshold
    ) {
      const idx = this.claimSlot(card);
      if (idx >= 0) {
        const s = this.revealSlots()[idx];
        return { mode: 'slot', x: s.x, y: s.y };
      }
    }

    // 点击（几乎没移动）不算拖拽：牌安静地回到牌堆，避免误触飞出
    if (card.dragDistance < INTERACTION.tapThreshold) {
      return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
    }

    // 洗牌阶段牌堆被藏起，这里只做兜底：任何拖动都安静归堆
    if (step === 'shuffle') {
      return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
    }

    const d = dist(card.posX, card.posY, this.deckSlot.x, this.deckSlot.y);
    const speed = Math.hypot(card.velX, card.velY);
    const farEnough = d > Math.max(150, this.vw * 0.2) || speed > 950;
    if (farEnough) {
      if (step === 'draw' && this.drawIdx < 3) {
        // 宽容落点：松手时离某个空位够近 → 吸进去；否则保持自由摆牌的位置
        const slots = this.revealSlots();
        const occupied = this.occupiedSlots(card);
        const hit = pickDropSlot(
          { x: card.posX, y: card.posY },
          slots,
          occupied,
          INTERACTION.dropRadius,
        );
        if (hit !== null) {
          this.slotClaims.set(card, hit);
          return { mode: 'slot', x: slots[hit].x, y: slots[hit].y };
        }
        const t = this.clampToTable(card.posX, card.posY);
        return { mode: 'slot', x: t.x, y: t.y };
      }
      return { mode: 'slot', x: this.revealSlot.x, y: this.revealSlot.y };
    }
    return { mode: 'deck', x: this.deckSlot.x, y: this.deckSlot.y };
  }

  private onCardSettled(card: TarotCard, mode: SettleMode): void {
    const store = useTarotStore.getState();
    const label = card.def.nameZh ?? card.def.name;
    if (mode === 'slot') {
      // 已落桌的牌只是被挪了位置：朝向不变、不重复记账
      if (this.placed.has(card)) return;
      this.placed.add(card);
      card.revealed = true;
      // 朝向随牌走：不在这里掷骰子，牌在洗牌时就带好了正/逆位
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
      this.slotClaims.delete(card);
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
      if (store.ritualStep === 'draw') {
        // 抽牌阶段被送回牌堆：算一次“没搞清楚”，用来升级提示语
        store.noteStepFail();
      }
      if (store.ritualStep !== 'shuffle') {
        store.pushEvent('return', `${label} 归位`);
      }
    }
  }

  private syncCardState(card: TarotCard, state: TarotCard['state']): void {
    // 挪动已落桌的牌时，把这张牌抬到最上层
    if (state === 'dragging' && this.placed.has(card)) {
      this.zSeq += 1;
      card.setZBase(10 + (this.zSeq % 40));
    }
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
    this.refW = refW;
    this.refH = refH;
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
    // 牌显示尺寸：横屏按「三张横排 + 转向后牌堆」约束封顶；
    // 竖屏（手机）不再按三张横排压窄——牌是画面主角，给到约 1/3 屏宽、最多 120。
    const cardCap = this.isLandscape
      ? Math.min(fitMax, 150)
      : Math.min(Math.min(w * 0.34, h * 0.2), 120);
    const baseCardW = this.isLandscape ? refW * 0.62 : Math.min(w * 0.34, h * 0.2);
    this.cardW = clamp(baseCardW, 60, Math.max(60, cardCap));
    this.cardH = this.cardW * (12 / 7);
    this.deck.setDisplaySize(this.cardW, this.cardH);
    for (const card of this.freeCards) {
      card.setDisplaySize(this.cardW, this.cardH);
      // 正在 settle 的牌：窗口尺寸变化后 slot 位置已变，需把目标位跟到新坐标
      const mode = card.currentSettleMode;
      if (mode === 'slot') {
        const claim = this.slotClaims.get(card);
        if (claim !== undefined) {
          const s = this.revealSlots()[claim];
          card.retargetSettle(s.x, s.y);
        } else {
          card.retargetSettle(this.revealSlot.x, this.revealSlot.y);
        }
      } else if (mode === 'deck') {
        card.retargetSettle(this.deckSlot.x, this.deckSlot.y);
      }
    }
    this.slotHint.clear();
    this.slotHint.alpha = 0;

    // 氛围层跟随：用“参照尺寸”（refW/refH）计算 → 烛光/金环/阴影保持不变，背景不随牌变小
    // 烛光氛围：竖屏收一档，避免整片糊在牌后面
    const candleScale = (this.isLandscape ? refH * 3.4 : Math.min(refH * 3.4, this.vh * 1.15)) / 512;
    this.candle.position.set(this.deckSlot.x, this.deckSlot.y + (this.isLandscape ? refH * 0.6 : this.cardH * 1.1));
    this.candle.scale.set(candleScale);
    // 牌堆落影：横屏按参照尺寸，竖屏按牌的实际尺寸；
    // 已分成多摞时改成一条横贯的浅影，避免三坨黑影各占一块。
    this.layoutDeckShadow();
    this.ringBaseScale = ((this.isLandscape ? refW * 2.4 : this.cardW * 3.2)) / 512;
    this.deckRing.position.set(this.deckSlot.x, this.deckSlot.y);
    this.deckRing.scale.set(this.ringBaseScale);
    this.moonlight.position.set(w / 2, 0);
    this.moonlight.width = w;
    this.moonlight.height = h * 0.6;
    this.noise.width = w;
    this.noise.height = h;
    // 暗角按屏幕形状铺，不再用正方形撑满（竖屏会露出一块梯形亮斑）
    this.vignette.position.set(w / 2, h / 2);
    this.vignette.width = w * 1.5;
    this.vignette.height = h * 1.4;

    // 牌堆与揭示位（不再重复 scale，避免与呼吸动画冲突）
    this.deck.position.set(this.deckSlot.x, this.deckSlot.y);
    if (this.cutSegments.length > 1 && useTarotStore.getState().ritualStep === 'cut') {
      this.layoutCutPiles();
    }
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

    const reduced = prefersReducedMotion();

    // 牌堆呼吸：4s 周期，极轻微。减少动态效果时保持静止。
    const breathe = reduced ? 1 : 1 + Math.sin(now / 4000) * 0.0035;
    this.deck.scale.set(breathe);

    // 烛火微扰 + 悬停回应（PC 悬停牌堆时烛光渐亮）
    this.candleBoost = lerp(this.candleBoost, this.deckHovered ? 1 : 0, 0.08);
    // 竖屏烛光压暗一些，避免在牌后摊成一大片
    const baseGlow = this.isLandscape ? 0.42 : 0.26;
    this.candle.alpha = reduced
      ? baseGlow + this.candleBoost * 0.1
      : baseGlow + Math.sin(now / 900) * 0.02 + Math.sin(now / 311) * 0.015 + this.candleBoost * 0.1;

    // 新手光引：首次交互前，金环呼吸 + 顶牌轻轻抬起（演示「可以拿起」）
    const showDemo = !hideTableDeck && !this.hasInteracted && !this.deckHovered && this.deck.count > 0;
    if (showDemo) {
      const pulse = reduced ? 0.5 : Math.abs(Math.sin(now / 900));
      this.deckRing.alpha = 0.14 + pulse * 0.2;
      this.deckRing.scale.set(this.ringBaseScale * (1 + pulse * 0.045));
      const top = this.deck.top;
      if (top) top.y = top.posY - pulse * 12;
    } else {
      this.deckRing.alpha = lerp(this.deckRing.alpha, 0, 0.06);
      const top = this.deck.top;
      if (top) top.y = top.posY;
    }

    // 拖动抽牌：先把牌往最近的空位轻推一点，再跑物理，牌在同一帧就能跟上
    let dragged: TarotCard | null = null;
    for (const card of this.freeCards) {
      if (card.isDragging) {
        dragged = card;
        break;
      }
    }
    if (dragged) this.updateSlotFeedback(dragged);
    else this.slotHint.alpha = lerp(this.slotHint.alpha, 0, 0.18);

    for (const card of this.freeCards) card.update(dt);

    // 转向吸附：松手后牌堆缓动到 ±90°（牌不在 freeCards 里、没有自己的物理循环，
    // 所以这段补间必须由桌面驱动）。
    if (this.turnAnim) {
      const t = Math.min((now - this.turnAnim.t0) / motionMs(TURN_SNAP_MS), 1);
      const k = 1 - Math.pow(1 - t, 3); // ease-out cubic
      const rot = this.turnAnim.from + (this.turnAnim.to - this.turnAnim.from) * k;
      if (t >= 1) {
        // 牌堆里的牌没有逐帧 update，必须用 instant 才能真正落在 ±90°
        this.deck.setCardRotation(this.turnAnim.to, true);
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
