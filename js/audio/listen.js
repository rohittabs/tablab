// Listens to a recording and finds its own tempo, and the moment where bar 1 of the tab starts in it.
//
// The tab says which notes are played and when. So TabLab tries tempos and starting places, and scores
// each one by how much of what is heard is what the tab says should be heard:
//   attacks   the moments where the sound jumps up, against the notes and the beats of the tab
//   pitches   which of the 12 notes sound when, against the notes of the tab
// A search over every tempo finds the promising places. The best of them is then fitted to the attacks
// in the sound itself, which gives the tempo and the start to a few thousandths of a second.
//
// Pure functions on Float32Array data (no Web Audio), so they run in a worker and in tests.

import { MAX_TEMPO, MIN_TEMPO, TPQ, WHOLE } from '../core/constants.js';
import { SyncMap, buildEvents, buildTimeline, isBlank } from '../core/timing.js';

const LOW_RATE = 11025; // Hz: all that is needed to hear attacks and pitches
const MAX_SECONDS = 8 * 60; // longer recordings are judged by their first minutes
const MIN_SECONDS = 2; // of music

// Attacks
const ATTACK_SIZE = 512;
const ATTACK_HOP = 128; // about 86 values a second
const BLUR = 0.022; // seconds: how exactly a note must be on time in the search
// Pitches
const PITCH_SIZE = 2048;
const PITCH_HOP = 1024; // about 11 values a second
const HEARS = 0.9; // values before and after its own that each one hears
const OVERTONES = [[0, 1], [12, 0.8], [19, 0.6], [24, 0.45], [28, 0.3], [31, 0.25]]; // half steps above the note, strength
const TUNINGS = [0, -1, 1, -2, 2]; // half steps the recording may be tuned away from the tab

// Search
const STEP = 1.01; // from one tempo to the next
const FIRST_LOOK = 12; // seconds of the tab matched in the first search
const FIRST_REACH = 60; // seconds after the music starts where the first search looks for bar 1
const SECOND_LOOK = 60; // seconds of the tab matched when every beat is tried as bar 1
const KEEP = 60; // places kept from the first search
const FAMILIES = 5; // tempos for which every beat is tried as bar 1

// How much counts for what, as the logarithm of odds.
const ATTACK_TIME = 0.25; // seconds of attacks that count as one piece of evidence
const PITCH_TIME = 0.12; // the same for pitches
const DOUBT = 0.15; // the part of the attacks that no tab explains
const AT_START = 3; // bar 1 is where the music starts
const AT_ZERO = 1.5; // bar 1 is where the file starts
const TOO_EARLY = 8; // the tab starts before the recording does
const KNOWN_TEMPO = 3; // the tempo is one that the song has already
const REST_WEIGHT = 0.5; // the average bar, where the recording goes on without the tab
const TEMPO_TIME = 30; // seconds of music that tell a tempo well: a shorter tab goes on with its average bar
const OPENING = 4; // notes at least that say whether the tab starts at a place
const SAME_AGAIN = 0.7; // how well they must fit an earlier place, compared with the best one
const NEARLY = 0.95; // the part of the evidence for the best place that an earlier one must have
const AGAIN = 40; // earlier places that are looked at closely
const BEAT_WEIGHT = 0.3; // a beat without a note

// Following a player whose tempo changes
const WANDER = 0.009; // how much the time of a beat may change from one beat to the next
const PACE = 0.005; // the step from one pace to the next, as a part of it
const PACES = 8; // steps up and down
const GAIN = 2; // what an attack on a note is worth
const BEAM = 40; // ways to go on that are kept at every note
const SLOTS = 1024; // times that are told apart when ways to go on are compared, a power of 2
const POINT_EVERY = 2; // quarter notes between the points of a path
const FREE = 16; // places followed like this
const FREE_COST = 6; // a changing tempo can be bent to fit anything a little, so it has to fit this much better

// The answer
const SOMETHING = 14; // the least evidence for a beat that is there at all
const GOOD_ENOUGH = 0.85; // settings with this part of the evidence for the best place are kept
const SURE = 4; // how much better the best place must be than the next
const PIN_WITHIN = 0.012; // seconds a bar may be off before it is pinned
const PINNED_TEMPO = 0.02; // how far the tempo of a recording may be from the one its pinned bars have

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ------------------------------------------------------------------ what is heard

/** Magnitudes of windowed frames of x, two at a time. Calls each(frame, magnitudes). */
function spectra(x, size, hop, frames, each) {
  const half = size / 2;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  const win = new Float64Array(size);
  const flip = new Uint32Array(size);
  for (let i = 0; i < half; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  for (let i = 1; i < size; i++) flip[i] = (flip[i >> 1] >> 1) | (i & 1 ? half : 0);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const a = new Float64Array(half + 1);
  const b = new Float64Array(half + 1);
  for (let f = 0; f < frames; f += 2) {
    const p = f * hop;
    const q = f + 1 < frames ? p + hop : -1;
    for (let i = 0; i < size; i++) {
      const j = flip[i];
      re[j] = x[p + i] * win[i];
      im[j] = q < 0 ? 0 : x[q + i] * win[i];
    }
    for (let len = 2; len <= size; len <<= 1) {
      const h = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0, w = 0; k < h; k++, w += step) {
          const u = i + k;
          const v = u + h;
          const tr = re[v] * cos[w] - im[v] * sin[w];
          const ti = re[v] * sin[w] + im[v] * cos[w];
          re[v] = re[u] - tr;
          im[v] = im[u] - ti;
          re[u] += tr;
          im[u] += ti;
        }
      }
    }
    // The first frame is in the even part of the result, the second in the odd part.
    for (let k = 0; k <= half; k++) {
      const m = (size - k) % size;
      const ar = re[k] + re[m];
      const ai = im[k] - im[m];
      const br = im[k] + im[m];
      const bi = re[m] - re[k];
      a[k] = 0.5 * Math.sqrt(ar * ar + ai * ai);
      b[k] = 0.5 * Math.sqrt(br * br + bi * bi);
    }
    each(f, a);
    if (q >= 0) each(f + 1, b);
  }
}

function runningSum(a) {
  const p = new Float64Array(a.length + 1);
  for (let i = 0; i < a.length; i++) p[i + 1] = p[i] + a[i];
  return p;
}

const average = (sum, i, reach, n) => {
  const a = Math.max(0, i - reach);
  const b = Math.min(n, i + reach + 1);
  return (sum[b] - sum[a]) / (b - a);
};

