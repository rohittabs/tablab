// On Stage: the row of lights along the edge of the stage is the song. Tap or drag it to move.
// While a loop is on, drag either end of it to a bar line to make it longer or shorter.

import { TPQ } from '../core/constants.js';
import { clamp, lastAt } from './score.js';
import { css, mix } from './palettes.js';

const GRAB = 22; // how near a finger must be to the end of the loop, in pixels

export class Strip {
  constructor(app) {
    this.app = app;
    const c = (this.canvas = document.createElement('canvas'));
    c.className = 'strip';
    c.tabIndex = 0;
    c.setAttribute('role', 'slider');
    c.setAttribute('aria-label', 'Place in the song');
    c.setAttribute('aria-valuemin', '1');
    c.addEventListener('pointerdown', (e) => this._down(e));
    c.addEventListener('pointermove', (e) => this._move(e));
    c.addEventListener('pointerup', (e) => this._up(e));
    c.addEventListener('pointercancel', () => (this.drag = null));
  }

  /** s: what Transport.read() returns */
  draw(score, room, s) {
    const c = this.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    this.score = score;
    this.loop = s.loop;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const n = Math.floor(w / (w < 600 ? 6 : 8));
    const step = w / n;
    const loop = this.drag && this.drag.loop ? this.drag.loop : s.loop;
    const ahead = css(mix(room.haze, room.hot, 0.5));
    const dots = [new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D()]; // by brightness
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * score.length;
      const out = loop && (t < loop[0] || t >= loop[1]);
      const past = !out && t <= s.t && (!loop || t >= loop[0]);
      const q = score.groups[lastAt(score.groups, t)];
      const busy = q && t < q.t + q.d ? Math.min(q.notes.length, 2) : 0;
      const r = step * (past ? 0.36 : 0.29);
      const dot = dots[out ? 0 : past ? 4 : 1 + busy];
      dot.moveTo((i + 0.5) * step + r, h / 2);
      dot.arc((i + 0.5) * step, h / 2, r, 0, 7);
    }
    dots.forEach((dot, i) => {
      g.globalAlpha = [0.16, 0.36, 0.55, 0.75, 1][i];
      g.fillStyle = i === 4 ? '#fff' : ahead;
      g.fill(dot);
    });
    g.globalAlpha = 1;
    if (loop) {
      g.fillStyle = '#fff';
      for (const t of loop) g.fillRect(clamp((t / score.length) * w - 1.5, 0, w - 3), h * 0.14, 3, h * 0.72);
    }
    const bar = Math.max(0, lastAt(score.bars, s.t)) + 1;
    if (this.bar !== bar || this.bars !== score.bars.length) {
      this.bar = bar;
      this.bars = score.bars.length;
      c.setAttribute('aria-valuemax', String(this.bars));
      c.setAttribute('aria-valuenow', String(bar));
      c.setAttribute('aria-valuetext', `Bar ${bar} of ${this.bars}`);
    }
  }

  _time(e) {
    const r = this.canvas.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width, 0, 0.9999) * this.score.length;
  }

  _down(e) {
    if (!this.score || e.button > 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = { id: e.pointerId, end: -1 };
    if (this.loop) {
      const x = (t) => (t / this.score.length) * this.canvas.clientWidth;
      const at = x(this._time(e));
      const near = this.loop.map((t) => Math.abs(x(t) - at));
      const end = near[0] <= near[1] ? 0 : 1;
      if (near[end] < GRAB) {
        this.drag.end = end;
        this.drag.loop = [...this.loop];
        return;
      }
    }
    this.app.seek(this._time(e) * TPQ);
  }

  _move(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (d.end < 0) {
      // While it plays, wait for the finger to lift: starting the music over and over would stutter.
      if (this.app.engine.isPlaying()) d.later = this._time(e);
      else this.app.seek(this._time(e) * TPQ);
      return;
    }
    const { bars } = this.score;
    const i = Math.max(0, lastAt(bars, this._time(e)));
    if (d.end === 0) d.loop[0] = Math.min(bars[i].t, bars[Math.max(0, lastAt(bars, d.loop[1] - 0.01))].t);
    else d.loop[1] = Math.max(bars[i].t + bars[i].d, d.loop[0] + 0.001);
    d.moved = true;
    this.app.redraw();
  }

  _up(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (d.moved) {
      const { bars } = this.score;
      this.app.loopBars(lastAt(bars, d.loop[0]), lastAt(bars, d.loop[1] - 0.01));
    } else if (d.later !== undefined) this.app.seek(d.later * TPQ);
  }
}
