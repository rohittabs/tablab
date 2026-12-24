import test from 'node:test';
import assert from 'node:assert/strict';
import { TPQ } from '../../js/core/constants.js';
import { describeLost, readGuitarPro, songFromTrack, tabTracks } from '../../js/core/guitarPro.js';
import { buildEvents, buildTimeline } from '../../js/core/timing.js';
import { everyFile, loadAlphaTab, newFile } from '../guitarpro-files.mjs';

const alphaTab = loadAlphaTab();
alphaTab.Logger.logLevel = alphaTab.LogLevel.None;

function open(bytes, track = 0) {
  const { score, order, sync } = readGuitarPro(alphaTab, bytes);
  return songFromTrack(score, tabTracks(score)[track], { order, sync, title: 'from the file name' });
}
const tex = (text) => open(newFile(alphaTab, text));
const beats = (song) => song.measures.flatMap((m) => m.beats);
const lengths = (song) => beats(song).map((b) => b.duration + (b.dotted ? '.' : '') + (b.triplet ? 't' : ''));
const frets = (song) => beats(song).map((b) => b.notes.map((n) => (n.tie ? '-' : '') + n.fret).join('+'));

/** Every bar is as long as its time signature says. */
function full(song) {
  buildTimeline(song).measures.forEach((m, i) => assert.equal(m.content, m.capacity, `bar ${i + 1}`));
}

test('every version from Guitar Pro 3 to 8 opens, with quarter bends, releases and staccato', () => {
  for (const [name, bytes] of everyFile(alphaTab)) {
    const { song, lost } = open(bytes);
    assert.equal(song.title, 'Four Notes', name);
    assert.equal(song.artist, 'TabLab', name);
    assert.equal(song.tempo, 90, name);
    assert.deepEqual(song.tuning, [64, 59, 55, 50, 45, 40], name);
    assert.deepEqual(beats(song).map((b) => b.notes[0]), [
      { string: 1, fret: 7, bend: 0.5 },
      { string: 1, fret: 7, bend: 2, release: true },
      { string: 1, fret: 5, hammer: true },
      { string: 1, fret: 7, ...(name.endsWith('.gp3') ? {} : { staccato: true }) },
    ], name);
    assert.equal(describeLost(lost), '', name);
    full(song);
  }
});

test('a file that is not from Guitar Pro is refused', () => {
  for (const bytes of [new Uint8Array(), new Uint8Array(500).fill(65), everyFile(alphaTab)[2][1].slice(0, 900)]) assert.throws(() => open(bytes));
});

test('repeats and endings are written out', () => {
  const { song } = tex('. \\ro 1.1*4 | \\ae 1 2.1*4 | \\rc 2 \\ae 2 3.1*4 | 4.1*4');
  assert.deepEqual(song.measures.map((m) => m.beats[0].notes[0].fret), [1, 2, 1, 3, 4]);
});

test('held notes ring on, also through beats that do not show them', () => {
  const { song } = tex('. 5.3.2 -.3.4 (-.3 0.1).4');
  assert.deepEqual(frets(song), ['5', '-5', '0+-5']);
  const played = buildEvents(song, buildTimeline(song)).filter((e) => e.kind === 'beat').map((e) => e.notes.length);
  assert.deepEqual(played, [1, 0, 1]);
});

test('staccato comes along for each note, and a dot on a held note only lets go of it sooner', () => {
  const short = (song) => beats(song).map((b) => b.notes.filter((n) => n.staccato).map((n) => n.string).join('+'));
  const lasts = (song) => buildEvents(song, buildTimeline(song)).filter((e) => e.kind === 'beat').map((e) => e.notes.map((n) => n.ticks / TPQ).join('+'));
  const { song } = tex('. (3.1{st} 5.2{st}).4 3.1{st}.4 5.3.4 -.3{st}.4');
  assert.deepEqual(short(song), ['0+1', '0', '', '2']);
  assert.deepEqual(lasts(song), ['0.5+0.5', '0.5', '1.5', '']);
  const voices = tex('. \\voice 3.6{st}.2 r.2 \\voice 0.1.4 1.1.4 3.1.2').song;
  assert.deepEqual(short(voices), ['5', '', '']);
  assert.deepEqual(lasts(voices), ['1+1', '1', '2'], 'the bass is half as long as it was written, though the melody splits it');
});

test('lengths TabLab does not have are split or rounded, and every bar stays full', () => {
  assert.deepEqual(lengths(tex('. 1.1.4{dd} 2.1.16 3.1.2').song), ['4.', '16', '16', '2']);
  const fives = tex('. 1.1.16{tu 5} 2.1.16{tu 5} 3.1.16{tu 5} 4.1.16{tu 5} 5.1.16{tu 5} 6.1.4 7.1.2');
  full(fives.song);
  assert.deepEqual(frets(fives.song), ['1', '2', '3', '4', '5', '6', '7']);
  assert.match(describeLost(fives.lost), /rounded/);
  const { song } = tex('. 1.1.8{tu 3} 2.1.8{tu 3} 3.1.8{tu 3} 4.1.64 5.1.64 6.1.32 r.8{d} r.2');
  assert.deepEqual(lengths(song), ['8t', '8t', '8t', '64', '64', '32', '8.', '2']);
});

