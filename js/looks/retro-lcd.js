// Retro: the screen. Two lines of tab take turns, so the next line is always there before it is needed,
// and a guitar pick hops from note to note. The song runs along the bottom, one block for every bar.

import { bendLabel } from '../core/bends.js';
import { bendHeight, bendTop, clamp, lastAt, legatoLetter, rise, slideFret, swing } from './score.js';
import { Dots, numberWidth } from './retro-dots.js';
import { drawPick } from './retro-pick.js';
import { MUTE_WIDE, drawBarNumber, drawMuteWord, drawRest, drawStaccato, drawTime, restWidth, timeWidth } from './retro-signs.js';

const HEAD = 16; // dots for the line with the title
const FOOT = 13; // dots for the song along the bottom
const PAD = 7; // dots between the start of a line and its first note
const OVER = 14; // dots over the strings, for chord names and palm mutes
const STACCATO = 4; // and more under those, when there is staccato on the highest string
const UNDER = 13; // dots under them, for the beats and the strum arrows
const EPS = 1e-6;

/** How a note is written: normal notes big, the quieter ones in small letters. */
function face(n) {
  if (n.dead) return { text: 'x', wide: 7 };
  if (n.ghost) return { text: `(${n.f})`, small: true, wide: String(n.f).length * 6 + 11 };
  if (n.harmonic) return { text: `<${n.f}>`, small: true, wide: String(n.f).length * 6 + 11 };
  if (n.muted) return { text: n.text, small: true, wide: n.text.length * 6 - 1 };
  return { text: n.text, wide: numberWidth(n.text) };
}

/** How far H, P or the size of a bend reaches over the string of its note, with `sp` dots between two strings. */
const reach = (n, sp) => Math.max(n.hammer ? 17 : 0, n.bend ? Math.max(Math.round(bendHeight(n) * sp) + 10, n.dot ? 18 : 0) : 0);

export class Screen extends Dots {
  /** Fit the screen to w by h pixels. The dots are as big as they can be with two lines of tab in view. */
  layout(w, h, dpr, score) {
    this.score = score;
    const gaps = score.strings - 1;
    const most = gaps === 3 ? 18 : 15; // the most there is between two strings
    this.over = OVER + (score.dots.some((dot) => dot.s === 0) ? STACCATO : 0);
    // Chord names share their row with P.M., and move up when that, H, P or the size of a bend is in their way.
    const named = (from, to) => score.labels[lastAt(score.labels, to + 0.25)]?.t > from - 0.75;
    this.extra = score.mutes.some((m) => named(m.t, m.t + m.d)) ? 9 : 0;
    for (const n of score.groups.flatMap((q) => q.notes)) {
      const high = Math.max(...[9, 10, most].map((sp) => Math.min(reach(n, sp), this.over + 4) - n.s * sp)); // over the highest string
      if (high + 8 > this.over + this.extra && named(n.t, n.t + Math.min(n.d, 1))) this.extra = high + 8 - this.over;
    }
    const around = this.over + this.extra + UNDER;
    const close = gaps === 3 || this.extra ? 9 : 10; // the least there is between two strings
    const size = (rows) => Math.floor(Math.min(w / 120, h / (HEAD + FOOT + rows * (around + gaps * close))) * dpr);
    const rows = size(2) / dpr >= 1.25 ? 2 : 1;
    this.fit(w, h, dpr, Math.max(1, size(rows)));
    const high = Math.floor((this.H - HEAD - FOOT) / rows);
    const space = high - around;
    this.sp = clamp(Math.floor(space / gaps), 6, most); // between two strings
    if (this.sp > 10 && space - this.sp * gaps < 3) this.sp--; // some air under the title
    const left = Math.max(0, space - this.sp * gaps);
    const pad = left && Math.max(Math.min(3, left - 1), Math.floor(left / 2)); // over the first string; the rest goes below
    this.ry = Array.from({ length: rows }, (_, r) => HEAD + r * high + pad + this.extra + this.over); // the first string of each line
    this.x0 = score.names.some((name) => this.wide(name) > 5) ? 17 : 11;
    this.x1 = this.W - 3;
    for (const q of score.groups) for (const n of q.notes) n.face = face(n);
    const wide = (n) => (n.bend ? Math.max(n.face.wide, this.wide(bendLabel(n.bend))) : n.face.wide);
    this.items = [
      ...score.groups.map((q) => ({ t: q.t, wide: Math.max(...q.notes.map(wide)) })),
      ...score.rests.map((q) => ({ t: q.t, wide: restWidth(q) })),
    ].sort((a, b) => a.t - b.t);
    this.signs = score.bars.filter((bar) => bar.ts).map(({ t, ts }) => ({ t, ts, wide: timeWidth(ts) }));
    this.loopKey = '';
    this.lines = null;
    this.rows = [0, 1];
    this.on = 0;
  }

