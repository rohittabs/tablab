// The six colour sets. On Stage uses them for its lights, Retro for its screen and rug. A song keeps
// its own colours unless the player picks one set for every song.

export const PALETTES = {
  red: {
    stage: { name: 'Red', swatch: ['#ff5436', '#7d0c07'], haze: [1, 0.13, 0.05], hot: [1, 0.74, 0.6], dark: [0.09, 0.006, 0.01], line: '#ffffff', disc: '#ffffff', num: '#2a0403' },
    retro: { name: 'Lime', lcd: ['#d3ee3e', '#a6c626'], rug: ['#8e2320', '#1d2b4c', '#ead9b8', '#d88f2c', '#b5412f'] },
  },
  green: {
    stage: { name: 'Green', swatch: ['#35d07f', '#06442a'], haze: [0.03, 0.72, 0.36], hot: [0.82, 1, 0.62], dark: [0.003, 0.07, 0.04], line: '#ffffff', disc: '#ffffff', num: '#04261a' },
    retro: { name: 'Mint', lcd: ['#74e6a4', '#37b877'], rug: ['#1f5a46', '#12302a', '#e6dcb8', '#c8452f', '#d9a441'] },
  },
  blue: {
    stage: { name: 'Blue', swatch: ['#4f8cff', '#0a1c5c'], haze: [0.07, 0.3, 1], hot: [0.72, 0.86, 1], dark: [0.006, 0.02, 0.11], line: '#ffffff', disc: '#ffffff', num: '#071240', phones: true },
    retro: { name: 'Sky', lcd: ['#8fd0ff', '#5aa3ea'], rug: ['#254a82', '#14264a', '#e4e2d2', '#c4452f', '#7fb0c9'] },
  },
  sunset: {
    stage: { name: 'Sunset', swatch: ['#ffb067', '#e0546a'], haze: [1, 0.47, 0.33], hot: [1, 0.84, 0.56], dark: [0.2, 0.05, 0.2], line: '#3a0f3a', disc: '#3a0f3a', num: '#ffe9d2', day: true },
    retro: { name: 'Amber', lcd: ['#ffbd6e', '#f08f3c'], rug: ['#c0572c', '#5a2320', '#f3dfb4', '#e6a53c', '#2f6f74'] },
  },
  white: {
    stage: { name: 'White', swatch: ['#ffffff', '#9aa4ad'], haze: [1.3, 1.38, 1.46], hot: [1, 1, 1], dark: [0.02, 0.025, 0.035], crowd: [0.6, 0.66, 0.72], line: '#0a0d12', disc: '#0a0d12', num: '#ffffff' },
    retro: { name: 'Pale', lcd: ['#eef3ea', '#c3ccc2'], rug: ['#8f918f', '#2b2d31', '#f1efe6', '#c8402e', '#c4c5c0'] },
  },
  pink: {
    stage: { name: 'Pink', swatch: ['#ff6ba6', '#5c0b36'], haze: [1, 0.24, 0.56], hot: [1, 0.82, 0.9], dark: [0.12, 0.008, 0.07], line: '#ffffff', disc: '#ffffff', num: '#3b0423', phones: true },
    retro: { name: 'Pink', lcd: ['#ffaccb', '#f27aa6'], rug: ['#a5305f', '#4c1c3c', '#f6dcd2', '#f0b040', '#e07a6a'] },
  },
};

const KEYS = Object.keys(PALETTES);
const EXAMPLES = { 'First Steps': 'pink', 'Campfire Strum': 'sunset', 'Power Chord Riff': 'red' };

/** The palette key for a song: the player's choice, or one that always goes with this title. */
export function paletteKey(song, choice) {
  if (Object.hasOwn(PALETTES, choice || '')) return choice;
  if (Object.hasOwn(EXAMPLES, song.title)) return EXAMPLES[song.title];
  let h = 7;
  for (const c of song.title) h = (h * 31 + c.codePointAt(0)) % 100003;
  return KEYS[h % KEYS.length];
}

/** [r, g, b] from 0 to 1 as a CSS colour. */
export const css = (c, a = 1) => `rgb(${c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)).join(' ')} / ${a})`;
export const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
