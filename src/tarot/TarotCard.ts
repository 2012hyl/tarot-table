import {
  Container,
  FederatedPointerEvent,
  Sprite,
  Texture,
} from 'pixi.js';
import type { CardDef, CardState } from '../types/tarot';
import {
  CARD_POSITION_SPRING,
  CARD_ROTATION_SPRING,
  CARD_SCALE_SPRING,
  easeInOutSine,
  springStep,
} from '../physics/spring';
import { clamp, lerp } from '../physics/vec2';
import { createContactShadowTexture } from './atmosphere';
import { INTERACTION } from '../config/interaction';
import { prefersReducedMotion } from '../lib/motion';

export type SettleMode = 'deck' | 'slot';

export interface SettleDecision {
  mode: SettleMode;
  x: number;
  y: number;
}

export interface CardCallbacks {
  onState?: (card: TarotCard, state: CardState) => void;
  onRelease?: (card: TarotCard) => SettleDecision;
  onSettled?: (card: TarotCard, mode: SettleMode) => void;
}

/**
 * TarotCard：一张塔罗牌的物理实体。
 *
 * 手感模型：
 *  - 拖拽中：位置直接跟手（零延迟），速度以指数平滑估计；
 *  - 松手后：位置/旋转/缩放分别由弹簧接管（带初速度），
 *    于是自然产生「惯性滑行 → 过冲回弹 → 落定」；
 *  - 悬停：弹簧驱动轻微抬升与放大。
 *
 * React 不参与任何逐帧逻辑；状态只在「转变」时经回调上报 store。
 */
export class TarotCard extends Container {
  readonly def: CardDef;
  state: CardState = 'idle';
  revealed = false;

  private _reversed = false;

  get reversed(): boolean {
    return this._reversed;
  }

  setReversed(v: boolean): void {
    this._reversed = v;
    // 逆位 = 牌面上下倒转 180°（牌背对称，不用动）
    this.faceSprite.rotation = v ? Math.PI : 0;
  }

  /** 落桌牌的层级基准：让「最近操作的那张」压在上面（每帧不再被强制改写）。 */
  setZBase(z: number): void {
    this.zBase = z;
    if (!this.dragging) this.zIndex = z;
  }

  /** 立即设置旋转角度（不带动画，拖拽转向时用） */
  setRotationImmediate(rotation: number): void {
    this.rot = rotation;
    this.targetRot = rotation;
    this.rotVel = 0;
    this.applyTransform();
  }

  /** 设置目标旋转角度（由旋转弹簧动画驱动） */
  setTargetRotation(rotation: number): void {
    this.targetRot = rotation;
  }

  private front: Container;
  private backSprite: Sprite;
  private faceSprite: Sprite;
  private shadow: Sprite;

  /** 画布元素：拖拽用原生 PointerEvent + pointer capture（鼠标/触摸通吃，不依赖 Pixi 全局事件）。 */
  private canvas: HTMLCanvasElement;
  private captured = false;

  // 物理量（独立于 Pixi 变换，避免与拖拽直接赋值打架）
  private px = 0;
  private py = 0;
  private vx = 0;
  private vy = 0;
  private rot = 0;
  private rotVel = 0;
  private scaleCur = 1;
  private scaleVel = 0;

  // 弹簧目标
  private targetX = 0;
  private targetY = 0;
  private targetRot = 0;
  private targetScale = 1;

  private settleMode: SettleMode | null = null;

  // 拖拽状态
  private dragging = false;
  private pointerId = -1;
  /** 本次拖拽来自触屏：触屏时把牌抬得更高，避免手指挡住牌面。 */
  private touchPointer = false;
  private grabDX = 0;
  private grabDY = 0;
  private lastT = 0;
  private liftY = 0;
  /** 本次拖拽累计移动距离（用于区分「点击」与「拖拽」）。 */
  private dragDist = 0;

  // 翻牌（scaleX 模拟 3D 翻转）
  private flipT: number | null = null;
  private flipToRevealed = false;

  private free = false;
  private zBase = 10;
  private callbacks: CardCallbacks = {};

  constructor(def: CardDef, canvas: HTMLCanvasElement, back: Texture, face: Texture) {
    super();
    this.def = def;
    this.canvas = canvas;

    this.shadow = new Sprite(createContactShadowTexture());
    this.shadow.anchor.set(0.5, 0.72);
    this.shadow.alpha = 0.4;
    this.addChild(this.shadow);

    this.front = new Container();
    this.backSprite = new Sprite(back);
    this.backSprite.anchor.set(0.5);
    this.faceSprite = new Sprite(face);
    this.faceSprite.anchor.set(0.5);
    this.faceSprite.visible = false;
    this.front.addChild(this.backSprite, this.faceSprite);
    this.addChild(this.front);

    this.eventMode = 'none';
  }

