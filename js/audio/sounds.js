// The recorded sounds of the tab: notes of real strings (assets/sounds, made by tools/make-sounds.mjs),
// played the way hands play them, through an amplifier if the guitar has one, in a small room.

import { bendTimes } from '../core/bends.js';
import { randomNumbers } from './pluck.js';
import { LEAD, SOUNDMAP, TICK } from './soundmap.js';

const RATE = 44100; // of the files
const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
const OPEN = [64, 59, 55, 50, 45, 40]; // the strings of the recorded guitars, as SOUNDMAP counts them
const STEP = 0.05; // seconds between two points of a note's level curve
const RETRY = 0.3; // seconds before a download that failed is tried once more
const STOP = 0.015; // how fast a string is damped at the end of a staccato note, in seconds to a third

/**
 * What the sounds are made of.
 * file: the recordings. rig: what they are heard through (below), which returns how long that takes, in seconds.
 * level: to be as loud as the others. room: how much of the room is heard. width: how far the strings are apart.
 * rings: whether strings ring on in a picked chord. release: how fast a string is damped, like STOP.
 * mute: how fast a palm muted string dies, and the frequency its treble falls to.
 */
const KINDS = {
  acoustic: { file: 'acoustic', rig: steel, level: 1.3, room: 0.16, width: 0.3, rings: true, release: 0.05, mute: [0.075, 650] },
  classical: { file: 'classical', rig: nylon, level: 1.3, room: 0.2, width: 0.3, rings: true, release: 0.05, mute: [0.07, 550] },
  electric: { file: 'electric', rig: cleanAmp, level: 1.25, room: 0.14, width: 0, rings: true, release: 0.035, mute: [0.085, 700] },
  distortion: { file: 'electric', rig: loudAmp, level: 0.11, room: 0.08, width: 0, rings: false, release: 0.012, mute: [0.05, 800] },
  ukulele: { file: 'ukulele', rig: uke, level: 1, room: 0.16, width: 0, rings: true, release: 0.04, mute: [0.05, 900] },
};

// ------------------------------------------------------------------ what the strings are heard through

function filter(ctx, type, frequency, { gain = 0, Q = Math.SQRT1_2 } = {}) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  // The quality of a low pass or a high pass is given in decibels, that of a bell as a plain number.
  f.Q.value = type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(Q) : Q;
  f.gain.value = gain;
  return f;
}

function gain(ctx, value) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/** Connect nodes one after the other. */
const chain = (...nodes) => nodes.reduce((a, b) => a.connect(b) || b);

let lag = 192; // how many samples a valve takes: this many in Chrome and Safari, unless measureValve finds another number

/** A valve: the louder the sound, the flatter it is pressed, on one side a little more than on the other. */
function valve(ctx, drive, bias) {
  const v = ctx.createWaveShaper();
  const curve = new Float32Array(8193);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(drive * ((i / (curve.length - 1)) * 2 - 1) + bias) - Math.tanh(bias);
  v.curve = curve;
  v.oversample = '4x';
  return v;
}

/** Every browser has its own way of oversampling, and some are faster than others: see when a click comes out. */
async function measureValve() {
  const ctx = new Offline(1, 1024, RATE);
  const click = ctx.createBuffer(1, 1024, RATE);
  click.getChannelData(0)[0] = 0.5;
  const src = ctx.createBufferSource();
  src.buffer = click;
  chain(src, valve(ctx, 1, 0), ctx.destination);
  src.start();
  const out = (await ctx.startRendering()).getChannelData(0);
  lag = out.reduce((top, v, i) => (Math.abs(v) > Math.abs(out[top]) ? i : top), 0);
}

function steel(ctx, from, to) {
  chain(from, filter(ctx, 'highpass', 65), filter(ctx, 'lowshelf', 190, { gain: -3 }), filter(ctx, 'highshelf', 3500, { gain: 2 }), to);
  return 0;
}

function nylon(ctx, from, to) {
  chain(from, filter(ctx, 'highpass', 60), filter(ctx, 'lowshelf', 180, { gain: -2.5 }), filter(ctx, 'highshelf', 3000, { gain: 3 }), to);
  return 0;
}

function uke(ctx, from, to) {
  chain(from, filter(ctx, 'highpass', 110), to);
  return 0;
}