const quantile = (a, q) => (a.length ? Float32Array.from(a).sort()[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);

/** How strongly the sound jumps up, evened out between loud and quiet passages. Value i is at time i / rate. */
function hearAttacks(x, sampleRate) {
  const pad = ATTACK_SIZE - ATTACK_HOP; // silence in front, so an attack right at the start is heard too
  const padded = new Float32Array(x.length + pad);
  padded.set(x, pad);
  const n = Math.max(0, Math.floor((padded.length - ATTACK_SIZE) / ATTACK_HOP) + 1);
  const rate = sampleRate / ATTACK_HOP;
  const rise = new Float32Array(n);
  let before = new Float64Array(ATTACK_SIZE / 2);
  let now = new Float64Array(ATTACK_SIZE / 2);
  spectra(padded, ATTACK_SIZE, ATTACK_HOP, n, (f, mag) => {
    let sum = 0;
    for (let k = 1; k < ATTACK_SIZE / 2; k++) {
      now[k] = Math.log1p(20 * mag[k]);
      if (now[k] > before[k]) sum += now[k] - before[k];
    }
    rise[f] = sum;
    [before, now] = [now, before];
  });
  // Only what stands out from its surroundings is an attack.
  const sum = runningSum(rise);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(0, rise[i] - average(sum, i, Math.round(rate * 0.25), n));
  const squares = runningSum(out.map((v) => v * v));
  const overall = Math.sqrt(squares[n] / Math.max(1, n)) || 1;
  const even = new Float32Array(n);
  for (let i = 0; i < n; i++) even[i] = Math.pow(out[i] / Math.max(Math.sqrt(average(squares, i, Math.round(rate * 1.5), n)), 0.25 * overall), 0.6);
  const bell = [];
  const reach = Math.ceil(3 * BLUR * rate);
  for (let j = -reach; j <= reach; j++) bell.push(Math.exp(-0.5 * (j / (BLUR * rate)) ** 2));
  const total = bell.reduce((s, v) => s + v, 0);
  for (let j = 0; j < bell.length; j++) bell[j] /= total;
  const attacks = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let j = Math.max(-reach, -i); j <= reach && i + j < n; j++) v += even[i + j] * bell[j + reach];
    attacks[i] = v;
  }
  return { attacks, rate, bell, reach };
}

/** Take the average away and scale to length 1, so that only which notes stand out is left. */
function unit(c) {
  let mean = 0;
  for (let i = 0; i < 12; i++) mean += c[i] / 12;
  let size = 0;
  for (let i = 0; i < 12; i++) {
    c[i] -= mean;
    size += c[i] * c[i];
  }
  size = Math.sqrt(size);
  if (size > 0) for (let i = 0; i < 12; i++) c[i] /= size;
  return size;
}

/** Which of the 12 notes (C, C#, ...) sound, from the peaks of the spectrum. Frame i is around time i / rate. */
function hearPitches(x, sampleRate) {
  const padded = new Float32Array(x.length + PITCH_SIZE);
  padded.set(x, PITCH_SIZE / 2);
  const n = Math.floor((padded.length - PITCH_SIZE) / PITCH_HOP) + 1;
  const pitches = new Float32Array(n * 12);
  const clear = new Float32Array(n);
  const lo = Math.ceil((75 * PITCH_SIZE) / sampleRate);
  const hi = Math.floor((2200 * PITCH_SIZE) / sampleRate);
  spectra(padded, PITCH_SIZE, PITCH_HOP, n, (f, mag) => {
    const c = pitches.subarray(f * 12, f * 12 + 12);
    for (let k = lo; k <= hi; k++) {
      if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1])) continue;
      const a = Math.log(mag[k - 1] + 1e-9);
      const b = Math.log(mag[k] + 1e-9);
      const d = Math.log(mag[k + 1] + 1e-9);
      const bend = a - 2 * b + d;
      const midi = 69 + 12 * Math.log2(((k + (bend ? (0.5 * (a - d)) / bend : 0)) * sampleRate) / PITCH_SIZE / 440);
      const note = Math.round(midi);
      c[((note % 12) + 12) % 12] += Math.sqrt(mag[k]) * Math.exp(-0.5 * ((midi - note) / 0.25) ** 2);
    }
    clear[f] = unit(c);
  });
  const typical = quantile(clear, 0.7) || 1;
  for (let f = 0; f < n; f++) clear[f] = Math.min(1, clear[f] / typical);
  return { pitches, clear, pitchRate: sampleRate / PITCH_HOP, pitchCount: n };
}

/** Everything the search needs to know about a recording, or null when there is no music in it. */
export function hear(mono, sampleRate) {
  const factor = Math.max(1, Math.round(sampleRate / LOW_RATE));
  const rate = sampleRate / factor;
  const x = new Float32Array(Math.min(Math.floor(mono.length / factor), Math.round(MAX_SECONDS * rate)));
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += mono[i * factor + k];
    x[i] = s / factor;
    peak = Math.max(peak, Math.abs(x[i]));
  }
  if (!(peak > 1e-4)) return null;
  for (let i = 0; i < x.length; i++) x[i] /= peak;
  const h = hearAttacks(x, rate);
  const n = h.attacks.length;
  if (n < 2) return null;

  // Where there is music: from the first attack to the end of the last sound.
  const loud = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    const end = Math.min(x.length, (f + 1) * ATTACK_HOP);
    for (let i = f * ATTACK_HOP; i < end; i++) s += x[i] * x[i];
    loud[f] = Math.sqrt(s / ATTACK_HOP);
  }
  const quiet = quantile(loud, 0.9) * 0.1;
  let from = 0;
  while (from < n && loud[from] < quiet) from++;
  let to = n - 1;
  while (to > from && loud[to] < quiet) to--;
  const strong = quantile(h.attacks.subarray(from, to + 1), 0.95) * 0.4;
  let first = from;
  for (let i = Math.max(0, from - 3); i < to; i++) {
    if (h.attacks[i] > strong && h.attacks[i] >= h.attacks[i + 1]) {
      first = i;
      break;
    }
  }
  const spare = Math.round(h.rate * 0.1);
  const range = [Math.max(0, first - spare), Math.min(n, to + spare)];
  if ((range[1] - range[0]) / h.rate < MIN_SECONDS) return null;

  // The attacks around their average, for the first search: a note where nothing happens counts against.
  let mean = 0;
  for (let i = range[0]; i < range[1]; i++) mean += h.attacks[i];
  mean /= range[1] - range[0];
  const swing = h.attacks.map((v) => v - mean);

  const p = hearPitches(x, rate);
  const heard = { ...h, ...p, swing, swingPower: runningSum(swing.map((v) => v * v)), range, start: first / h.rate, mono, sampleRate };
  // How much the pitches change over the recording. That is what the tab has to explain.
  heard.pitchRange = [clamp(Math.round((range[0] / h.rate) * p.pitchRate), 0, p.pitchCount - 1), clamp(Math.round((range[1] / h.rate) * p.pitchRate), 0, p.pitchCount - 1)];
  const sum = new Float64Array(12);
  let weight = 0;
  let power = 0;
  for (let f = heard.pitchRange[0]; f <= heard.pitchRange[1]; f++) {
    const w = p.clear[f];
    weight += w;
    for (let c = 0; c < 12; c++) {
      const v = p.pitches[f * 12 + c];
      sum[c] += w * v;
      power += w * v * v;
    }
  }
  heard.pitchPower = weight > 0 ? power - sum.reduce((s, v) => s + v * v, 0) / weight : 0;
  return heard;
}

// ------------------------------------------------------------------ what the tab says

/** What to listen for when following the playing: the notes, and the beats without one, each with the time to the nearest other. */
function marksOf(notes, beats, length) {
  const marks = notes.map(({ q, weight }) => ({ q, weight }));
  for (const b of beats) if (!notes.some((n) => Math.abs(n.q - b.q) < 0.02)) marks.push({ q: b.q, weight: BEAT_WEIGHT });
  marks.sort((a, b) => a.q - b.q);
  return withGaps(marks, length);
}

/** How far the nearest other one is, before or after (across the bar line when the bar comes again). */
function withGaps(list, length = Infinity) {
  list.forEach((x, i) => {
    const before = i ? list[i - 1].q : list[list.length - 1].q - length;
    const after = i + 1 < list.length ? list[i + 1].q : list[0].q + length;
    x.gap = Math.min(x.q - before, after - x.q);
  });
  return list;
}