  setCallbacks(callbacks: CardCallbacks): void {
    this.callbacks = callbacks;
  }

  /** 设定显示尺寸（响应式：旋转屏幕时由场景统一更新）。 */
  /** 牌堆里只有最上面那张需要投影：78 张的阴影叠加会糊成一大块。 */
  setShadowVisible(visible: boolean): void {
    this.shadow.visible = visible;
  }
  setDisplaySize(w: number, h: number): void {
    this.backSprite.width = w;
    this.backSprite.height = h;
    this.faceSprite.width = w;
    this.faceSprite.height = h;
    this.shadow.width = w * 1.18;
    this.shadow.height = h * 0.58;
    this.shadow.y = h * 0.3;
  }

  /** 物理量读取（供场景做落点判定；写入仍由卡牌自己负责）。 */
  get posX(): number {
    return this.px;
  }

  get posY(): number {
    return this.py;
  }

  get velX(): number {
    return this.vx;
  }

  get velY(): number {
    return this.vy;
  }

  get dragDistance(): number {
    return this.dragDist;
  }

  /** 是否正在被手指/鼠标拖拽（供场景做落点牵引与位置提示）。 */
  get isDragging(): boolean {
    return this.dragging;
  }

  /** 视觉中心（包含抬升偏移），用于落点判定。 */
  get centerX(): number {
    return this.px;
  }

  get centerY(): number {
    return this.py + this.liftY;
  }

  /**
   * 落点牵引：拖动过程中把牌轻轻拉向目标空位。
   * 同时修正抓取偏移，否则下一次 pointermove 会把牌直接拽回手指位置。
   */
  biasToward(x: number, y: number, factor: number): void {
    if (!this.dragging) return;
    const k = clamp(factor, 0, 1);
    this.grabDX += (x - this.px) * k;
    this.grabDY += (y - (this.py + this.liftY)) * k;
    this.px += (x - this.px) * k;
    this.py += (y - this.liftY - this.py) * k;
  }

  /** 直接放置（初始/归位），不产生动画。 */
  place(x: number, y: number, rotation = 0): void {
    this.px = x;
    this.py = y;
    this.rot = rotation;
    this.targetX = x;
    this.targetY = y;
    this.targetRot = rotation;
    this.vx = 0;
    this.vy = 0;
    this.rotVel = 0;
    this.scaleCur = 1;
    this.scaleVel = 0;
    this.targetScale = 1;
    this.liftY = 0;
    this.applyTransform();
  }

  /** 激活交互（自由牌）。牌堆中的牌不激活。 */
  attachEvents(): void {
    this.free = true;
    this.eventMode = 'static';
    this.cursor = 'grab';
    this.on('pointerdown', this.onPointerDown, this);
    this.on('pointerover', this.onPointerOver, this);
    this.on('pointerout', this.onPointerOut, this);
  }

  detachEvents(): void {
    this.free = false;
    this.eventMode = 'none';
    this.cursor = 'default';
    this.off('pointerdown', this.onPointerDown, this);
    this.off('pointerover', this.onPointerOver, this);
    this.off('pointerout', this.onPointerOut, this);
    if (this.dragging) this.cancelDrag();
  }

  /** 从当前指针事件开始一次拖拽（供牌堆把牌“交到手上”）。 */
  beginDrag(e: FederatedPointerEvent): void {
    if (this.dragging) return;
    this.dragging = true;
    this.cursor = 'grabbing';
    // 用原生事件的 pointerId，保证与 window 上收到的 pointermove/up 完全一致
    const native = e.nativeEvent as PointerEvent;
    this.pointerId = native.pointerId ?? e.pointerId;
    this.touchPointer = native.pointerType === 'touch';
    this.grabDX = this.px - e.global.x;
    this.grabDY = this.py - e.global.y;
    this.lastT = performance.now();
    this.vx = 0;
    this.vy = 0;
    this.dragDist = 0;
    this.setState('pressed');

    // 原生 PointerEvent 监听（window 级，配 pointer capture），
    // 不依赖 Pixi 的 globalpointer* 事件——PC 鼠标与触屏行为一致且可靠。
    try {
      this.canvas.setPointerCapture(this.pointerId);
      this.captured = true;
    } catch {
      this.captured = false;
    }
    window.addEventListener('pointermove', this.onNativeMove);
    window.addEventListener('pointerup', this.onNativeUp);
    window.addEventListener('pointercancel', this.onNativeUp);
  }

