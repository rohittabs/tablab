import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TPQ, INSTRUMENTS, stringLabels, noteNameOctave } from '../../js/core/constants.js';
import {
  beatTicks, createSong, createBeat, createMeasure, fitDuration, measureCapacity,
  normalizeSong, pitchOf, effectiveTimeSignature, staccatoString, tsTicks,
} from '../../js/core/model.js';
import { buildTimeline, buildEvents, SyncMap, locateTick, connectedNote, soundingPitch } from '../../js/core/timing.js';
import { songToText } from '../../js/core/textTab.js';

test('durations in ticks', () => {
  assert.equal(beatTicks(createBeat(4)), TPQ);
  assert.equal(beatTicks(createBeat(1)), TPQ * 4);
  assert.equal(beatTicks(createBeat(8)), TPQ / 2);
  assert.equal(beatTicks(createBeat(32)), TPQ / 8);
  assert.equal(beatTicks(createBeat(4, true)), TPQ * 1.5);
  assert.equal(beatTicks(createBeat(8, false, true)), TPQ / 3);
  assert.equal(beatTicks(createBeat(16, true, true)), 240); // dotted sixteenth triplet = 360 * 2/3
  // three eighth triplets fill one quarter exactly
  assert.equal(3 * beatTicks(createBeat(8, false, true)), TPQ);
});

