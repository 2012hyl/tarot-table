export type CardState = 'idle' | 'hover' | 'pressed' | 'dragging' | 'released' | 'settling';

/** 仪式步骤（状态机；洗牌开始后问题即锁定）。 */
export type RitualStep = 'table' | 'intention' | 'shuffle' | 'cut' | 'draw' | 'reveal' | 'afterglow';

export type Suit = 'major' | 'cups' | 'wands' | 'swords' | 'pentacles';

export type Element = 'fire' | 'water' | 'air' | 'earth';

export type ArcanaType = 'major' | 'minor';

export type SceneEventKind = 'pull' | 'settle' | 'reveal' | 'return' | 'reset';

export interface CardDef {
  /** 唯一稳定 id，形如 major-0 / minor-wands-10。 */
  id: string;
  code: string;
  /** 英文全名，如 "Ace of Wands"。 */
  name: string;
  /** 中文名，如 "权杖A"。 */
  nameZh: string;
  /** 大阿卡纳 0-21；小阿卡纳 1(Ace)-14(King)。 */
  number: number;
  suit: Suit;
  type: ArcanaType;
  /** 小阿卡纳元素（大阿卡纳不设）。 */
  element?: Element;
  /** 小阿卡纳等级标记：ace/two/…/king。 */
  rank?: string;
  /** 大阿卡纳编号 0-21。 */
  arcanaNumber?: number;
}

export interface CardMeta {
  id: string;
  name: string;
  nameZh?: string;
  state: CardState;
  revealed: boolean;
  reversed?: boolean;
}

export interface Viewport {
  width: number;
  height: number;
  dpr: number;
}

export interface SceneEvent {
  t: number;
  kind: SceneEventKind;
  label: string;
}

/** React → Pixi 的单向命令接口（由场景挂载时注册到 store）。 */
export interface SceneApi {
  resetDeck(): void;
}