  /** 翻牌：reveal=true 翻到牌面，否则翻回牌背。instant=true 时直接切到最终状态，不播放动画。 */
  flip(showFace: boolean, instant = false): void {
    this.flipToRevealed = showFace;
    if (instant) {
      this.flipT = null;
      this.front.scale.x = 1;
      this.backSprite.visible = !showFace;
      this.faceSprite.visible = showFace;
      return;
    }
    // 动画从「非目标面」开始，到中点再切换到目标面；
    // 这里显式重置可见性，避免连续翻牌时前半段停在上一次的中间态。
    this.backSprite.visible = showFace;
    this.faceSprite.visible = !showFace;
    this.flipT = 0;
  }

  /** 当前是否处于 settle 动画中（供外部判断是否需要重定位目标）。 */
  get currentSettleMode(): SettleMode | null {
    return this.settleMode;
  }

  /** 若正在 settle，把目标位置改到新坐标（响应式 resize 时调用）。 */
  retargetSettle(x: number, y: number): void {
    if (this.settleMode !== null) {
      this.targetX = x;
      this.targetY = y;
    }
  }

  /** 程序化“回到牌堆”：用于洗牌抛牌后自动归堆。 */
  startReturn(x: number, y: number): void {
    if (this.settleMode !== null || this.dragging) return;
    this.settleMode = 'deck';
    this.targetX = x;
    this.targetY = y;
    this.targetRot = 0;
    this.targetScale = 1;
    this.liftY = 0;
    this.setState('settling');
  }

  /** 给一个瞬时冲量（甩开用），随后由弹簧自然滑行、过冲、归位。 */
  impulse(vx: number, vy: number, rotVel = 0): void {
    this.vx = vx;
    this.vy = vy;
    this.rotVel = rotVel;
  }

  /** 逐帧更新（仅自由牌调用）。 */
  update(dt: number): void {
    let desiredLift = 0;
    if (this.dragging) {
      // 跟手：位置已在指针事件里直接写入；这里只调倾斜与抬升
      this.targetX = this.px;
      this.targetY = this.py;
      this.targetRot = clamp(this.vx * 0.0011, -0.16, 0.16);
      this.targetScale = 1.05;
      // 触屏上把牌抬得比鼠标更高：手指不会挡住正在拖的那张牌
      desiredLift = this.touchPointer ? -INTERACTION.touchLift : -10;
    } else if (this.settleMode !== null) {
      // 松手：弹簧接管（带初速度 → 惯性滑行与过冲）
      const sx = springStep(this.px, this.vx, this.targetX, CARD_POSITION_SPRING, dt);
      this.px = sx.pos;
      this.vx = sx.vel;
      const sy = springStep(this.py, this.vy, this.targetY, CARD_POSITION_SPRING, dt);
      this.py = sy.pos;
      this.vy = sy.vel;
      this.targetRot = 0;
      this.targetScale = 1;
      desiredLift = 0;

      const speed = Math.hypot(this.vx, this.vy);
      const dPos = Math.hypot(this.targetX - this.px, this.targetY - this.py);
      if (speed < 2 && dPos < 0.6 && Math.abs(this.rot - this.targetRot) < 0.004) {
        const mode = this.settleMode;
        this.settleMode = null;
        this.vx = 0;
        this.vy = 0;
        this.px = this.targetX;
        this.py = this.targetY;
        this.setState('idle');
        this.callbacks.onSettled?.(this, mode);
      }
    } else {
      // idle / hover：静止或轻微呼吸抬升
      this.targetX = this.px;
      this.targetY = this.py;
      this.targetRot = 0;
      this.targetScale = this.state === 'hover' ? 1.03 : 1;
      desiredLift = this.state === 'hover' ? -6 : 0;
    }

    // 减少动态效果：所有过渡直接到位，但状态与落定回调照常推进
    if (prefersReducedMotion()) {
      this.px = this.targetX;
      this.py = this.targetY;
      this.vx = 0;
      this.vy = 0;
      this.rot = this.targetRot;
      this.rotVel = 0;
      this.scaleCur = this.targetScale;
      this.scaleVel = 0;
      this.liftY = desiredLift;
      if (this.flipT !== null) {
        this.flipT = null;
        this.front.scale.x = 1;
        this.backSprite.visible = !this.flipToRevealed;
        this.faceSprite.visible = this.flipToRevealed;
      }
      if (this.settleMode !== null) {
        const mode = this.settleMode;
        this.settleMode = null;
        this.setState('idle');
        this.callbacks.onSettled?.(this, mode);
      }
      this.applyTransform();
      return;
    }

    // 抬升平滑过渡（触屏抬起/回弹都不突兀）
    this.liftY = lerp(this.liftY, desiredLift, 1 - Math.exp(-dt * 14));

    // 旋转弹簧
    const r = springStep(this.rot, this.rotVel, this.targetRot, CARD_ROTATION_SPRING, dt);
    this.rot = r.pos;
    this.rotVel = r.vel;

    // 缩放弹簧
    const s = springStep(this.scaleCur, this.scaleVel, this.targetScale, CARD_SCALE_SPRING, dt);
    this.scaleCur = s.pos;
    this.scaleVel = s.vel;

    // 翻牌动画
    if (this.flipT !== null) {
      this.flipT += dt / 0.4;
      if (this.flipT >= 1) {
        this.flipT = null;
        this.front.scale.x = 1;
      } else {
        const t = easeInOutSine(this.flipT);
        const sx = Math.abs(Math.cos(t * Math.PI));
        if (this.flipT >= 0.5) {
          this.backSprite.visible = !this.flipToRevealed;
          this.faceSprite.visible = this.flipToRevealed;
        }
        this.front.scale.x = Math.max(sx, 0.001);
      }
    }

    this.applyTransform();
  }