test('two voices become one line: the bass rings on under the melody', () => {
  const { song } = tex('. \\voice 3.6.1 \\voice 0.1.4 1.1.4 3.1.2');
  full(song);
  assert.deepEqual(frets(song), ['0+3', '1+-3', '3+-3']);
});

test('time signatures, sections, chords, strums and the other marks come along', () => {
  const { song } = tex('\\capo 2 . \\ts 3 4 \\section "Verse" (0.1 2.2).4{ch "Am" bd} x.3{pm}.4 5.3{v}.4 | 12.1{nh}.4 5.3{sl}.4 7.3{g}.4 | \\ts 6 8 r.2{d}');
  assert.deepEqual([song.capo, song.timeSignature, song.measures[2].timeSignature], [2, [3, 4], [6, 8]]);
  assert.equal(song.measures[1].timeSignature, undefined, 'only where it changes');
  assert.equal(song.measures[0].section, 'Verse');
  const [chord, dead, shake, harmonic, slide, ghost] = beats(song);
  assert.deepEqual([chord.text, chord.strum], ['Am', 'down']);
  assert.deepEqual([dead.palmMute, dead.notes[0].dead], [true, true]);
  assert.deepEqual([shake.notes[0].vibrato, harmonic.notes[0].harmonic, slide.notes[0].slide, ghost.notes[0].ghost], [true, true, true, true]);
});

test('what TabLab cannot keep is said in words', () => {
  const { lost } = tex('. 1.1{gr} 2.1.2 3.1.2 | \\tempo 100 1.1.1');
  assert.equal(describeLost(lost), 'TabLab cannot keep tempo changes or grace notes, so the tab differs there.');
});

test('tracks: bass and ukulele open, drums are not offered', () => {
  const text = '\\title "Band" \\track "Lead" 1.1.1 \\track "Bass" \\tuning (g2 d2 a1 e1) 1.1.1 \\track "Uke" \\tuning (a4 e4 c4 g4) 1.1.1 \\track "Drums" \\instrument percussion \\articulation (defaults) KickHit.1';
  const bytes = newFile(alphaTab, text);
  const { score } = readGuitarPro(alphaTab, bytes);
  assert.deepEqual(tabTracks(score).map((t) => [t.name, t.tuning.length, t.notes]), [['Lead', 6, 1], ['Bass', 4, 1], ['Uke', 4, 1]]);
  assert.deepEqual([0, 1, 2].map((i) => open(bytes, i).song).map((s) => [s.title, s.instrument]), [['Band, Lead', 'guitar'], ['Band, Bass', 'guitar'], ['Band, Uke', 'ukulele']]);
});

test('the sound of a track comes from the instrument that Guitar Pro plays it with', () => {
  const programs = { 24: 'classical', 25: 'acoustic', 27: 'electric', 29: 'distortion', 30: 'distortion', 33: 'electric', 73: 'acoustic' };
  for (const [program, sound] of Object.entries(programs)) assert.equal(tex(`\\track "Lead" \\instrument ${program} \\tuning (e4 b3 g3 d3 a2 e2) 1.1.1`).song.sound, sound, `program ${program}`);
  assert.equal(tex('\\track "Uke" \\instrument 24 \\tuning (a4 e4 c4 g4) 1.1.1').song.sound, 'ukulele');
});

test('a recording inside a file has its own tempo, from the bars that were placed on it', () => {
  const at = (barIndex, seconds, barPosition = 0) => ({ barIndex, barOccurence: 0, barPosition, millisecondOffset: seconds * 1000 });
  const read = (text, sync) => {
    const { score, order } = readGuitarPro(alphaTab, newFile(alphaTab, text));
    return songFromTrack(score, tabTracks(score)[0], { order, sync, title: 'Placed' }).song;
  };
  // Written at 90 and recorded at 120, where a bar takes 2 seconds.
  const song = read('\\tempo 90 . 1.1.1 | 2.1.1 | 3.1.1 | 4.1.1', [at(0, 0.5), at(1, 2.5), at(1, 3.4, 0.5), at(3, 6.5)]);
  assert.equal(song.tempo, 90);
  assert.deepEqual(song.backingTrack.syncPoints, [{ measure: 1, time: 2.5 }, { measure: 3, time: 6.5 }]);
  assert.deepEqual([song.backingTrack.offset, song.backingTrack.tempo, song.backingTrack.tempoFrom], [0.5, 120, 'file']);
  // The song keeps the first tempo of a file, so what comes after a change does not count.
  const changes = read('\\tempo 90 . 1.1.1 | 2.1.1 | \\tempo 180 3.1.1 | 4.1.1', [at(0, 0.5), at(1, 2.5), at(2, 4.5), at(3, 5.5)]);
  assert.deepEqual([changes.tempo, changes.backingTrack.tempo], [90, 120]);
  // Without placed bars nobody knows, and TabLab listens to the recording.
  const { backingTrack } = read('\\tempo 90 . 1.1.1 | 2.1.1', []);
  assert.deepEqual([backingTrack.tempo, backingTrack.tempoFrom], [90, undefined]);
});
