// How far a bend goes and what shape it has. A note stores `bend` in semitones (0.5 is a quarter
// bend, 2 a full one), with `prebend` when the string is bent before it is picked and `release`
// when it comes back down.

export const BEND_SIZES = [
  { value: 0.5, name: 'Quarter' },
  { value: 1, name: 'Half' },
  { value: 2, name: 'Full' },
  { value: 3, name: 'One and a half' },
  { value: 4, name: 'Two steps' },
];

export const BEND_SHAPES = [
  { id: 'bend', name: 'Bend' },
  { id: 'bend-release', name: 'Bend and release', release: true },
  { id: 'prebend', name: 'Pre-bend', prebend: true },
  { id: 'prebend-release', name: 'Pre-bend and release', prebend: true, release: true },
];

export const MAX_BEND = 6;

/** Is this a bend TabLab can hold: quarter tones, up to three whole steps. */
export const isBend = (v) => typeof v === 'number' && v > 0 && v <= MAX_BEND && Number.isInteger(v * 2);

/** A bend in whole steps, as tab writes it: ¼, ½, ¾, 1, 1½. */
export function bendSteps(semitones) {
  const whole = Math.floor(semitones / 2);
  return (whole || '') + ['', '¼', '½', '¾'][(semitones * 2) % 4];
}

/** The same above the staff, where one whole step reads "full". */
export const bendLabel = (semitones) => (semitones === 2 ? 'full' : bendSteps(semitones));

/** The shape of a note's bend, as an entry of BEND_SHAPES. */
export const bendShape = (note) => BEND_SHAPES.find((s) => !!s.prebend === !!note.prebend && !!s.release === !!note.release);

/** Give a note a bend and a shape, or take both away (bend is undefined). */
export function applyBend(note, bend, { prebend = false, release = false } = {}) {
  for (const k of ['bend', 'prebend', 'release']) delete note[k];
  if (!bend) return;
  note.bend = bend;
  if (prebend) note.prebend = true;
  if (release) note.release = true;
}

/**
 * When a bend moves, in seconds from the start of a note that lasts `dur`: it goes up from `up[0]` to
 * `up[1]` and, when released, comes down from `down[0]` to `down[1]`. A slide starts halfway through
 * the note, so a release before it is done by then.
 */
export function bendTimes(dur, slides = false) {
  const up = [0.02, 0.02 + Math.min(0.3, dur * (slides ? 0.25 : 0.45))];
  const from = Math.max(up[1], dur * (slides ? 0.3 : 0.5));
  return { up, down: [from, from + Math.min(0.35, dur * (slides ? 0.15 : 0.3))] };
}