  // ---------------------------------------------------------------- which music goes on which line

  /** Dots a quarter note needs from a to b, so that no two numbers touch. */
  _need(a, b) {
    let most = 22;
    const look = (list, width, room, cap) => {
      for (let i = Math.max(0, lastAt(list, a - EPS * 3)); i < list.length && list[i].t < b - EPS; i++) {
        if (list[i].t < a - EPS) continue;
        const next = i + 1 < list.length && list[i + 1].t < b - EPS ? list[i + 1] : null;
        const gap = (next ? next.t : b) - list[i].t;
        most = Math.max(most, Math.min(cap, ((width(list[i]) + (next ? width(next) : 2)) / 2 + room) / gap));
      }
    };
    look(this.items, (q) => q.wide, 3, 400);
    look(this.score.labels, (l) => this.wide(l.text), 4, 60);
    return most;
  }

  /** Cut the song into lines. A line ends with a bar, or on a beat when the bar is too full for one line. */
  _cut(loop) {
    const { score } = this;
    // How many dots there are for the notes from a to b, next to the time signatures.
    const signs = (a, b) => this.signs.filter((sign) => sign.t > a - EPS && sign.t < b - EPS);
    const room = (a, b) => this.x1 - this.x0 - PAD - signs(a, b).reduce((w, sign) => w + sign.wide, 0);
    const edges = loop || []; // the loop starts and ends at the edge of a line
    const isEdge = (t) => edges.some((e) => Math.abs(e - t) < EPS);
    const lines = [];
    let line = null;
    for (const bar of score.bars) {
      const end = bar.t + bar.d;
      const cuts = [bar.t, ...edges.filter((e) => e > bar.t + EPS && e < end - EPS), end];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [a, b] = [cuts[i], cuts[i + 1]];
        const need = this._need(a, b);
        if (line && !isEdge(a) && (b - line.t0) * Math.max(line.need, need) <= room(line.t0, b)) {
          line.t1 = b;
          line.need = Math.max(line.need, need);
        } else if ((b - a) * need <= room(a, b)) lines.push((line = { t0: a, t1: b, need }));
        else {
          const beats = (b - a) / bar.unit;
          const step = Math.max(1, Math.ceil(beats / Math.ceil(((b - a) * need) / room(a, b)))) * bar.unit;
          for (let t = a; t < b - EPS; t += step) lines.push({ t0: t, t1: Math.min(b, t + step), need });
          line = null;
        }
      }
    }
    // Short lines keep about the same spacing as the others instead of stretching.
    const fill = (u) => room(u.t0, u.t1) / (u.t1 - u.t0);
    const usual = lines.map(fill).sort((a, b) => a - b)[Math.floor(lines.length / 2)];
    for (const u of lines) {
      u.signs = signs(u.t0, u.t1);
      u.scale = Math.min(fill(u), Math.max(u.need, usual * 1.5));
      u.tight = u.need > u.scale + 0.5; // still too full: smaller numbers
    }
    this.lines = lines;
  }

  /** Cut again when the loop changes. Returns true if it did. */
  _refresh(loop) {
    const key = loop ? loop.join() : 'none';
    if (this.lines && key === this.loopKey) return false;
    this.loopKey = key;
    this._cut(loop);
    return true;
  }

  _lineAt(t) {
    return Math.max(0, lastAt(this.lines.map((u) => ({ t: u.t0 })), t));
  }

  _after(i, loop) {
    if (loop && this.lines[i].t1 >= loop[1] - EPS) return this._lineAt(loop[0]);
    return i + 1 < this.lines.length ? i + 1 : -1;
  }

  _turn(t, loop, jump) {
    const i = this._lineAt(t);
    if (this.ry.length === 1) {
      this.rows = [i];
      this.on = 0;
      return;
    }
    const other = 1 - this.on;
    const round = t < this.lastT - EPS; // the loop has come round
    this.lastT = t;
    if (jump || (this.rows[this.on] !== i && this.rows[other] !== i)) {
      this.on = 0;
      this.rows = [i, this._after(i, loop)];
      return;
    }
    if (this.rows[this.on] !== i || (round && this.rows[other] === i)) this.on = other;
    const u = this.lines[i];
    const next = this._after(i, loop);
    if (this.rows[1 - this.on] !== next && (t - u.t0) / (u.t1 - u.t0) > 0.3) this.rows[1 - this.on] = next;
  }

  /** The dot where time t is on line u. What ends there (`end`) stops before a new time signature. */
  at(u, t, end = false) {
    const signs = u.signs.reduce((w, sign) => (sign.t < t + (end ? -EPS : EPS) ? w + sign.wide : w), 0);
    return this.x0 + PAD + (t - u.t0) * u.scale + signs;
  }

  /** The other way round: the time at dot x of line u. */
  when(u, x) {
    let along = x - this.x0 - PAD;
    for (const sign of u.signs) {
      const start = (sign.t - u.t0) * u.scale;
      if (along > start) along = Math.max(start, along - sign.wide);
    }
    return u.t0 + along / u.scale;
  }

  /** What is under a point in CSS pixels: { along } (0 to 1) on the strip of bars, { t, s } on a string, or null. */
  under(px, py) {
    if (!this.lines) return null;
    const [x, y] = this.dot(px, py);
    if (y > this.H - FOOT) return { along: clamp((x - 2) / (this.W - 4), 0, 0.9999) };
    for (const [r, y0] of this.ry.entries()) {
      const u = this.lines[this.rows[r]];
      const s = Math.round((y - y0) / this.sp);
      if (!u || s < 0 || s >= this.score.strings || x < this.x0 - 4) continue;
      return { s, t: clamp(this.when(u, x), u.t0, u.t1 - EPS) };
    }
    return null;
  }

  // ---------------------------------------------------------------- one line of tab

  _line(r, a, o) {
    const u = this.lines[this.rows[r]];
    if (!u) return;
    const { score, sp, x0 } = this;
    const { t, loop } = o;
    const live = o.live && r === this.on;
    const y0 = this.ry[r];
    const deep = sp * (score.strings - 1);
    const right = Math.min(this.x1, Math.round(this.at(u, u.t1, true)));
    const inLine = (x) => x.t >= u.t0 - EPS && x.t < u.t1 - EPS;
    score.names.forEach((name, s) => {
      this.text(name, 2, y0 + s * sp - 3, a * 0.62);
      for (let x = x0 + 1; x < right; x += 3) this.px(x, y0 + s * sp, 1, 1, a * 0.55);
    });

    // Bar lines with their numbers, new time signatures, the marks of the beats, and where the loop starts and ends.
    const first = Math.max(0, lastAt(score.bars, u.t0));
    for (let i = first; i < score.bars.length && score.bars[i].t < u.t1 - EPS; i++) {
      const bar = score.bars[i];
      if (bar.t >= u.t0 - EPS) {
        const starts = bar.t < u.t0 + EPS;
        const x = starts ? x0 - 1 : Math.round(this.at(u, bar.t, true)) - 6;
        this.px(x, y0, 1, deep + 1, a);
        drawBarNumber(this, bar.n, x, y0 - (starts ? 5 : 3), a * 0.62);
        if (bar.ts) drawTime(this, bar.ts, x + (starts ? 2 : 1), y0 + deep / 2, a);
      }
      if (i === score.bars.length - 1 && bar.t + bar.d <= u.t1 + EPS) this.px(right - 3, y0, 1, deep + 1, a);
      const half = bar.unit / 2;
      for (let k = 0; k * half < bar.d - EPS; k++) {
        const at = bar.t + k * half;
        if (at < u.t0 - EPS || at >= u.t1 - EPS || (k % 2 && half * u.scale < 9)) continue;
        this.px(this.at(u, at) - (k % 2 ? 0 : 1), y0 + deep + 8, k % 2 ? 1 : 2, k % 2 ? 1 : 2, a * (k % 2 ? 0.5 : 0.9));
      }
    }
    if (score.bars.some((bar) => Math.abs(bar.t + bar.d - u.t1) < EPS)) this.px(right, y0, 1, deep + 1, a);
    for (const [edge, x, dots] of loop ? [[loop[0] - u.t0, x0 - 1, 5], [loop[1] - u.t1, right - 2, -4]] : []) {
      if (Math.abs(edge) > EPS) continue;
      this.px(x, y0, 3, deep + 1);
      for (const k of [-1, 1]) this.px(x + dots, y0 + deep / 2 + k * 4 - 1, 2, 2);
    }

    this.above = []; // where H, P, P.M. and the sizes of bends are on this line
    for (let i = Math.max(0, lastAt(score.groups, u.t0 - EPS * 3)); i < score.groups.length && score.groups[i].t < u.t1 - EPS; i++) {
      for (const n of score.groups[i].notes) this._ring(u, n, y0 + n.s * sp, a, live, right, o);
    }
    for (const rest of score.rests.filter(inLine)) drawRest(this, rest, this.at(u, rest.t), y0 + deep / 2, a);
    for (const q of score.groups.filter(inLine)) {
      const x = Math.round(this.at(u, q.t));
      const on = live && q.t >= o.from - EPS && q.t <= t + EPS && t < q.t + q.d;
      // Room for all the numbers of a chord first, so none of them loses its edge to the next one.
      const numbers = q.notes.map((n) => this._room(n, x, y0 + n.s * sp, on, u.tight, on && n.to ? slideFret(n, clamp((t - q.t) / n.d, 0, 1)) : n.f));
      for (const write of numbers) write(a);
      if (q.strum) this._strum(q.strum, x, y0 + deep + 7, a);
    }
    for (const dot of score.dots.filter(inLine)) drawStaccato(this, this.at(u, dot.t), y0 + dot.s * sp - (sp < 12 ? 7 : 8), a);
    this._words(u, y0, deep, a, right);
  }

  /** The words around the strings: chord names and palm mutes over them, and the names of the parts where there is room. */
  _words(u, y0, deep, a, right) {
    const { score, x0, x1 } = this;
    const inLine = (x) => x.t >= u.t0 - EPS && x.t < u.t1 - EPS;
    const names = [];
    for (const l of score.labels.filter(inLine)) {
      const w = this.wide(l.text);
      const x = clamp(this.at(u, l.t) - w / 2, x0, Math.max(x0, x1 - w));
      const y = y0 - this.over - this.extra;
      this.off(x - 2, y, w + 4, 7);
      this.text(l.text, x, y, a);
      names.push([x, x + w]);
    }
    for (const m of score.mutes) {
      const [from, to] = [Math.max(m.t, u.t0), Math.min(m.t + m.d, u.t1)];
      if (to - from < EPS) continue;
      const x = Math.round(this.at(u, from)) - 3;
      const stop = Math.min(right, Math.round(this.at(u, to, true))) - 8; // before the next note
      const y = y0 - this.over;
      drawMuteWord(this, x, y, a);
      this.above.push({ x, w: Math.max(MUTE_WIDE, stop - x), y });
      if (stop < x + MUTE_WIDE + 4) continue; // over before the letters end
      for (let k = x + MUTE_WIDE + 2; k < stop; k += 5) this.px(k, y + 3, Math.min(3, stop - k), 1, a);
      if (m.t + m.d < u.t1 + EPS) this.px(stop, y + 1, 1, 5, a);
    }
    const strums = score.groups.filter((q) => q.strum && inLine(q)).map((q) => [this.at(u, q.t) - 3, this.at(u, q.t) + 3]);
    for (const mark of score.marks.filter(inLine)) {
      const w = this.wide(mark.name) + 4;
      const x = Math.round(this.at(u, mark.t)) - 3;
      const free = (list) => x + w < x1 && list.every(([p, q]) => x + w + 1 < p || x - 2 > q);
      const top = y0 - this.over - this.extra - 1;
      const signs = this.above.filter((sign) => sign.y < top + 9).map((sign) => [sign.x, sign.x + sign.w]);
      const y = free([...names, ...signs]) ? top : free(strums) ? y0 + deep + 5 : null;
      if (y === null) continue; // it is at the top of the screen when it plays
      this.off(x - 1, y, w + 2, 9);
      this.px(x, y, w, 9, a);
      this.text(mark.name, x + 2, y + 1, 1, true);
    }
  }

  /**
   * How long a note rings, and what it does: up for a bend, in waves for vibrato, a slash for a slide
   * and a bow with H or P for a hammer-on or pull-off, as in written tab.
   */
  _ring(u, n, y, a, live, right, o) {
    if (n.dead || n.muted || n.t + n.d <= u.t0 + EPS) return;
    const moves = n.bend || n.vibrato;
    const start = n.t < u.t0 - EPS ? this.x0 : Math.round(this.at(u, n.t));
    const leads = n.hammer || n.to;
    const stop = Math.min(right - 1, Math.round(this.at(u, n.t + n.d, !leads)) - (leads ? 0 : 9));
    if (stop - start < 8 && !moves) return;
    const sec = n.d / o.rate;
    const up = (x) => rise(n, clamp((this.when(u, x) - n.t) / n.d, 0, 1), sec) * this.sp;
    const sounding = live && n.t >= o.from - EPS && n.t <= o.t && o.t < n.t + n.d;
    const swings = sounding && !o.calm ? swing(this.score.by[n.s], o.t, o.rate) * 2.6 : 0;
    const turn = Math.floor(o.now * 0.045) % 2 ? Math.PI : 0;
    for (let x = start; x <= stop; x++) {
      const wave = swings > 0.5 ? Math.sin((x - start) * 0.55 + turn) * swings * Math.min(1, (x - start) / 12) : 0;
      if (moves || wave) this.off(x, y);
      this.px(x, y - (moves ? up(x) + 1 : 0) + wave, 1, moves ? 2 : 1, a);
    }
    let after = -Infinity; // the end of the size of a bend
    if (n.bend) {
      for (let k = 0; k < 4; k++) this.px(stop + 1 - k, Math.round(y - up(stop)) - k - 1, 1, 2 * k + 2, a);
      after = this._bend(u, n, y, a, sec);
    }
    const next = Math.round(this.at(u, n.t + n.d)); // where the note it leads to is written
    if (n.hammer) { // a bow to the note it leads to, with H or P on top unless the size of a bend is there
      const w = next - start;
      for (let i = 2; i < w - 1; i++) this.px(start + i, y - 6 - Math.round(Math.sin((Math.PI * (i - 1)) / (w - 2)) * 4), 1, 1, a);
      const cx = Math.round(start + w / 2);
      if (cx < right && cx - 5 > after) {
        this.off(cx - 4, y - 18, 9, 9);
        this.text(legatoLetter(n), cx - 2, y - 17, a);
        this.above.push({ x: cx - 4, w: 8, y: y - 18 });
      }
    }
    if (n.to) { // a slash across the string, rising for a slide up, falling for a slide down
      const own = numberWidth(n.dead ? 'x' : String(n.f)) / 2;
      const cx = Math.round(n.toFret === null ? Math.min(stop - 3, start + own + 6) : (start + own + next - 4) / 2);
      if (cx < right - 2) {
        this.off(cx - 3, y - 5, 7, 11);
        for (let k = -4; k <= 4; k++) this.px(cx + Math.round(k * 0.5), y - n.to * k, 2, 1, a);
      }
    }
  }

  /** How far a bend goes, as tab writes it (full, 1/2), over its path where the string gets there. Returns where it ends. */
  _bend(u, n, y, a, sec) {
    const top = n.t + bendTop(n, sec) * n.d;
    if (top < u.t0 - EPS || top > u.t1) return -Infinity;
    const text = bendLabel(n.bend);
    const w = this.wide(text);
    const x = clamp(this.at(u, top) - w / 2, this.x0, this.x1 - w);
    const line = this.ry.findLast((y0) => y0 <= y);
    const over = Math.max(line - this.over - 4, y - reach(n, this.sp));
    this.off(x - 1, over, w + 2, 8);
    this.text(text, x, over, a);
    this.above.push({ x, w, y: over });
    return x + w;
  }

  /**
   * Make room for a fret number, and return how to write it there. `fret` is the note's own, or the one it has
   * reached while it slides.
   */
  _room(n, x, y, on, tight, fret) {
    const { text, wide, small } = n.face;
    if ((small || tight) && !on) {
      const w = small ? wide : text.length * 6 - 1;
      this.off(x - w / 2 - 1, y - 4, w + 2, 9);
      return (a) => this.text(text, x - w / 2 + 0.01, y - 3, a * (n.ghost ? 0.75 : 0.95));
    }
    const plain = n.dead ? 'x' : String(fret);
    const w = numberWidth(plain);
    const left = Math.round(x - w / 2);
    const low = this.sp < 10;
    this.off(left - 1, y - 5, w + 2, low ? 10 : 11);
    if (on) { // what sounds now is light on dark
      const b = this.sp < 12 ? 0 : 1;
      this.px(left - 2, y - 5 - b, w + 4, 11 + 2 * b);
      for (const cx of [left - 2, left + w + 1]) for (const cy of [y - 5 - b, y + 5 + b]) this.off(cx, cy);
    }
    return (a) => this.big(plain, left, y - 4, a, { cut: on, low });
  }

  _strum(way, x, y, a) {
    this.off(x - 3, y, 7, 5);
    this.px(x, y, 1, 5, a);
    for (const k of [1, 2]) for (const side of [-1, 1]) this.px(x + side * k, way === 'up' ? y + k : y + 4 - k, 1, 1, a);
  }

  // ---------------------------------------------------------------- the whole picture

  /**
   * o: { t, live, loop, rate, from, count } from the Transport, and { title, say, flip, now, dt, jump,
   * calm, sleepy, boot }. `say` is the message at the top right, light on dark when `flip` is set.
   * Returns false once nothing changes any more.
   */
  draw(o) {
    const { score, W, H } = this;
    this.clear();
    this._turn(o.t, o.loop, this._refresh(o.loop) || o.jump);
    const counting = !!o.count;
    const w = o.say ? this.wide(o.say) : 0;
    this.text(this.short(o.title, W - w - 16), 3, 3);
    if (o.flip && w) this.px(W - w - 8, 1, w + 6, 11);
    if (w) this.text(o.say, W - w - (o.flip ? 5 : 4), 3, 1, o.flip);
    this.px(2, 13, W - 4, 1);
    for (const r of this.ry.keys()) this._line(r, (counting ? 0.3 : 1) * (!counting && o.live && r !== this.on ? 0.74 : 1), o);
    if (counting) {
      const n = String(o.count.n || '');
      const k = Math.floor(Math.min((W * 0.5) / 7, (H * 0.62) / 9));
      const cw = numberWidth(n) * k;
      const x = Math.round((W - cw) / 2);
      const y = Math.round((H - 9 * k) / 2);
      if (n) this.off(x - k, y - k, cw + 2 * k, 11 * k);
      this.big(n, x, y, 1, { k });
    } else if (score.groups.length) drawPick(this, o);
    this._song(o);
    if (o.boot) this.px(0, 0, W, H, 0.9);
    return this.show(o.dt);
  }

  /** The song along the bottom: taller blocks are where a part begins. */
  _song({ t, loop }) {
    const { score, W, H } = this;
    const y = H - 10;
    const scale = (W - 5) / score.length;
    const gap = (score.length / score.bars.length) * scale > 5 ? 1 : 0; // no room for gaps in a long song
    this.px(2, y - 3, W - 4, 1);
    for (const bar of score.bars) {
      const a = Math.round(3 + bar.t * scale);
      const w = Math.max(1, Math.round(3 + (bar.t + bar.d) * scale) - a - gap);
      const head = score.marks.some((m) => Math.abs(m.t - bar.t) < EPS);
      const high = head ? 8 : 6;
      if (loop && (bar.t + bar.d <= loop[0] + EPS || bar.t >= loop[1] - EPS)) {
        this.px(a, y + 4, w, 2, 0.55);
        continue;
      }
      this.px(a, y + 8 - high, w, high, 0.3);
      const done = clamp((t - Math.max(bar.t, loop ? loop[0] : 0)) / bar.d, 0, 1);
      if (done > 0) this.px(a, y + 8 - high, Math.max(1, Math.round(w * done)), high);
    }
  }
}
