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

export function Dealer() {
  return (
    <svg className="dealer" viewBox="0 0 120 92" aria-label="Dealer">
      <defs>
        <linearGradient id="vest" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#23262e" /><stop offset="1" stopColor="#0c0d11" /></linearGradient>
        <linearGradient id="skin" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#e9b98f" /><stop offset="1" stopColor="#c98f63" /></linearGradient>
        <linearGradient id="shirt" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cfd5e2" /></linearGradient>
      </defs>
      {/* shoulders / shirt sleeves */}
      <path d="M8 92 C8 62 26 50 44 47 L76 47 C94 50 112 62 112 92 Z" fill="url(#shirt)" />
      {/* vest */}
      <path d="M30 92 L34 52 L48 47 L60 66 L72 47 L86 52 L90 92 Z" fill="url(#vest)" />
      <path d="M48 47 L60 66 L72 47 L66 45 L60 54 L54 45 Z" fill="#f7f8fb" />
      <circle cx="60" cy="74" r="1.6" fill="#c9a44c" /><circle cx="60" cy="83" r="1.6" fill="#c9a44c" />
      {/* bow tie */}
      <path d="M60 50 L50 44 L50 56 Z M60 50 L70 44 L70 56 Z" fill="#a31621" /><circle cx="60" cy="50" r="2.6" fill="#7d0f18" />
      {/* neck + head */}
      <rect x="54" y="34" width="12" height="12" rx="4" fill="#c98f63" />
      <ellipse cx="60" cy="24" rx="13.5" ry="15.5" fill="url(#skin)" />
      <path d="M46 22 C45 8 54 3 61 3 C70 3 76 9 74 22 C72 14 67 11 60 11 C53 11 48 14 46 22 Z" fill="#2a1c14" />
      <ellipse cx="54.5" cy="25" rx="1.5" ry="1.9" fill="#20140e" /><ellipse cx="65.5" cy="25" rx="1.5" ry="1.9" fill="#20140e" />
      <path d="M55 32 Q60 35.5 65 32" stroke="#8a4b33" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      {/* arm garters */}
      <rect x="15" y="70" width="14" height="3" rx="1.5" fill="#a31621" transform="rotate(-12 22 71)" />
      <rect x="91" y="70" width="14" height="3" rx="1.5" fill="#a31621" transform="rotate(12 98 71)" />
    </svg>
  );
}
