// On Stage: the strings, and the notes that fly in along them to the place where they are played.

import { SLIDE, clamp, ease, lastAt, legatoLetter, lerp, rise, slideFret, swing, unroll } from './score.js';
import { css } from './palettes.js';

const NUMBERS = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
const MARKER = '"Permanent Marker", "Marker Felt", "Comic Sans MS", cursive';
export const numbers = (px) => `700 ${px}px ${NUMBERS}`;

export class Strings {
  /** Place the strings for a stage of w by h. `head` is the height the top bar covers. */
  layout(w, h, head, score) {
    const n = score.strings;
    this.w = w;
    this.n = n;
    this.small = w < 700;
    this.gap = clamp(h * 0.052, 20, 46) * (n === 4 ? 1.35 : 1);
    const half = (this.gap * (n - 1)) / 2;
    this.top = Math.max(head + this.gap * 1.6, h * (h < 400 ? 0.42 : 0.36) - half);
    this.bottom = this.top + half * 2;
    this.x = Math.round(w * (this.small ? 0.27 : 0.32)); // where the notes are played
    // Songs full of quick notes get more room, so their numbers do not overlap.
    const lengths = score.groups.map((q) => q.d).sort((a, b) => a - b);
    const quick = lengths[Math.floor(lengths.length * 0.05)] || 1;
    this.beat = (this.small ? 118 : clamp(w * 0.15, 150, 210)) * clamp(0.25 / quick, 1, 2);
    this.r = Math.min(this.gap * 0.47, 21, this.beat * Math.max(quick, 0.125) * 0.5);
    this.r = Math.max(this.r, 9);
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
    this.now = null;
    if (live) {
      const q = score.groups[lastAt(score.groups, t)];
      if (q && q.t >= s.from - 1e-6 && t < q.t + q.d && (!loop || q.t >= loop[0] - 1e-6)) this.now = q;
    }
    const coming = unroll(score.groups, live ? t + 1e-5 : t, to, loop);
    const shown = this.now ? [[this.now, this.now.t], ...coming] : coming;
    this._spot(g);
    this._strings(g, rate);
    this._bars(g, unroll(score.bars, t + 0.04, to, loop));
    for (const [q, at] of shown) this._tails(g, q, at, rate);
    this._notes(g, shown, rate);
    this._words(g, unroll(score.labels, t - 0.001, to, loop), unroll(score.marks, t - 0.001, to, loop));
    g.globalAlpha = 0.95;
    g.fillStyle = s.room.line;
    g.fillRect(this.x - 1, this.top - this.gap * 0.52, 2, this.gap * 0.2);
    g.fillRect(this.x - 1, this.bottom + this.gap * 0.36, 2, this.gap * 0.4);
    g.globalAlpha = 1;
  }

  _x(t) {
    return this.x + (t - this.s.t) * this.beat;
  }

