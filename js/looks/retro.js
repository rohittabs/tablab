// Retro: a dot-matrix screen and six pedals on a rug. You play standing up, guitar in hand, and work
// everything with a foot, a thumb or the keys 1 to 6.

import { TPQ } from '../core/constants.js';
import { beatAt, clamp, lastAt, playScore } from './score.js';
import { Transport, pluck } from './transport.js';
import { PALETTES, paletteKey } from './palettes.js';
import { Screen } from './retro-lcd.js';
import { PEDALS, Pedals } from './retro-pedals.js';
import { Rug } from './retro-rug.js';

const FULL = 100; // percent

/** A little noise for the paint of the boxes. */
function grain() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const image = g.createImageData(128, 128);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.random();
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v > 0.5 ? 255 : 0;
    image.data[i + 3] = Math.abs(v - 0.5) * 30;
  }
  g.putImageData(image, 0, 0);
  return `url(${c.toDataURL()}) 0 0 / 90px`;
}

export class Retro {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    root.setAttribute('aria-label', 'The screen. Space plays, the arrow keys move through the song. Tap a note to hear it, or tap the strip at the bottom to jump.');
    root.innerHTML = '<canvas></canvas>';
    this.canvas = root.firstChild;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.off = new AbortController();
    this.transport = new Transport(app, this.off.signal);
    this.screen = new Screen(this.canvas);
    this.pedals = new Pedals({
      press: (id) => this._press(id),
      turn: (percent) => this._turn(percent),
      awake: () => !!app.engine.ctx && app.engine.ctx.state === 'running',
    });
    this.rug = new Rug();
    document.body.prepend(this.rug.el);
    document.querySelector('.view').after(this.pedals.el);
    this.beats = document.createElement('div');
    this.beats.className = 'beats';
    this.beats.setAttribute('aria-hidden', 'true');
    document.querySelector('.player').append(this.beats);
    document.documentElement.style.setProperty('--grain', grain());
    this.slow = 60;
    this.arm = -1; // the bar where a loop was started with the pedal
    this.last = this.glow = this.born = 0;
    this.beat = -1;
    const on = (target, type, fn) => target.addEventListener(type, fn, { signal: this.off.signal });
    on(root, 'pointerdown', (e) => {
      if (e.button > 0) return;
      root.setPointerCapture(e.pointerId);
      this.drag = 'notes';
      this._touch(e, true);
    });
    on(root, 'pointermove', (e) => this.drag && this._touch(e, false));
    for (const type of ['pointerup', 'pointercancel']) on(root, type, () => (this.drag = null));
    this.sizes = new ResizeObserver(() => this._soon());
    this.sizes.observe(root);
    on(window, 'resize', () => this._soon());
    if (!this.calm.matches) { // the boxes land on the rug one by one
      document.body.classList.add('hello');
      this.hello = setTimeout(() => {
        document.body.classList.remove('hello');
        this._connect();
      }, 1250);
    }
    this._frame = this._frame.bind(this);
  }

  destroy() {
    this.gone = true;
    this.off.abort();
    this.sizes.disconnect();
    clearTimeout(this.sizing);
    clearTimeout(this.hello);
    cancelAnimationFrame(this.raf);
    document.body.classList.remove('hello');
    for (const el of [this.rug.el, this.pedals.el, this.beats]) el.remove();
    this.root.innerHTML = '';
    this.root.style.filter = '';
    for (const name of ['--grain', '--lcd', '--lcd2', '--floor']) document.documentElement.style.removeProperty(name);
  }

  /** The song, its colours or its timing changed. */
  songChanged() {
    const { song, timeline, prefs } = this.app;
    this.score = playScore(song, timeline);
    if (song.id !== this.songId) this.arm = -1;
    this.songId = song.id;
    const key = paletteKey(song, prefs.colours.retro);
    if (key !== this.palette) {
      const { lcd, rug } = PALETTES[key].retro;
      const style = document.documentElement.style;
      style.setProperty('--lcd', lcd[0]);
      style.setProperty('--lcd2', lcd[1]);
      style.setProperty('--floor', rug[1]);
      this.app.themeColour(rug[0]);
      this._lay(key, this.palette && !this.calm.matches);
      this.palette = key;
    }
    if (this.w) this._place();
    this.update();
  }

  _lay(key, rolled) {
    this.rug.lay(PALETTES[key].retro.rug, Object.keys(PALETTES).indexOf(key), rolled);
  }

  /** Weaving the rug again takes a moment, so wait until the window stops changing. */
  _soon() {
    clearTimeout(this.sizing);
    this.sizing = setTimeout(() => this.resize(), this.w ? 90 : 0);
  }

  resize() {
    if (this.gone || !this.score) return;
    const { innerWidth, innerHeight } = window;
    const size = `${innerWidth} ${innerHeight}`;
    if (this.size && size !== this.size) this._lay(this.palette, false);
    this.size = size;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w > 20 && h > 20) {
      this.w = w;
      this.h = h;
      this._place();
    }
    this.update();
  }

  _place() {
    this.screen.layout(this.w, this.h, Math.min(3, window.devicePixelRatio || 1), this.score);
    this.jump = true;
    this._connect();
  }

  /** Patch leads from the screen to the pedals, and from pedal to pedal. */
  _connect() {
    if (this.root.hidden) return;
    const a = document.querySelector('.topbar').getBoundingClientRect();
    const b = document.querySelector('.player').getBoundingClientRect();
    const device = { left: a.left, top: a.top, right: a.right, bottom: b.bottom, width: a.width, height: b.bottom - a.top };
    this.rug.connect([device, ...this.pedals.boxes.map((box) => box.getBoundingClientRect())]);
  }

  /** Draw again: something changed, or the screen came into view. */
  update() {
    const { prefs, engine } = this.app;
    const speed = Math.round(prefs.speed * 100);
    if (speed !== FULL) this.slow = speed;
    if (!engine.isPlaying()) this.arm = -1;
    this.dirty = true;
    if (!this.raf && !this.gone) this.raf = requestAnimationFrame(this._frame);
  }

  // ---------------------------------------------------------------- pedals

  key(e) {
    if (/^[1-6]$/.test(e.key)) this.pedals.stomp(PEDALS[e.key - 1][0]);
    else if (e.key === 'PageDown') this.pedals.stomp('go'); // what Bluetooth foot pedals send
    else if (e.key === 'PageUp') this.pedals.stomp('loop');
    else return false;
    e.preventDefault();
    return true;
  }

  _press(id) {
    const { app } = this;
    const { prefs } = app;
    this._thud(id === 'go' ? 0.8 : 1);
    this.glow = 1;
    if (id === 'go') app.play();
    else if (id === 'slow') {
      const slow = Math.round(prefs.speed * 100) === FULL;
      if (slow && this.slow === FULL) this.slow = 60;
      app.setSpeed(slow ? this.slow / 100 : 1);
      this._say(slow ? `${this.slow}% speed` : 'Full speed');
    } else if (id === 'loop') this._loop();
    else if (id === 'tick') {
      app.setMetronome(!prefs.metronome);
      this._say(prefs.metronome ? 'Click on' : 'Click off');
    } else if (id === 'open') app.openLibrary();
    else if (id === 'write') app.write();
    this.update();
  }

  _turn(percent) {
    this.slow = percent;
    this.app.setSpeed(percent / 100);
    this._say(`${percent}% speed`);
    this._click();
    this.update();
  }

  /** Like a real looper: press once where the loop starts, once where it ends, and once more to let go. */
  _loop() {
    const { app, score } = this;
    if (app.looping() || !app.engine.isPlaying()) return app.loop();
    const bar = Math.max(0, lastAt(score.bars, this.transport.read().t));
    if (this.arm < 0) {
      this.arm = bar;
      return undefined;
    }
    const [from, to] = [Math.min(this.arm, bar), Math.max(this.arm, bar)];
    this.arm = -1;
    return app.loopBars(from, to);
  }

  // What a boot on a switch sounds like.
  _thud(pitch) {
    this._noise({ sec: 0.03, fade: 0.004, filter: 'bandpass', hz: 2700 * pitch, q: 1.4, gain: 0.4 });
    const { ctx, master } = this.app.engine;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(150 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.07);
    gain.gain.setValueAtTime(0.4, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  _click() {
    this._noise({ sec: 0.008, fade: 0.001, filter: 'highpass', hz: 2500, q: 1, gain: 0.2 });
  }

  _noise({ sec, fade, filter, hz, q, gain }) {
    try {
      const ctx = this.app.engine.ensureContext();
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * sec), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * fade));
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const tone = new BiquadFilterNode(ctx, { type: filter, frequency: hz, Q: q });
      const level = new GainNode(ctx, { gain });
      src.connect(tone).connect(level).connect(this.app.engine.master);
      src.start();
    } catch (e) {
      // no sound in this browser
    }
  }

  // ---------------------------------------------------------------- touching the screen

  _touch(e, down) {
    if (!this.score) return;
    const r = this.canvas.getBoundingClientRect();
    const hit = this.screen.under(e.clientX - r.left, e.clientY - r.top);
    if (!hit) return;
    const { app, score } = this;
    if (hit.along !== undefined) {
      if (down) this.drag = 'song';
      if (this.drag !== 'song') return;
      const bar = score.bars[lastAt(score.bars, hit.along * score.length)];
      if (down || bar !== this.touched) app.seek(bar.t * TPQ);
      this.touched = bar;
      this.jump = true;
      return;
    }
    if (this.drag === 'song') return;
    const q = score.groups[lastAt(score.groups, hit.t)];
    const after = score.groups[lastAt(score.groups, hit.t) + 1];
    const near = [q, after].filter((x) => x && Math.abs(x.t - hit.t) < 0.5).sort((x, y) => Math.abs(x.t - hit.t) - Math.abs(y.t - hit.t))[0];
    if (!near || (!down && (near === this.touched || app.engine.isPlaying()))) return;
    this.touched = near;
    const playing = app.engine.isPlaying();
    app.seek(near.t * TPQ);
    if (playing) return;
    const notes = near.strum === 'up' ? near.notes : near.notes.slice().reverse();
    const rate = this.transport.read().rate;
    notes.filter((n) => !n.dead).forEach((n, i) => pluck(app, n.s, n.f, { after: i * 0.014, dur: clamp(n.d / rate, 0.3, 2.2) }));
  }

  // ---------------------------------------------------------------- every frame

  /** A message for the top of the screen, for a moment. */
  _say(text) {
    this.said = { text, till: performance.now() + 1300 };
  }

  _frame(now) {
    this.raf = 0;
    if (this.gone || !this.score) return;
    const playing = this.app.engine.isPlaying();
    const visible = !this.root.hidden && this.w > 0;
    if (!playing && !this.dirty && now - this.last < 30) { // half speed at rest
      this.raf = requestAnimationFrame(this._frame);
      return;
    }
    const s = this.transport.read();
    if (this.dirty) this._paint(s);
    this.dirty = false;
    const dt = Math.min(60, now - this.last);
    this.last = now;
    const moving = visible ? this._draw(now, dt, s, playing) : false;
    this._beat(s, playing);
    if (playing || (visible && (moving || !this.calm.matches || this.said))) this.raf = requestAnimationFrame(this._frame);
  }

  _paint(s) {
    const { app } = this;
    this.pedals.paint({
      playing: app.engine.isPlaying(),
      slow: this.slow,
      slowOn: Math.round(app.prefs.speed * 100) !== FULL,
      loop: app.looping() || this.arm >= 0,
      laps: app.looping() ? this.transport.laps + 1 : 0,
      click: app.prefs.metronome,
      bpm: Math.round(s.rate * 60),
    });
  }

  _draw(now, dt, s, playing) {
    const { app, score, calm } = this;
    const pulse = s.live ? beatAt(score, s.t) : 0;
    const part = score.marks[lastAt(score.marks, s.t)];
    const blink = calm.matches || now % 1100 < 720;
    let say = part ? part.name : '';
    let flip = false;
    if (this.said && now > this.said.till) this.said = null;
    if (this.said) [say, flip] = [this.said.text, true];
    else if (this.arm >= 0) [say, flip] = [`Loop ${this.arm + 1} to ${blink ? '?' : ' '}`, true];
    else if (app.looping()) [say, flip] = [playing ? `Loop ${this.transport.laps + 1}` : 'Loop', true];
    else if (!playing && s.t < 0.01) say = blink ? 'Hit Go!' : '';
    if (this.transport.laps !== this.lap) this.dirty = true; // the number on the loop pedal
    this.lap = this.transport.laps;
    if (!this.born) this.born = now;
    const chord = s.live ? score.groups[lastAt(score.groups, s.t)] : null;
    const moving = this.screen.draw({
      ...s,
      title: app.song.title,
      say,
      flip,
      now,
      dt,
      pulse,
      jump: this.jump,
      calm: calm.matches,
      sleepy: app.prefs.speed < 0.45,
      boot: !calm.matches && now - this.born < 620, // every dot lights up once
      wow: !!chord && chord.notes.length > 1 && (s.t - chord.t) / s.rate < 0.2,
    });
    this.jump = false;
    this.glow *= Math.exp(-dt / 130);
    this.root.style.filter = this.glow > 0.02 && !calm.matches ? `brightness(${(1 + this.glow * 0.1).toFixed(3)})` : '';
    const loop = s.loop;
    this.pedals.move({
      ring: loop && playing ? clamp((s.t - loop[0]) / (loop[1] - loop[0]), 0.02, 1) : app.looping() ? 1 : this.arm >= 0 ? (calm.matches ? 1 : (now / 900) % 1) : 0,
      arm: !calm.matches && app.prefs.metronome && s.live ? Math.cos(pulse * Math.PI) * 27 : 0,
      disc: calm.matches || !s.live ? this.turned || 0 : (this.turned = (this.turned || 0) + dt * 0.2 * app.prefs.speed),
    });
    return moving;
  }

  /** The lamps under the screen, one for every beat of the bar. */
  _beat(s, playing) {
    const bar = this.score.bars[Math.max(0, lastAt(this.score.bars, s.t))];
    const n = Math.min(8, Math.max(1, Math.round(bar.d / bar.unit)));
    if (this.beats.childElementCount !== n) this.beats.innerHTML = '<i class="led"></i>'.repeat(n);
    let k = -1;
    if (s.count) k = (s.count.n || 0) - 1;
    else if (playing && s.live) k = Math.floor(((s.t - bar.t + 1e-6) / bar.d) * n);
    if (k === this.beat) return;
    this.beat = k;
    [...this.beats.children].forEach((led, i) => led.classList.toggle('on', i === k));
    if (k >= 0) this.glow = Math.max(this.glow, k ? 0.35 : 0.6);
  }
}
