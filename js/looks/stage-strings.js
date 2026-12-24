// On Stage: the strings, and the notes that fly in along them to the place where they are played.

import { bendLabel } from '../core/bends.js';
import { SLIDE, bendHeight, bendTop, clamp, lastAt, legatoLetter, lerp, rise, slideFret, swing, unroll } from './score.js';
import { css } from './palettes.js';
import { badgeSize, drawBadge, drawBars, drawMutes, drawRest, drawStaccato, drawStrum, drawWords, numbers, staccatoReach } from './stage-signs.js';

const DIAMOND = 1.35; // how much bigger than other notes a harmonic is

export class Strings {
  /**
   * Place the strings for a stage of w by h. `head` is the height the top bar covers, and `tape` how far the
   * tape with the size of the crowd hangs down over their far end.
   */
  layout(w, h, { head, tape = 0 }, score) {
    const n = score.strings;
    this.w = w;
    this.n = n;
    this.small = w < 700 || h < 400; // small letters
    this.gap = clamp(h * 0.052, 20, 46) * (n === 4 ? 1.35 : 1);
    this.x = Math.round(w * (w < 700 ? 0.27 : 0.32)); // where the notes are played
    this.nut = w < 700 ? 20 : 36; // where the strings begin, after their names
    // Songs full of quick notes get more room, so their numbers do not overlap.
    const lengths = score.groups.map((q) => q.d).sort((a, b) => a - b);
    const quick = lengths[Math.floor(lengths.length * 0.05)] || 1;
    this.beat = (w < 700 ? 118 : clamp(w * 0.15, 150, 210)) * clamp(0.25 / quick, 1, 2);
    this.r = Math.min(this.gap * 0.47, 21, this.beat * Math.max(quick, 0.125) * 0.5);
    this.r = Math.max(this.r, 9);
    this._rows(h, head, tape, score);
  }

  /** The rows from top to bottom: chord names, strings, strum arrows, palm mutes and the parts of the song. */
  _rows(h, head, tape, score) {
    const { gap, r, small } = this;
    // Bends, H, P and staccato dots on the highest strings reach over them. A chord name in the same place makes room.
    const { labels, groups, dots } = score;
    let reach = 0;
    let clash = 0;
    const sign = ({ t, d, s }, over) => {
      const up = over - s * gap;
      reach = Math.max(reach, up);
      if (up > clash && labels.some((l) => t < l.t + l.d + 0.4 && t + d > l.t - 0.4)) clash = up;
    };
    for (const n of groups.flatMap((q) => q.notes)) sign(n, this._reach(n));
    for (const dot of dots) sign(dot, staccatoReach(this));
    const line = small ? 12 : 17; // half a line of chord names
    const over = Math.max(gap * 0.95 + (small ? 0 : 4), clash + line);
    // P.M. shares the row of the strum arrows, unless one of them stands where the letters go.
    const strums = groups.filter((q) => q.strum);
    const tight = score.mutes.some((m) => {
      const before = strums[lastAt(strums, m.t - 1e-3)];
      return before && (m.t - before.t) * this.beat < r * 3.6 + 14;
    });
    const under = gap * (tight ? 2.8 : 2);
    const deep = gap * (this.n - 1);
    const room = Math.max(gap * 1.6, reach + 4, clash ? over + line : 0);
    const best = Math.max(head + room, h * (h < 400 ? 0.42 : 0.36) - deep / 2);
    this.top = Math.max(head + gap * 1.6, tape + r * 1.4, Math.min(best, h - deep - under - 14));
    this.bottom = this.top + deep;
    this.labelY = this.top - over;
    this.strumY = this.bottom + gap * 0.95;
    this.muteY = this.strumY + (tight ? gap * 0.8 : 0);
    this.markY = this.bottom + under;
    this.parts = this.markY + 11 < h; // a very low stage has no room for their names
  }

  /** How high a note reaches over its string while it is played, with vibrato and its staccato dot if it has them, in pixels. */
  _top(n) {
    return (n.dot ? staccatoReach(this) : this.r * 1.18) + (n.vibrato ? this.gap * 0.15 : 0);
  }

