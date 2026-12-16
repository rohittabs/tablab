// What is behind the slides of the About page and the tour in On Stage and Retro, made with the same
// parts as in the app. Nothing here moves by itself: the lights turn and the room fills up as you go
// through the slides.

import { PALETTES } from './palettes.js';
import { Crowd } from './stage-crowd.js';
import { Lights } from './stage-lights.js';
import { Rug } from './retro-rug.js';

const HORIZON = 0.62;
const { stage: ROOM, retro: BOX } = PALETTES.red;

export class Scenery {
  constructor(look, feed) {
    this.feed = feed;
    this.off = new AbortController();
    if (look === 'retro') {
      this.rug = new Rug();
      this.el = this.rug.el;
    } else {
      this.el = document.createElement('div');
      this.el.className = 'floor';
      this.el.innerHTML = '<canvas></canvas><canvas></canvas>';
      const [haze, people] = this.el.children;
      this.lights = new Lights(haze);
      this.people = people;
      this.crowd = new Crowd();
      feed.addEventListener('scroll', () => this._soon(), { passive: true, signal: this.off.signal });
    }
    this.el.setAttribute('aria-hidden', 'true');
    document.body.prepend(this.el);
    window.addEventListener('resize', () => {
      clearTimeout(this.sizing);
      this.sizing = setTimeout(() => this.resize(), 120);
    }, { signal: this.off.signal });
    this.resize();
  }

  remove() {
    this.off.abort();
    clearTimeout(this.sizing);
    this.el.remove();
    this.gone = true;
  }

  resize() {
    const { innerWidth: w, innerHeight: h } = window;
    if (this.rug) {
      if (w >= 520) this.rug.lay(BOX.rug, 0); // on a phone the box covers all of it
      return;
    }
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.people.width = Math.round(w * this.dpr);
    this.people.height = Math.round(h * this.dpr);
    this.lights.resize(w, h);
    this.crowd.bake(w, h, HORIZON, ROOM);
    this._soon();
  }

  _soon() {
    if (!this.raf && !this.gone) this.raf = requestAnimationFrame(() => this._draw());
  }

  _draw() {
    this.raf = 0;
    if (this.gone) return;
    const { innerWidth: w, innerHeight: h } = window;
    const { feed } = this;
    const slide = feed.scrollTop / feed.clientHeight;
    const through = feed.scrollTop / Math.max(1, feed.scrollHeight - feed.clientHeight);
    const lamps = new Float32Array(48);
    for (let i = 0; i < 6; i++) {
      const u = i / 5 - 0.5;
      lamps.set([(w / h) * (0.5 + u * 0.9), 0.02 + u * u * 0.09, -u * 0.5 + Math.sin(slide * 1.05 + i * 1.3) * 0.34, 0.5 + 0.22 * Math.sin(slide * 1.7 + i)], i * 4);
    }
    this.lights.draw({ room: ROOM, time: 4 + slide * 1.5, flash: 0, level: 0.85, horizon: HORIZON, lamps, spread: new Float32Array(12).fill(0.1) });
    const g = this.people.getContext('2d');
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    this.crowd.draw(g, { fill: 0.2 + through * 0.8, beat: slide, jump: 0, wild: 0.2 + through * 0.5, clap: false, phones: false, dt: 1e5 });
  }
}
