// The song as the On Stage and Retro themes draw it: notes with times in quarter notes, grouped by
// beat, and how each string moves while it rings. Nothing here touches the page.

import { TPQ, stringLabels } from '../core/constants.js';
import { connectedNote, isHeld, previousNote } from '../core/timing.js';

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, k) => a + (b - a) * k;
/** Smooth step from 0 to 1. */
export const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Beats since the start of the song at t, never jumping at a bar line or a new time signature. */
export function beatAt(score, t) {
  const bar = score.bars[Math.max(0, lastAt(score.bars, t))];
  return bar.beat + (t - bar.t) / bar.unit;
}

/**
 * Items from time `from` up to `to`, with the loop written out: [item, the time it shows at].
 * Past the end of the loop, its first items come round again.
 */
export function unroll(list, from, to, loop) {
  const out = [];
  const add = (a, b, shift) => {
    for (let i = Math.max(0, lastAt(list, a - 0.001)); i < list.length && list[i].t < b - 1e-6; i++) {
      if (list[i].t >= a - 1e-6) out.push([list[i], list[i].t + shift]);
    }
  };
  if (!loop) add(from, to, 0);
  else {
    const len = loop[1] - loop[0];
    for (let shift = 0; loop[0] + shift < to; shift += len) add(Math.max(loop[0], from - shift), Math.min(loop[1], to - shift), shift);
  }
  return out;
}

/** Index of the last item that starts at or before t, or -1. Items are in time order. */
export function lastAt(list, t) {
  let lo = -1;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].t <= t + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** One beat of a time signature in quarter notes. 6/8, 9/8 and 12/8 are felt in dotted quarters. */
export const beatUnit = ([n, d]) => (d === 8 && n > 3 && n % 3 === 0 ? 1.5 : 4 / d);

/**
 * { bars: [{ t, d, unit, beat }], groups: [{ t, d, m, b, notes, strum }], labels: [{ t, d, text }],
 *   marks: [{ t, name }], by: notes of each string, length, strings, names }
 * A bar has the length of one beat (`unit`) and how many beats came before it (`beat`).
 * A note is { t, d, s, f, text, bend, prebend, release, to, hammer, soft, muted, dead, vibrato, ghost, harmonic }, where
 * `to` is which way it slides, `hammer` joins it to the next note on its string, and `soft` is a note
 * reached that way.
 */
export function playScore(song, timeline) {
  let beats = 0;
  const bars = timeline.measures.map((mt) => {
    const bar = { t: mt.start / TPQ, d: mt.length / TPQ, unit: beatUnit(mt.ts), beat: beats };
    beats += bar.d / bar.unit;
    return bar;
  });
  const groups = [];
  const labels = [];
  const marks = [];
  const by = song.tuning.map(() => []);
  song.measures.forEach((measure, m) => {
    if (measure.section) marks.push({ t: bars[m].t, name: measure.section });
    measure.beats.forEach((beat, b) => {
      const pos = timeline.measures[m].beats[b];
      const t = pos.start / TPQ;
      const d = pos.length / TPQ;
      if (beat.text) labels.push({ t, d, text: beat.text });
      // Where a note goes at its end: which way it slides, and whether it joins the next one.
      const leads = (n) => {
        const next = n.slide || n.hammer ? connectedNote(song, m, b, n.string) : null;
        return { to: n.slide ? (next ? Math.sign(next.note.fret - n.fret) : -1) : 0, hammer: !!(n.hammer && next) };
      };
      const picked = beat.notes.filter((n) => {
        if (!isHeld(song, m, b, n)) return true;
        const rings = by[n.string].at(-1);
        rings.d += d;
        Object.assign(rings, leads(n));
        return false;
      });
      if (!picked.length) return;
      const notes = picked.map((n) => {
        const prev = previousNote(song, m, b, n.string);
        const note = {
          t,
          d,
          s: n.string,
          f: n.fret,
          text: n.dead ? 'x' : String(n.fret),
          bend: n.bend || 0,
          prebend: !!n.prebend,
          release: !!n.release,
          ...leads(n),
          soft: !!(prev && (prev.note.hammer || prev.note.slide)),
          muted: !!beat.palmMute,
          dead: !!n.dead,
          vibrato: !!n.vibrato,
          ghost: !!n.ghost,
          harmonic: !!n.harmonic,
        };
        by[n.string].push(note);
        return note;
      });
      groups.push({ t, d, m, b, notes, strum: beat.strum || '' });
    });
  });
  return {
    bars,
    groups,
    labels,
    marks,
    by,
    length: timeline.totalTicks / TPQ,
    strings: song.tuning.length,
    names: stringLabels(song.instrument, song.tuning),
  };
}

/**
 * How far above its fret a note has moved, in string gaps, at u (0 to 1) through a note that lasts
 * `sec` seconds: up for a bend and back down when it is released, towards the next note for a slide, to and fro for vibrato.
 */
export function rise(n, u, sec) {
  if (n.to) return n.to * 0.5 * ease((u - 0.5) / 0.28) * (1 - ease((u - 0.83) / 0.17));
  let y = 0;
  if (n.bend) {
    const up = n.prebend ? 1 : ease((u - 0.06) / clamp(0.2 / sec, 0.16, 0.45));
    const down = n.release ? ease((u - 0.52) / clamp(0.3 / sec, 0.16, 0.34)) : 0;
    y += Math.min(4, n.bend) * 0.38 * up * (1 - down);
  }
  if (n.vibrato) y += (n.bend ? 0.14 : 0.19) * Math.sin(2 * Math.PI * 5.4 * u * sec) * ease((u - 0.1) / 0.3);
  return y;
}

/** How hard a string swings at t, from 0 to 1. `notes` are its notes, `rate` is quarter notes per second. */
export function swing(notes, t, rate) {
  const n = notes[lastAt(notes, t)];
  if (!n) return 0;
  const age = (t - n.t) / rate;
  const over = age - n.d / rate;
  const a = n.dead ? 0.5 * Math.exp(-age * 26) : n.muted ? 0.8 * Math.exp(-age * 8) : Math.exp(-age * 1.5);
  const now = over > 0 ? a * Math.exp(-over * 14) : a;
  return now < 0.004 ? 0 : now;
}

// How big the show gets in a part of the song, by its name.
const FEEL = [
  [/solo|drop|finale|\bend\b|ending/, 1],
  [/pre.?chorus|build/, 0.6],
  [/chorus|hook|refrain/, 0.9],
  [/again|repeat/, 0.8],
  [/riff|variation|groove/, 0.64],
  [/bridge|interlude|strum/, 0.56],
  [/verse|melody|theme/, 0.36],
  [/intro|outro|break|quiet|soft/, 0.28],
];

/** 0 (a hush) to 1 (everyone is jumping) at time t: from the section name, or from how busy the bar is. */
export function feelAt(score, t) {
  const mark = score.marks[lastAt(score.marks, t)];
  const known = mark && FEEL.find(([name]) => name.test(mark.name.toLowerCase()));
  if (known) return known[1];
  const bar = score.bars[Math.max(0, lastAt(score.bars, t))];
  let n = 0;
  for (let i = lastAt(score.groups, bar.t + bar.d - 0.001); i >= 0 && score.groups[i].t >= bar.t - 1e-6; i--) n += 1 + score.groups[i].notes.length * 0.5;
  return clamp(0.25 + (n / Math.max(1, bar.d)) * 0.14, 0.3, 0.85);
}