  /** How high the signs of a note reach over its string, in pixels. */
  _reach(n) {
    const { gap, r } = this;
    const badge = badgeSize(r);
    const letter = n.hammer ? r * 1.83 + badge * 1.35 : 0;
    if (n.bend) return Math.max(bendHeight(n) * gap + this._top(n), letter) + badge * 2 + 3;
    return Math.max(letter, n.hammer && n.dot ? this._top(n) + badge * 2 + 1 : 0);
  }

  /** From 0 to 1 as a sign at px comes up to the line: by the time it meets the note there it has to be over it. */
  _near(px) {
    return clamp(1 - (px - this.x - badgeSize(this.r) * 1.15 - this.gap * 0.2) / (this.r * 1.2), 0, 1);
  }

  y(s) {
    return this.top + s * this.gap;
  }

  /** The string nearest to a height on the stage, or -1. */
  at(y) {
    const s = Math.round((y - this.top) / this.gap);
    return s >= 0 && s < this.n && Math.abs(this.y(s) - y) < this.gap * 0.42 ? s : -1;
  }

  /** s: { room, score, calm, time } plus everything Transport.read() returns */
  draw(g, s) {
    this.s = s;
    const { t, live, score, loop, rate } = s;
    const to = t + (this.w - this.x) / this.beat + 0.5;
    const on = (list) => {
      const item = live ? list[lastAt(list, t)] : null;
      return item && item.t >= s.from - 1e-6 && t < item.t + item.d && (!loop || item.t >= loop[0] - 1e-6) ? item : null;
    };
    this.now = on(score.groups);
    const rest = this.now ? null : on(score.rests);
    const dot = on(score.dots);
    const from = live ? t + 1e-5 : t;
    const shown = unroll(score.groups, from, to, loop);
    const rests = unroll(score.rests, from, to, loop);
    const dots = unroll(score.dots, from, to, loop);
    // What is at the line fades as the next note or rest gets there.
    const next = Math.min(...[shown, rests].map((list) => list.find(([, at]) => at > t + 1e-5)?.[1] ?? 1e9));
    this.leave = clamp((this.along(next) - this.x - this.r * 0.7) / (this.r * 1.5), 0, 1);
    if (this.now) shown.unshift([this.now, this.now.t]);
    if (rest) rests.unshift([rest, rest.t]);
    if (dot) dots.unshift([dot, dot.t]);
    this._spot(g);
    this._strings(g, rate);
    drawBars(g, this, to);
    drawMutes(g, this, to, shown.filter(([q]) => q.strum).map(([, at]) => this.along(at)));
    for (const [q, at] of shown) this._tails(g, q, at, rate);
    for (const [item, at] of rests) drawRest(g, this, item, Math.max(this.x, this.along(at)), item === rest ? this.leave : this._far(at));
    this._notes(g, shown, rate);
    const dotted = this._dots(g, dots, rate);
    drawWords(g, this, to);
    g.globalAlpha = 0.95;
    g.fillStyle = s.room.line;
    if (!dotted) g.fillRect(this.x - 1, this.top - this.gap * 0.52, 2, this.gap * 0.2);
    g.fillRect(this.x - 1, this.bottom + this.gap * 0.36, 2, this.gap * 0.4);
    g.globalAlpha = 1;
  }

  /** Where time t is along the strings. */
  along(t) {
    return this.x + (t - this.s.t) * this.beat;
  }

  /** Notes and rests fade in from the side of the stage. */
  _far(at) {
    return clamp((this.w - this.along(at)) / 50, 0, 1);
  }

  /** How far a sounding note pushes its string, in pixels. A string that is let go early falls back. */
  _push(n) {
    if (!n.bend && !n.vibrato) return 0;
    const { t, rate } = this.s;
    const over = (t - n.t - n.d) / rate;
    return -rise(n, clamp((t - n.t) / n.d, 0, 1), n.d / rate) * this.gap * clamp(1 - over / 0.08, 0, 1);
  }