/**
 * The notes of a song as they should be heard, in quarter notes from the start of bar 1:
 * notes [{ q, end, weight, picked, pitch }], beats [{ q, step, parts, level }] with level 2 for the first of a bar
 * and 1 for the other strong ones, bars [{ q, length }], and `usual`, the average bar.
 */
export function readTab(song) {
  const timeline = buildTimeline(song);
  const notes = [];
  for (const ev of buildEvents(song, timeline)) {
    if (ev.kind !== 'beat' || !ev.notes.length) continue;
    const picked = ev.notes.filter((n) => !n.legato);
    const pitch = new Float32Array(12);
    for (const n of ev.notes) if (!n.dead) for (const [up, strength] of OVERTONES) pitch[(n.midi + up) % 12] += strength;
    const loudest = picked.reduce((v, n) => Math.max(v, n.velocity), 0);
    notes.push({
      q: ev.tick / TPQ,
      end: (ev.tick + ev.notes.reduce((t, n) => Math.max(t, n.ticks), 0)) / TPQ,
      // A hammered or pulled note is hardly an attack, and a full chord is a bigger one than a single note.
      weight: picked.length ? (loudest < 0.5 ? 0.6 : 1) * (1 + 0.1 * Math.min(4, picked.length - 1)) : 0.35,
      picked: picked.length > 0,
      pitch: unit(pitch) > 0 ? pitch : null,
    });
  }
  withGaps(notes);
  const bars = timeline.measures.map((m) => ({ q: m.start / TPQ, length: m.length / TPQ, ts: m.ts }));
  const beats = [];
  for (const bar of bars) {
    const [num, den] = bar.ts;
    const compound = den === 8 && num % 3 === 0 && num > 3;
    const step = compound ? 1.5 : WHOLE / den / TPQ;
    const count = Math.round(bar.length / step);
    const group = count % 2 === 0 ? 2 : count % 3 === 0 ? 3 : count;
    for (let k = 0; k * step < bar.length - 1e-6; k++) beats.push({ q: bar.q + k * step, step, parts: compound ? 3 : 2, level: k === 0 ? 2 : k % group === 0 ? 1 : 0 });
  }
  // The average bar, of the length most bars have, stands in where the recording goes on without the tab.
  const lengths = new Map();
  for (const bar of bars) lengths.set(bar.length, (lengths.get(bar.length) || 0) + 1);
  const usualLength = [...lengths].sort((a, b) => b[1] - a[1])[0][0];
  const at = new Map();
  let filled = 0;
  let i = 0;
  for (const bar of bars) {
    const here = [];
    while (i < notes.length && notes[i].q < bar.q + bar.length - 1e-6) here.push(notes[i++]);
    if (bar.length !== usualLength || !here.length) continue;
    filled++;
    for (const n of here) {
      const place = Math.round((n.q - bar.q) * 48);
      at.set(place, (at.get(place) || 0) + n.weight);
    }
  }
  const usualNotes = [...at].map(([place, w]) => ({ q: place / 48, weight: w / filled })).sort((a, b) => a.q - b.q);
  const last = notes.length ? notes[notes.length - 1] : null;
  const lastBar = last ? bars.filter((b) => b.q <= last.q + 1e-6).pop() : bars[bars.length - 1];
  const end = lastBar.q + lastBar.length; // of the last bar with a note
  const onward = notes.map((n) => ({ ...n }));
  for (let q = end; q < (TEMPO_TIME * MAX_TEMPO) / 60; q += usualLength) for (const n of usualNotes) onward.push({ q: q + n.q, weight: n.weight * REST_WEIGHT, picked: n.weight > 0.5 });
  return {
    notes,
    beats,
    bars,
    marks: marksOf(notes, beats, Infinity),
    usual: { length: usualLength, notes: usualNotes, marks: marksOf(usualNotes, beats.filter((b) => b.q < usualLength - 1e-6), usualLength) },
    onward: withGaps(onward), // the notes, and the average bar for a while after them
    first: notes.length ? notes[0].q : 0,
    last: last ? last.q : 0,
    end,
    total: timeline.totalTicks / TPQ,
  };
}

/** When the places in a tab come in a recording: straight between the points (q, t), and on at the same pace around them. */
class Path {
  constructor(q, t) {
    this.q = q;
    this.t = t;
    this.i = 0; // where the last question was, as questions mostly come in order
  }

  /** A steady tempo: bar 1 at `offset` seconds, and a quarter note every `p`. */
  static steady(p, offset) {
    return new Path([0, 1], [offset, offset + p]);
  }

  _part(q) {
    let { i } = this;
    while (i < this.q.length - 2 && q >= this.q[i + 1]) i++;
    while (i > 0 && q < this.q[i]) i--;
    this.i = i;
    return i;
  }

  /** Seconds a quarter note takes at q. */
  pace(q) {
    const i = this._part(q);
    return (this.t[i + 1] - this.t[i]) / (this.q[i + 1] - this.q[i]);
  }

  at(q) {
    const p = this.pace(q);
    return this.t[this.i] + (q - this.q[this.i]) * p;
  }

  /** The place in the tab at a time in the recording. */
  find(t) {
    let i = 0;
    while (i < this.t.length - 2 && t >= this.t[i + 1]) i++;
    return this.q[i] + ((t - this.t[i]) * (this.q[i + 1] - this.q[i])) / (this.t[i + 1] - this.t[i]);
  }

  /** The same recording, for a tab that starts `by` quarter notes later. */
  from(by) {
    return new Path(this.q.map((q) => q - by), this.t);
  }
}

// ------------------------------------------------------------------ how well a place fits

/** The best sum of the parts for what is heard, with none of the first `plain` parts below zero: { explained, weights }. */
function explain(products, count, plain) {
  let best = { explained: 0, weights: new Array(count).fill(0) };
  const heardPower = products[count][count];
  for (let set = 1; set < 1 << count; set++) {
    const ids = [];
    for (let i = 0; i < count; i++) if (set & (1 << i)) ids.push(i);
    if (ids.some((i) => products[i][i] < 1e-6)) continue;
    // Solve the normal equations by elimination.
    const rows = ids.map((i) => [...ids.map((j) => products[i][j] * (i === j ? 1 + 1e-6 : 1)), products[i][count]]);
    const n = ids.length;
    let solvable = true;
    for (let i = 0; i < n && solvable; i++) {
      let top = i;
      for (let j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[top][i])) top = j;
      [rows[i], rows[top]] = [rows[top], rows[i]];
      if (Math.abs(rows[i][i]) < 1e-9) solvable = false;
      else for (let j = i + 1; j < n; j++) {
        const f = rows[j][i] / rows[i][i];
        for (let k = i; k <= n; k++) rows[j][k] -= f * rows[i][k];
      }
    }
    if (!solvable) continue;
    const w = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = rows[i][n];
      for (let j = i + 1; j < n; j++) s -= rows[i][j] * w[j];
      w[i] = s / rows[i][i];
    }
    if (w.some((v, k) => v < 0 && ids[k] < plain)) continue;
    const explained = ids.reduce((s, i, k) => s + w[k] * products[i][count], 0) / heardPower;
    if (explained > best.explained) {
      best = { explained, weights: new Array(count).fill(0) };
      ids.forEach((i, k) => (best.weights[i] = w[k]));
    }
  }
  return best;
}

/**
 * How much of the attacks the tab explains when it is played along `path`, from 0 to 1.
 * Drums and other instruments play on the beat without a note in the tab, so the beats and the places between
 * them explain attacks as well, each as strongly as suits the recording.
 */
