import test from 'node:test';
import assert from 'node:assert/strict';
import { bendLabel, bendSteps, bendTimes, isBend } from '../../js/core/bends.js';
import { createSong, normalizeSong } from '../../js/core/model.js';
import { buildEvents, buildTimeline } from '../../js/core/timing.js';
import { songToText } from '../../js/core/textTab.js';
import { layoutScore, renderSystem } from '../../js/ui/render.js';
import { playScore, rise } from '../../js/looks/score.js';

const q = (...notes) => ({ duration: 4, dotted: false, triplet: false, notes });
const songOf = (...beats) => normalizeSong({ ...createSong(), measures: [{ beats }] });

test('bend sizes read the way tab writes them', () => {
  assert.deepEqual([0.5, 1, 1.5, 2, 2.5, 3, 4].map(bendSteps), ['¼', '½', '¾', '1', '1¼', '1½', '2']);
  assert.equal(bendLabel(2), 'full');
  assert.deepEqual([0.5, 6, 0, -1, 6.5, 0.3, '2', NaN].map(isBend), [true, true, false, false, false, false, false, false]);
});

test('a song keeps quarter bends and releases, and drops a release without a bend', () => {
  const song = songOf(q({ string: 1, fret: 7, bend: 0.5, release: true }), q({ string: 1, fret: 7, release: true, prebend: true }));
  assert.deepEqual(song.measures[0].beats[0].notes[0], { string: 1, fret: 7, bend: 0.5, release: true });
  assert.deepEqual(song.measures[0].beats[1].notes[0], { string: 1, fret: 7 });
});

test('a release comes after the bend, and before a slide starts', () => {
  for (const dur of [0.1, 0.25, 0.5, 1, 4]) {
    for (const slides of [false, true]) {
      const { up, down } = bendTimes(dur, slides);
      assert.ok(up[0] < up[1] && up[1] <= down[0] && down[0] < down[1], `${dur} ${slides}`);
      if (dur >= 0.25) assert.ok(down[1] <= dur * (slides ? 0.5 : 0.9), `${dur} ${slides}`);
    }
  }
});

test('bends are written out, drawn and played with their release', () => {
  const song = songOf(
    q({ string: 1, fret: 7, bend: 2, release: true }),
    q({ string: 1, fret: 7, bend: 0.5 }),
    q({ string: 1, fret: 7, bend: 2, prebend: true, release: true }),
    q({ string: 1, fret: 7, bend: 1, prebend: true }),
  );
  assert.match(songToText(song), /B\|-7b9r7-+7b¼-+7pb9r7-+7pb8-/);
  const timeline = buildTimeline(song);
  const layout = layoutScore(song, timeline, 700);
  const svg = renderSystem(song, timeline, layout, layout.systems[0]);
  assert.equal(svg.split('class="tl-arrow"').length - 1, 6, 'four arrows up and two down');
  for (const label of ['full', '¼', '½']) assert.ok(svg.includes(`>${label}</text>`), label);
  const notes = buildEvents(song, timeline).filter((e) => e.kind === 'beat').map((e) => e.notes[0]);
  assert.deepEqual(notes.map((n) => [n.bend, !!n.prebend, !!n.release]), [[2, false, true], [0.5, false, false], [2, true, true], [1, true, false]]);
  const [a, b, c] = playScore(song, timeline).groups.map((g) => g.notes[0]);
  assert.ok(rise(a, 0, 1) === 0 && rise(a, 0.5, 1) > 0.7 && rise(a, 1, 1) === 0, 'up and back down');
  assert.ok(rise(b, 1, 1) > 0.1, 'a bend without a release stays up');
  assert.ok(rise(c, 0, 1) > 0.7 && rise(c, 1, 1) === 0, 'starts bent, ends where it belongs');
});

test('a held note rings on instead of being picked again', () => {
  const song = songOf(q({ string: 2, fret: 5 }), q({ string: 2, fret: 5, tie: true }, { string: 0, fret: 0 }), q({ string: 2, fret: 7, tie: true }));
  const timeline = buildTimeline(song);
  const beats = buildEvents(song, timeline).filter((e) => e.kind === 'beat');
  assert.deepEqual(beats.map((e) => e.notes.map((n) => [n.string, n.ticks])), [[[2, 1920]], [[0, 960]], [[2, 960]]], 'another fret is a new note');
  assert.match(songToText(song), /G\|-5-+7-/);
  const score = playScore(song, timeline);
  assert.deepEqual(score.by[2].map((n) => [n.t, n.d]), [[0, 2], [2, 1]]);
  const layout = layoutScore(song, timeline, 700);
  assert.equal(renderSystem(song, timeline, layout, layout.systems[0]).split('class="tl-slur"').length - 1, 1);
});