  /** How big a note is drawn, `age` seconds after it was played or null before that: it swells when it is struck. */
  _size(n, age) {
    if (age === null || this.s.calm) return this.r;
    const swell = 1.18 + 0.7 * Math.exp(-age * 11);
    return this.r * (n.soft ? Math.min(swell, 1.18) : swell); // no pick strikes it, so it lands softly
  }

  /** The spotlight that falls on the place where the notes are played. */
  _spot(g) {
    const { room } = this.s;
    if (this.spotFor !== room) {
      this.spotFor = room;
      const c = (this.spot = document.createElement('canvas'));
      c.width = 64;
      c.height = 128;
      const x = c.getContext('2d');
      const light = room.day || room.crowd ? [1, 1, 1] : room.hot;
      const across = x.createLinearGradient(0, 0, 64, 0);
      for (const [p, a] of [[0, 0], [0.28, 0.06], [0.5, 0.42], [0.72, 0.06], [1, 0]]) across.addColorStop(p, css(light, a));
      x.fillStyle = across;
      x.fillRect(0, 0, 64, 128);
      const down = x.createLinearGradient(0, 0, 0, 128);
      for (const [p, a] of [[0, 0.35], [0.5, 1], [0.76, 1], [1, 0]]) down.addColorStop(p, `rgb(0 0 0 / ${a})`);
      x.globalCompositeOperation = 'destination-in';
      x.fillStyle = down;
      x.fillRect(0, 0, 64, 128);
    }
    g.drawImage(this.spot, this.x - this.r * 4, 0, this.r * 8, this.bottom + this.gap * 2.6);
  }

  _strings(g, rate) {
    const { room, score, t, live, loop, from, calm, time } = this.s;
    const { x, w, gap, beat, nut } = this;
    g.lineCap = 'butt';
    g.strokeStyle = g.fillStyle = room.line;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = numbers(this.small ? 14 : 18);
    for (let s = 0; s < this.n; s++) {
      const y = this.y(s);
      const weight = this.n === 4 ? 2 : 1.3 + s * 0.42;
      const held = this.now && this.now.notes.find((n) => n.s === s);
      const dy = held ? this._push(held) : 0;
      const last = live ? score.by[s][lastAt(score.by[s], t)] : null;
      const played = last && last.t >= Math.max(from, loop ? loop[0] : 0) - 1e-6;
      const a = played && !calm ? swing(score.by[s], t, rate) * gap * 0.92 : 0;
      g.globalAlpha = 0.6;
      g.fillText(score.names[s], nut / 2, y);
      g.lineWidth = weight;
      g.globalAlpha = 0.92;
      g.beginPath();
      g.moveTo(x, y + dy);
      if (Math.abs(dy) > 0.3) g.quadraticCurveTo(x + beat * 0.16, y + dy * 0.12, x + beat * 0.8, y);
      g.lineTo(w, y);
      g.stroke();
      if (a < 0.7) {
        g.beginPath();
        g.moveTo(nut, y);
        g.lineTo(x, y + dy);
        g.stroke();
        continue;
      }
      // A long exposure of the string: bright at the edges where it turns, thin in the middle.
      const at = (u, k) => y + dy * u + Math.sin(Math.PI * Math.pow(u, 0.9)) * a * k;
      const curve = (k) => {
        for (let i = 0; i <= 40; i++) g.lineTo(lerp(nut, x, i / 40), at(i / 40, k));
      };
      g.globalAlpha = 0.1 + 0.08 * Math.min(1, a / gap);
      g.beginPath();
      curve(1);
      for (let i = 40; i >= 0; i--) g.lineTo(lerp(nut, x, i / 40), at(i / 40, -1));
      g.fill();
      for (const k of [-1, -0.82, -0.5, 0.5, 0.82, 1, Math.sin(time * 0.07 + s * 2)]) {
        const edge = Math.abs(k) === 1;
        g.globalAlpha = edge ? 0.85 : 0.3;
        g.lineWidth = edge ? weight * 0.8 : 1;
        g.beginPath();
        curve(k);
        g.stroke();
      }
    }
  }

