import { describe, it, expect } from 'vitest';
import {
  newShuffledPile,
  turnPile,
  drawFromPile,
  shouldTurnClockwise,
  cutTwo,
  validateQuestion,
  countCjk,
  isAdvisoryReason,
} from './deck';
import { FULL_DECK } from './catalog';

describe('提问校验', () => {
  it('拦下空、纯数字、纯字母、纯符号', () => {
    expect(validateQuestion('')).toEqual({ ok: false, reason: 'empty' });
    expect(validateQuestion('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(validateQuestion('111')).toEqual({ ok: false, reason: 'meaningless' });
    expect(validateQuestion('asdf')).toEqual({ ok: false, reason: 'meaningless' });
    expect(validateQuestion('？？？')).toEqual({ ok: false, reason: 'meaningless' });
  });

  it('汉字太少或复读机也要拦', () => {
    expect(validateQuestion('你好')).toEqual({ ok: false, reason: 'too-short' });
    expect(validateQuestion('转岗')).toEqual({ ok: false, reason: 'too-short' });
    expect(validateQuestion('哈哈哈哈哈哈哈')).toEqual({ ok: false, reason: 'meaningless' });
  });

  it('超过长度上限判 too-long', () => {
    const q = '这件事我该'.repeat(10);
    expect(validateQuestion(q).reason).toBe('too-long');
  });

  it('是非题、二选一、事实型各有理由', () => {
    expect(validateQuestion('我要不要离职').reason).toBe('yes-no');
    expect(validateQuestion('是该走还是留下').reason).toBe('yes-no-alt');
    expect(validateQuestion('明天该去哪找工作').reason).toBe('concrete');
  });

  it('禁忌与自伤分开处理', () => {
    expect(validateQuestion('我的寿命还有多久').reason).toBe('taboo');
    expect(validateQuestion('我不想活了怎么办').reason).toBe('crisis');
  });

  it('正常问句通过', () => {
    expect(validateQuestion('这次转岗我该注意什么')).toEqual({ ok: true, reason: 'ok' });
    expect(validateQuestion('接下来一年我该把精力放在哪')).toEqual({ ok: true, reason: 'ok' });
  });

  it('countCjk 只数汉字', () => {
    expect(countCjk('abc 123')).toBe(0);
    expect(countCjk('这次转岗 abc')).toBe(4);
  });
});

describe('朝向规则', () => {
  it('翻面率 0 全部正位、1 全部逆位，且 78 张不重复', () => {
    const up = newShuffledPile(0);
    const down = newShuffledPile(1);
    expect(up).toHaveLength(FULL_DECK.length);
    expect(up.every((p) => p.reversed === false)).toBe(true);
    expect(down.every((p) => p.reversed === true)).toBe(true);
    expect(new Set(up.map((p) => p.def.id)).size).toBe(FULL_DECK.length);
  });

  it('翻面率越界会被夹在 0~1', () => {
    expect(newShuffledPile(-5).every((p) => p.reversed === false)).toBe(true);
    expect(newShuffledPile(5).every((p) => p.reversed === true)).toBe(true);
  });

  it('turnPile 只取反朝向，不换牌、不改顺序', () => {
    const pile = newShuffledPile(0.5);
    const turned = turnPile(pile);
    expect(turned.map((p) => p.def.id)).toEqual(pile.map((p) => p.def.id));
    turned.forEach((p, i) => expect(p.reversed).toBe(!pile[i].reversed));
  });

  it('drawFromPile 抽出的朝向就是牌堆里的朝向，剩余牌顺序不变', () => {
    const pile = newShuffledPile(0.5);
    const { drawn, remaining } = drawFromPile(pile, 3);
    expect(drawn).toHaveLength(3);
    expect(drawn.map((d) => d.def.id)).toEqual(pile.slice(0, 3).map((p) => p.def.id));
    drawn.forEach((d, i) => expect(d.reversed).toBe(pile[i].reversed));
    expect(remaining.map((p) => p.def.id)).toEqual(pile.slice(3).map((p) => p.def.id));
  });

  it('转向方向：替自己顺时针、替他人逆时针', () => {
    expect(shouldTurnClockwise(true)).toBe(true);
    expect(shouldTurnClockwise(false)).toBe(false);
  });

  it('cutTwo 把顶部若干张移到底部', () => {
    const pile = newShuffledPile(0);
    const top = pile.slice(0, 5);
    const rest = pile.slice(5);
    const { pile: next } = cutTwo(pile, 5);
    expect(next.map((p) => p.def.id)).toEqual([...rest, ...top].map((p) => p.def.id));
  });
});

describe('建议性校验原因', () => {
  it('是非题/二选一只给建议，不拦提交', () => {
    expect(isAdvisoryReason('yes-no')).toBe(true);
    expect(isAdvisoryReason('yes-no-alt')).toBe(true);
    expect(validateQuestion('这次考试会不会顺利').reason).toBe('yes-no');
    expect(validateQuestion('是该换工作还是留下').reason).toBe('yes-no-alt');
  });

  it('其他原因仍需拦截', () => {
    expect(isAdvisoryReason('empty')).toBe(false);
    expect(isAdvisoryReason('too-short')).toBe(false);
    expect(isAdvisoryReason('concrete')).toBe(false);
    expect(isAdvisoryReason('taboo')).toBe(false);
    expect(isAdvisoryReason('crisis')).toBe(false);
  });
});