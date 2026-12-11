'use client';
import { useWinFx } from '../Fx';
import Blackjack from './Blackjack';
import Craps from './Craps';
import Roulette from './Roulette';
import Slots from './Slots';
import VideoPoker from './VideoPoker';
import Baccarat from './Baccarat';
import ThreeCard from './ThreeCard';
import Crash from './Crash';
import Racing from './Racing';
import { CasinoShell, GAMES, useCasino } from './shell';

const KIND: Record<string, string> = { blackjack: 'bj', 'high-roller': 'bj', roulette: 'roulette', craps: 'craps', 'bubble-craps': 'bubble', crash: 'crash', 'horse-racing': 'race' };

export default function CasinoGame({ slug }: { slug: string }) {
  const api = useCasino(slug);
  const fx = useWinFx();
  const g = GAMES.find((x) => x.slug === slug)!;
  const high = slug === 'high-roller';
  const solo = ['slots', 'video-poker', 'baccarat', 'three-card'].includes(slug);
  const ready = solo || (api.table?.kind === KIND[slug] && (api.table.kind !== 'bj' || api.table.high === high));
  return (
    <CasinoShell api={api} title={g.name}>
      {!ready ? <div className="fit"><div className="spinner" /></div> : (
        <>
          {(slug === 'blackjack' || high) && <Blackjack key={slug} api={api} win={fx.fire} high={high} />}
          {slug === 'slots' && <Slots api={api} win={fx.fire} />}
          {slug === 'video-poker' && <VideoPoker api={api} win={fx.fire} />}
          {slug === 'baccarat' && <Baccarat api={api} win={fx.fire} />}
          {slug === 'three-card' && <ThreeCard api={api} win={fx.fire} />}
          {slug === 'roulette' && <Roulette key={api.wheel} api={api} win={fx.fire} />}
          {slug === 'craps' && <Craps api={api} variant="craps" win={fx.fire} />}
          {slug === 'crash' && <Crash api={api} win={fx.fire} />}
          {slug === 'horse-racing' && <Racing api={api} win={fx.fire} />}
          {slug === 'bubble-craps' && <Craps api={api} variant="bubble" win={fx.fire} />}
        </>
      )}
      {fx.node}
    </CasinoShell>
  );
}