  /** How long each note lasts, and the path it takes when it bends or shakes. */
  _tails(g, q, at, rate) {
    const { gap, beat, x } = this;
    const on = at <= this.s.t && this.s.live;
    g.strokeStyle = this.s.room.line;
    g.lineCap = g.lineJoin = 'round';
    for (const n of q.notes) {
      if (n.dead) continue;
      g.globalAlpha = on ? 0.95 : 0.34;
      const start = this.along(at);
      const x0 = Math.max(x, start);
      const x1 = this.along(at + (n.muted ? Math.min(n.d, 0.16) : n.d * 0.94));
      if (x1 - x0 < 3) continue;
      const steps = n.bend || n.vibrato ? 34 : 1;
      g.lineWidth = gap * 0.3;
      g.beginPath();
      if (n.prebend && start > x) g.moveTo(start, this.y(n.s)); // bent before it is picked: straight up
      for (let i = 0; i <= steps; i++) {
        const px = lerp(x0, x1, i / steps);
        g.lineTo(px, this.y(n.s) - (steps > 1 ? rise(n, clamp((px - start) / (n.d * beat), 0, 1), n.d / rate) * gap : 0));
      }
      g.stroke();
      if (n.bend) this._bend(g, n, start, n.d / rate);
      if (n.hammer) this._legato(g, n, start, this.along(at + n.d));
      if (n.to) this._slide(g, n, at);
    }
  }

  /** How far a bend goes, as tab writes it (full, ½), over its path where the string gets there. */
  _bend(g, n, start, sec) {
    const { gap, r, x } = this;
    const top = start + bendTop(n, sec) * n.d * this.beat;
    if (top < x - r * 2) return;
    // At the line the fret number has gone up with the string, so the sign sits higher there.
    let up = bendHeight(n) * gap + lerp(gap * 0.15, this._top(n), this._near(top));
    if (n.prebend) up = Math.max(up, this._top(n)); // bent from the start: right over the number
    const badge = badgeSize(r);
    if (n.hammer) { // over the bow to the next note, and over its letter
      const close = Math.abs(start + (n.d * this.beat) / 2 - top) < badge * 3;
      up = Math.max(up, r * 1.83 + (close ? badge * 1.35 : 0));
    }
    const y = this.y(n.s) - up - badge - 3;
    drawBadge(g, this, Math.max(x, top), y, bendLabel(n.bend), top < x ? clamp(1 - (x - top) / (r * 2), 0, 1) : 1);
  }

  /**
   * A hammer-on or pull-off: a bow to the note it leads to, with H or P on top, as in written tab.
   * The second note is not picked.
   */
  _legato(g, n, start, end) {
    const { gap, r, x } = this;
    const y = this.y(n.s) - r * 1.2;
    const a = Math.max(x + (n.dot ? gap * 0.3 : 0), start + r * 0.7);
    const b = end - r * 0.7;
    if (b - a < 4) return;
    const mid = (start + end) / 2;
    const lift = r * 1.25;
    g.globalAlpha = 0.95;
    g.lineWidth = Math.max(3, r * 0.18);
    g.beginPath();
    // The part of the bow that is still ahead of the place where notes are played.
    const k0 = clamp((a - (start + r * 0.7)) / Math.max(1, end - start - r * 1.4), 0, 1);
    const bow = (k) => {
      const px = lerp(start + r * 0.7, b, k);
      return [px, y - 4 * lift * k * (1 - k) * 0.5];
    };
    for (let i = 0; i <= 24; i++) g.lineTo(...bow(lerp(k0, 1, i / 24)));
    g.stroke();
    // The letter rides the top of the bow until it reaches the line, then stays there until the note ends.
    if (mid < x - r * 2) return;
    const badge = badgeSize(r);
    const near = this._near(mid);
    let ly = y - lift * 0.5 - badge * 0.35; // sitting on top of the bow
    if (n.dot) ly = Math.min(ly, this.y(n.s) - near * (this._top(n) + badge + 1)); // and over the staccato dot at the line
    // A note that bends goes up there itself, so there the letter makes way for it.
    drawBadge(g, this, Math.max(x, mid), ly, legatoLetter(n), n.bend ? 1 - near : clamp(1 - (x - mid) / (r * 2), 0, 1));
  }

