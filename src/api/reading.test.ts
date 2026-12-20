import { describe, it, expect } from 'vitest';
import { READING_SPREAD_ID, toReadingCards } from './reading';

describe('解读请求补全（toReadingCards）', () => {
  it('把「名（正/逆位）」拆开并补全目录信息与牌位含义', () => {
    const cards = toReadingCards(['正义（正位）', '权杖十（逆位）', '星币二（正位）']);

    expect(cards).toHaveLength(3);
    expect(cards[0]).toMatchObject({
      cardId: 'major-11',
      name: 'Justice',
      nameZh: '正义',
      arcana: 'major',
      orientation: 'upright',
      position: '过去',
      positionId: 'past',
    });
    expect(cards[0].positionMeaning).toContain('原因');

    expect(cards[1]).toMatchObject({
      cardId: 'minor-wands-10',
      nameZh: '权杖十',
      arcana: 'minor',
      suit: 'wands',
      element: 'fire',
      number: 10,
      orientation: 'reversed',
      position: '现在',
      positionId: 'now',
    });
    expect(cards[1].positionMeaning).toContain('核心张力');

    expect(cards[2]).toMatchObject({
      cardId: 'minor-pentacles-2',
      nameZh: '星币二',
      orientation: 'upright',
      position: '未来',
      positionId: 'future',
    });
    // 未来位必须写明是条件性的，不是定局。
    expect(cards[2].positionMeaning).toContain('条件');
  });

  it('目录里找不到的牌名不丢、不瞎编 id', () => {
    const [card] = toReadingCards(['某张不存在的牌（逆位）']);
    expect(card).toMatchObject({
      cardId: null,
      name: '某张不存在的牌',
      nameZh: '某张不存在的牌',
      arcana: null,
      suit: null,
      orientation: 'reversed',
      position: '过去',
      positionId: 'past',
    });
  });

  it('没带括号朝向的标签按正位处理', () => {
    const [card] = toReadingCards(['魔术师']);
    expect(card.orientation).toBe('upright');
    expect(card.cardId).toBe('major-1');
  });

  it('主流程牌阵 id 与 spreads 里的圣三角一致', () => {
    expect(READING_SPREAD_ID).toBe('sanctuary-triangle');
    expect(toReadingCards(['正义', '权杖十', '星币二']).map((c) => c.positionId)).toEqual([
      'past',
      'now',
      'future',
    ]);
  });
});