function attackFit(heard, tab, path) {
  const { attacks, rate, bell, reach, range } = heard;
  const n = range[1] - range[0];
  const parts = Array.from({ length: 6 }, () => new Float32Array(n)); // notes, beats, half beats, quarter beats, strong beats, bar starts
  const put = (part, q, weight) => {
    const x = path.at(q) * rate - range[0];
    const i = Math.floor(x);
    if (i < -reach - 1 || i > n + reach) return;
    const f = x - i;
    for (let j = Math.max(-reach, -i); j <= reach + 1 && i + j < n; j++) part[i + j] += weight * ((j <= reach ? bell[j + reach] * (1 - f) : 0) + (j > -reach ? bell[j + reach - 1] * f : 0));
  };
  const beat = (b, q) => {
    put(parts[1], q, 1);
    for (let j = 1; j < b.parts; j++) put(parts[2], q + (j * b.step) / b.parts, 1);
    for (let j = 0; j < b.parts; j++) put(parts[3], q + ((j + 0.5) * b.step) / b.parts, 1);
    if (b.level > 0) put(parts[4], q, 1);
    if (b.level > 1) put(parts[5], q, 1);
  };
  for (const note of tab.notes) put(parts[0], note.q, note.weight);
  for (const b of tab.beats) if (b.q < tab.end - 1e-6) beat(b, b.q);
  // Before and after the tab.
  const from = path.find(range[0] / rate);
  const to = path.find(range[1] / rate);
  const { length } = tab.usual;
  const bar = tab.beats.filter((b) => b.q < tab.bars[0].length - 1e-6);
  const around = (bq) => {
    for (const note of tab.usual.notes) put(parts[0], bq + note.q, note.weight * REST_WEIGHT);
  };
  for (let bq = -length; bq > from - length; bq -= length) around(bq);
  for (let bq = tab.end; bq < to; bq += length) around(bq);
  for (let bq = -tab.bars[0].length; bq > from - tab.bars[0].length; bq -= tab.bars[0].length) for (const b of bar) beat(b, bq + b.q);
  for (let bq = tab.end; bq < to; bq += tab.bars[0].length) for (const b of bar) beat(b, bq + b.q);

  const all = [...parts, attacks.subarray(range[0], range[1])];
  const means = all.map((v) => {
    let s = 0;
    for (let t = 0; t < n; t++) s += v[t];
    return s / n;
  });
  const products = all.map(() => new Array(all.length).fill(0));
  for (let i = 0; i < all.length; i++) {
    for (let j = i; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      let s = 0;
      for (let t = 0; t < n; t++) s += a[t] * b[t];
      products[i][j] = products[j][i] = s - n * means[i] * means[j];
    }
  }
  return products[6][6] > 0 ? explain(products, 6, 4) : { explained: 0, weights: [0, 0, 0, 0, 0, 0] };
}

/**
 * How much of the changes between the pitches heard goes with the changes in the tab when it is played along
 * `path`, from -1 to 1, for each tuning. `limit` is how far into the tab to look, in quarter notes.
 */
function pitchFit(heard, tab, path, tunings, limit = Infinity) {
  const { pitches, clear, pitchRate, pitchRange, pitchPower } = heard;
  const { notes } = tab;
  const out = new Array(tunings.length).fill(0);
  // What the tab says each frame should hear. One frame hears about 0.1 s before and after it, so each
  // note reaches into the frames around it.
  const start = Math.max(pitchRange[0], Math.floor(path.at(0) * pitchRate));
  const count = pitchRange[1] - start + 1;
  if (count < 1) return out;
  const sound = new Float32Array(count * 12);
  const amount = new Float32Array(count);
  let last = 0;
  for (let i = 0; i < notes.length && notes[i].q <= limit; i++) {
    const note = notes[i];
    if (!note.pitch) continue;
    const from = path.at(note.q) * pitchRate - start;
    if (from > count + HEARS) break;
    const to = path.at(Math.min(note.end, i + 1 < notes.length ? notes[i + 1].q : Infinity)) * pitchRate - start;
    for (let f = Math.max(0, Math.ceil(from - HEARS)); f <= to + HEARS && f < count; f++) {
      const part = (Math.min(f + HEARS, to) - Math.max(f - HEARS, from)) / (2 * HEARS);
      if (part <= 0) continue;
      amount[f] += part;
      for (let c = 0; c < 12; c++) sound[f * 12 + c] += part * note.pitch[c];
      last = f + 1;
    }
  }
  const x = new Float64Array(12);
  const y = new Float64Array(12);
  const xy = new Float64Array(tunings.length);
  let weight = 0;
  let yy = 0;
  for (let f = 0; f < last; f++) {
    if (amount[f] < 0.4) continue; // a rest
    const w = clear[start + f];
    const h = (start + f) * 12;
    weight += w;
    for (let c = 0; c < 12; c++) {
      const v = sound[f * 12 + c] / amount[f];
      sound[f * 12 + c] = v;
      x[c] += w * pitches[h + c];
      y[c] += w * v;
      yy += w * v * v;
    }
    for (let t = 0; t < tunings.length; t++) {
      let v = 0;
      for (let c = 0; c < 12; c++) v += pitches[h + ((c + tunings[t] + 12) % 12)] * sound[f * 12 + c];
      xy[t] += w * v;
    }
  }
  if (weight < 1e-6) return out;
  const change = yy - y.reduce((s, v) => s + v * v, 0) / weight;
  if (change < 1e-3 * weight || !(pitchPower > 0)) return out; // the tab stays on one chord
  for (let t = 0; t < tunings.length; t++) {
    let s = 0;
    for (let c = 0; c < 12; c++) s += x[(c + tunings[t] + 12) % 12] * y[c];
    out[t] = (xy[t] - s / weight) / Math.sqrt(change * pitchPower);
  }
  return out;
}

const evidence = (seconds, unitTime, explained, doubt = 0) => (-0.5 * seconds * Math.log((1 - explained + doubt) / (1 + doubt))) / unitTime;

// ------------------------------------------------------------------ the search

/** Correct a rough tempo and start by the attacks near the notes, over a longer stretch of the tab each time. The playing is taken to be steady. */
function steady(heard, tab, place) {
  const { attacks, rate, range } = heard;
  const notes = tab.onward;
  const n = attacks.length;
  let p = 60 / place.tempo;
  let o = place.offset;
  const length = Math.min(Math.max(tab.last, tab.first + TEMPO_TIME / p), (range[1] / rate - o) / p) - tab.first;
  for (let seconds = 6; ; seconds *= 1.7) {
    const limit = tab.first + Math.min(seconds / p, length) + 1e-6;
    for (let pass = 0; pass < 2; pass++) {
      let sw = 0;
      let sq = 0;
      let st = 0;
      let sqq = 0;
      let sqt = 0;
      let count = 0;
      for (let i = 0; i < notes.length && notes[i].q <= limit; i++) {
        const x = (o + notes[i].q * p) * rate;
        if (x < 1 || x > n - 2) continue;
        const reach = Math.min(0.05, 0.4 * notes[i].gap * p) * rate;
        let best = 0;
        let at = -1;
        for (let j = Math.max(1, Math.ceil(x - reach)); j <= x + reach && j < n - 1; j++) {
          const v = attacks[j] * (1 - 0.5 * ((j - x) / (reach + 1)) ** 2);
          if (v > best) {
            best = v;
            at = j;
          }
        }
        if (at < 0 || attacks[at] < attacks[at - 1] || attacks[at] < attacks[at + 1]) continue;
        const bend = attacks[at - 1] - 2 * attacks[at] + attacks[at + 1];
        const t = (at + (bend ? (0.5 * (attacks[at - 1] - attacks[at + 1])) / bend : 0)) / rate;
        const w = (notes[i].weight * Math.min(1, attacks[at])) / (1 + ((t - x / rate) / 0.015) ** 2);
        sw += w;
        sq += w * notes[i].q;
        st += w * t;
        sqq += w * notes[i].q * notes[i].q;
        sqt += w * notes[i].q * t;
        count++;
      }
      const spread = sw * sqq - sq * sq;
      if (count < 4 || spread < 1e-9) continue;
      const next = (sw * sqt - sq * st) / spread;
      if (Math.abs(next / p - 1) < 0.03) {
        p = next;
        o = (st - p * sq) / sw;
      }
    }
    if (seconds / p > length) break;
  }
  place.path = Path.steady(p, o);
  place.tempo = 60 / p;
  place.offset = o;
}

