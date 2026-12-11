import type { CardDef, Element, Suit } from '../types/tarot';

/**
 * 78 张韦特塔罗目录（纯数据，可复用；正序即标准收藏序）。
 *
 * 结构约定：
 *  - id / code 唯一且稳定，形如 major-0 / minor-wands-10；
 *  - number：大阿卡纳 0-21；小阿卡纳 1(Ace)-10 / 11(侍从) 12(骑士) 13(王后) 14(国王)；
 *  - rank：小阿卡纳等级标记（ace/…/king）；
 *  - element：大阿卡纳不设（空），小阿卡纳按花色。
 */

/** 大阿卡纳（0-21，韦特序：力量 8 / 正义 11）。 */
const MAJOR_ARCANA: ReadonlyArray<[string, string]> = [
  ['The Fool', '愚人'],
  ['The Magician', '魔术师'],
  ['The High Priestess', '女祭司'],
  ['The Empress', '皇后'],
  ['The Emperor', '皇帝'],
  ['The Hierophant', '教皇'],
  ['The Lovers', '恋人'],
  ['The Chariot', '战车'],
  ['Strength', '力量'],
  ['The Hermit', '隐士'],
  ['Wheel of Fortune', '命运之轮'],
  ['Justice', '正义'],
  ['The Hanged Man', '倒吊人'],
  ['Death', '死神'],
  ['Temperance', '节制'],
  ['The Devil', '恶魔'],
  ['The Tower', '高塔'],
  ['The Star', '星星'],
  ['The Moon', '月亮'],
  ['The Sun', '太阳'],
  ['Judgement', '审判'],
  ['The World', '世界'],
];

const SUITS: ReadonlyArray<{ suit: Suit; element: Element; name: string; nameZh: string }> = [
  { suit: 'wands', element: 'fire', name: 'Wands', nameZh: '权杖' },
  { suit: 'cups', element: 'water', name: 'Cups', nameZh: '圣杯' },
  { suit: 'swords', element: 'air', name: 'Swords', nameZh: '宝剑' },
  { suit: 'pentacles', element: 'earth', name: 'Pentacles', nameZh: '星币' },
];

/** 小阿卡纳等级：索引 0 对应数字牌 1(Ace)，其后 2-10、侍从、骑士、王后、国王。 */
const RANKS: ReadonlyArray<{ label: string; labelZh: string; rank: string }> = [
  { label: 'Ace', labelZh: 'A', rank: 'ace' },
  { label: 'Two', labelZh: '二', rank: 'two' },
  { label: 'Three', labelZh: '三', rank: 'three' },
  { label: 'Four', labelZh: '四', rank: 'four' },
  { label: 'Five', labelZh: '五', rank: 'five' },
  { label: 'Six', labelZh: '六', rank: 'six' },
  { label: 'Seven', labelZh: '七', rank: 'seven' },
  { label: 'Eight', labelZh: '八', rank: 'eight' },
  { label: 'Nine', labelZh: '九', rank: 'nine' },
  { label: 'Ten', labelZh: '十', rank: 'ten' },
  { label: 'Page', labelZh: '侍从', rank: 'page' },
  { label: 'Knight', labelZh: '骑士', rank: 'knight' },
  { label: 'Queen', labelZh: '王后', rank: 'queen' },
  { label: 'King', labelZh: '国王', rank: 'king' },
];

function buildFullDeck(): CardDef[] {
  const deck: CardDef[] = [];

  // 大阿卡纳 22 张
  MAJOR_ARCANA.forEach(([name, nameZh], i) => {
    deck.push({
      id: `major-${i}`,
      code: `major-${i}`,
      name,
      nameZh,
      number: i,
      arcanaNumber: i,
      suit: 'major',
      type: 'major',
    });
  });

  // 小阿卡纳 56 张：每花色 14 张
  for (const s of SUITS) {
    RANKS.forEach((r, idx) => {
      const number = idx + 1; // 1(Ace)..14(King)
      deck.push({
        id: `minor-${s.suit}-${number}`,
        code: `minor-${s.suit}-${number}`,
        name: `${r.label} of ${s.name}`,
        nameZh: `${s.nameZh}${r.labelZh}`,
        number,
        suit: s.suit,
        type: 'minor',
        element: s.element,
        rank: r.rank,
      });
    });
  }

  return deck;
}

/** 完整 78 张（正序）。调用方如需发牌/洗牌，应 clone 一份，避免污染共享数组。 */
export const FULL_DECK: ReadonlyArray<CardDef> = buildFullDeck();

export const MAJOR_COUNT = 22;
export const SUIT_RANK_COUNT = 14;
