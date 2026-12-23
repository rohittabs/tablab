// Recordings made up for the tests: a song from a tab, played by TabLab's own strings (with drums and
// bass if wanted) at a tempo that the app is not told, starting where the test says.

import { buildEvents, buildTimeline } from '../js/core/timing.js';
import { normalizeSong } from '../js/core/model.js';
import { renderDeadNote, renderPluck } from '../js/audio/pluck.js';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

function add(out, at, src, gain, { max = src.length, fade = 0 } = {}) {
  const n = Math.min(src.length, Math.max(0, Math.round(max)));
  for (let i = 0; i < n; i++) {
    const j = at + i;
    if (j < 0) continue;
    if (j >= out.length) break;
    out[j] += src[i] * gain * (fade && i > n - fade ? (n - i) / fade : 1);
  }
}

function kick(sr) {
  const a = new Float32Array(Math.round(sr * 0.25));
  let ph = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * (50 + 90 * Math.exp(-t / 0.03))) / sr;
    a[i] = Math.sin(ph) * Math.exp(-t / 0.12);
  }
  return a;
}

function noise(sr, seconds, decay, seed, lowpass) {
  const r = rng(seed);
  const a = new Float32Array(Math.round(sr * seconds));
  let lp = 0;
  for (let i = 0; i < a.length; i++) {
    lp = lowpass * lp + (1 - lowpass) * r();
    a[i] = lp * Math.exp(-i / sr / decay);
  }
  return a;
}

/**
 * When a player reaches each place in a song, in seconds: a function of quarter notes from bar 1.
 * drift: how much faster the end is than the start (0.02 is 2 percent). sway: how much the tempo swings
 * back and forth around that, about once every five bars.
 */
export function timing({ bpm, offset = 0, drift = 0, sway = 0, total = 1 }) {
  return (q) => offset + (60 / bpm) * (q - (drift * q * q) / (2 * total) + sway * 3 * (1 - Math.cos(q / 3)));
}

/**
 * Play a song as a recording.
 * bpm: how fast it is played (quarter notes a minute). offset: where bar 1 starts, in seconds.
 * parts: any of 'guitar', 'bass', 'drums', 'hats' (off-beat hats only), 'click'.
 * sloppy: how far notes stray from the beat, in seconds. drive: distortion, 0 is clean.
 * drift and sway: how far the tempo wanders, see timing().
 * bars: how many bars are played (all of them by default). tail: seconds of ringing after the last bar.
 */
