// The song as On Stage and Retro draw it, the colours of a song, and how Retro cuts a song into lines.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createBeat, createMeasure, createSong, normalizeSong } from '../../js/core/model.js';
import { buildTimeline } from '../../js/core/timing.js';
import { beatAt, bendHeight, bendTop, feelAt, lastAt, legatoLetter, playScore, rise, slideFret, swing, unroll, unrollSpans } from '../../js/looks/score.js';
import { PALETTES, paletteKey } from '../../js/looks/palettes.js';
import { crowded, symbols } from '../symbols.mjs';

// The themes draw on a canvas. These tests only look at what goes where, so an empty stand-in will do.
globalThis.document = { createElement: () => ({ getContext: () => ({ canvas: {} }) }) };
globalThis.Path2D = class {};
const { Screen } = await import('../../js/looks/retro-lcd.js');
const { Strings } = await import('../../js/looks/stage-strings.js');

const dir = new URL('../../examples/', import.meta.url);
const every = normalizeSong(symbols());
const examples = [...readdirSync(dir).filter((f) => f.endsWith('.tablab')).map((f) => normalizeSong(JSON.parse(readFileSync(new URL(f, dir))))), every];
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
    const written = song.measures.flatMap((m) => m.beats).reduce((n, b) => n + b.notes.filter((x) => !x.tie).length, 0);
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

