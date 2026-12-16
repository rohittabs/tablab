// On Stage: the people. Each row is a set of cut-out figures, drawn once and then moved to the beat.
// They are only ever seen, never heard.

import { clamp, lerp } from './score.js';
import { css, mix } from './palettes.js';

const ROWS = 7;
const POSES = ['idle', 'one', 'both', 'apart', 'clap', 'phone', 'wide'];
const HANDS = ['horns', 'open', 'fist', 'point', 'open', 'horns', 'fist'];
const WIDTHS = [1, 0.9, 0.86, 1.08, 0.95, 0.88, 1.12];

/** The same "random" number from 0 to 1 every time for the same seed. */
const rnd = (seed) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** One figure, with the middle of the head at 0,0 and a head one unit high each way. */
function person(c, look, pose) {
  const wide = WIDTHS[look];
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const oval = (x, y, a, b) => {
    c.beginPath();
    c.ellipse(x, y, a, b, 0, 0, 7);
    c.fill();
  };
  // shoulders and body
  c.beginPath();
  c.moveTo(-0.4, 0.5);
  c.bezierCurveTo(-0.42, 1.3, -0.9, 1.42, -1.5 * wide, 1.62);
  c.bezierCurveTo(-2.15 * wide, 1.85, -2.2 * wide, 2.5, -2.25 * wide, 3.6);
  c.lineTo(-2.1 * wide, 22);
  c.lineTo(2.1 * wide, 22);
  c.lineTo(2.25 * wide, 3.6);
  c.bezierCurveTo(2.2 * wide, 2.5, 2.15 * wide, 1.85, 1.5 * wide, 1.62);
  c.bezierCurveTo(0.9, 1.42, 0.42, 1.3, 0.4, 0.5);
  c.fill();
  oval(0, 0, 0.78, 1);
  oval(-0.8, 0.08, 0.14, 0.25);
  oval(0.8, 0.08, 0.14, 0.25);
  hair(c, look, oval);

  const limb = (pts, w) => {
    c.lineWidth = w;
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
    c.stroke();
  };
  const arm = (side, ex, ey, hx, hy, kind, turn = 0) => {
    limb([[side * 1.66 * wide, 2.05], [side * ex, ey]], 0.82);
    limb([[side * ex, ey], [side * hx, hy]], 0.6);
    c.save();
    c.translate(side * hx, hy - 0.2);
    c.rotate(side * turn);
    hand(c, kind, oval);
    c.restore();
  };
  const favourite = HANDS[look];
  const side = look % 2 ? 1 : -1;
  if (pose === 'one') arm(side, 2.15, 0.1, 1.85, -2.1, favourite, 0.1);
  else if (pose === 'phone') arm(side, 2.1, 0.5, 1.5, -1.5, 'phone', 0.04);
  else if (pose === 'both') {
    arm(-1, 2.2, 0.15, 1.7, -2.1, favourite, 0.06);
    arm(1, 2.3, 0, 2.05, -2.35, favourite, 0.12);
  } else if (pose === 'wide') {
    arm(-1, 2.75, 0.4, 2.95, -1.8, 'open', 0.22);
    arm(1, 2.7, 0.3, 3.05, -1.95, 'open', 0.26);
  } else if (pose === 'apart') for (const s of [-1, 1]) arm(s, 2.2, -0.1, 1.25, -1.9, 'open', -0.2);
  else if (pose === 'clap') for (const s of [-1, 1]) arm(s, 2.05, -0.3, 0.3, -2.15, 'open', -0.12);
}

function hair(c, look, oval) {
  if (look === 0) oval(0, -0.16, 0.84, 0.94);
  else if (look === 1) {
    c.beginPath();
    c.moveTo(0, -1.14);
    c.bezierCurveTo(1.1, -1.14, 1.02, 0, 1.18, 1.7);
    c.lineTo(0.5, 1.95);
    c.lineTo(-0.5, 1.95);
    c.lineTo(-1.18, 1.7);
    c.bezierCurveTo(-1.02, 0, -1.1, -1.14, 0, -1.14);
    c.fill();
  } else if (look === 2) {
    oval(0, -0.12, 0.86, 0.98);
    oval(0.1, -1.22, 0.4, 0.36);
  } else if (look === 3) {
    oval(0, -0.3, 0.86, 0.8);
    c.beginPath();
    c.moveTo(-0.5, -0.62);
    c.lineTo(-1.42, -0.42);
    c.lineTo(-1.38, -0.24);
    c.lineTo(-0.3, -0.2);
    c.fill();
  } else if (look === 4) oval(0, -0.24, 1.2, 1.12);
  else if (look === 5) {
    oval(0, -0.14, 0.85, 0.96);
    c.beginPath();
    c.moveTo(0.4, -0.9);
    c.bezierCurveTo(1.6, -0.9, 1.35, 0.5, 1.28, 1.2);
    c.bezierCurveTo(1.0, 0.7, 0.95, 0, 0.6, -0.3);
    c.fill();
  } else {
    oval(0, -0.32, 0.88, 0.86);
    oval(0, -1.2, 0.16, 0.16);
  }
}

function hand(c, kind, oval) {
  oval(0, -0.1, 0.36, 0.42);
  const finger = (angle, length, w = 0.2) => {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(Math.sin(angle) * 0.2, -0.2 - Math.cos(angle) * 0.1);
    c.lineTo(Math.sin(angle) * length, -0.2 - Math.cos(angle) * length);
    c.stroke();
  };
  if (kind === 'open') for (const [a, l] of [[-0.42, 0.78], [-0.14, 0.88], [0.14, 0.88], [0.42, 0.76], [1.2, 0.62]]) finger(a, l);
  else if (kind === 'horns') {
    finger(-0.4, 0.95, 0.22);
    finger(0.46, 0.86);
  } else if (kind === 'point') finger(-0.1, 1, 0.23);
  else if (kind === 'fist') oval(0, -0.16, 0.44, 0.44);
  else if (kind === 'phone') c.fillRect(-0.36, -1.12, 0.72, 1.2);
}

