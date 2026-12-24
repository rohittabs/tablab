// Retro: the signs around the notes, as written tab has them: rests, bar numbers, time signatures,
// staccato dots and palm mutes. Every sign is made of dots, like the numbers in retro-dots.js.

import { numberWidth } from './retro-dots.js';

const shape = (rows) => rows.trim().split('\n');

const REST = {
  1: shape(`
###########
..#######..
..#######..
..#######..`),
  2: shape(`
..#######..
..#######..
..#######..
###########`),
  4: shape(`
.#...
.##..
..##.
..###
.###.
.##..
..#..
.####
##...
##...
.##..`),
  8: shape(`
.##...#
####..#
####.#.
.####..
....#..
...#...
...#...
..#....
..#....`),
  16: shape(`
..##...#
.####..#
.####.#.
..####..
.##..#..
####.#..
#####...
.####...
....#...
...#....
...#....
..#.....`),
  32: shape(`
...##...#
..####..#
..####.#.
...####..
..##..#..
.####.#..
.#####...
..####...
.##..#...
####.#...
#####....
.####....
....#....
...#.....
...#.....`),
};
REST[64] = REST[32];

const TINY = {
  0: '### #.# #.# #.# ###', 1: '.## .## .## .## .##', 2: '### ..# ### #.. ###', 3: '### ..# ### ..# ###', 4: '#.# #.# ### ..# ..#',
  5: '### #.. ### ..# ###', 6: '### #.. ### #.# ###', 7: '### ..# ..# ..# ..#', 8: '### #.# ### #.# ###', 9: '### #.# ### ..# ###',
};

/** Dots of a shape, with a clear edge around it, its top left at x, y. */
function stamp(screen, rows, x, y, a, edge = 1) {
  x = Math.round(x);
  y = Math.round(y);
  if (edge) screen.off(x - edge, y - edge, rows[0].length + 2 * edge, rows.length + 2 * edge);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === '#') screen.px(x + i, y + j, 1, 1, a);
  });
}

/** How many dots wide a rest is. */
export const restWidth = (rest) => REST[rest.duration][0].length + (rest.dotted ? 4 : 0);

/** A rest around the dot x, y. */
export function drawRest(screen, rest, x, y, a) {
  const rows = REST[rest.duration];
  const left = Math.round(x - rows[0].length / 2);
  const top = Math.round(y - rows.length / 2);
  stamp(screen, rows, left, top, a);
  if (rest.dotted) screen.px(left + rows[0].length + 1, top + Math.max(0, rows.length / 2 - 2), 2, 2, a);
}

/** The number of a bar in tiny digits, with its bottom right at x, y. */
export function drawBarNumber(screen, n, x, y, a) {
  const digits = [...String(n)];
  digits.forEach((c, i) => stamp(screen, TINY[c].split(' '), x - (digits.length - i) * 4 + 2, y - 4, a, 0));
}

/** How many dots a new time signature takes between the bar line and the first note. */
export const timeWidth = (ts) => Math.max(...ts.map((n) => numberWidth(String(n)))) + 6;

/** A time signature between x and x + its width, around the height y. */
export function drawTime(screen, ts, x, y, a) {
  const wide = timeWidth(ts);
  y = Math.round(y) - 10;
  screen.off(x + 1, y - 1, wide - 2, 22);
  ts.forEach((n, i) => screen.big(String(n), x + (wide - numberWidth(String(n))) / 2, y + i * 11, a));
}

/** The dot of a staccato note over its number: its middle at x, and the bottom of it at y. */
export function drawStaccato(screen, x, y, a) {
  x = Math.round(x);
  screen.off(x - 2, y - 3, 5, 5);
  screen.px(x - 1, y - 2, 3, 3, a);
}

export const MUTE_WIDE = 15;

/** The letters P.M. with their top left at x, y. */
export function drawMuteWord(screen, x, y, a) {
  screen.off(x - 1, y - 1, MUTE_WIDE + 2, 9);
  screen.text('P', x, y, a);
  screen.px(x + 4, y + 5, 2, 2, a);
  screen.text('M', x + 7, y, a);
  screen.px(x + 13, y + 5, 2, 2, a);
}