  /** How far a sounding note pushes its string, in pixels. */
  _push(n) {
    const { t, rate } = this.s;
    return n.bend || n.vibrato ? -rise(n, clamp((t - n.t) / n.d, 0, 1), n.d / rate) * this.gap : 0;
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
    const { x, w, gap, beat } = this;
    g.lineCap = 'butt';
    g.strokeStyle = g.fillStyle = room.line;
    for (let s = 0; s < this.n; s++) {
      const y = this.y(s);
      const weight = this.n === 4 ? 2 : 1.3 + s * 0.42;
      const held = this.now && this.now.notes.find((n) => n.s === s);
      const dy = held ? this._push(held) : 0;
      const last = live ? score.by[s][lastAt(score.by[s], t)] : null;
      const played = last && last.t >= Math.max(from, loop ? loop[0] : 0) - 1e-6;
      const a = played && !calm ? swing(score.by[s], t, rate) * gap * 0.92 : 0;
      g.lineWidth = weight;
      g.globalAlpha = 0.92;
      g.beginPath();
      g.moveTo(x, y + dy);
      if (Math.abs(dy) > 0.3) g.quadraticCurveTo(x + beat * 0.16, y + dy * 0.12, x + beat * 0.8, y);
      g.lineTo(w, y);
      g.stroke();
      if (a < 0.7) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(x, y + dy);
        g.stroke();
        continue;
      }
      // A long exposure of the string: bright at the edges where it turns, thin in the middle.
      const at = (u, k) => y + dy * u + Math.sin(Math.PI * Math.pow(u, 0.9)) * a * k;
      const curve = (k) => {
        for (let i = 0; i <= 40; i++) g.lineTo((i / 40) * x, at(i / 40, k));
      };
      g.globalAlpha = 0.1 + 0.08 * Math.min(1, a / gap);
      g.beginPath();
      curve(1);
      for (let i = 40; i >= 0; i--) g.lineTo((i / 40) * x, at(i / 40, -1));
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

  _bars(g, bars) {
    g.globalAlpha = 0.4;
    g.fillStyle = this.s.room.line;
    for (const [, at] of bars) g.fillRect(this._x(at) - this.r - 5, this.top, 1.5, this.bottom - this.top);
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
      const start = this._x(at);
      const x0 = Math.max(x, start);
      const x1 = this._x(at + (n.muted ? Math.min(n.d, 0.16) : n.d * 0.94));
      if (x1 - x0 < 3) continue;
      const steps = n.bend || n.vibrato ? 34 : 1;
      g.lineWidth = gap * 0.3;
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const px = lerp(x0, x1, i / steps);
        g.lineTo(px, this.y(n.s) - (steps > 1 ? rise(n, clamp((px - start) / (n.d * beat), 0, 1), n.d / rate) * gap : 0));
      }
      g.stroke();
      if (n.hammer) this._legato(g, n, start, this._x(at + n.d));
      if (n.to) this._slide(g, n, at);
    }
  }

  /**
   * A hammer-on or pull-off: a bow to the note it leads to, with H or P on top, as in written tab.
   * The second note is not picked.
   */
  _legato(g, n, start, end) {
    const { r, x } = this;
    const y = this.y(n.s) - r * 1.2;
    const a = Math.max(x, start + r * 0.7);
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
    const lx = Math.max(x, mid);
    if (mid < x - r * 2) return;
    const lr = Math.max(10, r * 0.72);
    const ly = y - lift * 0.5 - lr * 0.35; // sitting on top of the bow
    g.globalAlpha = mid < x ? clamp(1 - (x - mid) / (r * 2), 0, 1) : 1;
    g.fillStyle = this.s.room.disc;
    g.beginPath();
    g.arc(lx, ly, lr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = this.s.room.num;
    g.font = numbers(lr * 1.45);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(legatoLetter(n), lx, ly + lr * 0.08);
  }

  /**
   * A slide: a slash across the string, rising for a slide up and falling for a slide down, as in
   * written tab. It reaches the line just as the finger slides, while the number counts the frets.
   */
  _slide(g, n, at) {
    const { r, x } = this;
    const px = this._x(at + n.d * (SLIDE[0] + SLIDE[1]) / 2);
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
    const { room, t, live, calm } = this.s;
    const { x, w, r } = this;
    const next = shown.find(([, at]) => at > t + 1e-5);
    const gapAhead = next ? this._x(next[1]) - x : 1e9;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [q, at] of shown) {
      const on = live && q === this.now && at <= t;
      const age = on ? (t - at) / rate : 0;
      // Fade in from the side of the stage, and out as the next note arrives.
      const far = clamp((w - this._x(at)) / 50, 0, 1) * (on ? clamp((gapAhead - r * 0.7) / (r * 1.5), 0, 1) : 1);
      const size = r * (on && !calm ? 1.18 + 0.7 * Math.exp(-age * 11) : 1);
      for (const n of q.notes) {
        // While a note slides, its number counts the frets it passes.
        const text = on && n.to && !n.dead ? String(slideFret(n, clamp((t - at) / n.d, 0, 1))) : n.text;
        // A note reached by a hammer-on, pull-off or slide is not picked, so it lands softly.
        const grow = n.soft ? Math.min(size, r * 1.18) : size;
        this._disc(g, n, on ? x : this._x(at), this.y(n.s) + (on ? this._push(n) : 0), grow, far * (n.ghost ? 0.62 : n.muted || n.dead ? 0.94 : 1), room, text);
      }
      if (q.strum) this._arrow(g, on ? x : this._x(at), this.bottom + this.gap * 0.95, q.strum === 'down' ? 1 : -1, far);
    }
  }

  _disc(g, n, px, py, r, alpha, room, text = n.text) {
    const wide = text.length > 1 ? r * 0.42 : 0;
    g.globalAlpha = alpha;
    g.fillStyle = room.disc;
    g.beginPath();
    if (n.harmonic) { // harmonics are diamonds, as in written music
      g.moveTo(px - r * 1.35 - wide, py);
      g.lineTo(px, py - r * 1.35);
      g.lineTo(px + r * 1.35 + wide, py);
      g.lineTo(px, py + r * 1.35);
      g.closePath();
    } else g.roundRect(px - r - wide, py - r, 2 * (r + wide), 2 * r, r);
    g.fill();
    g.fillStyle = room.num;
    g.font = numbers(r * (n.harmonic ? 1.25 : 1.5));
    g.fillText(text, px, py + r * 0.09);
  }

  _arrow(g, px, py, dir, alpha) {
    const a = this.r * 0.62;
    g.globalAlpha = 0.9 * alpha;
    g.strokeStyle = this.s.room.line;
    g.lineWidth = Math.max(2, this.r * 0.15);
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(px, py - dir * a);
    g.lineTo(px, py + dir * a);
    g.moveTo(px - a * 0.6, py + dir * a * 0.35);
    g.lineTo(px, py + dir * a);
    g.lineTo(px + a * 0.6, py + dir * a * 0.35);
    g.stroke();
  }

  /** Chord names above the strings, and the names of the parts of the song below them. */
  _words(g, labels, marks) {
    const { room, score, t, live } = this.s;
    g.fillStyle = room.line;
    g.textBaseline = 'middle';
    const write = (list, font, y, align, current, end = this.w) => {
      g.font = font;
      g.textAlign = align;
      const edge = (px, text) => px + (g.measureText(text).width + 12) / (align === 'center' ? 2 : 1);
      let clear = -1e9;
      if (current) {
        // The one that is playing stays at the line until the next one pushes it away.
        const next = list.find(([, at]) => at > t + 1e-5);
        const room = next ? this._x(next[1]) - this.x - (align === 'center' ? 34 : g.measureText(current).width) : 1e9;
        g.globalAlpha = clamp(room / 26, 0, 1);
        g.fillText(current, this.x, y);
        if (room > 0) clear = edge(this.x, current);
      }
      for (const [item, at] of list) {
        const px = this._x(at);
        if (live && at <= t + 1e-5) continue;
        const text = item.text || item.name;
        const left = align === 'center' ? px - g.measureText(text).width / 2 : px;
        if (left < clear) continue;
        g.globalAlpha = clamp((end - px) / 50, 0, 1);
        g.fillText(text, px, y);
        clear = edge(px, text);
      }
    };
    const label = live ? score.labels[lastAt(score.labels, t)] : null;
    write(labels, numbers(this.small ? 20 : 27), this.top - this.gap * 0.95 - (this.small ? 0 : 4), 'center', label && t < label.t + label.d ? label.text : '', this.end);
    const mark = live ? score.marks[lastAt(score.marks, t)] : null;
    write(marks, `400 ${this.small ? 19 : 24}px ${MARKER}`, this.bottom + this.gap * 2, 'left', mark ? mark.name : '');
    g.textAlign = 'center';
  }
}
