// The recorded sounds: the files and the list of their notes, which recording plays which note, the sound that
// belongs to a song, and how long a string rings on.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { choices, stringFor, stringLike } from '../../js/audio/sounds.js';
import { LEAD, SOUNDMAP, TICK } from '../../js/audio/soundmap.js';
import { INSTRUMENTS, SOUNDS } from '../../js/core/constants.js';
import { createBeat, createSong, normalizeSong } from '../../js/core/model.js';
import { buildEvents, buildTimeline } from '../../js/core/timing.js';

const folder = new URL('../../assets/sounds/', import.meta.url);
const OPEN = [64, 59, 55, 50, 45, 40];
const notesOf = (name) => SOUNDMAP[name].map(([string, pitch, start, seconds]) => ({ string, pitch, start, seconds }));

/** How long an MP3 file is, in seconds, from the headers of its frames. */
function mp3Seconds(bytes) {
  const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  let samples = 0;
  for (let i = 0; i + 4 <= bytes.length;) {
    assert.ok(bytes[i] === 0xff && (bytes[i + 1] & 0xfe) === 0xfa, `an MP3 frame at ${i}`);
    assert.equal(bytes[i + 2] & 0x0c, 0, '44.1 kHz');
    assert.equal(bytes[i + 3] >> 6, 3, 'mono');
    samples += 1152;
    i += Math.floor((144000 * KBPS[bytes[i + 2] >> 4]) / 44100) + ((bytes[i + 2] >> 1) & 1);
  }
  return samples / 44100;
}

test('every sound file is there in full, small enough for a phone, with its notes one after the other', () => {
  assert.deepEqual(readdirSync(folder).filter((f) => f.endsWith('.mp3')).sort(), Object.keys(SOUNDMAP).map((name) => `${name}.mp3`).sort());
  for (const name of Object.keys(SOUNDMAP)) {
    const bytes = readFileSync(new URL(`${name}.mp3`, folder));
    assert.ok(bytes.length < 1.1e6, `${name} is ${bytes.length} bytes`);
    let end = TICK + 0.05;
    for (const n of notesOf(name)) {
      assert.ok(n.start >= end, `${name}: the note at ${n.start} s starts after the one before`);
      assert.ok(n.seconds > LEAD + (n.pitch ? 1 : 0.04), `${name}: the note at ${n.start} s is long enough`);
      end = n.start + n.seconds;
    }
    assert.ok(mp3Seconds(bytes) >= end, `${name} is not cut off`);
  }
});

test('the notes of a guitar are on the strings they say, and no fret is far from a recorded one', () => {
  for (const name of ['acoustic', 'classical', 'electric']) {
    const notes = notesOf(name);
    const lowest = name === 'electric' ? 4.5 : 0.5; // it was tuned down
    for (const n of notes.filter((x) => x.pitch)) assert.ok(n.pitch > OPEN[n.string] - lowest && n.pitch < OPEN[n.string] + 22.5, `${name}: ${n.pitch} on string ${n.string}`);
    OPEN.forEach((open, string) => {
      for (let fret = 0; fret <= 20; fret++) {
        const best = choices(notes, open + fret, string);
        assert.ok(best.length >= 1 && best.length <= 3);
        for (const n of best) assert.ok(Math.abs(n.pitch - open - fret) < 4.2, `${name}: fret ${fret} of string ${string} is played with ${n.pitch}`);
        // The electric guitar has fewer recorded notes, so there it can be any string.
        if (name !== 'electric') assert.ok(Math.abs(best[0].string - string) <= 1, `${name}: fret ${fret} of string ${string} sounds like string ${best[0].string}`);
      }
    });
  }
  const uke = notesOf('ukulele');
  for (const { notes } of INSTRUMENTS.ukulele.tunings) {
    for (const open of notes) for (let fret = 0; fret <= 15; fret++) assert.ok(Math.abs(choices(uke, open + fret, 0)[0].pitch - open - fret) < 3, `ukulele: ${open + fret}`);
  }
});

