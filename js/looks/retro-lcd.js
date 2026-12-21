// Retro: the screen. Two lines of tab take turns, so the next line is always there before it is needed,
// and a guitar pick hops from note to note. The song runs along the bottom, one block for every bar.

import { clamp, lastAt, legatoLetter, rise, slideFret, swing } from './score.js';
import { Dots, numberWidth } from './retro-dots.js';
import { drawPick } from './retro-pick.js';

const HEAD = 16; // dots for the line with the title
const FOOT = 13; // dots for the song along the bottom
const PAD = 7; // dots between the start of a line and its first note
const EPS = 1e-6;

/** How a note is written: normal notes big, the quieter ones in small letters. */
function face(n) {
  if (n.dead) return { text: 'x', wide: 7 };
  if (n.ghost) return { text: `(${n.f})`, small: true, wide: String(n.f).length * 6 + 11 };
  if (n.harmonic) return { text: `<${n.f}>`, small: true, wide: String(n.f).length * 6 + 11 };
  if (n.muted) return { text: n.text, small: true, wide: n.text.length * 6 - 1 };
  return { text: n.text, wide: numberWidth(n.text) };
}

export class Screen extends Dots {
  /** Fit the screen to w by h pixels. The dots are as big as they can be with two lines of tab in view. */
  layout(w, h, dpr, score) {
    this.score = score;
    const gaps = score.strings - 1;
    const size = (rows) => Math.floor(Math.min(w / 120, h / (HEAD + FOOT + rows * (25 + gaps * 10))) * dpr);
    const rows = size(2) / dpr >= 1.25 ? 2 : 1;
    this.fit(w, h, dpr, Math.max(1, size(rows)));
    const high = Math.floor((this.H - HEAD - FOOT) / rows);
    this.sp = Math.max(6, Math.min(Math.floor((high - 30) / gaps), gaps === 3 ? 18 : 15)); // between two strings
    const pad = Math.max(0, Math.floor((high - 24 - this.sp * gaps) / 2));
    this.ry = Array.from({ length: rows }, (_, r) => HEAD + r * high + pad + 14); // the first string of each line
    this.x0 = score.names.some((name) => this.wide(name) > 5) ? 17 : 11;
    this.x1 = this.W - 3;
    for (const q of score.groups) for (const n of q.notes) n.face = face(n);
    this.loopKey = '';
    this.lines = null;
    this.rows = [0, 1];
    this.on = 0;
  }

  // ---------------------------------------------------------------- which music goes on which line

  /** Dots a quarter note needs from a to b, so that no two numbers touch. */
  _need(a, b) {
    const { groups, labels } = this.score;
    let most = 22;
    const look = (list, width, room, cap) => {
      for (let i = Math.max(0, lastAt(list, a - EPS * 3)); i < list.length && list[i].t < b - EPS; i++) {
        if (list[i].t < a - EPS) continue;
        const next = i + 1 < list.length && list[i + 1].t < b - EPS ? list[i + 1] : null;
        const gap = (next ? next.t : b) - list[i].t;
        most = Math.max(most, Math.min(cap, ((width(list[i]) + (next ? width(next) : 2)) / 2 + room) / gap));
      }
    };
    look(groups, (q) => Math.max(...q.notes.map((n) => n.face.wide)), 3, 400);
    look(labels, (l) => this.wide(l.text), 4, 60);
    return most;
  }

