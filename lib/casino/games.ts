export const GAMES = [
  { slug: 'blackjack', name: 'Blackjack', icon: '🂡', blurb: '6-deck shoe · 3:2 · dealer stands on 17' },
  { slug: 'high-roller', name: 'High Roller Blackjack', icon: '💎', blurb: 'The high-limit salon · 500 minimum · no maximum' },
  { slug: 'roulette', name: 'Roulette', icon: '🎡', blurb: 'American or European wheel · every inside and outside bet' },
  { slug: 'craps', name: 'Craps', icon: '🎲', blurb: 'Full table · 3-4-5x odds · place, come, field, hardways' },
  { slug: 'bubble-craps', name: 'Bubble Craps', icon: '🫧', blurb: 'The dice-in-a-dome machine · same odds as the table' },
  { slug: 'slots', name: 'Lucky Sevens Slots', icon: '🎰', blurb: '3-reel stepper · sevens, bars and cherries' },
];

/** The high-limit blackjack salon. */
export const BJ_HIGH_MIN = 500;
/** The bar: drinks players can send to each other at the blackjack tables (play chips). */
export const DRINKS: Record<string, { icon: string; name: string; price: number }> = {
  beer: { icon: '🍺', name: 'beer', price: 25 },
  wine: { icon: '🍷', name: 'glass of red', price: 50 },
  martini: { icon: '🍸', name: 'martini', price: 100 },
  whiskey: { icon: '🥃', name: 'top-shelf whiskey', price: 250 },
  champagne: { icon: '🍾', name: 'bottle of champagne', price: 1000 },
};
export const DRINK_MS = 10 * 60000; // how long a drink sits by your seat
/** Lucky charms shown next to a player's name at the table. */
export const ICONS = ['🎩', '🕶️', '🤠', '👑', '🦈', '🐋', '🍀', '💎', '🎲', '🔥', '🃏', '🦁'];
export const REACTION_MAX = 40;
