/**
 * 切牌手感实验（独立页，不进主流程）。
 *
 * 打开：/cut-demo.html
 *
 * 手感三件事：
 *   1) 弹簧，不是线性缓动——牌有质量：跟手有一点点滞后，松手带余速，落定前微微回弹。
 *   2) 拎起来的那摞整块跟着手走，横拖时整摞会「倾」一点，像有厚度的纸。
 *   3) 落摞、叠回时给一点向下的冲量，落定时"沉"一下。
 *
 * 性能：78 张牌只建一次；每帧只做「弹簧积分 + place」，不重建、不换 zIndex。
 * 积分固定步长 1/120s，跟屏幕刷新率解耦，60/120Hz 手感一致。
 */

import { Application, Container } from 'pixi.js';
import { TarotCard } from '../tarot/TarotCard';
import { createBackTexture } from '../tarot/CardBack';
import { createFaceTexture } from '../tarot/CardFace';
import { FULL_DECK } from '../logic/catalog';

const CLAMP = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** 簧片：阻尼比约 0.87——冲得快、停得稳、只回弹一下。 */
const STIFF = 260;
const DAMP = 28;
const STEP = 1 / 120;

/** 摞里每张牌的错位，越小越紧实。 */
const OFFSET_Y = 0.5;
const OFFSET_X = 0.15;

interface Pile {
  cards: TarotCard[];
  x: number;
  y: number;
  /** 叠回顺序：1 = 最先落底；0 = 未选 */
  order: number;
  lifted: boolean;
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface DragState {
  pileIndex: number;
  startX: number;
  startY: number;
  moving: TarotCard[];
  /** 拎起瞬间，每张牌相对指针的偏移，保证起手不跳 */
  anchors: Map<TarotCard, { dx: number; dy: number }>;
}

class CutDemo {
  private app = new Application();
  private root = new Container();
  private cards: TarotCard[] = [];
  private piles: Pile[] = [];

  private bodies = new Map<TarotCard, Body>();
  private targets = new Map<TarotCard, { x: number; y: number }>();

  private cardW = 96;
  private cardH = 138;
  private deckX = 0;
  private deckY = 0;

  private drag: DragState | null = null;
  private pointer = { x: 0, y: 0 };
  private lastPointer = { x: 0, y: 0, t: 0 };
  private pointerVX = 0;
  private pointerVY = 0;
  private choosing = 0;
  private busy = false;
  private finished = false;
  private acc = 0;

  private hintEl = document.getElementById('hint') as HTMLElement;
  private subEl = document.getElementById('sub') as HTMLElement;
  private fpsEl = document.getElementById('fps') as HTMLElement;

  public async start(): Promise<void> {
    await this.app.init({
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      resizeTo: window,
    });
    const host = document.getElementById('app') as HTMLElement;
    host.appendChild(this.app.canvas);

    this.app.stage.addChild(this.root);
    this.root.hitArea = this.app.screen;
    this.root.eventMode = 'static';
    this.root.on('pointerdown', this.onDown, this);
    this.root.on('pointermove', this.onMove, this);
    this.root.on('pointerup', this.onUp, this);
    this.root.on('pointerupoutside', this.onUp, this);

    this.app.ticker.add(this.tick, this);
    window.addEventListener('resize', () => this.onResize());

    // 调试用：控制台可读状态
    (window as unknown as { __cut: CutDemo }).__cut = this;

    await this.buildDeck();
    this.onResize();
    this.resetPiles();
    this.bindUI();
  }

  // ------------------------------------------------------------------ 建牌

  private async buildDeck(): Promise<void> {
    const back = createBackTexture();
    for (const def of FULL_DECK) {
      const card = new TarotCard(def, this.app.canvas as HTMLCanvasElement, back, createFaceTexture(def));
      card.eventMode = 'none';
      card.flip(false, true); // 背面朝上
      card.place(0, 0, 0);
      this.cards.push(card);
      this.root.addChild(card);
      this.targets.set(card, { x: 0, y: 0 });
      this.bodies.set(card, { x: 0, y: 0, vx: 0, vy: 0 });
    }
  }

  // ------------------------------------------------------------------ 布局

  private onResize(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this.cardW = CLAMP(w * 0.072, 68, 108);
    this.cardH = Math.round(this.cardW * 1.44);
    this.deckX = w < 720 ? w * 0.62 : w * 0.66;
    this.deckY = h * 0.56;
    this.cards.forEach((c) => c.setDisplaySize(this.cardW, this.cardH));
    this.root.hitArea = this.app.screen;
    this.relayout(false);
  }

