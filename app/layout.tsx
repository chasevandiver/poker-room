import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'The Card Room — Online Poker Tournaments',
  description: "Free, just-for-fun Texas Hold'em tournaments with friends. Multiple 8-seat tables, 15-minute rounds, top 3 stacks advance.",
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b1016' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