/**
 * Follow the tab through the whole recording from a rough tempo and start, note by note, as the playing speeds
 * up and slows down. Many ways to go on are kept at every note, and the one with the most attacks where the
 * notes are, without jumps in tempo, wins (a beam search). Sets path, tempo (the average) and offset.
 */
function follow(heard, tab, place) {
  const { attacks, rate, range } = heard;
  const p = 60 / place.tempo;
  const o = place.offset;
  // What to listen for: the notes, the beats between them, and the average bar once the tab has ended.
  const to = (range[1] / rate - o) / p + 8;
  const marks = tab.marks.filter((m) => m.q < to);
  if (tab.end < to) for (let bq = tab.end; bq < to; bq += tab.usual.length) for (const m of tab.usual.marks) marks.push({ ...m, q: bq + m.q });
  const n = marks.length;
  const strength = (x) => {
    const i = Math.floor(x);
    if (i < 0 || i >= attacks.length - 1) return 0;
    return Math.min(1.2, attacks[i] + (x - i) * (attacks[i + 1] - attacks[i]));
  };
  // The ways to go on after a note: their times (in attack values), paces (in steps from p), scores, and which
  // of the ways up to the note before they come from.
  const room = Math.max(7 * (2 * PACES + 1), BEAM * 5);
  const time = new Float64Array(room);
  const pace = new Int8Array(room);
  const score = new Float64Array(room);
  const from = new Int16Array(room);
  let count = 0;
  const kept = { time: new Float64Array(BEAM), pace: new Int8Array(BEAM), score: new Float64Array(BEAM), count: 0 };
  const times = [];
  const froms = [];
  const start = (o + marks[0].q * p) * rate;
  for (let i = -3; i <= 3; i++) {
    for (let j = -PACES; j <= PACES; j++) {
      time[count] = start + i * 0.012 * rate;
      pace[count] = j;
      score[count] = GAIN * marks[0].weight * strength(time[count]) - 0.5 * ((i * 0.012) / 0.02) ** 2 - 0.5 * ((j * PACE) / 0.012) ** 2;
      count++;
    }
  }
  const width = 2 * PACES + 1;
  const slots = new Int32Array(SLOTS * width).fill(-1); // which way is at a time and pace, so that only the best of the same is kept
  const taken = new Int32Array(room);
  let used = n;
  let last = 0;
  for (let m = 0; m < n; m++) {
    if (m) {
      const weight = GAIN * marks[m].weight;
      const dq = marks[m].q - marks[m - 1].q;
      const d = dq * p * rate;
      const turn = (PACE * PACE) / (2 * WANDER * WANDER * dq);
      count = 0;
      for (let k = 0; k < kept.count; k++) {
        for (let c = -2; c <= 2; c++) {
          const j = kept.pace[k] + c;
          if (j < -PACES || j > PACES) continue;
          const x = kept.time[k] + d * (1 + j * PACE);
          const v = kept.score[k] + weight * strength(x) - turn * c * c;
          const slot = (Math.round(x * 1.5) & (SLOTS - 1)) * width + j + PACES;
          let i = slots[slot];
          if (i < 0) {
            i = count++;
            slots[slot] = i;
            taken[i] = slot;
          } else if (v <= score[i]) {
            continue;
          }
          time[i] = x;
          pace[i] = j;
          score[i] = v;
          from[i] = k;
        }
      }
      for (let i = 0; i < count; i++) slots[taken[i]] = -1;
    }
    const least = count > BEAM ? score.slice(0, count).sort()[count - BEAM] : -Infinity;
    const ts = new Float64Array(Math.min(count, BEAM));
    const fs = new Int16Array(ts.length);
    let top = 0;
    kept.count = 0;
    for (let i = 0; i < count && kept.count < ts.length; i++) {
      if (score[i] < least) continue;
      const k = kept.count++;
      ts[k] = kept.time[k] = time[i];
      fs[k] = from[i];
      kept.pace[k] = pace[i];
      kept.score[k] = score[i];
      if (score[i] > kept.score[top]) top = k;
    }
    times.push(ts);
    froms.push(fs);
    if (m === n - 1 || ts[top] > range[1]) {
      used = m + 1;
      last = top;
      break;
    }
  }
  const at = new Float64Array(used);
  for (let m = used - 1, k = last; m >= 0; m--) {
    at[m] = times[m][k] / rate;
    k = froms[m][k];
  }
  // One point for every other beat.
  const qs = [];
  const ts = [];
  let due = 0;
  for (let i = 0; i < used; i++) {
    if (marks[i].q < due - 1e-6 && i < used - 1) continue;
    if (qs.length && (at[i] <= ts[ts.length - 1] + 0.01 || marks[i].q <= qs[qs.length - 1] + 1e-6)) continue;
    qs.push(marks[i].q);
    ts.push(at[i]);
    due = marks[i].q + POINT_EVERY;
  }
  place.path = qs.length > 1 ? new Path(qs, ts) : Path.steady(p, o);
  place.offset = place.path.at(0);
  const end = Math.min(Math.max(tab.last, tab.first + TEMPO_TIME / p), qs.length > 1 ? qs[qs.length - 1] : Infinity);
  place.tempo = (60 * (end - tab.first)) / (place.path.at(end) - place.path.at(tab.first));
}

const near = (a, b, ratio, seconds) => Math.abs(Math.log(a.tempo / b.tempo)) < ratio && Math.abs(a.offset - b.offset) < seconds;

