import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ELEMENT_LABEL, cutThree, drawFromPile, newShuffledPile } from '../logic/deck';
import type { DrawnCard, PileCard } from '../logic/deck';
import { SPREADS } from '../logic/spreads';
import type { SpreadDef, SpreadPosition } from '../logic/spreads';
import type { CardDef, Suit } from '../types/tarot';
import './demo.css';

/** 牌逻辑独立演示台：目录 / 洗牌 / 切牌三叠 / 抽牌正逆 / 牌阵位置。 */

const SUIT_META: Record<Exclude<Suit, 'major'>, { zh: string; color: string }> = {
  wands: { zh: '权杖', color: '#b0563a' },
  cups: { zh: '圣杯', color: '#3a5f8a' },
  swords: { zh: '宝剑', color: '#7a848c' },
  pentacles: { zh: '星币', color: '#5a7648' },
};

type Mode = 'pile' | 'cut';

function PileView({ defs }: { defs: readonly CardDef[] }): JSX.Element {
  const majors = defs.filter((d) => d.type === 'major');
  const minors = defs.filter((d) => d.type !== 'major');
  return (
    <div className="counts">
      <span>整副 {defs.length}</span>
      <span>大阿卡纳 {majors.length}</span>
      <span>小阿卡纳 {minors.length}</span>
    </div>
  );
}

function CardFace({ card, reversed, mini }: { card: CardDef; reversed?: boolean; mini?: boolean }): JSX.Element {
  const isMajor = card.suit === 'major';
  const meta = isMajor ? null : SUIT_META[card.suit as Exclude<Suit, 'major'>];
  return (
    <div className={mini ? 'face mini' : 'face'}>
      <span className="faceTop">
        {isMajor ? <i>✦</i> : <i style={{ color: meta?.color }}>{meta?.zh}</i>}
        <b>{card.nameZh}</b>
      </span>
      {mini && (
        <span className="faceEng">
          {card.name}
          {card.element ? ` · ${ELEMENT_LABEL[card.element]}` : ''}
        </span>
      )}
      <span className={`badge ${reversed ? 'rev' : ''}`}>{reversed ? '逆位' : '正位'}</span>
    </div>
  );
}

