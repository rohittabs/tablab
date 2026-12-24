// On Stage: the signs around the notes, as written tab has them: bar numbers and time signatures, rests,
// palm mutes, staccato dots, strum arrows, chord names and the names of the parts of the song. `at` is always the
// Strings (see stage-strings.js), which know where everything is, and `at.s` is what they draw right now.

import { GLYPHS } from '../ui/glyphs.js';
import { REST } from '../ui/notation.js';
import { clamp, lastAt, unroll, unrollSpans } from './score.js';

const NUMBERS = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
const MARKER = '"Permanent Marker", "Marker Felt", "Comic Sans MS", cursive';
export const numbers = (px) => `700 ${px}px ${NUMBERS}`;

/** The size of the round signs that ride on top of a note's path: H, P and how far a bend goes. */
export const badgeSize = (r) => Math.max(10, r * 0.72);

/** A round sign, dark on light like the notes, with its middle at x, y. Longer words make it wider. */
export function drawBadge(g, at, x, y, text, alpha) {
  const { room } = at.s;
  const r = badgeSize(at.r);
  g.font = numbers(r * 1.45);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const half = Math.max(r, g.measureText(text).width / 2 + r * 0.55);
  g.globalAlpha = alpha;
  g.fillStyle = room.disc;
  g.beginPath();
  g.roundRect(x - half, y - r, half * 2, r * 2, r);
  g.fill();
  g.fillStyle = room.num;
  g.fillText(text, x, y + r * 0.08);
}

/** Bar lines, and next to each one over the strings its number, with the time signature where it changes. */
export function drawBars(g, at, to) {
  const { room, score, t, loop } = at.s;
  const { r, top, bottom, small } = at;
  const y = top - r - 8;
  g.fillStyle = room.line;
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  const plain = numbers(small ? 13 : 17);
  const strong = numbers(small ? 16 : 22);
  const width = (bar) => {
    g.font = plain;
    let w = g.measureText(bar.n).width;
    g.font = strong;
    if (bar.ts) w += g.measureText(bar.ts.join('/')).width + 8;
    return w;
  };
  const write = (bar, x, alpha) => {
    if (bar.ts) {
      g.font = strong;
      g.globalAlpha = alpha;
      g.fillText(bar.ts.join('/'), x, y);
      x -= g.measureText(bar.ts.join('/')).width + 8;
    }
    g.font = plain;
    g.globalAlpha = alpha * 0.66;
    g.fillText(bar.n, x, y);
  };
  const edge = (time) => at.along(time) - r - 5;
  const coming = unroll(score.bars, t + 0.04, to, loop);
  for (const [bar, time] of coming) {
    g.globalAlpha = 0.4;
    g.fillRect(edge(time), top, 1.5, bottom - top);
    write(bar, edge(time) - 4, clamp((at.w - edge(time)) / 50, 0, 1));
  }
  // The number of the bar you are in waits at the line until the next one pushes it away.
  const now = score.bars[Math.max(0, lastAt(score.bars, t + 0.04))];
  const line = at.x - r - 9;
  const space = coming.length ? edge(coming[0][1]) - 4 - width(coming[0][0]) - line : 1e9;
  write(now, line, clamp(space / 26, 0, 1));
}

const paths = new Map();