export function perform(rawSong, { bpm, offset = 0, parts = ['guitar'], sampleRate = 22050, sloppy = 0, drive = 0, bars, tail = 0.8, noiseFloor = 0.001, seed = 5, transpose = 0, drift = 0, sway = 0 } = {}) {
  const song = normalizeSong(rawSong);
  const timeline = buildTimeline(song);
  const lastTick = bars ? timeline.measures[Math.min(bars, timeline.measures.length) - 1].start + timeline.measures[Math.min(bars, timeline.measures.length) - 1].length : timeline.totalTicks;
  const played = timing({ bpm, drift, sway, total: lastTick / 960 });
  const secs = (tick) => played(tick / 960);
  const out = new Float32Array(Math.ceil((offset + secs(lastTick) + tail) * sampleRate));
  const r = rng(seed);
  for (let i = 0; i < out.length; i++) out[i] = r() * noiseFloor;
  const at = (tick) => Math.round((offset + secs(tick) + (sloppy ? r() * sloppy : 0)) * sampleRate);
  const cache = new Map();
  const pluck = (midi) => {
    if (!cache.has(midi)) cache.set(midi, renderPluck(sampleRate, midi, { seconds: 1.6 }).data);
    return cache.get(midi);
  };
  if (parts.includes('guitar')) {
    const dead = renderDeadNote(sampleRate);
    for (const ev of buildEvents(song, timeline)) {
      if (ev.kind !== 'beat' || ev.tick >= lastTick) continue;
      const start = at(ev.tick);
      for (const n of ev.notes) {
        const len = (secs(ev.tick + n.ticks) - secs(ev.tick)) * sampleRate * (n.muted ? 0.5 : 1);
        // A hammer-on or pull-off is not picked, so it starts much softer.
        if (n.dead) add(out, start, dead, 0.6);
        else add(out, start, pluck(n.midi + transpose), (n.legato ? 0.16 : 0.42) * (0.9 + 0.1 * r()), { max: len, fade: sampleRate * 0.01 });
      }
    }
  }
  if (parts.includes('bass')) {
    // The lowest note of each beat, an octave down.
    for (const ev of buildEvents(song, timeline)) {
      if (ev.kind !== 'beat' || ev.tick >= lastTick || !ev.notes.length || ev.tick % 960) continue;
      const low = Math.min(...ev.notes.map((n) => n.midi));
      add(out, at(ev.tick), pluck(Math.max(28, low - 12) + transpose), 0.5, { max: (secs(ev.tick + 960) - secs(ev.tick)) * sampleRate, fade: sampleRate * 0.02 });
    }
  }
  if (parts.includes('drums') || parts.includes('hats') || parts.includes('click')) {
    const k = kick(sampleRate);
    const sn = noise(sampleRate, 0.18, 0.05, 3, 0.4);
    const hh = noise(sampleRate, 0.05, 0.01, 5, 0);
    for (const mt of timeline.measures) {
      if (mt.start >= lastTick) break;
      const unit = (960 * 4) / mt.ts[1];
      for (let u = 0; u * unit < mt.length; u++) {
        const tick = mt.start + u * unit;
        if (parts.includes('drums')) {
          const quarters = mt.ts[1] === 8 ? u % 3 === 0 : true;
          if (quarters) {
            const beat = mt.ts[1] === 8 ? u / 3 : u;
            add(out, at(tick), beat % 2 === 0 ? k : sn, beat % 2 === 0 ? 0.8 : 0.5);
          }
          add(out, at(tick), hh, 0.16);
          if (mt.ts[1] === 4) add(out, at(tick + unit / 2), hh, 0.12);
        }
        if (parts.includes('hats')) add(out, at(tick + unit / 2), hh, 0.4);
        if (parts.includes('click')) add(out, at(tick), hh, u === 0 ? 0.9 : 0.6);
      }
    }
  }
  if (drive > 0) for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * (1 + drive)) * 0.7;
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  if (max > 0.98) for (let i = 0; i < out.length; i++) out[i] *= 0.98 / max;
  return out;
}

const beat = (duration, notes) => ({ duration, dotted: false, triplet: false, notes });

/**
 * The riff that found the bug: sixteenths on the low strings with hammer-ons, at 60 BPM in the tab,
 * and a recording of it made at 90. Eight bars, and an empty ninth.
 */
export function riffSong({ tempo = 60, backingTrack = null, bars = 8, id = 'riff' } = {}) {
  const bar = () => {
    const beats = [];
    for (const [a, b] of [[3, 5], [5, 7], [7, 9]]) {
      beats.push(beat(16, [{ string: 5, fret: 0 }]), beat(16, [{ string: 5, fret: 0 }]), beat(16, [{ string: 4, fret: a, hammer: true }]), beat(16, [{ string: 4, fret: b }]));
    }
    beats.push(beat(16, [{ string: 5, fret: 0 }]), beat(16, [{ string: 5, fret: 0 }]), beat(8, [{ string: 4, fret: 5 }, { string: 5, fret: 3 }]));
    return { beats };
  };
  const measures = Array.from({ length: bars }, bar);
  measures.push({ beats: [beat(1, [])] });
  return { format: 'tablab', version: 1, id, title: 'Riff', artist: '', instrument: 'guitar', tuning: [64, 59, 55, 50, 45, 40], capo: 0, key: 0, tempo, timeSignature: [4, 4], measures, backingTrack };
}
