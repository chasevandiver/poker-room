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

/** Causing a scene: one-off antics everyone at the blackjack table sees. */
export const ANTICS: Record<string, { icon: string; name: string; price: number; note: string; dealer?: string }> = {
  tomato: { icon: '🍅', name: 'Throw a tomato', price: 50, note: 'threw a tomato at the dealer', dealer: 'Seriously, {name}?!' },
  egg: { icon: '🥚', name: 'Throw an egg', price: 75, note: 'egged the dealer', dealer: 'That is coming out of your comps, {name}.' },
  pie: { icon: '🥧', name: 'Pie in the face', price: 200, note: 'put a pie in the dealer\'s face', dealer: '…I am telling the pit boss, {name}.' },
  rose: { icon: '🌹', name: 'Send a rose', price: 150, note: 'sent the dealer a rose', dealer: 'Why, thank you, {name}!' },
  rain: { icon: '💸', name: 'Make it rain', price: 2500, note: 'made it rain on the table!' },
};
/** Flex: things you own for good and show off at your seat. */
export const FLAIR: Record<string, { slot: 'chair' | 'plate'; icon: string; name: string; price: number }> = {
  'chair-gold': { slot: 'chair', icon: '🪑', name: 'Gold chair', price: 10000 },
  'chair-throne': { slot: 'chair', icon: '👑', name: 'Velvet throne', price: 50000 },
  'plate-neon': { slot: 'plate', icon: '✨', name: 'Neon nameplate', price: 5000 },
  'plate-gold': { slot: 'plate', icon: '🏅', name: 'Gold nameplate', price: 10000 },
  'plate-diamond': { slot: 'plate', icon: '💎', name: 'Diamond nameplate', price: 25000 },
};