test('tuning presets are correct MIDI pitches', () => {
  const g = INSTRUMENTS.guitar.tunings.find((t) => t.id === 'standard');
  assert.deepEqual(g.notes.map(noteNameOctave), ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']);
  const u = INSTRUMENTS.ukulele.tunings.find((t) => t.id === 'standard');
  assert.deepEqual(u.notes.map(noteNameOctave), ['A4', 'E4', 'C4', 'G4']);
  const lowG = INSTRUMENTS.ukulele.tunings.find((t) => t.id === 'low-g');
  assert.deepEqual(lowG.notes.map(noteNameOctave), ['A4', 'E4', 'C4', 'G3']);
  const dropD = INSTRUMENTS.guitar.tunings.find((t) => t.id === 'drop-d');
  assert.equal(noteNameOctave(dropD.notes[5]), 'D2');
  for (const inst of Object.values(INSTRUMENTS)) {
    for (const t of inst.tunings) {
      assert.equal(t.notes.length, inst.strings, `${inst.id} ${t.id} string count`);
      assert.equal(t.labels.length, inst.strings, `${inst.id} ${t.id} label count`);
    }
  }
  assert.deepEqual(stringLabels('guitar', [64, 59, 55, 50, 45, 40]), ['e', 'B', 'G', 'D', 'A', 'E']);
  assert.deepEqual(stringLabels('guitar', [65, 60, 55, 50, 45, 40]), ['f', 'C', 'G', 'D', 'A', 'E']);
});

test('capo shifts pitch', () => {
  const s = createSong();
  assert.equal(pitchOf(s, 0, 0), 64);
  s.capo = 2;
  assert.equal(pitchOf(s, 0, 3), 69);
  assert.equal(soundingPitch(s, { string: 0, fret: 12, harmonic: true }), 64 + 2 + 12);
  assert.equal(soundingPitch(s, { string: 5, fret: 7, harmonic: true }), 40 + 2 + 19);
});

test('time signatures carry forward and set capacity', () => {
  const s = createSong({ measures: 4 });
  s.measures[2].timeSignature = [3, 4];
  assert.deepEqual(effectiveTimeSignature(s, 0), [4, 4]);
  assert.deepEqual(effectiveTimeSignature(s, 1), [4, 4]);
  assert.deepEqual(effectiveTimeSignature(s, 2), [3, 4]);
  assert.deepEqual(effectiveTimeSignature(s, 3), [3, 4]);
  assert.equal(measureCapacity(s, 3), 3 * TPQ);
  assert.equal(tsTicks([6, 8]), 3 * TPQ);
});

test('fitDuration picks the longest value that fits', () => {
  assert.deepEqual(fitDuration(TPQ * 4, { duration: 4 }), { duration: 4, dotted: false, triplet: false });
  assert.deepEqual(fitDuration(TPQ / 2, { duration: 4 }), { duration: 8, dotted: false, triplet: false });
  assert.deepEqual(fitDuration(TPQ * 0.75, { duration: 4 }), { duration: 8, dotted: true, triplet: false });
  assert.deepEqual(fitDuration(TPQ * 3, { duration: 1 }), { duration: 2, dotted: true, triplet: false });
  assert.equal(fitDuration(10, { duration: 4 }), null);
});

test('timeline handles underfull and overfull measures', () => {
  const s = createSong({ measures: 3 });
  // measure 0: 4 quarters (full), measure 1: one quarter (underfull), measure 2: 5 quarters (overfull)
  s.measures[0].beats = [createBeat(), createBeat(), createBeat(), createBeat()];
  s.measures[2].beats = [1, 2, 3, 4, 5].map(() => createBeat());
  const tl = buildTimeline(s);
  assert.equal(tl.measures[0].start, 0);
  assert.equal(tl.measures[1].start, 4 * TPQ);
  assert.equal(tl.measures[1].length, 4 * TPQ, 'underfull keeps bar length');
  assert.equal(tl.measures[2].start, 8 * TPQ);
  assert.equal(tl.measures[2].length, 5 * TPQ, 'overfull grows');
  assert.equal(tl.totalTicks, 13 * TPQ);
  assert.deepEqual(locateTick(tl, 4 * TPQ + 10), { m: 1, b: 0, frac: 10 / TPQ });
  const loc = locateTick(tl, 6 * TPQ);
  assert.equal(loc.m, 1);
  assert.equal(loc.b, 0);
});

test('sync map: offset, tempo and sync points', () => {
  const s = createSong({ measures: 8, tempo: 120 });
  const tl = buildTimeline(s);
  let map = new SyncMap(s, tl);
  assert.equal(map.tickToTime(0), 0);
  assert.equal(map.tickToTime(TPQ), 0.5);
  assert.equal(map.tickToTime(4 * TPQ), 2);
  assert.equal(map.timeToTick(2), 4 * TPQ);
  s.backingTrack = { fileName: 'x.mp3', offset: 1.25, volume: 1, syncPoints: [] };
  map = new SyncMap(s, tl);
  assert.equal(map.tickToTime(0), 1.25);
  assert.equal(map.tickToTime(-TPQ), 0.75, 'count-in region before bar 1 uses song tempo');
  assert.ok(Math.abs(map.timeToTick(3.25) - 4 * TPQ) < 1e-9);
  // Pin bar 5 (index 4) late: bars 1-4 become slower
  s.backingTrack.syncPoints = [{ measure: 4, time: 1.25 + 8.8 }];
  map = new SyncMap(s, tl);
  assert.ok(Math.abs(map.tickToTime(16 * TPQ) - 10.05) < 1e-9);
  assert.ok(Math.abs(map.bpmAt(0) - (16 * 60) / 8.8) < 1e-9);
  // After the last pin, the last segment's tempo continues
  assert.ok(Math.abs(map.tickToTime(20 * TPQ) - (10.05 + 8.8 / 4)) < 1e-9);
  // Round trip
  for (const t of [0, 100, 5000, 16 * TPQ, 25000]) {
    assert.ok(Math.abs(map.timeToTick(map.tickToTime(t)) - t) < 1e-6);
  }
  // A sync point earlier than the previous anchor is ignored (keeps time monotonic)
  s.backingTrack.syncPoints = [{ measure: 4, time: 0.5 }];
  map = new SyncMap(s, tl);
  assert.equal(map.anchors.length, 1);
});

test('events: clicks, notes, legato and slides', () => {
  const s = createSong({ measures: 2, tempo: 100 });
  s.measures[0].beats = [createBeat(4), createBeat(4), createBeat(4), createBeat(4)];
  s.measures[0].beats[0].notes = [{ string: 2, fret: 5, hammer: true }];
  s.measures[0].beats[1].notes = [{ string: 2, fret: 7, slide: true }];
  s.measures[0].beats[2].notes = [{ string: 2, fret: 9 }];
  s.measures[0].beats[3].notes = [{ string: 0, fret: 0 }, { string: 5, fret: 0 }];
  s.measures[0].beats[3].strum = 'down';
  const tl = buildTimeline(s);
  const ev = buildEvents(s, tl);
  const clicks = ev.filter((e) => e.kind === 'click');
  assert.equal(clicks.length, 8);
  assert.equal(clicks[0].accent, 2);
  assert.equal(clicks[1].accent, 0);
  assert.equal(clicks[4].accent, 2);
  const beats = ev.filter((e) => e.kind === 'beat');
  assert.equal(beats.length, 5);
  assert.equal(beats[0].notes[0].midi, 55 + 5);
  assert.equal(beats[1].notes[0].legato, true, 'hammer-on target is legato');
  assert.equal(beats[1].notes[0].glideTo, 55 + 9, 'slide glides to the next note');
  assert.equal(beats[2].notes[0].legato, true, 'slide target is legato');
  assert.deepEqual(beats[3].notes.map((n) => n.string), [5, 0], 'down strum starts on the low string');
  assert.deepEqual(beats[3].notes.map((n) => n.strumIndex), [0, 1]);
  // 6/8 accents: beat 1 strong, beat 4 medium
  s.measures[1].timeSignature = [6, 8];
  const ev2 = buildEvents(s, buildTimeline(s)).filter((e) => e.kind === 'click' && e.tick >= 4 * TPQ);
  assert.deepEqual(ev2.map((e) => e.accent), [2, 0, 0, 1, 0, 0]);
  // Range filter
  const part = buildEvents(s, tl, TPQ, 2 * TPQ);
  assert.ok(part.every((e) => e.tick >= TPQ && e.tick < 2 * TPQ));
});

/** A bar of quarter notes, each beat a list of its notes. */
function quarters(...beats) {
  const s = createSong({ measures: 1 });
  s.measures[0].beats = beats.map((notes) => ({ ...createBeat(4), notes }));
  return s;
}

test('events: a staccato note is over after half of its length', () => {
  /** For every beat what its strings do, in quarters: how long the tab says they sound, and how long they ring. */
  const heard = (...beats) => {
    const s = quarters(...beats);
    const list = buildEvents(s, buildTimeline(s)).filter((e) => e.kind === 'beat');
    return list.map((e) => e.notes.map((n) => `${n.ticks / TPQ} ${n.ring / TPQ}${n.short ? ' short' : ''}`).join(', '));
  };
  const on = (string, fret, more = {}) => ({ string, fret, ...more });
  const S = { staccato: true };
  assert.deepEqual(heard([on(2, 5, S)], [on(2, 5)], [on(0, 3, S), on(1, 3, S)], [on(5, 3, S), on(0, 3)]), ['0.5 0.5 short', '1 1', '0.5 0.5 short, 0.5 0.5 short', '0.5 0.5 short, 1 1']);
  // A dot where the note is picked is for all of it. On a beat that only holds it, it lets go of the string there.
  assert.deepEqual(heard([on(2, 5, S)], [on(2, 5, { tie: true })], [on(1, 5)], [on(1, 5, { tie: true, ...S })]), ['1 1 short', '', '1.5 1.5 short', '']);
  // A string that a finger hammers or slides on sounds until then. After a slide out there is nothing to wait for.
  assert.deepEqual(heard([on(2, 5, { hammer: true, ...S })], [on(2, 7, { slide: true, ...S })], [on(2, 9, S)], [on(1, 5, { slide: true, ...S })]), ['1 1', '1 1', '0.5 0.5 short', '0.5 0.5 short']);
  // The strings of a picked chord ring on, until a staccato beat stops them.
  const chord = (more) => [[on(4, 3)], [on(3, 2)], [on(2, 0, more)], [on(1, 1)]];
  assert.deepEqual(heard(...chord({})), ['1 4', '1 3', '1 2', '1 1']);
  assert.deepEqual(heard(...chord(S)), ['1 2', '1 1', '0.5 0.5 short', '1 1']);
});

test('a beat has one staccato dot: over its highest short note, or over the numbers right above that', () => {
  const at = (...notes) => staccatoString({ notes: notes.map(([string, staccato]) => ({ string, fret: 3, ...(staccato ? { staccato } : {}) })) });
  assert.equal(at(), -1);
  assert.equal(at([1], [2]), -1);
  assert.equal(at([2, true]), 2);
  assert.equal(at([1, true], [2, true], [3, true]), 1);
  assert.equal(at([0], [5, true]), 5, 'a short bass note under a long one');
  assert.equal(at([1], [2], [3, true]), 1, 'numbers are in the way');
  assert.equal(at([0], [2], [3, true]), 2);
});

test('connectedNote looks across bar lines', () => {
  const s = createSong({ measures: 2 });
  s.measures[0].beats[0].notes = [{ string: 1, fret: 3, hammer: true }];
  s.measures[1].beats[0].notes = [{ string: 1, fret: 5 }];
  const c = connectedNote(s, 0, 0, 1);
  assert.equal(c.m, 1);
  assert.equal(c.note.fret, 5);
  assert.equal(connectedNote(s, 0, 0, 2), null);
});

test('normalizeSong repairs bad input and rejects foreign files', () => {
  assert.throws(() => normalizeSong({ hello: 1 }), /not a TabLab song/);
  assert.throws(() => normalizeSong(null));
  assert.throws(() => normalizeSong({ format: 'tablab', version: 99 }), /newer version/);
  const s = normalizeSong({
    format: 'tablab',
    version: 1,
    title: 'T\u0007est',
    instrument: 'banjo',
    tuning: 'nope',
    tempo: 9999,
    capo: -3,
    timeSignature: [4, 3],
    measures: [
      { beats: [{ duration: 7, notes: [{ string: 9, fret: 1 }, { string: 1, fret: 99 }, { string: 1, fret: 3, hammer: true, bend: 0.3, evil: 'x' }, { string: 1, fret: 4 }] }], timeSignature: [3, 4] },
      { beats: [] },
      'junk',
    ],
    backingTrack: { fileName: 5, offset: 'abc', volume: 3, syncPoints: [{ measure: 0, time: 1 }, { measure: 2, time: 5 }, { measure: 2, time: 6 }, { measure: 9, time: 1 }] },
  });
  assert.equal(s.title, 'T est');
  assert.equal(s.instrument, 'guitar');
  assert.equal(s.tuning.length, 6);
  assert.equal(s.tempo, 320);
  assert.equal(s.capo, 0);
  assert.deepEqual(s.timeSignature, [3, 4], 'measure 1 signature moves to the song');
  assert.equal(s.measures.length, 3);
  assert.equal(s.measures[0].beats[0].duration, 4);
  assert.deepEqual(s.measures[0].beats[0].notes, [{ string: 1, fret: 3, hammer: true }]);
  assert.equal(s.measures[1].beats.length, 1);
  assert.equal(s.backingTrack.fileName, 'backing track');
  assert.equal(s.backingTrack.offset, 0);
  assert.equal(s.backingTrack.volume, 1.5, "volume is capped at 150%");
  assert.deepEqual(s.backingTrack.syncPoints, [{ measure: 2, time: 5 }]);
});

test('normalizeSong round-trips a valid song unchanged', () => {
  const s = createSong({ instrument: 'ukulele', tuningId: 'low-g', measures: 2 });
  s.measures[0].beats[0].notes = [{ string: 3, fret: 2, vibrato: true, staccato: true }];
  s.measures[0].beats[0].strum = 'up';
  s.measures[0].beats[0].text = 'C';
  s.measures[1].section = 'Chorus';
  s.backingTrack = { fileName: 'a.mp3', offset: 0.5, tempo: 96.5, volume: 0.8, syncPoints: [{ measure: 1, time: 3 }] };
  const again = normalizeSong(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(again, s);
});

test('a backing track saved without its own tempo plays at the song tempo, as it did before', () => {
  const s = createSong({ tempo: 88 });
  const raw = JSON.parse(JSON.stringify(s));
  raw.backingTrack = { fileName: 'a.mp3', offset: 0.5, volume: 0.8, syncPoints: [] };
  assert.equal(normalizeSong(raw).backingTrack.tempo, 88);
  raw.backingTrack.tempo = null;
  assert.equal(normalizeSong(raw).backingTrack.tempo, 88);
  raw.backingTrack.tempo = 'fast';
  assert.equal(normalizeSong(raw).backingTrack.tempo, 88);
  raw.backingTrack.tempo = 120.45678;
  assert.equal(normalizeSong(raw).backingTrack.tempo, 120.4568, 'exact enough to stay in time for an hour');
});

test('a song says how the tempo of its backing track is known', () => {
  const raw = JSON.parse(JSON.stringify(createSong({ tempo: 60 })));
  raw.backingTrack = { fileName: 'a.mp3', offset: 0.5, tempo: 90, volume: 0.8, syncPoints: [] };
  assert.equal('tempoFrom' in normalizeSong(raw).backingTrack, false, 'nobody has checked it yet');
  for (const from of ['audio', 'guess', 'file', 'hand', 'song']) {
    raw.backingTrack.tempoFrom = from;
    assert.equal(normalizeSong(raw).backingTrack.tempoFrom, from);
  }
  raw.backingTrack.tempoFrom = 'elsewhere';
  assert.equal('tempoFrom' in normalizeSong(raw).backingTrack, false);
  raw.backingTrack.tempoFrom = 'audio';
  delete raw.backingTrack.tempo;
  assert.equal('tempoFrom' in normalizeSong(raw).backingTrack, false, 'there is no tempo to know');
});

test('the end of the song can be pinned', () => {
  const raw = JSON.parse(JSON.stringify(createSong({ measures: 4, tempo: 120 })));
  raw.backingTrack = { fileName: 'a.mp3', offset: 1, tempo: 120, volume: 1, syncPoints: [{ measure: 5, time: 20 }, { measure: 4, time: 10 }, { measure: 2, time: 5 }] };
  const s = normalizeSong(raw);
  assert.deepEqual(s.backingTrack.syncPoints, [{ measure: 2, time: 5 }, { measure: 4, time: 10 }], 'bar 6 does not exist');
  const tl = buildTimeline(s);
  const map = new SyncMap(s, tl);
  assert.equal(map.tickToTime(tl.measures[2].start), 5);
  assert.equal(map.tickToTime(tl.measures[3].start), 7.5);
  assert.equal(map.tickToTime(tl.totalTicks), 10);
  assert.equal(map.timeToTick(10), tl.totalTicks);
});

test('the backing track follows the song tempo', () => {
  const s = createSong({ measures: 8, tempo: 120 });
  s.backingTrack = { fileName: 'x.mp3', offset: 1, tempo: 120, volume: 1, syncPoints: [] };
  const tl = buildTimeline(s);
  let map = new SyncMap(s, tl);
  assert.equal(map.ratio, 1);
  assert.equal(map.playRate(1), 1);
  assert.equal(map.playRate(0.5), 0.5);
  const before = tl.measures.map((mt) => map.tickToTime(mt.start));
  // Slower song: the bars stay on the same places in the recording, and the recording plays slower.
  s.tempo = 90;
  map = new SyncMap(s, tl);
  assert.deepEqual(tl.measures.map((mt) => map.tickToTime(mt.start)), before);
  assert.equal(map.ratio, 0.75);
  assert.equal(map.playRate(1), 0.75);
  assert.equal(map.playRate(0.5), 0.375);
  // Heard tempo: quarter notes per second of map time times the play rate.
  assert.ok(Math.abs((map.bpmAt(0) * map.playRate(1)) - 90) < 1e-9);
  // Faster, with pinned bars too: everything scales together.
  s.backingTrack.syncPoints = [{ measure: 4, time: 9.5 }];
  s.tempo = 180;
  map = new SyncMap(s, tl);
  assert.equal(map.tickToTime(tl.measures[4].start), 9.5);
  assert.equal(map.playRate(1), 1.5);
  // Never further than the browsers can stretch a recording.
  s.tempo = 20;
  map = new SyncMap(s, tl);
  assert.equal(map.playRate(0.25), 0.25);
  s.tempo = 320;
  s.backingTrack.tempo = 40;
  map = new SyncMap(s, tl);
  assert.equal(map.playRate(1.5), 4);
  // Without a backing track the speed is all there is.
  s.backingTrack = null;
  map = new SyncMap(s, tl);
  assert.equal(map.ratio, 1);
  assert.equal(map.playRate(0.6), 0.6);
});

test('text tab export', () => {
  const s = createSong({ measures: 2, tempo: 90 });
  s.title = 'Demo';
  s.measures[0].beats = [createBeat(4), createBeat(4), createBeat(4), createBeat(4)];
  s.measures[0].beats[0].notes = [{ string: 0, fret: 0 }];
  s.measures[0].beats[1].notes = [{ string: 1, fret: 1, hammer: true }];
  s.measures[0].beats[2].notes = [{ string: 1, fret: 3 }];
  s.measures[0].beats[3].notes = [{ string: 2, fret: 12, vibrato: true }];
  s.measures[0].beats[0].text = 'Am';
  s.measures[0].section = 'Intro';
  s.measures[1].beats[0].notes = [{ string: 5, fret: 0, dead: true }];
  s.measures[1].beats[0].palmMute = true;
  const txt = songToText(s);
  const lines = txt.split('\n');
  assert.equal(lines[0], 'Demo');
  assert.match(lines[1], /Guitar, Tuning: Standard \(E A D G B E\), 90 BPM, 4\/4/);
  assert.ok(txt.includes('[Intro]'));
  assert.ok(txt.includes('Am'));
  const e = lines.find((l) => l.startsWith('e|'));
  const B = lines.find((l) => l.startsWith('B|'));
  const G = lines.find((l) => l.startsWith('G|'));
  const E = lines.find((l) => l.startsWith('E|'));
  assert.ok(e.startsWith('e|-0'), e);
  assert.ok(B.includes('1h') && B.includes('3'), B);
  assert.ok(G.includes('12~'), G);
  assert.ok(E.includes('x'), E);
  assert.ok(txt.includes('PM'));
  // all string lines in a block have the same length
  const tabLines = lines.filter((l) => /^[eBGDAE]\|/.test(l));
  assert.equal(new Set(tabLines.map((l) => l.length)).size, 1);
  // Chord label sits above the first beat
  const amLine = lines.find((l) => l.includes('Am'));
  assert.equal(amLine.indexOf('Am'), e.indexOf('0'));
});

test('text tab has a dot over staccato notes', () => {
  const s = quarters([{ string: 1, fret: 12, staccato: true }], [{ string: 1, fret: 5 }], [{ string: 5, fret: 3, staccato: true }]);
  s.measures[0].beats[0].strum = 'down';
  const lines = songToText(s, { header: false }).split('\n');
  const above = lines[lines.findIndex((l) => l.startsWith('e|')) - 1];
  const column = (string, fret) => lines.find((l) => l.startsWith(string)).indexOf(fret);
  assert.deepEqual([...above].flatMap((c, i) => (c === ' ' ? [] : [[c, i]])), [['.', column('B|', '12')], ['.', column('E|', '3')]]);
  assert.ok(!songToText(quarters([{ string: 1, fret: 5 }]), { header: false }).includes('.'));
});

test('text tab wraps long songs', () => {
  const s = createSong({ measures: 12 });
  for (const m of s.measures) m.beats = Array.from({ length: 8 }, () => ({ ...createBeat(8), notes: [{ string: 0, fret: 10 }] }));
  const txt = songToText(s, { header: false });
  const eLines = txt.split('\n').filter((l) => l.startsWith('e|'));
  assert.ok(eLines.length > 2);
  assert.ok(eLines.every((l) => l.length <= 80), 'lines fit in 80 columns');
});

test('ukulele example builds', () => {
  const s = createSong({ instrument: 'ukulele' });
  assert.equal(s.tuning.length, 4);
  s.measures[0] = createMeasure(8);
  const txt = songToText(s, { header: false });
  assert.deepEqual(txt.split('\n').filter(Boolean).map((l) => l[0]), ['A', 'E', 'C', 'G']);
});
