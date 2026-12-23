// Finding the tempo of a recording and bar 1 in it, with recordings that are made up here (tests/recordings.mjs).
// Each test knows when every note is played, and TabLab only gets the sound and the tab.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { listen } from '../../js/audio/listen.js';
import { normalizeSong } from '../../js/core/model.js';
import { SyncMap, buildEvents, buildTimeline } from '../../js/core/timing.js';
import { perform, riffSong, timing } from '../recordings.mjs';

const SR = 22050;
const copy = (x) => JSON.parse(JSON.stringify(x));
const backing = (settings) => ({ fileName: 'Riff.mp3', offset: 0, tempo: 60, volume: 1, syncPoints: [], ...settings });

/** How far the bars and notes are from where they are played, in seconds: the worst one and the middle one. */
function errors(song, heard, played, { offset = 0, lastBar } = {}) {
  const s = normalizeSong({ ...song, backingTrack: backing({ tempo: heard.tempo, offset: heard.offset, syncPoints: heard.syncPoints }) });
  const timeline = buildTimeline(s);
  const map = new SyncMap(s, timeline);
  const until = lastBar ? timeline.measures[lastBar].start : timeline.totalTicks;
  const off = buildEvents(s, timeline)
    .filter((ev) => ev.kind === 'beat' && ev.notes.length && ev.tick < until)
    .map((ev) => Math.abs(map.tickToTime(ev.tick) - (offset + played(ev.tick / 960))))
    .sort((a, b) => a - b);
  return { worst: off[off.length - 1], middle: off[off.length >> 1] };
}

/** A song of chords, one on every beat, four bars of each. */
function chordSong({ tempo = 100, bars = 16, timeSignature = [4, 4] } = {}) {
  const shapes = [
    [[4, 3], [3, 2], [2, 0], [1, 1], [0, 0]], // C
    [[4, 0], [3, 2], [2, 2], [1, 1], [0, 0]], // Am
    [[3, 3], [2, 2], [1, 1], [0, 1]], // F
    [[5, 3], [4, 2], [3, 0], [2, 0], [1, 0], [0, 3]], // G
  ];
  const measures = Array.from({ length: bars }, (_, m) => ({
    beats: Array.from({ length: timeSignature[0] }, () => ({ duration: timeSignature[1], dotted: false, triplet: false, notes: shapes[m % 4].map(([string, fret]) => ({ string, fret })) })),
  }));
  return { ...riffSong({ tempo }), id: 'chords', title: 'Chords', timeSignature, measures };
}

const emptySong = (tempo = 100, bars = 1) => ({ ...riffSong({ tempo }), id: 'empty', measures: Array.from({ length: bars }, () => ({ beats: [{ duration: 1, dotted: false, triplet: false, notes: [] }] })) });

test('a recording at 90 BPM of a riff that is written at 60 BPM', () => {
  const heard = listen(perform(riffSong(), { bpm: 90 }), SR, riffSong());
  assert.equal(heard.tempo, 90);
  assert.ok(Math.abs(heard.offset) < 0.005, `bar 1 at ${heard.offset}`);
  assert.deepEqual(heard.syncPoints, []);
  assert.equal(heard.sure, true);
  assert.equal(heard.kept, false);
  assert.equal(heard.empty, false);
});

const CASES = [
  ['starts after a second of silence', { bpm: 90, offset: 1.3 }],
  ['is not at a whole tempo', { bpm: 89.95, offset: 0.013 }],
  ['is slower than the tab', { bpm: 45 }],
  ['is as fast as the tab', { bpm: 60, offset: 0.4 }],
  ['is twice as fast as the tab', { bpm: 120 }],
  ['is distorted', { bpm: 90, offset: 0.2, drive: 4 }],
  ['has drums and bass', { bpm: 97, offset: 0.7, parts: ['guitar', 'bass', 'drums'] }],
  ['is tuned half a step down', { bpm: 84, offset: 0.3, transpose: -1 }],
  ['stops before the tab does', { bpm: 90, offset: 0.1, bars: 5 }],
];
for (const [name, options] of CASES) {
  test(`a riff at 60 BPM, and its recording ${name}`, () => {
    const song = riffSong();
    const heard = listen(perform(song, options), SR, song);
    const { worst } = errors(song, heard, timing({ bpm: options.bpm }), { offset: options.offset || 0, lastBar: options.bars });
    assert.ok(worst < 0.01, `a note is ${(worst * 1000).toFixed(1)} ms off, ${JSON.stringify(heard)}`);
    assert.ok(Math.abs(heard.tempo - options.bpm) < 0.02, `${heard.tempo} BPM`);
    assert.equal(heard.sure, true);
  });
}