function cleanAmp(ctx, from, to) {
  chain(
    from,
    filter(ctx, 'highpass', 70),
    filter(ctx, 'peaking', 110, { gain: 8, Q: 0.8 }),
    filter(ctx, 'peaking', 1150, { gain: -6 }),
    filter(ctx, 'peaking', 3400, { gain: 8, Q: 0.8 }),
    gain(ctx, 0.35),
    valve(ctx, 1.8, 0.1),
    filter(ctx, 'lowpass', 6200, { Q: 0.54 }),
    filter(ctx, 'lowpass', 6200, { Q: 1.31 }),
    to,
  );
  return lag / ctx.sampleRate + 0.0003; // and a little for the filters
}

function loudAmp(ctx, from, to) {
  chain(
    from,
    filter(ctx, 'highpass', 110),
    filter(ctx, 'peaking', 750, { gain: 3, Q: 0.6 }),
    filter(ctx, 'lowpass', 6000),
    valve(ctx, 45, 0.06),
    filter(ctx, 'highpass', 75, { Q: 1.2 }),
    filter(ctx, 'peaking', 900, { gain: -7, Q: 0.7 }),
    filter(ctx, 'peaking', 3000, { gain: 6, Q: 0.9 }),
    filter(ctx, 'lowpass', 5000, { Q: 0.51 }),
    filter(ctx, 'lowpass', 5000, { Q: 0.6 }),
    filter(ctx, 'lowpass', 5000, { Q: 0.9 }),
    filter(ctx, 'lowpass', 5000, { Q: 2.56 }),
    to,
  );
  return lag / ctx.sampleRate + 0.0003; // and a little for the filters
}

/** What a small room adds: a few early echoes, then a short and soft tail, not the same left and right. */
function room(ctx) {
  const length = Math.round(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (const side of [0, 1]) {
    const data = buffer.getChannelData(side);
    const random = randomNumbers(77 + side);
    let soft = 0;
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      soft += (0.12 + 0.5 * Math.exp(-t / 0.05)) * (random() - soft);
      data[i] = t < 0.012 ? 0 : soft * Math.exp(-t / 0.08);
    }
    [0.0071, 0.0113, 0.0167, 0.0239, 0.0311].forEach((t, i) => {
      data[Math.round((t + side * 0.0013 * (1 + (i % 3))) * ctx.sampleRate)] += (i % 2 ? -0.5 : 0.6) * 0.82 ** i;
    });
  }
  const node = ctx.createConvolver();
  node.buffer = buffer;
  return node;
}

// ------------------------------------------------------------------ the recordings

const files = new Map(); // file -> promise of its notes
let measured = null;

/** Get the recordings of a sound: the notes it has, cut out and ready to play. */
export async function loadSound(id) {
  const { file } = KINDS[id];
  let notes = files.get(file);
  if (!notes) {
    notes = getNotes(file);
    files.set(file, notes);
    notes.catch(() => files.delete(file)); // so that it is tried again
  }
  measured ??= measureValve().catch(() => {});
  await measured;
  return notes;
}

async function download(file, tries = 2) {
  try {
    const res = await fetch(new URL(`../../assets/sounds/${file}.mp3`, import.meta.url));
    if (!res.ok) throw new Error(`assets/sounds/${file}.mp3: ${res.status}`);
    return await res.arrayBuffer();
  } catch (e) {
    // Safari cuts a download short when a new version of TabLab takes over from the old one.
    if (tries === 1) throw e;
    await new Promise((done) => setTimeout(done, RETRY * 1000));
    return download(file, tries - 1);
  }
}

async function getNotes(file) {
  const bytes = await download(file);
  const ctx = new Offline(1, 1, RATE); // works before the first tap, and leaves the sample rate as it is
  const all = await new Promise((resolve, reject) => {
    const promise = ctx.decodeAudioData(bytes, resolve, reject);
    if (promise) promise.catch(reject);
  });
  const data = all.getChannelData(0);
  // The loudest moment of the first quarter of a second is the tick.
  let tick = 0;
  for (let i = 0; i < all.sampleRate * 0.25; i++) if (Math.abs(data[i]) > Math.abs(data[tick])) tick = i;
  const late = tick / all.sampleRate - TICK;
  return SOUNDMAP[file].map(([string, pitch, start, seconds]) => {
    const from = Math.round((start + late) * all.sampleRate);
    const part = data.subarray(from, from + Math.round(seconds * all.sampleRate));
    const buffer = ctx.createBuffer(1, part.length, all.sampleRate);
    buffer.getChannelData(0).set(part);
    return { string, pitch, buffer, levels: levelsOf(part, all.sampleRate) };
  });
}

