import type { CSSProperties } from 'react';
import { RANK_CHARS, SUIT_CHARS } from '@/lib/cards';

const L = 20, C = 50, R = 80;
const PIPS: Record<number, [number, number][]> = {
  0: [[C, 14], [C, 86]],
  1: [[C, 14], [C, 50], [C, 86]],
  2: [[L, 14], [R, 14], [L, 86], [R, 86]],
  3: [[L, 14], [R, 14], [C, 50], [L, 86], [R, 86]],
  4: [[L, 14], [R, 14], [L, 50], [R, 50], [L, 86], [R, 86]],
  5: [[L, 14], [R, 14], [C, 32], [L, 50], [R, 50], [L, 86], [R, 86]],
  6: [[L, 14], [R, 14], [C, 32], [L, 50], [R, 50], [C, 68], [L, 86], [R, 86]],
  7: [[L, 14], [R, 14], [L, 38], [R, 38], [C, 50], [L, 62], [R, 62], [L, 86], [R, 86]],
  8: [[L, 14], [R, 14], [C, 26], [L, 38], [R, 38], [L, 62], [R, 62], [C, 74], [L, 86], [R, 86]],
};
const FACE = { 9: '♞', 10: '♛', 11: '♚' } as Record<number, string>;

export function Card({ c, w, className = '', style }: { c: number; w: string; className?: string; style?: CSSProperties }) {
  const st = { ...style, ['--w' as string]: w } as CSSProperties;
  if (c < 0) return <div className={`card back ${className}`} style={st}><div className="back-in" /></div>;
  const r = c >> 2, s = c & 3;
  const red = s === 1 || s === 2;
  const suit = SUIT_CHARS[s];
  return (
    <div className={`card ${red ? 'red' : 'blk'} suit-${'shdc'[s]} ${className}`} style={st} aria-label={`${RANK_CHARS[r]}${suit}`}>
      <span className={`idx tl ${r === 8 ? 'ten' : ''}`}><b>{RANK_CHARS[r]}</b><i>{suit}</i></span>
      <span className={`idx br ${r === 8 ? 'ten' : ''}`}><b>{RANK_CHARS[r]}</b><i>{suit}</i></span>
      {r === 12 ? (
        <div className="ace">{suit}</div>
      ) : r >= 9 ? (
        <div className="face"><span className="fig">{FACE[r]}</span><span className="fs">{suit}</span></div>
      ) : (
        <div className="pips">
          {PIPS[r].map(([x, y], i) => (
            <span key={i} style={{ left: `${x}%`, top: `${y}%` }} className={y > 50 ? 'flip' : ''}>{suit}</span>
          ))}
        </div>
      )}
    </div>
  );
}