/** Places worth a closer look: for every tempo, where the first notes of the tab fall on attacks. */
function look(heard, tab, tempos, bonus) {
  const { swing, swingPower, rate, range, start } = heard;
  const n = swing.length;
  const found = [];
  for (const tempo of tempos) {
    const p = 60 / tempo;
    const limit = tab.first + FIRST_LOOK / p;
    const at = [];
    const weight = [];
    let power = 0;
    for (const note of tab.notes) {
      if (note.q > limit) break;
      at.push((note.q - tab.first) * p * rate);
      weight.push(note.weight);
      power += note.weight * note.weight;
    }
    const span = Math.round(at[at.length - 1]);
    // Here x is where the first note is.
    const from = Math.round(start * rate) - 4;
    const to = Math.min(Math.round((start + FIRST_REACH) * rate), Math.round(range[1] - 0.3 * span));
    const score = new Float32Array(Math.max(0, to - from + 1));
    for (let x = Math.max(from, 0); x <= to; x++) {
      let s = 0;
      for (let i = 0; i < at.length; i++) {
        const f = Math.round(x + at[i]);
        if (f < n) s += weight[i] * swing[f];
      }
      const loud = swingPower[Math.min(n, x + span + 2)] - swingPower[Math.max(0, x - 2)];
      score[x - from] = loud > 0 ? s / Math.sqrt(power * loud) : 0;
    }
    const place = (i) => ({ tempo, offset: (from + i) / rate - tab.first * p, r: score[i] });
    const tops = [];
    for (let i = 0; i < score.length; i++) if (score[i] > 0 && (i === 0 || score[i] >= score[i - 1]) && (i === score.length - 1 || score[i] > score[i + 1])) tops.push(i);
    tops.sort((a, b) => score[b] - score[a]);
    found.push(...tops.slice(0, 3).map(place));
    // Always with bar 1 at the start of the music, and at the start of the file.
    for (const t of [start, start + tab.first * p, tab.first * p]) {
      const mid = Math.round(t * rate) - from;
      let best = -1;
      for (let i = Math.max(0, mid - 4); i <= mid + 4 && i < score.length; i++) if (best < 0 || score[i] > score[best]) best = i;
      if (best >= 0) found.push(place(best));
    }
  }
  const top = found.reduce((v, c) => Math.max(v, c.r), 1e-9);
  for (const c of found) c.rank = (10 * c.r) / top + 0.7 * bonus(c);
  found.sort((a, b) => b.rank - a.rank);
  const kept = [];
  const add = (c) => {
    if (c.tempo >= MIN_TEMPO && c.tempo <= MAX_TEMPO && !kept.some((d) => near(c, d, 0.006, 0.04))) kept.push(c);
  };
  for (const c of found) {
    if (kept.length >= KEEP) break;
    add(c);
  }
  // Half and double tempo and the like are easily mixed up, so they are always compared.
  for (const c of kept.slice(0, 12)) {
    for (const m of [0.5, 2, 1 / 3, 3, 2 / 3, 1.5]) for (const offset of [c.offset, start - (tab.first * 60) / (c.tempo * m)]) add({ tempo: c.tempo * m, offset, r: 0 });
  }
  return kept;
}

/** Every beat of the recording as bar 1, at the tempo of one place: the most promising places. */
function tryEveryBeat(heard, tab, place, tuning, bonus) {
  const { swing, swingPower, rate, range, start } = heard;
  const p = 60 / place.tempo;
  const { step } = tab.beats[0];
  const limit = tab.first + SECOND_LOOK / p;
  const notes = tab.notes.filter((note) => note.q <= limit);
  const power = notes.reduce((s, note) => s + note.weight * note.weight, 0);
  const seconds = (range[1] - range[0]) / rate;
  // r of a perfect match: single points against points blurred by the bell.
  const perfect = Math.max(...heard.bell) / Math.sqrt(heard.bell.reduce((s, v) => s + v * v, 0) * (heard.bell.length / 2.2));
  const from = Math.min(start, start - tab.first * p) - 0.2;
  const to = range[1] / rate - tab.first * p - Math.min(4, 0.3 * (notes[notes.length - 1].q - tab.first) * p);
  const list = [];
  for (let k = Math.ceil(place.path.find(from) / step - 1e-6); ; k++) {
    const path = place.path.from(k * step);
    const offset = path.at(0);
    if (offset >= to) break;
    let s = 0;
    for (const note of notes) {
      const f = Math.round(path.at(note.q) * rate);
      if (f >= 0 && f < swing.length) s += note.weight * swing[f];
    }
    const lo = clamp(Math.round(path.at(tab.first) * rate) - 2, 0, swing.length);
    const hi = clamp(Math.round(path.at(notes[notes.length - 1].q) * rate) + 3, 0, swing.length);
    const loud = swingPower[hi] - swingPower[lo];
    const r = loud > 0 ? clamp(s / Math.sqrt(power * loud) / perfect, 0, 0.95) : 0;
    const pitch = Math.max(0, pitchFit(heard, tab, path, [tuning], limit)[0]);
    const tempo = 60 / path.pace(0);
    list.push({ tempo, offset, path, r: 0, rank: evidence((hi - lo) / rate, ATTACK_TIME, r * r) + evidence(seconds, PITCH_TIME, Math.min(0.9, pitch * pitch)) + bonus({ tempo, offset }) });
  }
  return list.sort((a, b) => b.rank - a.rank).slice(0, 4);
}

/** How well the first notes of the tab fit a place: their attacks and their pitches, each up to 1. */
function opening(heard, tab, path, tuning) {
  const { swing, swingPower, rate, pitches, clear, pitchRate, pitchCount } = heard;
  const { notes } = tab;
  const until = tab.first + tab.bars[0].length;
  let s = 0;
  let power = 0;
  let same = 0;
  let frames = 0;
  let i = 0;
  for (; i < notes.length && (i < OPENING || notes[i].q < until); i++) {
    const { q, end, weight, pitch } = notes[i];
    const f = Math.round(path.at(q) * rate);
    if (f >= 0 && f < swing.length) s += weight * swing[f];
    power += weight * weight;
    if (!pitch) continue;
    const to = path.at(i + 1 < notes.length ? Math.min(end, notes[i + 1].q) : end) * pitchRate;
    for (let k = Math.max(0, Math.ceil(path.at(q) * pitchRate)); k <= to && k < pitchCount; k++) {
      frames++;
      for (let c = 0; c < 12; c++) same += clear[k] * pitches[k * 12 + ((c + tuning + 12) % 12)] * pitch[c];
    }
  }
  const lo = clamp(Math.round(path.at(tab.first) * rate) - 2, 0, swing.length);
  const hi = clamp(Math.round(path.at(notes[i - 1].q) * rate) + 3, 0, swing.length);
  const loud = swingPower[hi] - swingPower[lo];
  return { attacks: loud > 0 ? s / Math.sqrt(power * loud) : 0, pitch: frames ? same / frames : 0 };
}

/**
 * Where the tab fits a recording: every place that was looked at closely, best first, as
 * { tempo, offset, path, attacks, pitch, evidence, score }. `attacks` is how much of the attacks is explained and
 * `pitch` how well the notes agree (each up to 1). `known` are tempos the song has already, and `stored` a place
 * to judge along with the rest: { tempo, offset, path }.
 */