  private relayout(smooth = true): void {
    const n = this.piles.length;
    if (n === 0) return;
    const gap = this.cardW * 1.5;
    const centerX = this.deckX - ((n - 1) * gap) / 2;

    this.piles.forEach((pile, i) => {
      pile.x = centerX + i * gap;
      // 以"桌面"为底对齐：薄摞自然坐得高一点，像真的摆在桌上
      pile.y = this.deckY + (pile.lifted ? -12 : 0);
      pile.cards.forEach((card, j) => {
        // 牌是往上叠的：底牌坐桌上，越上面的牌 y 越小
        const tx = pile.x + j * OFFSET_X;
        const ty = pile.y - j * OFFSET_Y;
        this.targets.set(card, { x: tx, y: ty });
        if (!smooth) {
          const b = this.bodies.get(card);
          if (b) {
            b.x = tx;
            b.y = ty;
            b.vx = 0;
            b.vy = 0;
          }
          card.place(tx, ty, 0);
        }
      });
    });
  }

  private resetPiles(): void {
    this.busy = false;
    this.finished = false;
    this.choosing = 0;
    this.drag = null;
    this.piles = [{ cards: this.cards.slice(), x: this.deckX, y: this.deckY, order: 0, lifted: false }];
    this.relayout(false);
    this.setHint('按住牌堆，向下拖开第一刀', '松手即落；二分一刀，三分两刀');
  }

  /** 指针落在哪一摞上（从上往下找，上面的优先）。命中区按整摞的实际高度算。 */
  private pickPile(x: number, y: number): number {
    const halfW = this.cardW * 0.5;
    const halfH = this.cardH * 0.5;
    for (let i = this.piles.length - 1; i >= 0; i -= 1) {
      const p = this.piles[i];
      const top = p.y - Math.max(0, p.cards.length - 1) * OFFSET_Y - halfH;
      const bottom = p.y + halfH;
      if (x >= p.x - halfW && x <= p.x + halfW && y >= top && y <= bottom) return i;
    }
    return -1;
  }

  // ------------------------------------------------------------------ 交互

  private onDown(e: { global: { x: number; y: number } }): void {
    if (this.busy || this.finished) return;
    this.pointer.x = e.global.x;
    this.pointer.y = e.global.y;
    this.lastPointer = { x: e.global.x, y: e.global.y, t: performance.now() };
    this.pointerVX = 0;
    this.pointerVY = 0;

    const index = this.pickPile(e.global.x, e.global.y);
    if (index < 0) return;
    const pile = this.piles[index];

    // 三摞阶段：点选叠序
    if (this.piles.length >= 3) {
      this.choosePile(index);
      return;
    }

    this.drag = {
      pileIndex: index,
      startX: e.global.x,
      startY: e.global.y,
      moving: [],
      anchors: new Map(),
    };
    pile.cards.forEach((card, j) => {
      // 按住先微微提 3px：有"被拎住"的即时反馈
      this.targets.set(card, { x: pile.x + j * OFFSET_X, y: pile.y - j * OFFSET_Y - 3 });
    });
  }

  private onMove(e: { global: { x: number; y: number } }): void {
    const now = performance.now();
    const dt = Math.max(1, now - this.lastPointer.t);
    // 指针速度（px/s），做一点平滑，避免抖动
    this.pointerVX = this.pointerVX * 0.6 + ((e.global.x - this.lastPointer.x) / dt) * 1000 * 0.4;
    this.pointerVY = this.pointerVY * 0.6 + ((e.global.y - this.lastPointer.y) / dt) * 1000 * 0.4;
    this.lastPointer = { x: e.global.x, y: e.global.y, t: now };
    this.pointer.x = e.global.x;
    this.pointer.y = e.global.y;

    const d = this.drag;
    if (!d) return;

    const pile = this.piles[d.pileIndex];
    const dy = e.global.y - d.startY;

    if (d.moving.length === 0) {
      // 一动手就切：阈值 8px，别让人先拖一段"死区"
      const dist = Math.hypot(e.global.x - d.startX, dy);
      if (dist < 8) return;
      const frac = CLAMP(dy / (this.cardH * 1.25), 0.15, 0.85);
      const k = CLAMP(Math.round(pile.cards.length * frac), 1, pile.cards.length - 1);
      // 上面 k 张被拎起来：先记下它们此刻相对指针的位置，起手不跳
      d.moving = pile.cards.splice(pile.cards.length - k);
      d.moving.forEach((card) => {
        const b = this.bodies.get(card);
        const dx = b ? b.x - e.global.x : 0;
        const dyv = b ? b.y - e.global.y : 0;
        d.anchors.set(card, { dx, dy: dyv });
      });
      this.setHint('这就是切开 · 松手落成一摞', `下摞 ${pile.cards.length} 张 · 上摞 ${k} 张`);
      return;
    }

    d.moving.forEach((card) => {
      const a = d.anchors.get(card);
      if (!a) return;
      this.targets.set(card, { x: e.global.x + a.dx, y: e.global.y + a.dy });
    });
  }

