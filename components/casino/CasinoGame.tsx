'use client';
import Blackjack from './Blackjack';
import Craps from './Craps';
import Roulette from './Roulette';
import Slots from './Slots';
import { CasinoShell, GAMES, useWallet } from './shell';

export default function CasinoGame({ slug }: { slug: string }) {
  const api = useWallet();
  const g = GAMES.find((x) => x.slug === slug)!;
  return (
    <CasinoShell api={api} title={g.name}>
      {slug === 'blackjack' && <Blackjack api={api} />}
      {slug === 'slots' && <Slots api={api} />}
      {slug === 'roulette' && <Roulette api={api} />}
      {slug === 'craps' && <Craps api={api} variant="craps" />}
      {slug === 'bubble-craps' && <Craps api={api} variant="bubble" />}
    </CasinoShell>
  );
}