export function findPlaces(heard, tab, known = [], stored = null) {
  const seconds = (heard.range[1] - heard.range[0]) / heard.rate;
  const { start } = heard;
  const close = (t, width) => Math.exp(-0.5 * (t / width) ** 2);
  const isKnown = (tempo) => known.some((k) => Math.abs(k / tempo - 1) < 0.003);
  const bonus = ({ tempo, offset }) => {
    const first = offset + (tab.first * 60) / tempo;
    return Math.max(AT_START * Math.max(close(first - start, 0.03), close(offset - start, 0.03)), AT_ZERO * close(offset, 0.04))
      - (first < start - 0.15 || offset < -0.15 ? TOO_EARLY : 0) - (tab.empty ? 6 : 0.5) * Math.log2(tempo / 110) ** 2 + (isKnown(tempo) ? KNOWN_TEMPO : 0);
  };
  const tempos = [...known];
  for (let t = MIN_TEMPO; t <= MAX_TEMPO; t *= STEP) tempos.push(t);
  const places = [];
  let tuning = 0;
  const judge = (c, always = false) => {
    c.attacks = attackFit(heard, tab, c.path).explained;
    c.tunings = pitchFit(heard, tab, c.path, TUNINGS);
    if (always || !places.some((d) => near(c, d, 0.0015, 0.02))) places.push(c);
  };
  const rank = () => {
    // The whole recording has one tuning, the one that fits best somewhere.
    let best = -Infinity;
    TUNINGS.forEach((_, t) => {
      const v = places.reduce((m, c) => Math.max(m, c.tunings[t]), -1) - (t ? 0.08 : 0);
      if (v > best) {
        best = v;
        tuning = t;
      }
    });
    for (const c of places) {
      c.pitch = Math.max(0, c.tunings[tuning]);
      c.evidence = evidence(seconds, ATTACK_TIME, c.attacks, DOUBT) + evidence(seconds, PITCH_TIME, Math.min(0.9, c.pitch * c.pitch));
      c.score = c.evidence + bonus(c) - (c.free ? FREE_COST : 0);
    }
    places.sort((a, b) => b.score - a.score);
  };
  for (const c of look(heard, tab, tempos, bonus)) {
    steady(heard, tab, c);
    judge(c);
  }
  rank();
  const families = [];
  for (const c of places) if (families.length < FAMILIES && !families.some((d) => near(c, d, 0.01, Infinity))) families.push(c);
  for (const c of families) {
    for (const d of tryEveryBeat(heard, tab, c, TUNINGS[tuning], bonus)) {
      if (places.some((e) => near(d, e, 0.0015, 0.02))) continue;
      steady(heard, tab, d);
      if (near(c, d, 0.01, Infinity)) judge(d);
    }
  }
  rank();
  // Nobody plays quite steadily without a click: the best places again, with a tempo that is free to change.
  const freed = places.slice(0, FREE).map((c) => ({ tempo: c.tempo, offset: c.offset, free: true, steady: c }));
  for (const c of freed) {
    follow(heard, tab, c);
    judge(c, true);
  }
  if (stored) judge(stored, true);
  rank();
  for (const c of places.filter((d) => d.free).slice(0, 1)) {
    for (const d of tryEveryBeat(heard, tab, c, TUNINGS[tuning], bonus)) {
      if (places.some((e) => e.free && near(d, e, 0.0015, 0.02))) continue;
      d.free = true;
      judge(d, true);
    }
  }
  rank();
  const best = places.find((c) => !c.stored);
  if (tab.empty || !best) return places;
  // A riff comes back, and a tab of a few bars fits every time. It starts where it is heard first: at the earliest
  // place, whole beats before the best one, that fits nearly as well and where the start of the tab is really played.
  const here = opening(heard, tab, best.path, TUNINGS[tuning]);
  const before = [];
  for (let k = 1; best.path.at(tab.first - k * tab.beats[0].step) > start - 0.1; k++) {
    const path = best.path.from(-k * tab.beats[0].step);
    const there = opening(heard, tab, path, TUNINGS[tuning]);
    if (there.attacks > SAME_AGAIN * here.attacks && there.pitch > SAME_AGAIN * here.pitch - 0.05) before.unshift({ tempo: best.tempo, offset: path.at(0), path, free: best.free });
  }
  for (const c of before.slice(0, AGAIN)) {
    judge(c, true);
    rank();
    if (c.evidence > NEARLY * best.evidence) return [c, ...places.filter((d) => d !== c)];
  }
  return places;
}

// ------------------------------------------------------------------ the exact tempo and start

/**
 * The attacks of the sound itself near where the notes should be, on a grid of half a millisecond:
 * [{ q, t, weight }]. A new note shows in how much faster the sound moves just after it starts than just before.
 */
function exactAttacks(heard, notes, path, reach) {
  const { mono, sampleRate } = heard;
  const n = mono.length;
  const half = Math.round(sampleRate * 0.0015);
  const lag = Math.round(sampleRate * 0.006);
  const step = Math.max(1, Math.round(sampleRate * 0.0005));
  const span = Math.round(sampleRate * reach);
  const out = [];
  const sum = new Float64Array(2 * span + 2 * half + lag + 3);
  for (const note of notes) {
    if (!note.picked) continue;
    const mid = Math.round(path.at(note.q) * sampleRate);
    if (mid + span < 0) continue;
    if (mid + span + half >= n) break;
    const a = mid - span - lag - half; // the first sample that matters
    let prev = a > 0 ? mono[a - 1] : 0;
    for (let i = 0; i < sum.length - 1; i++) {
      const v = a + i >= 0 && a + i < n ? mono[a + i] : 0;
      sum[i + 1] = sum[i] + (v - prev) * (v - prev);
      prev = v;
    }
    const level = (i) => Math.sqrt((sum[i - a + half] - sum[i - a - half]) / (2 * half));
    let best = 0;
    let at = 0;
    for (let i = mid - span; i <= mid + span; i += step) {
      const rise = (level(i) - level(i - lag)) * (1 - 0.4 * ((i - mid) / span) ** 2);
      if (rise > best) {
        best = rise;
        at = i;
      }
    }
    if (best > 0) out.push({ q: note.q, t: (at - half) / sampleRate, weight: best });
  }
  // Faint ones say little about the time.
  const typical = quantile(out.map((x) => x.weight), 0.5);
  return out.filter((x) => x.weight > 0.3 * typical).map((x) => ({ ...x, weight: Math.min(1, x.weight / typical) }));
}

/** The line t = o + p q through attacks, with stray ones counting little. p stays as it is when `fixed`. */
function line(points, p, o, fixed = false) {
  o += quantile(points.map((x) => x.t - (o + p * x.q)), 0.5);
  for (const width of [0.015, 0.008, 0.005, 0.005]) {
    let sw = 0;
    let sq = 0;
    let st = 0;
    let sqq = 0;
    let sqt = 0;
    for (const x of points) {
      const w = x.weight / (1 + ((x.t - (o + p * x.q)) / width) ** 2) ** 2;
      sw += w;
      sq += w * x.q;
      st += w * x.t;
      sqq += w * x.q * x.q;
      sqt += w * x.q * x.t;
    }
    const spread = sw * sqq - sq * sq;
    if (!fixed && spread > 1e-9) p = (sw * sqt - sq * st) / spread;
    if (sw > 0) o = (st - p * sq) / sw;
  }
  return { p, o };
}

/**
 * The tempo and start of a steady recording to a few thousandths of a second. A tempo that is all but a whole
 * number, or one the song has already (`known`), is taken to be that number.
 */
function settleSteady(heard, tab, place, known) {
  let p = 60 / place.tempo;
  let o = place.offset;
  const points = exactAttacks(heard, tab.onward.filter((n) => n.q <= Math.max(tab.last, tab.first + TEMPO_TIME / p)), place.path, 0.025);
  if (points.length >= 6) {
    const fine = line(points, p, o);
    if (Math.abs(fine.p / p - 1) < 0.004 && Math.abs(fine.o - o) < 0.03) ({ p, o } = fine);
    const span = points[points.length - 1].q - points[0].q;
    const tempo = 60 / p;
    for (const round of [...known, Math.round(tempo), Math.round(tempo * 2) / 2]) {
      if (!round || Math.abs(60 / round - p) * span * 0.5 > 0.005) continue; // how far the first and last note move
      p = 60 / round;
      ({ o } = line(points, p, points.reduce((s, x) => s + x.t - p * x.q, 0) / points.length, true));
      break;
    }
  }
  return { tempo: 60 / p, offset: o, syncPoints: [] };
}