  private onUp(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;

    if (d.moving.length === 0) {
      // 没拖动就是点了一下：两摞时可以点一摞直接叠回
      if (this.piles.length === 2) this.choosePile(d.pileIndex);
      return;
    }

    // 松手把速度交给牌：甩出去会自己滑一小段再停
    const vx = CLAMP(this.pointerVX, -1400, 1400);
    const vy = CLAMP(this.pointerVY, -1400, 1400);
    d.moving.forEach((card) => {
      const b = this.bodies.get(card);
      if (b) {
        b.vx = vx;
        b.vy = vy;
      }
    });

    this.piles.push({
      cards: d.moving,
      x: this.pointer.x,
      y: this.pointer.y + this.cardH * 0.18,
      order: 0,
      lifted: false,
    });
    this.choosing = 0;
    this.relayout();

    if (this.piles.length === 2) {
      this.setHint('已切成两摞 · 再拖一刀就是三分', '也可以直接点一摞，把它叠回去');
    } else {
      this.setHint('三摞已分开 · 依次点选决定叠序', '先点的先落底；选满三摞自动叠回');
    }
  }

  private choosePile(index: number): void {
    const pile = this.piles[index];
    if (pile.order > 0 || this.busy) return;
    this.choosing += 1;
    pile.order = this.choosing;
    pile.lifted = true;
    this.relayout();

    if (this.choosing >= this.piles.length) {
      this.setHint('叠回去 · 上一摞压下一摞', '');
      this.stackBack();
    } else {
      this.setHint(`已选 ${this.choosing}/${this.piles.length} 摞`, '再点一摞，决定它压在谁上面');
    }
  }

  private stackBack(): void {
    this.busy = true;
    const ordered = this.piles.slice().sort((a, b) => a.order - b.order);
    let index = 0;
    for (const pile of ordered) {
      for (const card of pile.cards) {
        this.targets.set(card, { x: this.deckX + index * OFFSET_X, y: this.deckY - index * OFFSET_Y });
        index += 1;
      }
      // 压下去的那一下：给一点向下的冲量
      pile.cards.forEach((card) => {
        const b = this.bodies.get(card);
        if (b) b.vy += 120;
      });
    }
    window.setTimeout(() => {
      this.busy = false;
      this.finished = true;
      this.piles = [
        {
          cards: ordered.flatMap((p) => p.cards),
          x: this.deckX,
          y: this.deckY,
          order: 0,
          lifted: false,
        },
      ];
      this.choosing = 0;
      this.relayout(false);
      this.setHint('叠回完成 · 78 张', '点「重置」再来一次');
    }, 720);
  }

  // ------------------------------------------------------------------ 物理

  private tick(): void {
    const frame = Math.min(0.064, this.app.ticker.deltaMS / 1000);
    this.acc += frame;

    let steps = 0;
    while (this.acc >= STEP && steps < 8) {
      this.integrate(STEP);
      this.acc -= STEP;
      steps += 1;
    }

    for (const card of this.cards) {
      const b = this.bodies.get(card);
      if (!b) continue;
      // 横向速度带一点倾角：一叠纸被拎着走时会歪
      const tilt = CLAMP(b.vx * -0.00008, -0.05, 0.05);
      card.place(b.x, b.y, tilt);
    }

    if (this.fpsEl) this.fpsEl.textContent = `${Math.round(this.app.ticker.FPS)} fps`;
  }

  private integrate(step: number): void {
    for (const card of this.cards) {
      const b = this.bodies.get(card);
      const t = this.targets.get(card);
      if (!b || !t) continue;
      const ax = (t.x - b.x) * STIFF - b.vx * DAMP;
      const ay = (t.y - b.y) * STIFF - b.vy * DAMP;
      b.vx += ax * step;
      b.vy += ay * step;
      b.x += b.vx * step;
      b.y += b.vy * step;
    }
  }

  // ------------------------------------------------------------------ 收尾

  private setHint(main: string, sub: string): void {
    if (this.hintEl) this.hintEl.textContent = main;
    if (this.subEl) this.subEl.textContent = sub;
  }

  private bindUI(): void {
    const reset = document.getElementById('reset');
    reset?.addEventListener('click', () => this.resetPiles());
  }
}

new CutDemo()
  .start()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
  });
