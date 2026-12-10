import { notFound } from 'next/navigation';
import CasinoGame from '@/components/casino/CasinoGame';
import { GAMES } from '@/lib/casino/games';

export default async function Page({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  if (!GAMES.some((g) => g.slug === game)) notFound();
  return <CasinoGame slug={game} />;
}