test('a tab of which only the start is written goes where the riff is heard first', () => {
  const song = riffSong();
  const recordings = [
    [0.1, perform(song, { bpm: 90, offset: 0.1 })],
    [2.4, perform(song, { bpm: 90, offset: 2.4, parts: ['guitar', 'drums', 'bass'] })],
    [0.1 + 240 / 90, perform({ ...song, measures: [{ beats: [{ duration: 1, dotted: false, triplet: false, notes: [] }] }, ...song.measures] }, { bpm: 90, offset: 0.1, parts: ['guitar', 'click'] })],
  ];
  for (const bars of [4, 2, 1]) {
    for (const [offset, x] of recordings) {
      const heard = listen(x, SR, { ...song, measures: song.measures.slice(0, bars) });
      assert.equal(heard.tempo, 90, `${bars} bars from ${offset.toFixed(2)} s: ${heard.tempo} BPM`);
      assert.ok(Math.abs(heard.offset - offset) < 0.005, `${bars} bars from ${offset.toFixed(2)} s: bar 1 at ${heard.offset}`);
      if (bars > 1) assert.equal(heard.sure, true, `${bars} bars from ${offset.toFixed(2)} s`);
    }
  }
  // Half a bar says little about where it belongs, and still enough about the tempo.
  const half = { ...song, measures: [{ beats: song.measures[0].beats.slice(0, 8) }] };
  for (const [, x] of recordings) assert.equal(listen(x, SR, half).tempo, 90);
});

test('chords, with a bar of drums before them', () => {
  const song = chordSong({ tempo: 72 });
  const played = copy(song);
  played.measures.unshift({ beats: [{ duration: 1, dotted: false, triplet: false, notes: [] }] });
  const heard = listen(perform(played, { bpm: 108, offset: 0.25, parts: ['guitar', 'drums'] }), SR, song);
  assert.ok(Math.abs(heard.tempo - 108) < 0.02, `${heard.tempo} BPM`);
  assert.ok(Math.abs(heard.offset - (0.25 + (4 * 60) / 108)) < 0.01, `bar 1 at ${heard.offset}`);
});

test('chords in 3/4 and in 6/8', () => {
  for (const timeSignature of [[3, 4], [6, 8]]) {
    const song = chordSong({ tempo: 80, timeSignature });
    const heard = listen(perform(song, { bpm: 126, offset: 0.5 }), SR, song);
    assert.ok(Math.abs(heard.tempo - 126) < 0.02, `${timeSignature}: ${heard.tempo} BPM`);
    assert.ok(Math.abs(heard.offset - 0.5) < 0.01, `${timeSignature}: bar 1 at ${heard.offset}`);
  }
});

test('a player who speeds up and slows down gets pinned bars', () => {
  for (const song of [riffSong({ bars: 12 }), chordSong()]) {
    const play = { bpm: 92, drift: 0.05, sway: 0.01 };
    const total = song.measures.length * 4;
    const heard = listen(perform(song, { ...play, offset: 0.6, sloppy: 0.008 }), SR, song);
    assert.ok(heard.syncPoints.length >= 1 && heard.syncPoints.length <= 8, `${heard.syncPoints.length} pins`);
    const { worst, middle } = errors(song, heard, timing({ ...play, total }), { offset: 0.6 });
    assert.ok(middle < 0.012, `${song.title}: half of the notes are more than ${(middle * 1000).toFixed(1)} ms off`);
    assert.ok(worst < 0.045, `${song.title}: a note is ${(worst * 1000).toFixed(1)} ms off`);
    assert.ok(Math.abs(heard.tempo / 92 - 1) < 0.05, `${heard.tempo} BPM on average`);
  }
});

test('settings that a song has already are kept when they fit, and replaced when they do not', () => {
  const x = perform(riffSong(), { bpm: 90, offset: 0.1 });
  const check = (settings) => listen(x, SR, normalizeSong(riffSong({ backingTrack: backing(settings) })), { check: true });
  for (const good of [{ tempo: 90, offset: 0.1 }, { tempo: 90, offset: 0.112 }, { tempo: 89.98, offset: 0.1 }]) {
    const heard = check(good);
    assert.equal(heard.kept, true, JSON.stringify(good));
    assert.equal(heard.tempo, good.tempo);
    assert.equal(heard.offset, good.offset);
  }
  for (const bad of [
    { tempo: 60, offset: 0 }, // what older versions took it to be
    { tempo: 60, offset: 0.1 },
    { tempo: 90, offset: 0.1 + 60 / 90 }, // a beat late
    { tempo: 90, offset: 0.1 + 240 / 90 }, // a bar late
    { tempo: 45, offset: 0.1 },
    { tempo: 180, offset: 0.1 },
    { tempo: 90, offset: 0.1, syncPoints: [{ measure: 4, time: 9 }] },
  ]) {
    const heard = check(bad);
    assert.equal(heard.kept, false, JSON.stringify(bad));
    assert.equal(heard.tempo, 90, JSON.stringify(bad));
    assert.ok(Math.abs(heard.offset - 0.1) < 0.005, `${JSON.stringify(bad)}: bar 1 at ${heard.offset}`);
    assert.deepEqual(heard.syncPoints, []);
  }
});