/** How loud a note is every STEP seconds. */
function levelsOf(data, rate) {
  const step = Math.round(rate * STEP);
  const levels = [];
  for (let at = 0; at < data.length; at += step) {
    let sum = 0;
    const end = Math.min(data.length, at + step);
    for (let i = at; i < end; i++) sum += data[i] * data[i];
    levels.push(Math.sqrt(sum / (end - at)));
  }
  return levels;
}

const levelAt = (note, seconds) => note.levels[Math.min(note.levels.length - 1, Math.floor(seconds / STEP))] || 0;

/** Which string of the recorded guitar is most like one that is tuned to `open` (a MIDI number). */
export const stringLike = (open) => OPEN.reduce((best, o, i) => (Math.abs(o - open) < Math.abs(OPEN[best] - open) ? i : best), 0);

/** The string that a guitar player would take for a pitch when nothing else is known. */
export const stringFor = (midi) => {
  const s = OPEN.findIndex((o) => o <= midi);
  return s < 0 ? OPEN.length - 1 : s;
};

/**
 * The recordings to play for a pitch on a string, the best first: near in pitch, and of the same string if
 * possible. More than one, if they are alike, so that a note that is repeated is not the same every time.
 */
export function choices(notes, midi, string) {
  const list = notes
    .filter((n) => n.pitch)
    .map((n) => ({ n, up: midi - n.pitch, cost: Math.abs(midi - n.pitch) * (n.pitch < midi ? 1.05 : 1) + 1.2 * Math.abs(n.string - string) }))
    .sort((a, b) => a.cost - b.cost);
  return list.filter((c) => c.cost < list[0].cost + 1.6 && Math.abs(c.up - list[0].up) < 2.2).slice(0, 3).map((c) => c.n);
}

// ------------------------------------------------------------------ playing

/**
 * Move the pitch of a note that starts at `when` and lasts `dur` seconds: bends, slides from fret to fret,
 * vibrato. `rate` is the playbackRate of what plays it, and `base` the value at which it is in tune.
 * Returns the oscillator of the vibrato, if there is one.
 */
export function movePitch(ctx, rate, ev, when, dur, base = 1) {
  const bent = ev.bend ? 2 ** (ev.bend / 12) : 1;
  rate.value = ev.prebend ? base * bent : base;
  if (ev.bend) {
    const { up, down } = bendTimes(dur, ev.glideTo !== undefined);
    rate.setValueAtTime(ev.prebend ? base * bent : base, ev.prebend ? when : when + up[0]);
    if (!ev.prebend) rate.linearRampToValueAtTime(base * bent, when + up[1]);
    if (ev.release) {
      rate.setValueAtTime(base * bent, when + down[0]);
      rate.linearRampToValueAtTime(base, when + down[1]);
    }
  }
  if (ev.glideTo !== undefined) {
    // A slide goes from fret to fret, so its pitch climbs in steps.
    const from = ev.release || !ev.bend ? 0 : ev.bend;
    const way = ev.glideTo - ev.midi - from;
    const frets = Math.max(1, Math.round(Math.abs(way)));
    for (let i = 1; i <= frets; i++) {
      rate.setTargetAtTime(base * 2 ** ((from + (way * i) / frets) / 12), when + dur * (0.5 + (0.46 * i) / frets) - Math.min(0.02, (dur * 0.2) / frets), 0.004);
    }
  }
  if (!ev.vibrato) return null;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.6;
  const depth = ctx.createGain();
  // A finger starts to shake the string once the note is there.
  depth.gain.setValueAtTime(0, when);
  depth.gain.linearRampToValueAtTime(base * 0.012, when + Math.min(0.3, dur * 0.4));
  chain(lfo, depth);
  depth.connect(rate);
  lfo.start(when + 0.04);
  lfo.stop(when + dur + 0.3);
  return lfo;
}

/** One sound in one AudioContext: its recordings, and all they are heard through on the way to `out`. */
export class Strings {
  constructor(ctx, id, notes, out) {
    this.ctx = ctx;
    this.id = id;
    this.notes = notes;
    this.kind = KINDS[id];
    this.found = new Map(); // string and pitch -> its choices()
    this.last = new Map(); // string -> { midi, turn } of the note played on it before
    this.random = randomNumbers(5);
    const { rig, level, width } = this.kind;
    this.input = ctx.createGain();
    const heard = gain(ctx, level);
    /** Seconds from the start of a sound to when it comes out. */
    this.delay = rig(ctx, this.input, heard);
    heard.connect(out);
    chain(heard, gain(ctx, this.kind.room), room(ctx), out);
    // The strings of a guitar are not all at the same place.
    this.places = OPEN.map((_, i) => {
      if (!width || !ctx.createStereoPanner) return this.input;
      const p = ctx.createStereoPanner();
      p.pan.value = (0.5 - i / 5) * width;
      p.connect(this.input);
      return p;
    });
  }