/** A rest in the middle of the strings, from the same music font as the notation view. */
export function drawRest(g, at, rest, x, alpha) {
  const { box, d } = GLYPHS[REST[rest.duration]];
  if (!paths.has(d)) paths.set(d, new Path2D(d));
  const size = at.r * 0.0052; // a quarter rest is as tall as four notes
  const y = (at.top + at.bottom) / 2;
  g.save();
  g.globalAlpha = alpha * 0.8;
  g.fillStyle = at.s.room.line;
  g.translate(x, y);
  g.scale(size, size);
  g.translate(-(box[0] + box[2]) / 2, -(box[1] + box[3]) / 2);
  g.fill(paths.get(d));
  if (rest.dotted) {
    g.beginPath();
    g.arc(box[2] + 110, (box[1] + box[3]) / 2 - 60, 50, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** P.M. under the strings, with a dashed line for as long as the palm stays on them. */
export function drawMutes(g, at, to, strums) {
  const { room, score, t, live, loop } = at.s;
  const { r, x, w } = at;
  const y = at.muteY;
  const size = clamp(r * 1.1, 14, 21);
  g.strokeStyle = g.fillStyle = room.line;
  g.lineCap = 'butt';
  g.lineWidth = Math.max(2, r * 0.12);
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  for (const [start, end] of unrollSpans(score.mutes, live ? t + 1e-5 : t, to, loop)) {
    const from = Math.max(x, at.along(start));
    const stop = at.along(end) - r * 1.35; // just before the first note without it
    const alpha = clamp((w - from) / 50, 0, 1) * clamp((at.along(end) - x) / (r * 1.5), 0, 1);
    g.globalAlpha = alpha;
    g.font = numbers(size);
    g.fillText('P.M.', from - r * 0.8, y + size * 0.04);
    // The dashes move along with the notes, and leave room for the strum arrows.
    const dash = (a, b) => {
      if (b - a < 3) return;
      g.setLineDash([size * 0.42, size * 0.3]);
      g.lineDashOffset = a - stop;
      g.beginPath();
      g.moveTo(a, y);
      g.lineTo(b, y);
      g.stroke();
    };
    let a = from - r * 0.8 + size * 0.35;
    if (stop < a) continue;
    if (y === at.strumY) {
      for (const px of strums) {
        if (px <= a || px >= stop) continue;
        dash(a, px - r * 0.65);
        a = px + r * 0.65;
      }
    }
    dash(a, stop);
    g.setLineDash([]);
    g.fillRect(stop - g.lineWidth / 2, y - size * 0.3, g.lineWidth, size * 0.6);
  }
}

const DOT = 0.13; // half the size of a staccato dot, in string gaps

/** How high a staccato dot reaches over the string of its note, in pixels. */
export const staccatoReach = (at) => at.r * 1.18 + at.gap * 3 * DOT;

/** The dot of a staccato note, over the note as in written music. The middle of the note is at x, y, and `r` is how far it reaches up. */
export function drawStaccato(g, at, x, y, r, alpha) {
  g.globalAlpha = alpha;
  g.fillStyle = at.s.room.line;
  g.beginPath();
  g.arc(x, y - r - at.gap * 1.7 * DOT, at.gap * DOT, 0, Math.PI * 2);
  g.fill();
}

/** Which way the hand strums. */
export function drawStrum(g, at, x, way, alpha) {
  const y = at.strumY;
  const dir = way === 'down' ? 1 : -1;
  const a = at.r * 0.62;
  g.globalAlpha = 0.9 * alpha;
  g.strokeStyle = at.s.room.line;
  g.lineWidth = Math.max(2, at.r * 0.15);
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x, y - dir * a);
  g.lineTo(x, y + dir * a);
  g.moveTo(x - a * 0.6, y + dir * a * 0.35);
  g.lineTo(x, y + dir * a);
  g.lineTo(x + a * 0.6, y + dir * a * 0.35);
  g.stroke();
}

/** Chord names above the strings, and the names of the parts of the song below them. */
export function drawWords(g, at, to) {
  const { room, score, t, live, loop } = at.s;
  g.fillStyle = room.line;
  g.textBaseline = 'middle';
  const write = (list, font, y, align, current, end = at.w) => {
    g.font = font;
    g.textAlign = align;
    const edge = (px, text) => px + (g.measureText(text).width + 12) / (align === 'center' ? 2 : 1);
    let clear = -1e9;
    if (current) {
      // The one that is playing stays at the line until the next one pushes it away.
      const next = list.find(([, time]) => time > t + 1e-5);
      const space = next ? at.along(next[1]) - at.x - (align === 'center' ? 34 : g.measureText(current).width) : 1e9;
      g.globalAlpha = clamp(space / 26, 0, 1);
      g.fillText(current, at.x, y);
      if (space > 0) clear = edge(at.x, current);
    }
    for (const [item, time] of list) {
      const px = at.along(time);
      if (live && time <= t + 1e-5) continue;
      const text = item.text || item.name;
      const left = align === 'center' ? px - g.measureText(text).width / 2 : px;
      if (left < clear) continue;
      g.globalAlpha = clamp((end - px) / 50, 0, 1);
      g.fillText(text, px, y);
      clear = edge(px, text);
    }
  };
  const label = live ? score.labels[lastAt(score.labels, t)] : null;
  write(unroll(score.labels, t - 0.001, to, loop), numbers(at.small ? 20 : 27), at.labelY, 'center', label && t < label.t + label.d ? label.text : '', at.end);
  if (!at.parts) return;
  const mark = live ? score.marks[lastAt(score.marks, t)] : null;
  write(unroll(score.marks, t - 0.001, to, loop), `400 ${at.small ? 19 : 24}px ${MARKER}`, at.markY, 'left', mark ? mark.name : '');
}