test('bars that were pinned by hand say the tempo of the recording', () => {
  // The bars were dragged to where they are played, while the recording was taken to be at the song tempo.
  const x = perform(riffSong(), { bpm: 90, offset: 0.1 });
  const syncPoints = [{ measure: 4, time: 0.1 + (16 * 60) / 90 }, { measure: 8, time: 0.1 + (32 * 60) / 90 }];
  const heard = listen(x, SR, normalizeSong(riffSong({ backingTrack: backing({ tempo: 60, offset: 0.1, syncPoints }) })), { check: true });
  assert.ok(Math.abs(heard.tempo - 90) < 0.001, `${heard.tempo} BPM`);
  assert.equal(heard.offset, 0.1);
  assert.deepEqual(heard.syncPoints, syncPoints);
  assert.equal(heard.kept, false);
});

for (const [bpm, offset] of [[120, 0.8], [97, 1.37], [143, 0.25], [76, 2.1]]) {
  test(`drums at ${bpm} BPM for a song without notes`, () => {
    const heard = listen(perform(emptySong(100, 20), { bpm, offset, parts: ['drums'] }), SR, emptySong());
    assert.equal(heard.empty, true);
    // Slow drums with hats between the beats are fast drums just as well. Only notes can tell.
    const times = bpm < 80 && !heard.sure && heard.tempo > 120 ? 2 : 1;
    assert.ok(Math.abs(heard.tempo - times * bpm) < 0.05, `${heard.tempo} BPM`);
    assert.ok(Math.abs(heard.offset - offset) < 0.01, `bar 1 at ${heard.offset}`);
  });
}

test('strummed chords for a song without notes', () => {
  const heard = listen(perform(chordSong({ bars: 12 }), { bpm: 104, offset: 0.6 }), SR, emptySong());
  assert.equal(heard.empty, true);
  assert.ok(Math.abs(heard.tempo - 104) < 0.05, `${heard.tempo} BPM`);
  assert.ok(Math.abs(heard.offset - 0.6) < 0.01, `bar 1 at ${heard.offset}`);
});

test('a recording of something else is no more than a guess', () => {
  const heard = listen(perform(chordSong({ bars: 12 }), { bpm: 117, offset: 0.6, sloppy: 0.02 }), SR, riffSong());
  assert.ok(!heard || !heard.sure || Math.abs(heard.tempo - 117) < 1, JSON.stringify(heard));
});

test('nothing is heard in silence, in noise and in a second of music', () => {
  assert.equal(listen(new Float32Array(SR * 10), SR, riffSong()), null);
  assert.equal(listen(new Float32Array(0), SR, riffSong()), null);
  assert.equal(listen(perform(riffSong(), { bpm: 90 }).slice(0, SR), SR, riffSong()), null);
  const noise = new Float32Array(SR * 20);
  let seed = 7;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = seed / 4294967296 - 0.5;
  }
  assert.equal(listen(noise, SR, riffSong()), null);
  assert.equal(listen(noise, SR, emptySong()), null);
});

test('the sample rate and the loudness of a recording do not matter', () => {
  for (const sampleRate of [8000, 44100, 48000, 96000]) {
    const x = perform(riffSong(), { bpm: 90, offset: 0.3, sampleRate, noiseFloor: 0 }).map((v) => v * 0.01);
    const heard = listen(x, sampleRate, riffSong());
    assert.ok(Math.abs(heard.tempo - 90) < 0.02, `${sampleRate} Hz: ${heard.tempo} BPM`);
    assert.ok(Math.abs(heard.offset - 0.3) < 0.006, `${sampleRate} Hz: bar 1 at ${heard.offset}`);
  }
});

test('a long recording does not take long', () => {
  const song = chordSong({ bars: 180, tempo: 90 });
  const x = perform(song, { bpm: 100, offset: 1, parts: ['guitar', 'drums'], sampleRate: 11025 });
  assert.ok(x.length / 11025 > 420);
  const before = performance.now();
  const heard = listen(x, 11025, song);
  const took = performance.now() - before;
  assert.ok(Math.abs(heard.tempo - 100) < 0.02, `${heard.tempo} BPM`);
  assert.ok(took < 20000, `${Math.round(took)} ms for ${Math.round(x.length / 11025)} s`);
});
