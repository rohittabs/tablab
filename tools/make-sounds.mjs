// Makes the sounds of TabLab from recordings of real strings: one MP3 for every sound in assets/sounds,
// with its notes one after the other, and js/audio/soundmap.js, which says where each note is.
//
// Run once, only when the choice of recordings changes (it needs ffmpeg):
//   node tools/make-sounds.mjs <folder>
// where <folder> has copies of these, all in the public domain (CC0 1.0):
//   Meta-open-sound              https://github.com/facebookincubator/Meta-open-sound (steel and nylon guitar)
//   electric-guitar-FSBS-direct  https://github.com/freepats/electric-guitar-FSBS-direct
//   karoryfer.emilyguitar        https://github.com/sfzinstruments/karoryfer.emilyguitar (muted strings)
//   ukulele1                     https://github.com/freepats/ukulele1
//
// Every note is cut so that its attack comes exactly LEAD seconds after its start, set to the same loudness
// as the others, and faded out. Its pitch is measured, so the player can tune it. MP3 decoders add a little
// silence in front, each a different amount, so the file starts with a tick that shows where it really begins.

import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RATE = 44100;
const LEAD = 0.01; // from the start of a note to its attack: room for the sound of the pick on the string
const TICK = 0.1; // where the tick is
const FIRST = 0.3; // where the first note starts
const GAP = 0.05; // between two notes
const LOUD = -21; // loudness of every note over its first half second, in dB
const QUALITY = 3; // of the MP3, as LAME counts: 0 is the best and largest

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midiOf = (name) => {
  const [, letter, sharp, octave] = name.match(/^([A-G])([#s]?)(\d)$/);
  return 12 * (Number(octave) + 1) + NOTES[letter] + (sharp ? 1 : 0);
};
const nameOf = (midi, sharp) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12].replace('#', sharp) + (Math.floor(midi / 12) - 1);

// The strings of a guitar as TabLab counts them, from the highest, and how long an open string is kept, in seconds.
const STRINGS = [['HighE', 64, 2.6], ['B', 59, 2.9], ['G', 55, 3.2], ['D', 50, 3.6], ['A', 45, 4], ['LowE', 40, 4.2]];

// The frets to take from each string. The ones in between are played with the nearest one, a little higher or
// lower. Left out are the notes that the body of the guitar swallows (around F#2 and F#3: they are gone in half
// a second, where their neighbours ring for seconds) and the ones that are much brighter than their neighbours.
const FRETS = {
  Steel: [
    [0, 1, 3, 5, 8, 9, 13, 15, 17, 20],
    [0, 2, 3, 5, 8, 10, 12, 15, 18],
    [0, 2, 4, 5, 7, 9, 12, 14, 17],
    [0, 1, 2, 6, 8, 10, 12, 14, 17],
    [0, 1, 3, 5, 7, 8, 11, 14],
    [0, 1, 5, 6, 8, 10, 12, 16],
  ],
  Nylon: [
    [0, 1, 3, 4, 6, 8, 10, 12, 13, 18],
    [0, 1, 3, 5, 7, 9, 12, 14, 17],
    [0, 1, 3, 5, 7, 9, 12, 14, 16],
    [0, 1, 2, 6, 8, 10, 12, 14, 16],
    [0, 1, 3, 5, 7, 12, 14],
    [0, 1, 4, 6, 8, 10, 12, 16],
  ],
};

/** A guitar from Meta's open sounds, which have every fret of every string. */
const guitar = (kind, layer, keep) => STRINGS.flatMap(([string, open, seconds], s) =>
  FRETS[kind][s].map((fret) => ({
    string: s,
    midi: open + fret,
    seconds: seconds * keep * (1 - fret * 0.022),
    file: `Meta-open-sound/systems/instruments/meta-${kind.toLowerCase()}-guitar/ogg/INSGuitar${kind}_String${string}_${layer}_${nameOf(open + fret, 's')}_01.ogg`,
  })));

const direct = (name, seconds) => ({ string: 6 - Number(name.match(/_s(\d)/)[1]), midi: midiOf(name.split('_')[0]), seconds, file: `electric-guitar-FSBS-direct/samples/bridge/${name}.wav` });
const muted = (n, take) => ({ dead: true, string: 5 - n, seconds: 0.3, file: `karoryfer.emilyguitar/noises/muted${n + 1}_rr${take}.wav` });
const uke = (name) => ({ string: 0, midi: midiOf(name), seconds: 3.2, file: `ukulele1/samples/${name}.flac` });
// Below its C string a ukulele is strung like a guitar: a low G, and the D and G of a baritone.
const low = (string, name) => ({ string: 0, midi: midiOf(name), seconds: 2.4, file: `Meta-open-sound/systems/instruments/meta-nylon-guitar/ogg/INSGuitarNylon_String${string}_Vel02Pick_${name}_01.ogg` });

const SOUNDS = {
  acoustic: guitar('Steel', 'Vel03', 1),
  classical: guitar('Nylon', 'Vel02Pick', 0.9),
  // Straight from the pickup: the amplifier is in js/audio/sounds.js. The low strings have two takes each,
  // as riffs repeat them a lot.
  electric: [
    ...['C2_s1_01', 'E2_s1_01', 'E2_s1_02', 'F2_s1_01', 'F2_s1_02', 'A2_s2_01', 'A2_s2_02', 'C3_s2_01', 'C3_s2_02', 'D3_s3_01', 'D3_s3_02', 'E3_s3_01', 'E3_s3_02'].map((n) => direct(n, 4.4)),
    ...['G3_s4_01', 'G3_s4_02', 'B3_s5_01', 'B3_s5_02', 'C#4_s5_01', 'E4_s6_01', 'G4_s6_01'].map((n) => direct(n, 4)),
    ...['B4_s6_01', 'C5_s6_01', 'D5_s6_01', 'F5_s6_01', 'G#5_s6_01', 'A#5_s6_01', 'C#6_s6_01'].map((n) => direct(n, 3)),
    ...[0, 1, 2, 3, 4].flatMap((n) => [muted(n, 1), muted(n, 2)]),
  ],
  ukulele: [
    ...[['D', 'D3'], ['D', 'E3'], ['G', 'Gs3'], ['G', 'A3'], ['G', 'B3']].map(([s, n]) => low(s, n)),
    ...['C4', 'D4', 'E4', 'G4', 'A4', 'B4', 'C#5', 'D#5', 'F5', 'G5', 'A5', 'C6'].map(uke),
    { dead: true, string: 0, seconds: 0.16, file: 'ukulele1/samples/chuck.wav' },
  ],
};

// ------------------------------------------------------------------ measuring

function ffmpeg(args, input) {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 2 ** 30 });
  if (run.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

function read(file) {
  const out = ffmpeg(['-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength));
}

/** The loudest sample of the millisecond that starts at sample i. */
function peakAt(x, i) {
  let top = 0;
  for (let k = i; k < i + RATE / 1000 && k < x.length; k++) top = Math.max(top, Math.abs(x[k]));
  return top;
}

/** Where a sound gets to a `part` of the loudest of the tenth of a second after sample `from`, and how loud that is. */
function riseOf(x, from, part) {
  const step = Math.round(RATE / 1000);
  let top = 0;
  for (let i = from; i < from + RATE * 0.12; i += step) top = Math.max(top, peakAt(x, i));
  let at = from;
  while (peakAt(x, at) < top * part) at += step;
  return { at, top };
}

/** Where the string is let go: the first sample of the first millisecond that is nearly as loud as the loudest. */
function attackOf(x) {
  let from = 0;
  while (from < x.length && peakAt(x, from) < 0.002) from += Math.round(RATE / 1000); // some start with silence
  const { at, top } = riseOf(x, from, 0.22);
  // A pick that comes to rest on the string first can be that loud too, but the bright part of the sound comes later.
  const sharp = highpass(1500);
  const bright = riseOf(x.map((v) => sharp(v)), from, 0.35).at;
  let i = bright - at > RATE * 0.005 ? bright : at;
  while (i > 0 && Math.abs(x[i]) < top * 0.12) i++;
  return i;
}

/** How much of the frequency f there is in the second that follows sample `from`. */
function amount(x, from, f) {
  const n = Math.min(RATE, x.length - from);
  const w = (2 * Math.PI * f) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos(w * i);
    im -= v * Math.sin(w * i);
  }
  return Math.hypot(re, im);
}

/** The pitch that sounds, as a MIDI number with cents behind the point: the strongest of the first three partials tells. */
function pitchOf(x, attack, midi) {
  const from = attack + Math.round(RATE * 0.12);
  const f0 = 440 * 2 ** ((midi - 69) / 12);
  let best = { level: 0, cents: 0 };
  for (const partial of [1, 2]) {
    const level = (cents) => amount(x, from, f0 * partial * 2 ** (cents / 1200));
    let at = 0;
    let top = 0;
    for (let c = -48; c <= 48; c += 4) {
      const v = level(c);
      if (v > top) [at, top] = [c, v];
    }
    for (const step of [1, 0.25]) {
      for (let c = at - step * 4; c <= at + step * 4; c += step) {
        const v = level(c);
        if (v > top) [at, top] = [c, v];
      }
    }
    if (top > best.level * 2) best = { level: top, cents: at };
  }
  return midi + best.cents / 100;
}

/** A second order filter as a function to call with one sample after the other. */
function biquad([b0, b1, b2, a0, a1, a2]) {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** Everything above the frequency f louder by so many dB. */
function highShelf(f, dB) {
  const A = 10 ** (dB / 40);
  const w = (2 * Math.PI * f) / RATE;
  const c = Math.cos(w);
  const r = 2 * Math.sqrt(A) * Math.sin(w) * Math.SQRT1_2;
  return biquad([A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r), A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r]);
}

function highpass(f) {
  const w = (2 * Math.PI * f) / RATE;
  const c = Math.cos(w);
  const al = Math.sin(w) * Math.SQRT1_2;
  return biquad([(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al]);
}

/** How loud the first half second is, in dB, heard through some filters. */
function levelOf(x, attack, ...filters) {
  const n = Math.min(x.length - attack, Math.round(RATE * 0.5));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += filters.reduce((v, f) => f(v), x[attack + i]) ** 2;
  return 10 * Math.log10(sum / n + 1e-12);
}

/** Loudness as people hear it (the filter of ITU-R BS.1770). */
const loudnessOf = (x, attack) => levelOf(x, attack, highShelf(1500, 4), highpass(38));

/** How much brighter or duller a note is than the others: the level above 2 kHz against all of it. */
const brightnessOf = (x, attack) => levelOf(x, attack, highpass(2000), highpass(2000)) - levelOf(x, attack);

/**
 * The notes of one string side by side: a note that is much brighter or duller than the line through all
 * of them comes most of the way to that line, so that a scale sounds like one guitar.
 */
function evenOut(notes) {
  const n = notes.length;
  if (n < 4) return;
  const mean = (f) => notes.reduce((s, p) => s + f(p), 0) / n;
  const [mx, my] = [mean((p) => p.midi), mean((p) => p.brightness)];
  const slope = mean((p) => (p.midi - mx) * (p.brightness - my)) / mean((p) => (p.midi - mx) ** 2);
  for (const p of notes) {
    const dB = Math.max(-6, Math.min(6, 0.75 * (my + slope * (p.midi - mx) - p.brightness)));
    const shelf = highShelf(1800, dB);
    p.x = p.x.map((v) => shelf(v));
  }
}

/** One note cut, levelled and faded, ready to go into the file. */
function cut({ x, attack, midi, seconds, dead }) {
  const lead = Math.round(LEAD * RATE);
  // Not longer than it can be heard: until it is 54 dB below its loudest.
  const step = Math.round(RATE / 20);
  const levels = [];
  for (let i = attack; i + step < x.length; i += step) {
    let s = 0;
    for (let k = i; k < i + step; k++) s += x[k] * x[k];
    levels.push(Math.sqrt(s / step));
  }
  const top = Math.max(...levels);
  let quiet = levels.length;
  while (quiet > 1 && levels[quiet - 1] < top / 500) quiet--;
  const length = Math.min(Math.round(seconds * RATE), quiet * step, x.length - attack) + lead;
  // Low notes a little louder than high ones, as on the instrument itself. Muted strings are short, so they
  // are loud for a moment only.
  const loud = dead ? LOUD - 7 : LOUD + (60 - midi) / 16;
  const gain = 10 ** ((loud - loudnessOf(x, attack)) / 20);
  const data = new Float32Array(length);
  const [rise, fade] = [RATE * 0.002, Math.round(length * (dead ? 0.3 : 0.45))];
  for (let i = 0; i < length; i++) {
    let v = (x[attack - lead + i] || 0) * gain;
    if (i < rise) v *= i / rise;
    const left = length - i;
    if (left < fade) {
      const k = left / fade;
      v *= k * k * (3 - 2 * k) * 10 ** ((k - 1) * 0.6);
    }
    data[i] = v;
  }
  return data;
}

// ------------------------------------------------------------------ writing

const folder = process.argv[2];
if (!folder) {
  console.error('Which folder has the recordings? See the top of this file.');
  process.exit(1);
}
const only = process.argv.slice(3);
mkdirSync(join(ROOT, 'assets/sounds'), { recursive: true });
const map = {};
for (const [name, notes] of Object.entries(SOUNDS)) {
  if (only.length && !only.includes(name)) continue;
  const parts = notes.map((n) => {
    const x = read(join(folder, n.file));
    const attack = attackOf(x);
    return { ...n, x, attack, brightness: brightnessOf(x, attack) };
  });
  if (name === 'acoustic' || name === 'classical') for (let s = 0; s < 6; s++) evenOut(parts.filter((p) => p.string === s));
  for (const p of parts) {
    p.pitch = p.dead ? 0 : pitchOf(p.x, p.attack, p.midi);
    p.data = cut(p);
  }
  const total = Math.round((FIRST + parts.reduce((s, p) => s + p.data.length / RATE + GAP, 0)) * RATE);
  const all = new Float32Array(total);
  const wide = Math.round(RATE * 0.0008);
  for (let i = -wide; i <= wide; i++) all[Math.round(TICK * RATE) + i] = 0.8 * (0.5 + 0.5 * Math.cos((Math.PI * i) / wide));
  let at = Math.round(FIRST * RATE);
  let peak = 0;
  map[name] = parts.map((p) => {
    all.set(p.data, at);
    for (const v of p.data) peak = Math.max(peak, Math.abs(v));
    const row = [p.string, Math.round(p.pitch * 1000) / 1000, Math.round((at / RATE) * 1e5) / 1e5, Math.round((p.data.length / RATE) * 1e4) / 1e4];
    at += p.data.length + Math.round(GAP * RATE);
    return row;
  });
  const file = join(ROOT, `assets/sounds/${name}.mp3`);
  ffmpeg(['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', String(QUALITY), '-map_metadata', '-1', '-id3v2_version', '0', file], Buffer.from(all.buffer));
  console.log(`${name}: ${parts.length} notes, ${(total / RATE).toFixed(0)} s, ${(statSync(file).size / 1024).toFixed(0)} KB, peak ${peak.toFixed(2)}`);
}
if (!only.length) {
  const rows = Object.entries(map).map(([name, notes]) => `  ${name}: [\n${notes.map((n) => `    [${n.join(', ')}],\n`).join('')}  ],\n`).join('');
  writeFileSync(join(ROOT, 'js/audio/soundmap.js'), `// Made by tools/make-sounds.mjs: where each note is in the files of assets/sounds.

/** Seconds from the start of a note to its attack. */
export const LEAD = ${LEAD};
/** Where the tick is that shows how much silence a decoder put in front, in seconds. */
export const TICK = ${TICK};

/** For every sound, its notes: [string (0 is the highest), pitch as a MIDI number (0 is a muted string), start, seconds]. */
export const SOUNDMAP = {
${rows}};
`);
}
