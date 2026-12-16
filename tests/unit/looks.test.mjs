// The song as On Stage and Retro draw it, the colours of a song, and how Retro cuts a song into lines.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createBeat, createMeasure, createSong, normalizeSong } from '../../js/core/model.js';
import { buildTimeline } from '../../js/core/timing.js';
import { beatAt, feelAt, lastAt, playScore, swing, unroll } from '../../js/looks/score.js';
import { PALETTES, paletteKey } from '../../js/looks/palettes.js';

// The screen draws on a canvas. Cutting a song into lines does not need one, so an empty stand-in will do.
globalThis.document = { createElement: () => ({ getContext: () => ({ canvas: {} }) }) };
const { Screen } = await import('../../js/looks/retro-lcd.js');

const dir = new URL('../../examples/', import.meta.url);
const examples = readdirSync(dir).filter((f) => f.endsWith('.tablab')).map((f) => normalizeSong(JSON.parse(readFileSync(new URL(f, dir)))));
const scoreOf = (song) => playScore(song, buildTimeline(song));
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message || 'near'}: ${a} and ${b}`);

/** One bar of every time signature, filled with eighth or sixteenth notes. */
function mixedSong(duration = 8, fret = 12) {
  const song = createSong();
  song.measures = [[4, 4], [3, 4], [6, 8], [7, 8], [4, 4]].map(([n, d]) => {
    const beats = Array.from({ length: (n * duration) / d }, (_, i) => ({ ...createBeat(duration), notes: [{ string: i % 6, fret }] }));
    return { ...createMeasure(), timeSignature: [n, d], beats };
  });
  return normalizeSong(song);
}

test('every note of a song is drawn, in order, and nothing is longer than the song', () => {
  for (const song of [...examples, mixedSong()]) {
    const score = scoreOf(song);
    const written = song.measures.flatMap((m) => m.beats).reduce((n, b) => n + b.notes.length, 0);
    assert.equal(score.groups.reduce((n, q) => n + q.notes.length, 0), written, song.title);
    assert.equal(score.by.flat().length, written);
    for (const list of [score.groups, score.labels, ...score.by]) for (let i = 1; i < list.length; i++) assert.ok(list[i].t >= list[i - 1].t);
    const end = score.bars.at(-1);
    near(end.t + end.d, score.length, 'length');
  }
});

test('beats are counted across time signatures without a jump', () => {
  const score = scoreOf(mixedSong());
  assert.deepEqual(score.bars.map((b) => b.beat), [0, 4, 7, 9, 16]); // 6/8 is two beats, 7/8 is seven
  for (const bar of score.bars.slice(1)) assert.ok(Math.abs(beatAt(score, bar.t - 1e-5) - beatAt(score, bar.t)) < 1e-4);
});

test('a loop is written out again and again, and nothing outside it shows up', () => {
  const list = [0, 1, 2, 3, 4, 5].map((t) => ({ t }));
  assert.deepEqual(unroll(list, 1, 4).map(([x, t]) => [x.t, t]), [[1, 1], [2, 2], [3, 3]]);
  assert.deepEqual(unroll(list, 3, 8, [2, 4]).map(([x, t]) => [x.t, t]), [[3, 3], [2, 4], [3, 5], [2, 6], [3, 7]]);
  assert.equal(lastAt(list, -1), -1);
  assert.equal(lastAt(list, 2.5), 2);
  assert.equal(lastAt([], 3), -1);
});

test('strings swing after a note and come to rest', () => {
  const notes = [{ t: 0, d: 1 }];
  assert.ok(swing(notes, 0.1, 2) > 0.5);
  assert.equal(swing(notes, 30, 2), 0);
  assert.equal(swing(notes, -1, 2), 0);
});

test('an empty song can be shown too', () => {
  const score = scoreOf(normalizeSong(createSong()));
  assert.ok(score.bars.length >= 1);
  assert.equal(score.groups.length, 0);
  assert.ok(feelAt(score, 0) > 0);
});

test('a song keeps its colours, and a choice wins only when it exists', () => {
  const song = { title: 'My song' };
  assert.equal(paletteKey(song), paletteKey({ title: 'My song' }));
  assert.equal(paletteKey(song, 'blue'), 'blue');
  for (const odd of ['purple', 'constructor', '__proto__', 7, {}, null]) assert.ok(Object.hasOwn(PALETTES, paletteKey(song, odd)));
  for (const title of ['', 'constructor', 'गीत', '🎸']) assert.ok(Object.hasOwn(PALETTES, paletteKey({ title })));
});

test('Retro cuts every song into lines that join up and fit the screen', () => {
  const loops = (score) => [null, [score.bars[0].t, score.bars[0].t + score.bars[0].d], [score.bars[1].t + 1, score.bars[2].t + 1]];
  for (const song of [...examples, mixedSong(), mixedSong(16), mixedSong(32)]) {
    for (const [w, h] of [[900, 620], [700, 420], [330, 250], [240, 170]]) {
      const score = scoreOf(song);
      const screen = Object.create(Screen.prototype);
      screen.fit = (width, height, dpr, p) => Object.assign(screen, { W: Math.floor((width * dpr) / p), H: Math.floor((height * dpr) / p) });
      screen.layout(w, h, 2, score);
      for (const loop of loops(score)) {
        screen._cut(loop);
        const { lines } = screen;
        const what = `${song.title} at ${w}`;
        near(lines[0].t0, 0, what);
        near(lines.at(-1).t1, score.length, what);
        for (let i = 1; i < lines.length; i++) near(lines[i].t0, lines[i - 1].t1, what);
        for (const edge of loop || []) assert.ok(lines.some((u) => Math.abs(u.t0 - edge) < 1e-6 || Math.abs(u.t1 - edge) < 1e-6), `${what}: the loop starts and ends with a line`);
        for (const u of lines) assert.ok((u.t1 - u.t0) * u.scale <= screen.x1 - screen.x0 + 1e-6, `${what}: the line fits the screen`);
      }
    }
  }
});
