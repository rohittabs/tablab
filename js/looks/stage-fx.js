// On Stage: sparks where a note is struck, and the confetti when the room is full or the song ends.

import { css, mix } from './palettes.js';

export class Sparks {
  constructor() {
    this.list = [];
  }

  /** `n` sparks from around a note of radius r. */
  add(x, y, r, n, power) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
      const v = (90 + Math.random() * 330) * power;
      this.list.push({ x: x + Math.cos(a) * r * 1.5, y: y + Math.sin(a) * r * 1.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 1.6 + Math.random() * 1.8 });
    }
  }

  draw(g, dt, colour) {
    g.strokeStyle = colour;
    g.lineWidth = 2;
    for (const b of this.list) {
      b.life -= (dt / 1000) * b.fade;
      b.vy += dt * 0.9;
      b.x += (b.vx * dt) / 1000;
      b.y += (b.vy * dt) / 1000;
      g.globalAlpha = Math.max(0, b.life);
      g.beginPath();
      g.moveTo(b.x, b.y);
      g.lineTo(b.x - b.vx * 0.028, b.y - b.vy * 0.028);
      g.stroke();
    }
    this.list = this.list.filter((b) => b.life > 0);
    g.globalAlpha = 1;
  }
}

export class Confetti {
  constructor() {
    this.list = [];
  }

  throw(w, h) {
    const n = Math.min(190, w / 5);
    for (let i = 0; i < n; i++) {
      this.list.push({ x: Math.random() * w, y: -20 - Math.random() * h * 0.9, vx: (Math.random() - 0.5) * 50, vy: 110 + Math.random() * 130, turn: Math.random() * 7, size: 5 + Math.random() * 9, spin: 2 + Math.random() * 6, colour: i % 3 });
    }
  }

  draw(g, dt, time, h, room) {
    if (!this.list.length) return;
    const colours = [css(room.hot), '#fff', css(mix(room.haze, [1, 1, 1], 0.25))];
    for (const p of this.list) {
      p.x += ((p.vx + Math.sin(time / 420 + p.turn) * 46) * dt) / 1000;
      p.y += (p.vy * dt) / 1000;
      p.turn += (p.spin * dt) / 1000;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.turn * 0.5);
      g.scale(1, Math.cos(p.turn));
      g.fillStyle = colours[p.colour];
      g.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      g.restore();
    }
    this.list = this.list.filter((p) => p.y < h + 20);
  }
}
