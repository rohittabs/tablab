// On Stage: you are on a stage, the strings are light, and the room fills up the more you play.
// The crowd is only ever seen. The only sounds are the song, the metronome and your own strumming.

import { beatAt, clamp, ease, feelAt, lastAt, lerp, playScore, swing } from './score.js';
import { Transport, pluck } from './transport.js';
import { PALETTES, css, mix, paletteKey } from './palettes.js';
import { Lights } from './stage-lights.js';
import { Crowd } from './stage-crowd.js';
import { numbers } from './stage-signs.js';
import { Strings } from './stage-strings.js';
import { Confetti, Sparks } from './stage-fx.js';
import { Strip } from './stage-strip.js';

const SEATS = 20000;
const EMPTY = 0.16; // the first people are already there when the doors open
const FILL_MS = 90000; // how much playing fills the room
const full = new Map(); // how full the room is for each song, while TabLab is open

export class Stage {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    root.setAttribute('aria-label', 'The stage. Space plays, the arrow keys move through the song. Run a finger across the strings to strum them.');
    root.innerHTML = '<canvas class="haze"></canvas><canvas class="scene"></canvas><p class="gate tape" aria-hidden="true">Doors open</p>';
    const [haze, scene] = root.querySelectorAll('canvas');
    this.scene = scene;
    this.gate = root.querySelector('.gate');
    this.lights = new Lights(haze);
    this.crowd = new Crowd();
    this.strings = new Strings();
    this.sparks = new Sparks();
    this.confetti = new Confetti();
    this.off = new AbortController();
    this.transport = new Transport(app, this.off.signal);
    this.strip = new Strip(app);
    document.querySelector('.player').prepend(this.strip.canvas);
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.hits = new Float32Array(6);
    this.feel = 0.4;
    this.flash = this.shake = this.last = this.lastFlash = 0;
    this.lastGroup = null;
    const on = (target, type, fn) => target.addEventListener(type, fn, { signal: this.off.signal });
    on(app.engine, 'ended', () => !this.calm.matches && this.confetti.throw(this.w, this.h));
    on(root, 'pointerdown', (e) => this._touch(e));
    on(root, 'pointermove', (e) => this._strum(e));
    for (const type of ['pointerup', 'pointercancel']) on(root, type, () => (this.hand = null));
    this.sizes = new ResizeObserver(() => {
      // Drawing the crowd again takes a moment, so wait until the window stops changing.
      clearTimeout(this.sizing);
      this.sizing = setTimeout(() => this.resize(), this.w ? 90 : 0);
    });
    this.sizes.observe(root);
    this._frame = this._frame.bind(this);
  }

  destroy() {
    this.off.abort();
    this.sizes.disconnect();
    clearTimeout(this.sizing);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.gone = true;
    this.strip.canvas.remove();
    this.root.innerHTML = '';
    const style = document.documentElement.style;
    for (const name of ['--hot', '--lip', '--floor', '--haze']) style.removeProperty(name);
    this._loopWord(0);
  }

  /** The song, its colours or its timing changed. */
  songChanged() {
    const { song, timeline, prefs } = this.app;
    this.score = playScore(song, timeline);
    if (song.id !== this.songId) {
      this.songId = song.id;
      this.fill = full.get(song.id) || EMPTY;
      this.sold = this.fill >= 1;
      this.confetti.list = [];
      this.part = null;
    }
    const room = PALETTES[paletteKey(song, prefs.colours.stage)].stage;
    const white = room.crowd;
    if (room !== this.room) {
      this.room = room;
      const style = document.documentElement.style;
      style.setProperty('--hot', white ? '#ffffff' : css(mix(room.haze, [1, 1, 1], room.day ? 0.25 : 0.3)));
      style.setProperty('--lip', css(mix(room.haze, room.hot, 0.4)));
      style.setProperty('--floor', css(mix(room.dark, [0, 0, 0], 0.35)));
      style.setProperty('--haze', css(white ? mix(room.dark, [1, 1, 1], 0.3) : mix(room.dark, room.haze, 0.45)));
      this.app.themeColour(css(room.dark));
      this.baked = '';
    }
    if (this.w) this._place();
    this.update();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.root;
    if (!w || !h || !this.score) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scene.width = Math.round(w * this.dpr);
    this.scene.height = Math.round(h * this.dpr);
    this.lights.resize(w, h);
    this._place();
    this.update();
  }

  _place() {
    // Below the tape with the title, and on an upright phone below the count of the crowd too.
    const top = this.root.getBoundingClientRect().top;
    const under = (el) => Math.max(0, el.getBoundingClientRect().bottom - top);
    const tape = under(this.gate);
    const head = this.w < 700 && this.h > this.w ? tape : under(document.querySelector('.topbar'));
    this.strings.layout(this.w, this.h, { head, tape }, this.score);
    this._ends();
    this.horizon = this.w < 700 ? 0.6 : 0.62;
    const key = `${this.w} ${this.h}`;
    if (this.baked !== key) this.crowd.bake(this.w, this.h, this.horizon, this.room);
    this.baked = key;
  }

  /** Chord names fade out before they run behind the count of the crowd. */
  _ends() {
    const box = this.root.getBoundingClientRect();
    const gate = this.gate.getBoundingClientRect();
    this.strings.end = gate.bottom - box.top > this.strings.labelY - 18 ? gate.left - box.left - 40 : this.w;
  }

  /** Draw again: something changed, or the stage came into view. */
  update() {
    this.dirty = true;
    if (!this.raf && !this.gone) this.raf = requestAnimationFrame(this._frame);
  }

  _frame(now) {
    this.raf = 0;
    if (this.gone || !this.score) return;
    const playing = this.app.engine.isPlaying();
    const visible = !this.root.hidden && this.w > 0;
    const still = this.calm.matches && !playing; // nothing moves: draw once and rest
    if (visible && !still) this.raf = requestAnimationFrame(this._frame);
    else if (playing) this.raf = requestAnimationFrame(this._frame);
    if (!playing && !this.dirty && !this.sparks.list.length && now - this.last < 30) return; // half speed at rest
    this.dirty = false;
    const dt = Math.min(60, now - this.last);
    this.last = now;
    const s = this.transport.read();
    this.strip.draw(this.score, this.room, s);
    if (s.live) this._fillUp(dt, s);
    this._loopWord(s.loop && s.playing ? this.transport.laps : 0);
    if (visible) this._draw(now, dt, s);
  }

  _fillUp(dt, s) {
    this.fill = Math.min(1, this.fill + (dt / FILL_MS) * (s.loop ? 1.7 : 1)); // a loop is practice too, and draws more people
    full.set(this.songId, this.fill);
    if (this.fill >= 1 && !this.sold) {
      this.sold = true;
      if (!this.calm.matches) this.confetti.throw(this.w, this.h);
    }
  }

  /** The button of the loop counts the times round. */
  _loopWord(laps) {
    const text = laps ? `Loop ${laps + 1}` : 'Loop';
    const word = document.querySelector('#btn-loop .word');
    if (word.textContent !== text) word.textContent = text;
  }

  /** The next note or chord has just been played. */
  _land(q) {
    const chord = q.notes.length > 1;
    const { calm, strings } = this;
    for (const n of q.notes) {
      const i = this._lamp(n.s);
      for (const k of i) this.hits[k] = Math.max(this.hits[k], n.muted ? 0.5 : n.dead ? 0.4 : 1);
      // No pick strikes a note reached by a hammer-on, pull-off or slide, so it makes no sparks.
      if (!calm.matches && !n.soft) this.sparks.add(strings.x, strings.y(n.s), strings.r, n.muted ? 3 : n.dead ? 2 : 7, chord ? 1 : 0.6);
    }
    if (calm.matches) return;
    this.shake = Math.max(this.shake, (chord ? 1 : 0.6) * this.feel * 3.4);
    if (chord && this.last - this.lastFlash > 460) { // never more than two soft flashes a second
      this.flash = 0.3 * this.feel;
      this.lastFlash = this.last;
    }
  }

  /** The lamps that belong to a string, lowest string on the left. Four strings share six lamps. */
  _lamp(s) {
    return this.score.strings === 6 ? [5 - s] : [[4, 5], [3], [2], [0, 1]][s] || [];
  }

  _draw(now, dt, s) {
    const { score, room, w, h, calm, dpr, strings } = this;
    const g = this.scene.getContext('2d');
    const pulse = s.live ? beatAt(score, s.t) * (s.rate > 2.8 ? 0.5 : 1) : now / 2600; // fast songs are felt in half time
    const q = s.live ? score.groups[lastAt(score.groups, s.t)] : null;
    if (q !== this.lastGroup || (q && this.transport.laps !== this.lap)) {
      if (q && s.t - q.t < Math.min(q.d, 0.25 * s.rate) && q.t >= s.from - 1e-6) this._land(q);
      this.lastGroup = q;
      this.lap = this.transport.laps;
    }
    this.feel += ((s.live ? feelAt(score, s.t) : s.count ? 0.5 : 0.4) - this.feel) * (1 - Math.exp(-dt / 350));
    const part = s.live ? score.marks[lastAt(score.marks, s.t)] : null;
    if (part !== this.part) {
      if (part && this.part && feelAt(score, part.t) >= 0.8 && !calm.matches) this.flash = 0.5; // a big part of the song begins
      this.part = part;
    }
    this.flash *= Math.exp(-dt / 260);
    this.shake *= Math.exp(-dt / 90);
    this._light(now, dt, s, pulse);

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.save();
    if (this.shake > 0.2) g.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    this.crowd.draw(g, {
      fill: this.fill,
      beat: pulse,
      jump: calm.matches ? 0 : s.live ? clamp(this.feel * 1.1 - 0.12, 0, 1) : 0.08,
      wild: s.live ? this.feel * 0.82 : s.count ? 0.5 : 0.26,
      clap: s.live && this.app.prefs.metronome,
      phones: room.phones && this.feel < 0.66,
      dt: calm.matches ? 1e5 : dt, // with less motion, people are simply there
    });
    const shade = g.createLinearGradient(0, h * 0.72, 0, h);
    shade.addColorStop(0, css(room.dark, 0));
    shade.addColorStop(1, css(room.dark, 0.55));
    g.fillStyle = shade;
    g.fillRect(0, h * 0.72, w, h * 0.28);
    if (s.count && s.count.n) this._countIn(g, s.count);
    else strings.draw(g, { ...s, room, score, calm: calm.matches, time: now });
    this.sparks.draw(g, dt, room.line);
    g.restore();
    this.confetti.draw(g, dt, now, h, room);

    const text = this.sold ? 'Sold out' : this.fill <= EMPTY + 0.001 ? 'Doors open' : `${Math.round(Math.pow(this.fill, 2.1) * SEATS).toLocaleString('en-US')} in`;
    if (this.gate.textContent !== text) this.gate.textContent = text;
    if (this.gate.classList.contains('full') !== this.sold) {
      this.gate.classList.toggle('full', this.sold);
      this._ends();
    }
  }

  _light(now, dt, s, pulse) {
    const { score, w, h, calm, horizon, feel, hits } = this;
    const lamps = new Float32Array(48);
    const spread = new Float32Array(12);
    const wide = w / h;
    const move = calm.matches ? 0 : 1;
    for (let i = 0; i < 6; i++) {
      hits[i] *= Math.exp(-dt / 640);
      const string = score.strings === 6 ? 5 - i : [3, 3, 2, 1, 0, 0][i];
      const last = score.by[string][lastAt(score.by[string], s.t)];
      const ring = s.live && last && last.t >= s.from - 1e-6 ? swing(score.by[string], s.t, s.rate) : 0;
      const u = i / 5 - 0.5;
      const turn = u * 1.05 + Math.sin((pulse * Math.PI) / 4 + i * 1.3) * 0.26 * move * (0.35 + feel);
      let bright = 0.42 + 0.16 * Math.sin(now / 900 + i) * move;
      if (s.live) bright = 0.12 + 0.2 * feel + Math.max(hits[i], ring * 0.75) * (0.6 + 0.55 * feel);
      else if (s.count) bright = 0.14 + (s.count.n && i < (s.count.n / Math.max(1, s.count.of)) * 6 ? 0.9 : 0);
      lamps.set([wide * (0.5 + u * 0.86), 0.035 + u * u * 0.09, -turn * 0.9 + u * 0.5, bright], i * 4);
      spread[i] = 0.085 + 0.02 * feel;
      // Six more on the floor at the back of the hall, for the loud parts.
      const b = i - 2.5;
      const floor = clamp((feel - 0.25) * 0.95, 0, 0.8) * (0.7 + 0.3 * Math.cos(pulse * Math.PI * 2) * move) * (0.5 + 0.5 * this.fill);
      lamps.set([wide * (0.5 + b * 0.165), horizon + 0.015, Math.PI + b * 0.2 * (1 + 0.28 * Math.sin((pulse * Math.PI) / 8) * move), floor], (6 + i) * 4);
      spread[6 + i] = 0.055;
    }
    this.lights.draw({ room: this.room, time: calm.matches ? 4 : now / 1000, flash: this.flash, horizon, lamps, spread, level: lerp(0.5, 1.08, feel) });
  }

  _countIn(g, { n, k }) {
    const calm = this.calm.matches;
    const size = calm ? 1 : 1.16 - 0.16 * ease(k * 3);
    g.globalAlpha = calm ? 1 : 1 - ease((k - 0.55) / 0.45) * 0.85;
    g.fillStyle = this.room.line;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = numbers(Math.min(this.h * 0.62, this.w * 0.7) * size);
    g.fillText(String(n), this.w / 2, this.h * 0.4);
    g.globalAlpha = 1;
  }

  // Run a finger across the strings to strum the chord that is there.
  _touch(e) {
    if (e.button > 0 || !this.score) return;
    const r = this.root.getBoundingClientRect();
    const y = e.clientY - r.top;
    this.root.setPointerCapture(e.pointerId);
    this.hand = { id: e.pointerId, x: e.clientX - r.left, y };
    const s = this.strings.at(y);
    if (s < 0) return;
    this._pluck(s);
    this.hand.y = this.strings.y(s) + (y > this.strings.y(s) ? 0.5 : -0.5);
  }

  _strum(e) {
    const { hand, strings } = this;
    if (!hand || e.pointerId !== hand.id) return;
    const r = this.root.getBoundingClientRect();
    const y = e.clientY - r.top;
    hand.x = e.clientX - r.left;
    const crossed = [];
    for (let s = 0; s < strings.n; s++) if (strings.y(s) > Math.min(hand.y, y) && strings.y(s) <= Math.max(hand.y, y)) crossed.push(s);
    for (const s of y < hand.y ? crossed.reverse() : crossed) this._pluck(s);
    hand.y = y;
  }

  _pluck(s) {
    const { groups } = this.score;
    let i = lastAt(groups, this.transport.read().t);
    while (i >= 0 && groups[i].notes.length < 2) i--;
    const chord = groups[i] || groups.find((q) => q.notes.length > 1);
    const note = chord && chord.notes.find((n) => n.s === s && !n.dead);
    pluck(this.app, s, note ? note.f : 0);
    for (const k of this._lamp(s)) this.hits[k] = 1;
    if (!this.calm.matches) this.sparks.add(this.hand.x, this.strings.y(s), this.strings.r, 4, 0.6);
    this.update();
  }
}