  /** Cut the song into lines. A line ends with a bar, or on a beat when the bar is too full for one line. */
  _cut(loop) {
    const { score } = this;
    const room = this.x1 - this.x0 - PAD;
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
        if (line && !isEdge(a) && (b - line.t0) * Math.max(line.need, need) <= room) {
          line.t1 = b;
          line.need = Math.max(line.need, need);
        } else if ((b - a) * need <= room) lines.push((line = { t0: a, t1: b, need }));
        else {
          const beats = (b - a) / bar.unit;
          const step = Math.max(1, Math.ceil(beats / Math.ceil(((b - a) * need) / room))) * bar.unit;
          for (let t = a; t < b - EPS; t += step) lines.push({ t0: t, t1: Math.min(b, t + step), need });
          line = null;
        }
      }
    }
    // Short lines keep about the same spacing as the others instead of stretching.
    const fill = (u) => room / (u.t1 - u.t0);
    const usual = lines.map(fill).sort((a, b) => a - b)[Math.floor(lines.length / 2)];
    for (const u of lines) {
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

  /** The dot where time t is on line u. */
  at(u, t) {
    return this.x0 + PAD + (t - u.t0) * u.scale;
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
      return { s, t: clamp(u.t0 + (x - this.x0 - PAD) / u.scale, u.t0, u.t1 - EPS) };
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
    const right = Math.min(this.x1, Math.round(this.at(u, u.t1)));
    const inLine = (x) => x.t >= u.t0 - EPS && x.t < u.t1 - EPS;
    score.names.forEach((name, s) => {
      this.text(name, 2, y0 + s * sp - 3, a * 0.62);
      for (let x = x0 + 1; x < right; x += 3) this.px(x, y0 + s * sp, 1, 1, a * 0.55);
    });

    // Bar lines, the marks of the beats, and where the loop starts and ends.
    const first = Math.max(0, lastAt(score.bars, u.t0));
    for (let i = first; i < score.bars.length && score.bars[i].t < u.t1 - EPS; i++) {
      const bar = score.bars[i];
      if (bar.t >= u.t0 - EPS) this.px(bar.t < u.t0 + EPS ? x0 - 1 : this.at(u, bar.t) - 6, y0, 1, deep + 1, a);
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

    for (let i = Math.max(0, lastAt(score.groups, u.t0 - EPS * 3)); i < score.groups.length && score.groups[i].t < u.t1 - EPS; i++) {
      for (const n of score.groups[i].notes) this._ring(u, n, y0 + n.s * sp, a, live, right, o);
    }
    for (const q of score.groups.filter(inLine)) {
      const x = Math.round(this.at(u, q.t));
      const on = live && q.t >= o.from - EPS && q.t <= t + EPS && t < q.t + q.d;
      for (const n of q.notes) this._number(n, x, y0 + n.s * sp, a, on, u.tight, on && n.to ? slideFret(n, clamp((t - q.t) / q.d, 0, 1)) : null);
      if (q.strum) this._strum(q.strum, x, y0 + deep + 7, a);
    }
    for (const l of score.labels.filter(inLine)) {
      const w = this.wide(l.text);
      const x = clamp(this.at(u, l.t) - w / 2, x0, Math.max(x0, this.x1 - w));
      this.off(x - 2, y0 - 14, w + 4, 7);
      this.text(l.text, x, y0 - 14, a);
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
    const stop = Math.min(right - 1, Math.round(this.at(u, n.t + n.d)) - (n.hammer || n.to ? 0 : 9));
    if (stop - start < 8 && !moves) return;
    const sec = n.d / o.rate;
    const up = (x) => rise(n, clamp((u.t0 + (x - this.x0 - PAD) / u.scale - n.t) / n.d, 0, 1), sec) * this.sp;
    const sounding = live && n.t >= o.from - EPS && n.t <= o.t && o.t < n.t + n.d;
    const swings = sounding && !o.calm ? swing(this.score.by[n.s], o.t, o.rate) * 2.6 : 0;
    const turn = Math.floor(o.now * 0.045) % 2 ? Math.PI : 0;
    for (let x = start; x <= stop; x++) {
      const wave = swings > 0.5 ? Math.sin((x - start) * 0.55 + turn) * swings * Math.min(1, (x - start) / 12) : 0;
      if (moves || wave) this.off(x, y);
      this.px(x, y - (moves ? up(x) + 1 : 0) + wave, 1, moves ? 2 : 1, a);
    }
    if (n.bend) for (let k = 0; k < 4; k++) this.px(stop + 1 - k, Math.round(y - up(stop)) - k - 1, 1, 2 * k + 2, a);
    const next = Math.round(this.at(u, n.t + n.d)); // where the note it leads to is written
    if (n.hammer) { // a bow to the note it leads to, with H or P on top
      const w = next - start;
      for (let i = 2; i < w - 1; i++) this.px(start + i, y - 6 - Math.round(Math.sin((Math.PI * (i - 1)) / (w - 2)) * 4), 1, 1, a);
      const cx = Math.round(start + w / 2);
      if (cx < right) {
        this.off(cx - 4, y - 18, 9, 9);
        this.text(legatoLetter(n), cx - 2, y - 17, a);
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

  /** A fret number. `fret` is the fret a sliding note has reached, while it slides. */
  _number(n, x, y, a, on, tight, fret = null) {
    const { text, wide, small } = n.face;
    if ((small || tight) && !on) {
      const w = small ? wide : text.length * 6 - 1;
      this.off(x - w / 2 - 1, y - 4, w + 2, 9);
      this.text(text, x - w / 2 + 0.01, y - 3, a * (n.ghost ? 0.75 : 0.95));
      return;
    }
    const plain = n.dead ? 'x' : String(fret ?? n.f);
    const w = numberWidth(plain);
    const left = Math.round(x - w / 2);
    this.off(left - 1, y - 5, w + 2, 11);
    if (on) { // what sounds now is light on dark
      const b = this.sp < 12 ? 0 : 1;
      this.px(left - 2, y - 5 - b, w + 4, 11 + 2 * b);
      for (const cx of [left - 2, left + w + 1]) for (const cy of [y - 5 - b, y + 5 + b]) this.off(cx, cy);
    }
    this.big(plain, left, y - 4, a, 1, on);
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
      this.big(n, x, y, 1, k);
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
