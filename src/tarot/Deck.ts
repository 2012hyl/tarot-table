import { Container, FederatedPointerEvent, Texture } from 'pixi.js';
import { TarotCard } from './TarotCard';
import type { PileCard } from '../logic/deck';

/**
 * Deck：牌堆。
 *  - 堆内牌不可交互（只有最上层可被“拿起”），层级用轻微错位表现；
 *  - pointerdown 在牌堆容器上处理：把最上层牌交给场景（onPull）。
 */

/** 整叠最多露出多少纵向厚度（px）：压住厚度，避免 78 张堆成一块板。 */
const MAX_STACK_SPREAD = 13;

export class Deck extends Container {
  private cards: TarotCard[] = [];
  private cardW = 0;
  private cardH = 0;
  private onPull: ((card: TarotCard, x: number, y: number, e: FederatedPointerEvent) => void) | null = null;
  private onCardCreated: ((card: TarotCard) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private pile: PileCard[],
    private back: Texture,
    private faceTextures: Map<string, Texture>,
  ) {
    super();
    this.eventMode = 'static';
    this.cursor = 'grab';
    this.on('pointerdown', this.onDeckPointerDown, this);
  }

  setPullHandler(handler: (card: TarotCard, x: number, y: number, e: FederatedPointerEvent) => void): void {
    this.onPull = handler;
  }

  setCardCreatedHandler(handler: (card: TarotCard) => void): void {
    this.onCardCreated = handler;
  }

  get count(): number {
    return this.cards.length;
  }

  get top(): TarotCard | null {
    return this.cards.length > 0 ? this.cards[this.cards.length - 1] : null;
  }

  build(): void {
    // 错位以「叠心」为原点对称展开：牌堆旋转时绕自身中心转，
    // 不会绕着叠外某点甩偏（90° 转向时整叠“飞”出原位/出屏）。
    const total = this.pile.reduce(
      (acc, p) => acc + (this.faceTextures.get(p.def.id) ? 1 : 0),
      0,
    );
    let i = 0;
    for (const p of this.pile) {
      const face = this.faceTextures.get(p.def.id);
      if (!face) continue;
      const card = new TarotCard(p.def, this.canvas, this.back, face);
      // 朝向随牌走：建牌堆时就把洗牌定下的朝向安在牌上
      card.setReversed(p.reversed);
      card.setDisplaySize(this.cardW, this.cardH);
      card.zIndex = i;
      card.eventMode = 'none';
      // 居中对称错位：78 张若按 1.2px 递进会堆成 93px 的厚砖，
      // 这里把「整叠露出的厚度」压住，远看是一副薄牌而不是一块黑板。
      const off = i - (total - 1) / 2;
      const spread = Math.max(-MAX_STACK_SPREAD, Math.min(MAX_STACK_SPREAD, off * 0.5));
      card.place(off * 0.16, spread, 0);
      this.cards.push(card);
      this.addChild(card);
      this.onCardCreated?.(card);
      i++;
    }
    this.refreshTopInteractive();
  }

  /** 牌堆张数（供切牌分摞计算）。 */
  get size(): number {
    return this.cards.length;
  }

  /** 直接摆放第 i 张牌（切牌阶段的分摞坐标由场景决定）。 */
  placeCardAt(i: number, x: number, y: number, z: number, rotation = 0): void {
    const card = this.cards[i];
    if (!card) return;
    card.zIndex = z;
    card.eventMode = 'none';
    card.place(x, y, rotation);
  }

  /** 显示/隐藏第 i 张牌（分摞时只留每摞最上面那张，避免 78 层叠加出重影）。 */
  setCardVisible(i: number, visible: boolean): void {
    const card = this.cards[i];
    if (card) card.visible = visible;
  }

  /** 单独开关第 i 张牌的接触阴影。 */
  setCardShadow(i: number, visible: boolean): void {
    const card = this.cards[i];
    if (card) card.setShadowVisible(visible);
  }

  /** 全部显示（并回一摞后调用）。 */
  showAllCards(): void {
    for (const card of this.cards) card.visible = true;
  }

  setDisplaySize(w: number, h: number): void {
    this.cardW = w;
    this.cardH = h;
    for (const card of this.cards) card.setDisplaySize(w, h);
  }

  /** 整副牌朝向取反：替他人占卜转向时用（从对面看，正逆互换）。 */
  flipAll(): void {
    for (const card of this.cards) card.setReversed(!card.reversed);
  }

  /** 让牌堆里每张牌绕自己的中心旋转（牌堆容器本身不转，故整叠不会甩出屏） */
  setCardRotation(rotation: number, instant = false): void {
    for (const card of this.cards) {
      if (instant) card.setRotationImmediate(rotation);
      else card.setTargetRotation(rotation);
    }
  }

  /** 当前牌堆旋转角度（取第一张牌的角度） */
  get cardRotation(): number {
    return this.cards[0]?.rotation ?? 0;
  }

  /** 把最上层牌从堆中取出（不移除交互，交互由调用方接管）。 */
  pullTopCard(): TarotCard | null {
    const top = this.top;
    if (!top) return null;
    this.cards.pop();
    this.removeChild(top);
    this.refreshTopInteractive();
    return top;
  }

  /** 把一张自由牌放回堆顶（调用方需先确保其坐标已就位）。 */
  returnCard(card: TarotCard, rotation = 0): void {
    // 与 build() 同一套居中错位：push 前取索引，偏移相对叠心对称
    const i = this.cards.length;
    const total = i + 1;
    const off = i - (total - 1) / 2;
    card.zIndex = i;
    card.eventMode = 'none';
    this.cards.push(card);
    this.addChild(card);
    card.place(off * 0.4, off * 1.2, rotation);
    this.refreshTopInteractive();
    this.updateShadowStack();
  }

  /** 只有最上层牌保留投影，避免整叠阴影叠加成黑块。 */
  private updateShadowStack(): void {
    for (let i = 0; i < this.cards.length; i++) {
      this.cards[i].setShadowVisible(false);
    }
  }

  destroyDeck(): void {
    for (const card of this.cards) card.destroyCard();
    this.cards = [];
    this.removeChildren();
  }

  private refreshTopInteractive(): void {
    for (let i = 0; i < this.cards.length; i++) {
      this.cards[i].eventMode = i === this.cards.length - 1 ? 'static' : 'none';
      // 牌堆里的牌不各自投影：整叠投影由场景的 deckShadow 统一画，
      // 否则 78 张的贴地阴影会叠成一整块梯形黑斑（手机竖屏尤其明显）
      this.cards[i].setShadowVisible(false);
    }
    this.cursor = this.cards.length > 0 ? 'grab' : 'default';
    this.eventMode = this.cards.length > 0 ? 'static' : 'none';
  }

  private onDeckPointerDown(e: FederatedPointerEvent): void {
    const top = this.top;
    if (!top) return;
    e.stopPropagation();
    // 必须先取全局坐标再移出牌堆：
    // removeChild 之后 getGlobalPosition() 会因失去父级而退化为局部坐标（≈0,0 左上角）
    const g = top.getGlobalPosition();
    const card = this.pullTopCard();
    if (card) this.onPull?.(card, g.x, g.y, e);
  }
}