  _choices(midi, string) {
    const key = `${string}:${midi}`;
    if (!this.found.has(key)) this.found.set(key, choices(this.notes, midi, string));
    return this.found.get(key);
  }

  /**
   * Play a note (an event of buildEvents) whose attack is heard at `when`, for `dur` seconds, on `string` of the
   * recorded guitar. `before` is what this returned for the note before it on that string, if it still sounds.
   * Returns { src, extra, gain, note, level, at, skip, end }.
   */
  play(ev, when, dur, string, before) {
    const { ctx, kind } = this;
    const last = this.last.get(ev.string);
    const turn = last && last.midi === ev.midi ? last.turn + 1 : 0;
    this.last.set(ev.string, { midi: ev.midi, turn });
    when -= this.delay;

    const dead = ev.dead ? this.notes.filter((n) => !n.pitch) : [];
    const own = dead.filter((n) => n.string === string);
    const list = dead.length ? (own.length ? own : dead) : this._choices(ev.midi, string);
    const note = list[turn % list.length];
    // Nobody picks a string twice in exactly the same way.
    const base = note.pitch ? 2 ** ((ev.midi - note.pitch + this.random() * 0.02) / 12) : 1.05 - string * 0.03 + this.random() * 0.04;
    let level = ev.velocity * 10 ** ((this.random() * 0.7) / 20);

    const src = ctx.createBufferSource();
    src.buffer = note.buffer;
    const lfo = movePitch(ctx, src.playbackRate, ev, when, dur, base);
    const g = ctx.createGain();
    const { gain: loud } = g;
    let skip = 0; // how much of the recording is left out
    if (ev.legato && !ev.dead) {
      // No pick: the string is already moving, and goes on from there. A hammer-on gives it a push.
      skip = LEAD + (ev.slid ? 0.09 : 0.03);
      const heard = before ? (before.level * levelAt(before.note, before.skip + when - before.at)) / (levelAt(note, skip) || 1) : 0;
      level *= Math.min(ev.slid ? 0.85 : 0.75, Math.max(ev.slid ? 0.3 : 0.5, heard / ev.velocity));
      loud.setValueAtTime(0, when - 0.004);
      loud.linearRampToValueAtTime(level, when + 0.006);
    } else loud.setValueAtTime(level, 0);

    // What the hands do to the treble: a soft note, a palm or a harmonic has less of it.
    let into = g;
    if (ev.muted || ev.harmonic || (ev.dead && note.pitch) || ev.velocity < 0.6) {
      const [seconds, treble] = kind.mute;
      const soft = filter(ctx, 'lowpass', 2200, { Q: 0.6 });
      const low = Math.max(treble, 440 * 2 ** ((ev.midi - 69) / 12) * 2.2);
      if (ev.harmonic) soft.frequency.value = Math.min(9000, 440 * 2 ** ((ev.midi - 69) / 12) * 4.5);
      if (ev.muted) {
        soft.frequency.value = low * 4;
        soft.frequency.setTargetAtTime(low, when + 0.004, 0.02);
        loud.setTargetAtTime(0, when + 0.02, seconds);
        dur = Math.min(dur, seconds * 7);
      }
      if (ev.dead) loud.setTargetAtTime(0, when + 0.003, 0.014);
      soft.connect(g);
      into = soft;
    }
    src.connect(into);
    g.connect(this.places[string]);

    const end = when + dur;
    const release = ev.short ? Math.min(STOP, kind.release) : kind.release;
    if (!ev.dead) loud.setTargetAtTime(0, Math.max(when + 0.01, end), release);
    const at = when - (skip ? 0.004 : LEAD / base);
    src.start(Math.max(0, at), skip);
    src.stop(end + release * 7);
    return { src, extra: lfo, gain: g, note, level, at, skip, end: end + this.delay };
  }

  /** Stop a note that this played, because the string is touched again at `when`: by a pick, or by a finger if `softly`. */
  cut(voice, when, softly) {
    const at = when - this.delay - (softly ? 0.003 : 0.007);
    voice.gain.gain.cancelScheduledValues(at);
    voice.gain.gain.setTargetAtTime(0, at, softly ? 0.004 : 0.0025);
    voice.src.stop(at + 0.05);
  }
}