  /**
   * A slide: a slash across the string, rising for a slide up and falling for a slide down, as in
   * written tab. It reaches the line just as the finger slides, while the number counts the frets.
   */
  _slide(g, n, at) {
    const { r, x } = this;
    const px = this.along(at + n.d * (SLIDE[0] + SLIDE[1]) / 2);
    if (px < x - r * 1.5) return;
    const y = this.y(n.s);
    const a = r * 0.95;
    const dir = n.to > 0 ? 1 : -1;
    g.globalAlpha = px < x ? clamp(1 - (x - px) / (r * 1.5), 0, 1) : 0.95;
    // A dark edge keeps the slash clear where it crosses the string.
    g.strokeStyle = this.s.room.num;
    g.lineWidth = Math.max(7, r * 0.5);
    g.beginPath();
    g.moveTo(px - a * 0.6, y + dir * a);
    g.lineTo(px + a * 0.6, y - dir * a);
    g.stroke();
    g.strokeStyle = this.s.room.line;
    g.lineWidth = Math.max(4, r * 0.28);
    g.stroke();
  }

  _notes(g, shown, rate) {
    const { t, live } = this.s;
    for (const [q, at] of shown) {
      const on = live && q === this.now && at <= t;
      const seen = on ? this.leave : this._far(at);
      const px = on ? this.x : this.along(at);
      const discs = q.notes.map((n) => ({
        n,
        px,
        py: this.y(n.s) + (on ? this._push(n) : 0),
        r: this._size(n, on ? (t - at) / rate : null),
        text: this._text(n, on ? clamp((t - at) / n.d, 0, 1) : 0),
        alpha: seen * (n.ghost ? 0.78 : n.muted || n.dead ? 0.94 : 1),
      }));
      // All the numbers of a chord go on top of all its discs, so none of them is covered.
      for (const disc of discs) this._disc(g, disc);
      for (const disc of discs) this._number(g, disc);
      if (q.strum) drawStrum(g, this, px, q.strum, seen);
    }
  }

  /**
   * The staccato dots, each over its note, or over a string that is held and let go early.
   * True when one of them is where the mark over the line goes.
   */
  _dots(g, dots, rate) {
    const { t, live } = this.s;
    let mark = false;
    for (const [{ s, n }, at] of dots) {
      const on = live && at <= t;
      const x = on ? this.x : this.along(at);
      const y = this.y(s) + (n && on ? this._push(n) : 0);
      const r = n ? this._size(n, on ? (t - at) / rate : null) * (n.harmonic ? DIAMOND : 1) : this.r;
      drawStaccato(g, this, x, y, r, on ? this.leave : this._far(at));
      mark ||= x < this.x + this.gap * 0.2 && y - r < this.top + this.gap * 0.18;
    }
    return mark;
  }

  /** What is written on a note, `u` (0 to 1) through it: while it slides, its number counts the frets it passes. */
  _text(n, u) {
    const text = n.to && !n.dead ? String(slideFret(n, u)) : n.text;
    return n.ghost && !n.dead ? `(${text})` : text;
  }

  _disc(g, { n, px, py, r, text, alpha }) {
    const wide = text.length > 1 ? r * 0.42 : 0;
    g.globalAlpha = alpha;
    g.fillStyle = this.s.room.disc;
    g.beginPath();
    if (n.harmonic) { // harmonics are diamonds, as in written music
      g.moveTo(px - r * DIAMOND - wide, py);
      g.lineTo(px, py - r * DIAMOND);
      g.lineTo(px + r * DIAMOND + wide, py);
      g.lineTo(px, py + r * DIAMOND);
      g.closePath();
    } else g.roundRect(px - r - wide, py - r, 2 * (r + wide), 2 * r, r);
    g.fill();
  }

  _number(g, { n, px, py, r, text, alpha }) {
    g.globalAlpha = alpha;
    g.fillStyle = this.s.room.num;
    g.font = numbers(r * (n.harmonic ? 1.25 : 1.5));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, px, py + r * 0.09);
  }
}