let glow = null;
/** The soft light of a phone held up in the dark. */
function phoneLight() {
  if (glow) return glow;
  glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  const x = glow.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.16, 'rgba(255,255,255,.95)');
  g.addColorStop(0.3, 'rgba(230,240,255,.3)');
  g.addColorStop(1, 'rgba(200,220,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return glow;
}

export class Crowd {
  /** Draw every figure once for a stage of w by h, in the colours of the room. */
  bake(w, h, horizon, room) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // silhouettes need no more
    const front = clamp(h * 0.041, 15, 36);
    const rowY = (r) => lerp(horizon * h + h * 0.012, h * 0.985, Math.pow(1 - r / (ROWS - 1), 1.35));
    const lit = room.crowd || room.haze;
    this.rows = [];
    for (let r = 0; r < ROWS; r++) {
      const k = r / (ROWS - 1); // 0 is the front row, 1 the back of the hall
      const near = Math.pow(1 - k, 1.5);
      const R = front * lerp(0.1, 1, near);
      const y = rowY(r);
      const gap = R * lerp(2.5, 3.3, near);
      const ink = mix(room.dark, lit, room.day ? 0.62 * k : 0.46 * Math.pow(k, 1.2));
      const rim = mix(lit, room.hot, room.day ? 0.7 : 0.45);
      const bw = Math.ceil(R * 7.4 * dpr);
      const bh = Math.ceil((R * 5.6 + (r ? rowY(r - 1) - y + front * 0.5 : h * 0.1)) * dpr);
      const looks = r < 4 ? 7 : 4;
      const art = [];
      for (let look = 0; look < looks; look++) {
        art[look] = {};
        for (const pose of POSES) {
          if (pose === 'phone' && !room.phones) continue;
          const c = document.createElement('canvas');
          c.width = bw;
          c.height = bh;
          const x = c.getContext('2d');
          x.translate(bw / 2, R * 4.1 * dpr);
          x.scale(R * dpr, R * dpr);
          if (R > 4) { // light from behind catches the top edge
            x.fillStyle = x.strokeStyle = css(mix(ink, rim, lerp(0.8, 0.35, k)));
            person(x, look, pose);
            x.translate(0, Math.max(0.05, 1.3 / R));
            x.scale(1 - 0.25 / R, 1);
          }
          x.fillStyle = x.strokeStyle = css(ink);
          person(x, look, pose);
          art[look][pose] = c;
        }
      }
      const people = [];
      for (let i = 0; i < Math.ceil(w / gap) + 2; i++) {
        const a = rnd(r * 91 + i * 3.7);
        const b = rnd(r * 17 + i * 9.1 + 5);
        people.push({
          x: (i - 0.5 + (a - 0.5) * 0.55) * gap + (r % 2) * gap * 0.5,
          dy: (b - 0.5) * R * 0.9,
          look: Math.floor(rnd(i * 5.3 + r) * looks),
          phase: a,
          wild: rnd(i * 2.9 + r * 7),
          from: clamp(0.02 + k * 0.62 + (b - 0.3) * 0.34, 0.01, 0.98), // how full the room is when they arrive
          here: 0,
          size: 0.94 + b * 0.14,
        });
      }
      this.rows.push({ R, y, art, people, k, bw: bw / dpr, bh: bh / dpr });
    }
  }

  /** o: { fill, beat, jump, wild, clap, phones, dt } with fill, jump and wild from 0 to 1 */
  draw(c, o) {
    for (let r = ROWS - 1; r >= 0; r--) {
      const row = this.rows[r];
      for (const p of row.people) {
        p.here += ((o.fill >= p.from ? 1 : 0) - p.here) * (1 - Math.exp(-o.dt / 260));
        if (p.here < 0.01) continue;
        const beat = o.beat + (p.phase - 0.5) * 0.16 + row.k * 0.12;
        const f = beat - Math.floor(beat);
        const hop = Math.sin(Math.PI * Math.min(1, f * 1.35)) * o.jump * (0.45 + 0.75 * p.phase);
        const sway = Math.sin((o.beat * Math.PI) / 2 + p.phase * 0.9) * 0.05 * (0.3 + o.jump);
        let pose = 'idle';
        if (o.clap && p.wild < 0.72) pose = f < 0.34 ? 'clap' : 'apart';
        else if (o.phones && p.wild < 0.42) pose = 'phone';
        else if (p.wild < o.wild) pose = p.phase < 0.45 ? 'one' : p.phase < 0.8 ? 'both' : 'wide';
        c.save();
        c.translate(p.x, row.y + p.dy + (1 - p.here) * row.bh - hop * row.R * 1.25);
        c.rotate(sway);
        c.scale(p.size, p.size);
        c.drawImage(row.art[p.look][pose], -row.bw / 2, -row.R * 4.1, row.bw, row.bh);
        if (pose === 'phone' && row.R > 2) {
          const z = row.R * 2.1;
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.9;
          c.drawImage(phoneLight(), (p.look % 2 ? 1 : -1) * 1.5 * row.R - z, -2.25 * row.R - z, 2 * z, 2 * z);
        }
        c.restore();
      }
    }
  }
}
