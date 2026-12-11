import type { MetadataRoute } from 'next';

/** Lets phones add The Card Room to the home screen and open it full-screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'The Card Room', short_name: 'Card Room', description: 'Play-money poker and casino games with friends.',
    start_url: '/', display: 'standalone', orientation: 'any', background_color: '#0b1016', theme_color: '#0b1016',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}