/**
 * Bar 1, and the bars to pin so that the tab stays with a player whose tempo changes: as few as keep every
 * bar within PIN_WITHIN of where it is played. The tempo is the average.
 */
function settleFree(heard, tab, place) {
  const { path } = place;
  const points = exactAttacks(heard, tab.notes, path, 0.03);
  const until = heard.range[1] / heard.rate;
  const bars = [];
  // Every bar with notes, and where the last of them ends.
  const ends = [...tab.bars, { q: tab.total, length: tab.bars[tab.bars.length - 1].length }];
  ends.forEach((bar, measure) => {
    if (measure && (bar.q > tab.end + 1e-6 || path.at(bar.q) > until)) return;
    // A straight line through the attacks around the bar line, the near ones counting most.
    const reach = Math.max(3, bar.length);
    const rough = path.at(bar.q);
    let t = rough;
    for (const width of [0.015, 0.008]) {
      let sw = 0;
      let sq = 0;
      let st = 0;
      let sqq = 0;
      let sqt = 0;
      let count = 0;
      const shift = t - rough;
      for (const x of points) {
        const q = x.q - bar.q;
        if (Math.abs(q) >= reach) continue;
        const off = x.t - path.at(x.q);
        const w = (x.weight * (1 - Math.abs(q / reach) ** 3) ** 3) / (1 + ((off - shift) / width) ** 2) ** 2;
        sw += w;
        sq += w * q;
        st += w * off;
        sqq += w * q * q;
        sqt += w * q * off;
        count++;
      }
      if (sw < 0.5 || count < 2) break;
      const spread = sw * sqq - sq * sq;
      const slope = count >= 4 && spread > 0.05 * sw * sw ? clamp((sw * sqt - sq * st) / spread, -0.02, 0.02) : 0;
      t = rough + clamp((st - slope * sq) / sw, -0.03, 0.03);
    }
    bars.push({ measure, q: bar.q, time: t });
  });
  // Pin the bar that is farthest off, until none is.
  const pinned = new Set([0, bars.length - 1]);
  const split = (a, b) => {
    let worst = PIN_WITHIN;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const off = Math.abs(bars[i].time - (bars[a].time + ((bars[i].q - bars[a].q) * (bars[b].time - bars[a].time)) / (bars[b].q - bars[a].q)));
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (at < 0) return;
    pinned.add(at);
    split(a, at);
    split(at, b);
  };
  split(0, bars.length - 1);
  const pins = [...pinned].sort((a, b) => a - b).map((i) => bars[i]);
  const end = pins[pins.length - 1];
  const long = end.time - pins[0].time > TEMPO_TIME / 3; // a few bars say less about the tempo than what comes after them
  const tempo = long ? (60 * (end.q - pins[0].q)) / (end.time - pins[0].time) : place.tempo;
  return { tempo, offset: pins[0].time, syncPoints: pins.slice(1).map(({ measure, time }) => ({ measure, time })) };
}

/** The tempo, bar 1 and pinned bars for a place that findPlaces found, to a few thousandths of a second. */
export function settle(heard, tab, place, known = []) {
  return place.free ? settleFree(heard, tab, place) : settleSteady(heard, tab, place, known);
}

// ------------------------------------------------------------------ all of it

/** Where the bars of a song are in its recording as it is saved now. */
function pathOf(song) {
  const timeline = buildTimeline(song);
  const map = new SyncMap(song, timeline);
  const ticks = [...timeline.measures.map((m) => m.start), timeline.totalTicks];
  return new Path(ticks.map((t) => t / TPQ), ticks.map((t) => map.tickToTime(t)));
}

/** A song with nothing in it yet, as a note on every beat for as long as the recording may take. */
function justBeats(song, seconds) {
  const ts = song.timeSignature;
  const compound = ts[1] === 8 && ts[0] % 3 === 0 && ts[0] > 3;
  const count = compound ? ts[0] / 3 : ts[0];
  const beat = { duration: compound ? 4 : ts[1], dotted: compound, triplet: false, notes: [{ string: 0, fret: 0 }] };
  const bars = Math.ceil((seconds * 200) / 60 / ((ts[0] * 4) / ts[1]));
  return { ...song, backingTrack: null, measures: Array.from({ length: bars }, () => ({ beats: Array.from({ length: count }, () => beat) })) };
}

/** The tempo of a recording by its pinned bars, or the one that is set when no bars are pinned. */
function pinnedTempo(song, path) {
  const { tempo, syncPoints } = song.backingTrack;
  if (!syncPoints.length) return tempo;
  const { measures, totalTicks } = buildTimeline(song);
  const last = Math.max(...syncPoints.map((p) => p.measure));
  const q = (last < measures.length ? measures[last].start : totalTicks) / TPQ;
  const pinned = (60 * q) / (path.at(q) - path.at(0));
  return Math.abs(pinned / tempo - 1) > PINNED_TEMPO ? clamp(pinned, MIN_TEMPO, MAX_TEMPO) : tempo;
}

const round4 = (x) => Math.round(x * 1e4) / 1e4;

/**
 * Listen to a recording of a song: { tempo, offset, syncPoints, sure, kept, empty }, or null when there is no
 * steady beat in it.
 *   tempo        quarter notes a minute in the recording (the average, when it changes)
 *   offset       seconds into the recording where bar 1 starts
 *   syncPoints   [{ measure, time }], bars to pin when the playing speeds up or slows down
 *   sure         false when another tempo or start fits nearly as well
 *   kept         true when what the song says already (song.backingTrack) fits, so that is what comes back
 *   empty        true when the song has next to no notes, so only the beat could be heard
 * `check` says that song.backingTrack holds settings to compare with.
 */
export function listen(mono, sampleRate, song, { check = false } = {}) {
  const heard = hear(mono, sampleRate);
  if (!heard) return null;
  const empty = isBlank(song);
  const tab = { ...readTab(empty ? justBeats(song, (heard.range[1] - heard.range[0]) / heard.rate) : song), empty };
  const known = empty ? [] : [song.tempo];
  const bt = check ? song.backingTrack : null;
  const stored = bt ? { tempo: bt.tempo, offset: bt.offset, path: pathOf(song), stored: true } : null;
  const places = findPlaces(heard, tab, known, stored);
  const best = places.find((c) => !c.stored);
  if (!best || best.evidence < SOMETHING) return null;
  if (stored && stored.evidence >= GOOD_ENOUGH * best.evidence) {
    const tempo = pinnedTempo(song, stored.path);
    return { tempo: round4(tempo), offset: bt.offset, syncPoints: bt.syncPoints.map((p) => ({ ...p })), sure: true, kept: tempo === bt.tempo, empty };
  }
  const { tempo, offset, syncPoints } = settle(heard, tab, best, known);
  // The next best place, unless it is the same: a little off, or where the same bars come back later.
  const rival = places.find((c) => {
    if (c.stored) return false;
    if (Math.abs(Math.log(c.tempo / best.tempo)) > 0.02) return true;
    const bars = best.path.find(c.offset) / tab.bars[0].length;
    return Math.abs(c.offset - best.offset) > 0.06 && !(bars > 0.5 && Math.abs(bars - Math.round(bars)) < 0.05);
  });
  return {
    tempo: round4(tempo),
    offset: round4(offset),
    syncPoints: syncPoints.filter((p) => p.measure <= song.measures.length).map((p) => ({ measure: p.measure, time: round4(p.time) })),
    sure: !rival || best.score - rival.score > SURE,
    kept: false,
    empty,
  };
}