  destroyCard(): void {
    if (this.dragging) this.cancelDrag();
    this.removeAllListeners();
    this.destroy({ children: true });
  }

  // ── 私有 ─────────────────────────────────────────────

  private onPointerDown(e: FederatedPointerEvent): void {
    this.beginDrag(e);
  }

  private onPointerOver(): void {
    if (!this.dragging && this.settleMode === null) this.setState('hover');
  }

  private onPointerOut(): void {
    if (!this.dragging && this.settleMode === null && this.state === 'hover') {
      this.setState('idle');
    }
  }

  // 注意：这两个处理器传给 window.addEventListener，必须是箭头函数字段，
  // 否则 this 指向 window（严格模式下为 undefined），拖拽会静默失效。
  private onNativeMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    // canvas 铺满视口：clientX/Y − 画布左上角 = 场景坐标（CSS px）
    const rect = this.canvas.getBoundingClientRect();
    const gx = e.clientX - rect.left;
    const gy = e.clientY - rect.top;
    const now = performance.now();
    const dt = Math.max((now - this.lastT) / 1000, 0.001);
    const nx = gx + this.grabDX;
    const ny = gy + this.grabDY;
    const instVx = (nx - this.px) / dt;
    const instVy = (ny - this.py) / dt;
    this.dragDist += Math.hypot(nx - this.px, ny - this.py);
    // 速度用指数平滑，避免单帧抖动导致惯性发飘
    this.vx = lerp(this.vx, instVx, 0.45);
    this.vy = lerp(this.vy, instVy, 0.45);
    this.px = nx;
    this.py = ny;
    this.lastT = now;
    this.setState('dragging');
  };

  private onNativeUp = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    // 系统取消（来电/系统手势）不算松手：安静归堆，不参与甩出判定
    const cancelled = e.type === 'pointercancel';
    // 停住一会儿再松手：按停滞时长衰减速度，避免用陈旧速度判定「甩出去」
    const dtStop = (performance.now() - this.lastT) / 1000;
    if (dtStop > 0.05) {
      const k = Math.exp(-dtStop / 0.09);
      this.vx *= k;
      this.vy *= k;
    }
    this.dragging = false;
    this.cursor = 'grab';
    this.removeNativeListeners();
    this.setState('released');
    const decision = cancelled
      ? ({ mode: 'deck' as SettleMode, x: 0, y: 0 })
      : this.callbacks.onRelease?.(this) ?? { mode: 'deck' as SettleMode, x: 0, y: 0 };
    this.settleMode = decision.mode;
    this.targetX = decision.x;
    this.targetY = decision.y;
    this.targetRot = 0;
    this.targetScale = 1;
    this.setState('settling');
  };

  private cancelDrag(): void {
    this.dragging = false;
    this.cursor = 'grab';
    this.removeNativeListeners();
  }

  private removeNativeListeners(): void {
    window.removeEventListener('pointermove', this.onNativeMove);
    window.removeEventListener('pointerup', this.onNativeUp);
    window.removeEventListener('pointercancel', this.onNativeUp);
    if (this.captured) {
      this.captured = false;
      try {
        this.canvas.releasePointerCapture(this.pointerId);
      } catch {
        /* 指针已失效时忽略 */
      }
    }
  }

  private setState(next: CardState): void {
    if (next === this.state) return;
    this.state = next;
    this.callbacks.onState?.(this, next);
  }

  private applyTransform(): void {
    this.x = this.px;
    this.y = this.py + this.liftY;
    this.rotation = this.rot;
    this.scale.set(this.scaleCur);
    if (this.free) this.zIndex = this.dragging ? 30 : this.zBase;
  }
}