function DemoApp(): JSX.Element {
  const [pile, setPile] = useState<PileCard[]>(() => newShuffledPile());
  const [mode, setMode] = useState<Mode>('pile');
  const [slices, setSlices] = useState<PileCard[][]>([]);
  const [drawn, setDrawn] = useState<DrawnCard[]>([]);
  const [spreadId, setSpreadId] = useState<string>(SPREADS[0].id);
  const [showReversed, setShowReversed] = useState(true);

  const spread: SpreadDef = useMemo(() => SPREADS.find((s) => s.id === spreadId) ?? SPREADS[0], [spreadId]);

  const shuffle = (): void => {
    setPile(newShuffledPile());
    setMode('pile');
    setSlices([]);
    setDrawn([]);
  };

  const doCut = (): void => {
    // 切点取约 1/3 与 2/3 附近（可换成用户手势）
    const a = Math.round(pile.length / 3);
    const b = Math.round(pile.length / 3);
    const r = cutThree(pile, a, b);
    setSlices(r.slices);
    setMode('cut');
  };

  const reassemble = (): void => {
    if (slices.length === 3) {
      setPile([...slices[0], ...slices[1], ...slices[2]]);
    }
    setSlices([]);
    setMode('pile');
  };

  const drawNext = (): void => {
    if (pile.length === 0) return;
    const want = Math.min(drawn.length + 1, pile.length);
    const n = Math.max(1, want - drawn.length);
    const { drawn: got, remaining } = drawFromPile(pile, n);
    setPile(remaining);
    setDrawn((prev) => [...prev, ...got]);
  };

  const resetDrawn = (): void => {
    // 把抽出的牌放回（仅演示；真实规则禁止同局重抽）
    setPile((prev) => [...drawn.map((d) => ({ def: d.def, reversed: d.reversed })), ...prev]);
    setDrawn([]);
  };

  const byDraw = (): SpreadPosition[] => [...spread.positions].sort((a, b) => a.drawOrder - b.drawOrder);
  const byRead = (): SpreadPosition[] => [...spread.positions].sort((a, b) => a.readOrder - b.readOrder);

  const slotFill = (slotId: string): DrawnCard | undefined => {
    const order = byDraw();
    const idx = order.findIndex((p) => p.id === slotId);
    return drawn[idx];
  };

  const drawOrderText = byDraw()
    .map((p, i) => `${i + 1}:${p.label}`)
    .join('  →  ');
  const readOrderText = byRead()
    .map((p, i) => `${i + 1}:${p.label}`)
    .join('  →  ');

  return (
    <div className="page">
      <h1 className="title">
        塔罗牌逻辑 · 演示台
        <span className="hint">（独立演示，未接入主流程 · 目录 78 · 洗牌 · 切牌 · 抽牌 · 牌阵）</span>
      </h1>

      <div className="bar">
        <button onClick={shuffle}>重洗 78 张</button>
        <button onClick={doCut} disabled={pile.length === 0}>
          切牌 · 三叠
        </button>
        <button onClick={drawNext} disabled={pile.length === 0}>
          抽 1 张
        </button>
        <button onClick={resetDrawn} disabled={drawn.length === 0}>
          放回（演示用）
        </button>
        <label className="check">
          <input type="checkbox" checked={showReversed} onChange={(e) => setShowReversed(e.target.checked)} />
          显示正/逆位
        </label>
      </div>

      {/* 牌库 / 切牌三叠 */}
      <section className="section">
        <h2>牌库 · {mode === 'cut' ? '已切三叠（先切后叠回，顺序由 cutThree 决定）' : '一副 78 张（已洗）'}</h2>
        {mode === 'pile' ? (
          <PileView defs={pile.map((p) => p.def)} />
        ) : (
          <div className="piles">
            {slices.map((s, i) => (
              <div className="pile" key={i}>
                <span className="pileName">第 {['一', '二', '三'][i]}叠 · {s.length} 张</span>
                <div className="miniStack">{s.slice(0, 6).map((c) => (
                  <span key={c.def.id} className="miniBack" title={c.def.name} />
                ))}</div>
              </div>
            ))}
            <button className="join" onClick={reassemble}>
              按序叠回
            </button>
          </div>
        )}
      </section>

      {/* 牌阵 */}
      <section className="section">
        <h2>牌阵 · 位置与抽取/解读序</h2>
        <div className="spreadPick">
          {SPREADS.map((s) => (
            <label key={s.id} className={s.id === spread.id ? 'active' : ''}>
              <input type="radio" name="spread" checked={s.id === spread.id} onChange={() => setSpreadId(s.id)} />
              {s.name}（{s.size}）
            </label>
          ))}
        </div>
        <p className="legend">{spread.description}</p>
        <div className="orderLine">
          <span className="k">抽取序</span>
          <code>{drawOrderText}</code>
        </div>
        <div className="orderLine">
          <span className="k">解读序</span>
          <code>{readOrderText}</code>
        </div>

        {/* 牌阵画布 */}
        <div className="board">
          {spread.positions.map((p) => {
            const fill = slotFill(p.id);
            const filled = !!fill;
            const idx = byDraw().findIndex((q) => q.id === p.id);
            return (
              <div
                key={p.id}
                className={`slot ${filled ? 'filled' : ''} ${p.horizontal ? 'h' : ''}`}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                title={`${p.label}：${p.meaning}`}
              >
                <div className="slotCard">
                  {fill ? (
                    showReversed && fill.reversed ? (
                      <CardFace card={fill.def} reversed mini />
                    ) : (
                      <CardFace card={fill.def} mini />
                    )
                  ) : (
                    <span className="slotEmpty">{p.label}</span>
                  )}
                </div>
                <span className="slotNo">{idx + 1}</span>
              </div>
            );
          })}
        </div>
        <p className="legend">✓ 已按抽取序入位 · 悬停牌位可见含义 · 位置含义与牌本身解耦（先有框架再有牌）</p>
      </section>

      {/* 抽牌结果流 */}
      <section className="section">
        <h2>已抽出 · {drawn.length} 张</h2>
        {drawn.length === 0 ? (
          <p className="muted">点击「抽 1 张」——每张抽取时判定正/逆位（约五五开），揭示用左右翻不改变朝向。</p>
        ) : (
          <div className="drawnRow">
            {drawn.map((d, i) => (
              <div className="drawn" key={`${d.def.id}-${i}`}>
                <CardFace card={d.def} reversed={d.reversed} />
                <span className="drawnNo">#{i + 1}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('demo root missing');
createRoot(container).render(<DemoApp />);