test('palm mutes, rests, bar numbers and time signatures are there for the themes to draw', () => {
  const score = scoreOf(every);
  assert.deepEqual(score.bars.map((b) => b.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(score.bars.filter((b) => b.ts).map((b) => `${b.n}: ${b.ts.join('/')}`), ['1: 4/4', '8: 3/4', '9: 6/8', '10: 12/8', '11: 4/4']);
  // One stretch for beats that follow each other, also over a bar line.
  assert.deepEqual(score.mutes.slice(0, 4).map(({ t, d }) => [t, d]), [[0, 3], [4, 0.5], [5, 0.5], [6.5, 2.5]]);
  const muted = score.groups.filter((q) => q.notes[0].muted);
  assert.ok(muted.every((q) => score.mutes.some((m) => q.t > m.t - 1e-6 && q.t + q.d < m.t + m.d + 1e-6)), 'every muted beat is in a stretch');
  near(score.mutes.reduce((sum, m) => sum + m.d, 0), muted.reduce((sum, q) => sum + q.d, 0), 'nothing else is');
  // Rests of every length, and together with the notes they fill the song.
  assert.deepEqual([...new Set(score.rests.map((r) => r.duration + (r.dotted ? '.' : '')))].sort(), ['1', '16', '2', '2.', '32', '4', '8']);
  const held = every.measures.at(-1).beats[0];
  assert.ok(held.notes.every((n) => n.tie));
  near([...score.rests, ...score.groups].reduce((sum, x) => sum + x.d, 0) + 4, score.length, 'beats without the bar that is held');
});

test('a staccato beat has one dot, and its notes are shown as long as they sound', () => {
  const score = scoreOf(every);
  const from = score.bars[12].t;
  assert.deepEqual(score.dots.map((dot) => [dot.t - from, dot.s]), [[0, 2], [0.5, 2], [1, 0], [1.5, 0], [2, 5], [3, 0]]);
  for (const dot of score.dots) {
    const q = score.groups.find((g) => Math.abs(g.t - dot.t) < 1e-6);
    assert.ok(q.notes.includes(dot.n) && dot.n.s === dot.s, 'the dot is over a note');
    near(dot.n.d, q.d / 2, 'half as long');
  }
  const [long, short] = score.groups.find((g) => Math.abs(g.t - from - 2) < 1e-6).notes;
  near(long.d, short.d * 2, 'the note over it is not cut short');
  // A dot on a beat that only holds the note is over nothing that is picked there.
  const song = createSong({ measures: 1 });
  song.measures[0].beats = [{ string: 2, fret: 5 }, { string: 2, fret: 5, tie: true, staccato: true }].map((n) => ({ ...createBeat(4), notes: [n] }));
  const held = scoreOf(normalizeSong(song));
  assert.deepEqual(held.dots, [{ t: 1, d: 1, s: 2, n: null }]);
  assert.equal(held.groups.length, 1);
  near(held.groups[0].notes[0].d, 1.5, 'let go half way through the second beat');
});

test('a stretch is cut at the edges of a loop, and comes round again', () => {
  const list = [{ t: 0, d: 3 }, { t: 5, d: 2 }];
  assert.deepEqual(unrollSpans(list, 1, 6), [[1, 3], [5, 7]]);
  assert.deepEqual(unrollSpans(list, 4, 4.5), []);
  assert.deepEqual(unrollSpans(list, 2, 10, [2, 6]), [[2, 3], [5, 6], [6, 7], [9, 10]]);
  assert.deepEqual(unrollSpans(list, 5.5, 8, [2, 6]), [[5.5, 6], [6, 7]]);
});

test('the size of a bend is written where the bend gets to its top', () => {
  for (const n of [{ bend: 2 }, { bend: 0.5 }, { bend: 2, prebend: true }, { bend: 1, release: true }]) {
    for (const sec of [0.12, 0.5, 2]) near(rise(n, bendTop(n, sec), sec), bendHeight(n), 'its height');
  }
  assert.ok(bendHeight({ bend: 0.5 }) < bendHeight({ bend: 1 }) && bendHeight({ bend: 1 }) < bendHeight({ bend: 2 }));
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

test('hammer-ons, pull-offs and slides are told apart, as in written tab', () => {
  const song = createSong({ measures: 1 });
  const notes = [
    { string: 1, fret: 5, hammer: true }, // hammer-on to 7
    { string: 1, fret: 7, hammer: true }, // pull-off to 5
    { string: 1, fret: 5, slide: true }, // slide up to 9
    { string: 1, fret: 9, slide: true }, // slide down to 4
    { string: 1, fret: 4 },
    { string: 1, fret: 12, slide: true }, // slide out
  ];
  song.measures[0].beats = notes.map((n) => ({ ...createBeat(8), notes: [n] }));
  song.measures[0].beats.push(createBeat(4));
  const [h, p, up, down, last, out] = playScore(normalizeSong(song), buildTimeline(normalizeSong(song))).by[1];
  assert.equal(legatoLetter(h), 'H');
  assert.equal(legatoLetter(p), 'P');
  assert.ok(h.hammer && !h.pull && p.hammer && p.pull);
  assert.ok(p.soft && up.soft && !h.soft, 'notes reached without picking');
  assert.deepEqual([up.to, up.toFret, down.to, down.toFret, out.to, out.toFret], [1, 9, -1, 4, -1, null]);
  assert.ok(!last.to && !last.hammer);
  // A slide moves along the string, never across it like a bend.
  for (const u of [0, 0.3, 0.6, 0.9, 1]) assert.equal(rise(up, u, 1), 0);
  // Its number counts the frets it passes, and arrives at the next note's fret.
  const frets = [0, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((u) => slideFret(up, u));
  assert.equal(frets[0], 5);
  assert.equal(frets.at(-1), 9);
  for (let i = 1; i < frets.length; i++) assert.ok(frets[i] >= frets[i - 1] && frets[i] - frets[i - 1] <= 2, frets.join(' '));
  assert.equal(slideFret(down, 1), 4);
  assert.equal(slideFret(out, 1), 7, 'a slide out falls five frets, as it sounds');
  assert.equal(slideFret(h, 0.8), 5, 'only slides count');
});

const CROWDS = ['guitar', 'ukulele'].flatMap((instrument) => [[instrument, false], [instrument, true]]);

test('Retro: signs, chord names and staccato dots never cover each other', () => {
  /** The screen, keeping track of which text or dot every dot of it belongs to. */
  class Paper extends Screen {
    fit(width, height, dpr, p) {
      this.W = Math.floor((width * dpr) / p);
      this.H = Math.floor((height * dpr) / p);
    }

    each(x, y, w, h, fn) {
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) fn(`${Math.round(x) + i} ${Math.round(y) + j}`);
    }

    px(x, y, w = 1, h = 1) {
      const sign = this.sign || (w === 3 && h === 3 ? this.add('dot') : null);
      this.each(x, y, w, h, (at) => {
        this.dark.set(at, sign);
        sign?.dots.push(at);
      });
    }

    off(x, y, w = 1, h = 1) {
      this.each(x, y, w, h, (at) => this.dark.delete(at));
    }

    text(text, x, y, a, cut) {
      this.sign = this.add(text);
      super.text(text, x, y, a, cut);
      this.sign = null;
    }

    add(name) {
      this.drawn.push({ name, dots: [] });
      return this.drawn.at(-1);
    }
  }
  const shown = new Set();
  for (const [instrument, short] of CROWDS) {
    const score = scoreOf(normalizeSong(crowded(instrument, short)));
    for (const [w, h] of [[1010, 780], [760, 512], [662, 502], [560, 330], [430, 210], [350, 300]]) {
      const screen = Object.create(Paper.prototype);
      screen.layout(w, h, 2, score);
      screen._cut(null);
      screen.on = 0;
      screen.lines.forEach((line, i) => {
        Object.assign(screen, { rows: [i], dark: new Map(), drawn: [], sign: null });
        screen._line(0, 1, { t: line.t0, live: false, loop: null, rate: 1.5, from: 0, now: 0 });
        for (const { name, dots } of screen.drawn) {
          shown.add(name);
          const whole = dots.every((at) => screen.dark.get(at)?.name === name);
          assert.ok(whole, `${name} is covered in line ${i + 1} at ${w} by ${h}, ${instrument}${short ? ', staccato' : ''}`);
        }
      });
    }
  }
  for (const name of ['dot', 'full', '½', '¼', 'H', 'P', 'Am', 'Dm7', 'Fmaj7']) assert.ok(shown.has(name), `${name} is shown`);
});

test('On Stage: signs, chord names and staccato dots never cover each other, at any moment of the song', () => {
  const room = { line: '#fff', disc: '#fff', num: '#000' };
  const signs = new Set(['H', 'P', 'full', '½', '¼']);
  const shown = new Set();
  for (const [instrument, short] of CROWDS) {
    const score = scoreOf(normalizeSong(crowded(instrument, short)));
    const names = new Set(score.labels.map((l) => l.text));
    for (const [w, h, head] of [[1280, 684, 70], [1440, 700, 70], [390, 480, 60], [844, 300, 40]]) {
      let boxes = [];
      let box = null;
      // Remembers the badge that is being drawn until its text comes, then what it says and where it is.
      const pen = {
        globalAlpha: 1,
        font: '',
        measureText: (text) => ({ width: String(text).length * parseFloat(pen.font.match(/([\d.]+)px/)[1]) * 0.45 }),
        roundRect: (x, y, width, height) => (box = [x, y, x + width, y + height]),
        add: (name, at) => pen.globalAlpha > 0.4 && boxes.push({ name, box: at }), // what fades makes way for the next
        arc: (x, y, r) => pen.add('dot', [x - r, y - r, x + r, y + r]),
        fillText(text, x, y) {
          const [half, high] = [pen.measureText(text).width / 2, parseFloat(pen.font.match(/([\d.]+)px/)[1]) * 0.36];
          if (names.has(text)) pen.add(text, [x - half, y - high, x + half, y + high]);
          else if (signs.has(text)) pen.add(text, box);
        },
      };
      const g = new Proxy(pen, { get: (o, key) => (key in o ? o[key] : () => {}) });
      const strings = new Strings();
      strings.layout(w, h, { head }, score);
      Object.assign(strings, { end: w, spotFor: room });
      for (let t = 0; t < score.length; t += 0.03) {
        if (score.groups.some((q) => t >= q.t && t < q.t + 0.3)) continue; // a note swells for a moment when it is struck
        boxes = [];
        strings.draw(g, { room, score, calm: false, time: t * 700, t, live: true, loop: null, rate: 1.5, from: 0 });
        for (const { name } of boxes) shown.add(name);
        for (const [i, a] of boxes.entries()) {
          for (const b of boxes.slice(i + 1)) {
            const apart = Math.max(a.box[0] - b.box[2], b.box[0] - a.box[2], a.box[1] - b.box[3], b.box[1] - a.box[3]);
            assert.ok(apart > -2, `${a.name} and ${b.name} overlap by ${(-apart).toFixed(1)} px at ${t.toFixed(2)}, ${w} by ${h}, ${instrument}${short ? ', staccato' : ''}`);
          }
        }
      }
    }
  }
  for (const name of ['dot', 'Am', 'Dm7', 'Fmaj7', ...signs]) assert.ok(shown.has(name), `${name} is shown`);
});
