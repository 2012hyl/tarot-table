import { create } from 'zustand';
import type {
  CardMeta,
  SceneApi,
  SceneEvent,
  SceneEventKind,
  Viewport,
} from '../types/tarot';

interface TarotState {
  /** 当前阶段：点烛开场 → 牌桌。牌桌资源在开场等待期间静默加载。 */
  phase: Phase;
  /** 设问后所在仪式步骤（null = 尚未开始仪式）。 */
  ritualStep: RitualStep | null;
  /** 本局已揭示的牌（抽牌完成后供解读）。 */
  reading: string[];
  /** Pixi 场景是否已就绪（首帧渲染完成）。 */
  ready: boolean;
  viewport: Viewport;
  /** 牌堆中剩余张数（由场景低频同步）。 */
  deckCount: number;
  /** 全部牌的元数据镜像：状态只在「转变」时同步，绝不逐帧同步。 */
  cards: Record<string, CardMeta>;
  /** 最近发生的场景事件（环形缓冲，最多 6 条）。 */
  events: SceneEvent[];
  fps: number;
  /** 场景命令句柄（React → Pixi 单向通道）。 */
  sceneApi: SceneApi | null;
  /** 所问之题（设念；洗牌开始后视为已锁定）。 */
  question: string | null;
  /** 切牌方式：二分（一刀两断）或 三分（亲手分三摞）。 */
  cutMode: 'two' | 'three';
  /** 替谁占卜：决定切牌后转向的方向（自己顺时针 / 他人逆时针）。 */
  readingFor: 'self' | 'other';
  /** 洗牌这一步的用力程度（0~1）：搓得越急，翻面比例越高（逆位越多）。 */
  shuffleStrength: number;
  setShuffleStrength(strength: number): void;
  /** 偏好：只抽正位（在设置里切换，下一局落印时生效）。 */
  uprightOnly: boolean;
  /** 本局落印时记下的「仅正位」快照：整局一致，中途改设置不影响这一局。 */
  activeUprightOnly: boolean;
  setUprightOnly(uprightOnly: boolean): void;
  snapshotUprightOnly(): void;
  /** 当前步骤里连续失败（牌被送回、切得不够深等）的次数：用来升级提示语。 */
  stepFails: number;
  noteStepFail(): void;
  resetStepFails(): void;

  setPhase(phase: Phase): void;
  setRitualStep(step: RitualStep | null): void;
  setReading(reading: string[]): void;
  setCutMode(mode: 'two' | 'three'): void;
  /** 首次教程弹层（入口在 HUD 上，点开才出现）。 */
  tutorialOpen: boolean;
  setTutorialOpen(open: boolean): void;
  /** 设置面板（问题留存开关 + 提建议）。 */
  settingsOpen: boolean;
  setSettingsOpen(open: boolean): void;
  setReadingFor(forWhom: 'self' | 'other'): void;
  setReady(ready: boolean): void;
  setViewport(viewport: Viewport): void;
  setFps(fps: number): void;
  bindScene(api: SceneApi | null): void;
  syncCardMeta(meta: CardMeta): void;
  setDeckCount(count: number): void;
  pushEvent(kind: SceneEventKind, label: string): void;
  setQuestion(question: string | null): void;
  resetDeck(keepQuestion?: boolean): void;
}

const MAX_EVENTS = 6;

/** 读一个本地开关：隐私模式/测试环境下拿不到 localStorage 时按关闭处理。 */
function readLocalFlag(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export type Phase = 'opening' | 'table';

/** 设问后的仪式步骤：洗牌 → 切牌 → 转向 → 抽牌（洗牌开始后问题锁定）。 */
export type RitualStep = 'shuffle' | 'cut' | 'turn' | 'draw' | 'done';

export const useTarotStore = create<TarotState>()((set, get) => ({
  phase: 'opening',
  ready: false,
  viewport: { width: 0, height: 0, dpr: 1 },
  deckCount: 0,
  cards: {},
  events: [],
  fps: 0,
  sceneApi: null,
  question: null,
  ritualStep: null,
  reading: [],
  cutMode: 'two',
  readingFor: 'self',
  shuffleStrength: 0.5,
  setShuffleStrength: (shuffleStrength) => set({ shuffleStrength }),
  uprightOnly: readLocalFlag('tarot_upright_only'),
  activeUprightOnly: readLocalFlag('tarot_upright_only'),
  setUprightOnly: (uprightOnly) => {
    try {
      localStorage.setItem('tarot_upright_only', uprightOnly ? '1' : '0');
    } catch {
      /* 拿不到 localStorage 时只影响持久化，不改本次设置 */
    }
    set({ uprightOnly });
  },
  snapshotUprightOnly: () => set((s) => ({ activeUprightOnly: s.uprightOnly })),
  stepFails: 0,
  noteStepFail: () => set((s) => ({ stepFails: s.stepFails + 1 })),
  resetStepFails: () => set({ stepFails: 0 }),

  setPhase: (phase) => set({ phase }),
  setRitualStep: (ritualStep) =>
    set((s) => (s.ritualStep === ritualStep ? s : { ritualStep, stepFails: 0 })),
  setReading: (reading) => set({ reading }),
  setCutMode: (cutMode) => set({ cutMode }),
  tutorialOpen: false,
  setTutorialOpen: (tutorialOpen) => set({ tutorialOpen }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setReadingFor: (readingFor) => set({ readingFor }),
  setReady: (ready) => set({ ready }),
  setViewport: (viewport) => set({ viewport }),
  setFps: (fps) => set({ fps }),
  bindScene: (sceneApi) => set({ sceneApi }),
  syncCardMeta: (meta) =>
    set((s) => ({ cards: { ...s.cards, [meta.id]: meta } })),
  setDeckCount: (deckCount) => set({ deckCount }),
  setQuestion: (question) => set({ question }),
  pushEvent: (kind, label) =>
    set((s) => ({
      events: [{ t: Date.now(), kind, label }, ...s.events].slice(0, MAX_EVENTS),
    })),
  resetDeck: (keepQuestion = false) => {
    const api = get().sceneApi;
    if (!api) return;
    api.resetDeck();
    // 归位＝重来一副：牌面状态、事件、解读全部清空，避免 HUD 挂着上一局的牌
    set((s) => ({
      cards: {},
      events: [],
      reading: [],
      deckCount: 0,
      question: keepQuestion ? s.question : null,
    }));
    get().pushEvent('reset', '牌堆归位');
  },
}));