test('other tunings use the string that is most like theirs', () => {
  assert.deepEqual(INSTRUMENTS.guitar.tunings.flatMap((t) => t.notes.map((open, i) => stringLike(open) - i)), new Array(42).fill(0));
  assert.equal(stringLike(28), 5); // the low E of a bass
  assert.equal(stringFor(64), 0);
  assert.equal(stringFor(63), 1);
  assert.equal(stringFor(30), 5);
});

test('a song has a sound of its own instrument, and older songs get the first one', () => {
  assert.equal(createSong().sound, 'acoustic');
  assert.equal(createSong({ sound: 'electric' }).sound, 'electric');
  assert.equal(createSong({ instrument: 'ukulele', sound: 'electric' }).sound, 'ukulele');
  const { sound, ...older } = createSong();
  assert.equal(normalizeSong(older).sound, sound);
  for (const odd of ['', 'piano', 'constructor', 7, null, {}]) assert.equal(normalizeSong({ ...older, sound: odd }).sound, 'acoustic');
  for (const { id } of SOUNDS.guitar) assert.equal(normalizeSong({ ...older, sound: id }).sound, id);
});

/** One bar of eighth notes, each given as string:fret, and its events. */
function played(text, more = {}) {
  const song = createSong();
  song.measures[0].beats = text.split(' ').map((note) => {
    const [string, fret] = note.split(':').map(Number);
    return { ...createBeat(8), notes: note === '-' ? [] : [{ string, fret }], ...more };
  });
  song.measures.push({ beats: [{ ...createBeat(1), notes: [{ string: 4, fret: 3 }] }] });
  const fixed = normalizeSong(song);
  return buildEvents(fixed, buildTimeline(fixed)).filter((e) => e.kind === 'beat').slice(0, -1).map((e) => (e.notes.length ? e.notes[0].ring / 480 : 0));
}

test('the strings of a picked chord ring on, and the notes of a run do not', () => {
  // Up and down a C chord: until its string is played again, or to the end of the bar.
  assert.deepEqual(played('4:3 3:2 2:0 1:1 0:0 1:1 2:0 3:2'), [8, 6, 4, 2, 4, 3, 2, 1]);
  // A scale: every note stops where the next one starts.
  assert.deepEqual(played('4:3 3:0 3:2 3:3 2:0 2:2 1:0 1:1'), new Array(8).fill(1));
  // A rest silences the strings, and so does a palm.
  assert.deepEqual(played('4:3 3:2 - 1:1 0:0 - - -'), [2, 1, 0, 2, 1, 0, 0, 0]);
  assert.deepEqual(played('4:3 3:2 2:0 1:1 0:0 1:1 2:0 3:2', { palmMute: true }), new Array(8).fill(1));
});

test('recordings that cannot be fetched are an error after a second try, and are asked for again the next time', async () => {
  // Being offline shows sooner than the first sound is worked out, so here that takes a while.
  const node = () => ({ connect: (to) => to, start() {} });
  const silence = (channels, length) => ({ getChannelData: () => new Float32Array(length) });
  const { fetch, OfflineAudioContext } = globalThis;
  globalThis.OfflineAudioContext = class {
    createBuffer = silence;
    createBufferSource = node;
    createWaveShaper = node;
    startRendering = () => new Promise((done) => setTimeout(done, 20, silence(1, 1024)));
  };
  try {
    const { loadSound } = await import('../../js/audio/sounds.js?offline');
    let asked = 0;
    globalThis.fetch = async () => {
      asked++;
      throw new TypeError('no connection');
    };
    await assert.rejects(loadSound('acoustic'), /no connection/);
    assert.equal(asked, 2);
    // The connection is lost halfway, and there again a moment later.
    const cut = async () => {
      throw new TypeError('the download was cut short');
    };
    globalThis.fetch = async () => (asked++ === 2 ? { ok: true, arrayBuffer: cut } : { ok: false, status: 404 });
    await assert.rejects(loadSound('acoustic'), /404/);
    assert.equal(asked, 4);
  } finally {
    Object.assign(globalThis, { fetch, OfflineAudioContext });
  }
});
