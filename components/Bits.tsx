const DENOMS = [25000, 5000, 1000, 500, 100, 25, 5, 1];

export const fmt = (n: number) => n.toLocaleString('en-US');
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A few realistic-looking stacks for an amount (largest denominations first). */
export function Chips({ amount, max = 3 }: { amount: number; max?: number }) {
  const cols: [number, number][] = [];
  let left = amount;
  for (const d of DENOMS) {
    const n = Math.floor(left / d);
    if (n > 0) { cols.push([d, n]); left -= n * d; }
  }
  const shown = cols.slice(0, max);
  return (
    <span className="chips" aria-hidden>
      {shown.map(([d, n]) => (
        <span className="stack" key={d}>
          {Array.from({ length: Math.min(n, 6) }, (_, i) => <span key={i} className={`chip d${d}`} />)}
        </span>
      ))}
    </span>
  );
}

export interface DealerLook { id: string; name: string; skin: [string, string]; hair: string; style: 'short' | 'long' | 'bald' | 'bun' | 'grey'; jacket: [string, string]; tie: string; beard?: boolean; glasses?: boolean }
const HOUSE: DealerLook = { id: 'house', name: 'Dealer', skin: ['#e9b98f', '#c98f63'], hair: '#2a1c14', style: 'short', jacket: ['#23262e', '#0c0d11'], tie: '#a31621' };
/** The dealers who work the blackjack tables; they change shift every dozen hands. */
export const DEALERS: { floor: DealerLook[]; salon: DealerLook[] } = {
  floor: [
    { id: 'marco', name: 'Marco', skin: ['#e9b98f', '#c98f63'], hair: '#2a1c14', style: 'short', jacket: ['#23262e', '#0c0d11'], tie: '#a31621' },
    { id: 'rosa', name: 'Rosa', skin: ['#d9a37a', '#b57a4f'], hair: '#3b1d10', style: 'long', jacket: ['#3a1620', '#1a070c'], tie: '#d9b04f' },
    { id: 'tommy', name: 'Tommy', skin: ['#8d5a3b', '#6b4029'], hair: '#0d0907', style: 'bald', jacket: ['#1f3a2c', '#0b1a12'], tie: '#d9b04f', beard: true },
    { id: 'jade', name: 'Jade', skin: ['#f1cfa8', '#d6a877'], hair: '#0b0b10', style: 'bun', jacket: ['#23262e', '#0c0d11'], tie: '#2f7fd1', glasses: true },
  ],
  salon: [
    { id: 'vivienne', name: 'Vivienne', skin: ['#f3d3b5', '#dba983'], hair: '#b8862f', style: 'bun', jacket: ['#fbf7ee', '#d8cdb6'], tie: '#0c0d11' },
    { id: 'laurent', name: 'Laurent', skin: ['#e2b48c', '#c08a60'], hair: '#b9bcc4', style: 'grey', jacket: ['#fbf7ee', '#d8cdb6'], tie: '#0c0d11', glasses: true },
    { id: 'chen', name: 'Mr. Chen', skin: ['#efc79c', '#d3a274'], hair: '#0b0b10', style: 'short', jacket: ['#3d0f1a', '#1c050b'], tie: '#d9b04f' },
    { id: 'isabella', name: 'Isabella', skin: ['#7d4f33', '#5c3722'], hair: '#120a07', style: 'long', jacket: ['#fbf7ee', '#d8cdb6'], tie: '#8a1220' },
    { id: 'omar', name: 'Omar', skin: ['#b98058', '#96623f'], hair: '#15100c', style: 'short', jacket: ['#10131a', '#030406'], tie: '#d9b04f', beard: true },
  ],
};
export function Dealer({ look = HOUSE }: { look?: DealerLook }) {
  const k = look.id;
  const light = look.jacket[0] > '#c'; // white dinner jacket
  return (
    <svg className="dealer" viewBox="0 0 120 92" aria-label={`Dealer${look.name !== 'Dealer' ? ` ${look.name}` : ''}`}>
      <defs>
        <linearGradient id={`vest-${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={look.jacket[0]} /><stop offset="1" stopColor={look.jacket[1]} /></linearGradient>
        <linearGradient id={`skin-${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={look.skin[0]} /><stop offset="1" stopColor={look.skin[1]} /></linearGradient>
        <linearGradient id={`shirt-${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cfd5e2" /></linearGradient>
      </defs>
      {look.style === 'long' && <path d="M45 20 C40 34 41 50 37 60 L50 58 L52 30 Z M75 20 C80 34 79 50 83 60 L70 58 L68 30 Z" fill={look.hair} />}
      {/* shoulders: shirt sleeves on the floor, a full dinner jacket in the salon */}
      <path d="M8 92 C8 62 26 50 44 47 L76 47 C94 50 112 62 112 92 Z" fill={light ? `url(#vest-${k})` : `url(#shirt-${k})`} />
      <path d="M30 92 L34 52 L48 47 L60 66 L72 47 L86 52 L90 92 Z" fill={`url(#vest-${k})`} stroke={light ? 'rgba(0,0,0,.18)' : 'none'} />
      <path d="M48 47 L60 66 L72 47 L66 45 L60 54 L54 45 Z" fill="#f7f8fb" />
      <circle cx="60" cy="74" r="1.6" fill="#c9a44c" /><circle cx="60" cy="83" r="1.6" fill="#c9a44c" />
      <path d="M60 50 L50 44 L50 56 Z M60 50 L70 44 L70 56 Z" fill={look.tie} /><circle cx="60" cy="50" r="2.6" fill={look.tie} stroke="rgba(0,0,0,.35)" strokeWidth=".8" />
      <rect x="54" y="34" width="12" height="12" rx="4" fill={look.skin[1]} />
      <ellipse cx="60" cy="24" rx="13.5" ry="15.5" fill={`url(#skin-${k})`} />
      {look.style === 'bun' && <circle cx="60" cy="4" r="6.5" fill={look.hair} />}
      {look.style !== 'bald' && <path d="M46 22 C45 8 54 3 61 3 C70 3 76 9 74 22 C72 14 67 11 60 11 C53 11 48 14 46 22 Z" fill={look.hair} />}
      {look.style === 'bald' && <path d="M47 18 C48 9 54 5 60 5 C66 5 72 9 73 18 C70 12 66 9.5 60 9.5 C54 9.5 50 12 47 18 Z" fill={look.hair} opacity=".55" />}
      {look.beard && <path d="M48 28 C49 40 55 43 60 43 C65 43 71 40 72 28 C70 35 66 36.5 60 36.5 C54 36.5 50 35 48 28 Z" fill={look.hair} />}
      <ellipse cx="54.5" cy="25" rx="1.5" ry="1.9" fill="#20140e" /><ellipse cx="65.5" cy="25" rx="1.5" ry="1.9" fill="#20140e" />
      {look.glasses && <g fill="none" stroke="#1b1b22" strokeWidth="1.1"><circle cx="54.5" cy="25" r="4" /><circle cx="65.5" cy="25" r="4" /><path d="M58.5 25 H61.5" /></g>}
      <path d="M55 32 Q60 35.5 65 32" stroke={look.beard ? '#f3d9c4' : '#8a4b33'} strokeWidth="1.4" fill="none" strokeLinecap="round" />
      {!light && <><rect x="15" y="70" width="14" height="3" rx="1.5" fill={look.tie} transform="rotate(-12 22 71)" /><rect x="91" y="70" width="14" height="3" rx="1.5" fill={look.tie} transform="rotate(12 98 71)" /></>}
    </svg>
  );
}
