import { Container, FederatedPointerEvent, Texture } from 'pixi.js';
import { TarotCard } from './TarotCard';
import type { CardDef } from '../types/tarot';

/**
 * Deck：牌堆。
 *  - 堆内牌不可交互（只有最上层可被“拿起”），层级用轻微错位表现；
 *  - pointerdown 在牌堆容器上处理：把最上层牌交给场景（onPull）。
 */

export class Deck extends Container {
  private cards: TarotCard[] = [];
  private cardW = 0;
  private cardH = 0;
  private onPull: ((card: TarotCard, x: number, y: number, e: FederatedPointerEvent) => void) | null = null;
  private onCardCreated: ((card: TarotCard) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private defs: CardDef[],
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
    const total = this.defs.reduce(
      (acc, def) => acc + (this.faceTextures.get(def.id) ? 1 : 0),
      0,
    );
    let i = 0;
    for (const def of this.defs) {
      const face = this.faceTextures.get(def.id);
      if (!face) continue;
      const card = new TarotCard(def, this.canvas, this.back, face);
      card.setDisplaySize(this.cardW, this.cardH);
      card.zIndex = i;
      card.eventMode = 'none';
      const off = i - (total - 1) / 2; // 居中对称错位，露出叠层、看得出是一副牌
      card.place(off * 0.4, off * 1.2, 0);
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

  setDisplaySize(w: number, h: number): void {
    this.cardW = w;
    this.cardH = h;
    for (const card of this.cards) card.setDisplaySize(w, h);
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
  }

  destroyDeck(): void {
    for (const card of this.cards) card.destroyCard();
    this.cards = [];
    this.removeChildren();
  }

  private refreshTopInteractive(): void {
    for (let i = 0; i < this.cards.length; i++) {
      this.cards[i].eventMode = i === this.cards.length - 1 ? 'static' : 'none';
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
