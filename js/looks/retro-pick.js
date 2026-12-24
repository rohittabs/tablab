// Retro: the pick that hops from note to note. Its tip is where your own pick should be, and it turns
// over for an up strum.

import { clamp, ease, lastAt, lerp } from './score.js';

const EPS = 1e-6;
const BOX = 56; // dots around the pick, big enough to turn it round
const HALF = BOX / 2;

const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
pen.canvas.width = pen.canvas.height = BOX;

/** Where the pick lands for a beat: the dots above its highest and below its lowest note. */
function spot(screen, q, round) {
  const rows = round ? [1 - screen.on, screen.on] : [screen.on, 1 - screen.on];
  const r = rows.find((k) => {
    const u = screen.lines[screen.rows[k]];
    return u && q.t >= u.t0 - EPS && q.t < u.t1 - EPS;
  });
  if (r === undefined) return null;
  const strings = q.notes.map((n) => n.s);
  const lo = Math.min(...strings);
  const hi = Math.max(...strings);
  const { dots } = screen.score;
  const dot = dots[lastAt(dots, q.t)];
  const over = dot && dot.t > q.t - EPS && dot.s === lo ? 5 : 0; // a staccato dot stays in view
  return {
    r,
    x: screen.at(screen.lines[screen.rows[r]], q.t),
    top: screen.ry[r] + lo * screen.sp - 6 - over,
    bottom: screen.ry[r] + hi * screen.sp + 6,
    chord: hi > lo,
    up: q.strum === 'up',
    soft: q.notes.every((n) => n.soft),
  };
}

/** o: what Screen.draw was given */
export function drawPick(screen, o) {
  const { groups } = screen.score;
  const { t, loop, rate, live, now, calm } = o;
  let i = lastAt(groups, t);
  if (loop && i >= 0 && groups[i].t < loop[0] - EPS) i = -1;
  let next = i < 0 && loop ? groups[lastAt(groups, loop[0] - EPS * 3) + 1] : groups[i + 1];
  let due = next ? next.t : Infinity;
  let round = false;
  if (loop && (!next || next.t >= loop[1] - EPS)) { // back to the start of the loop
    next = groups[lastAt(groups, loop[0] - EPS * 3) + 1];
    if (next && next.t >= loop[1] - EPS) next = null;
    due = next ? loop[1] + next.t - loop[0] : Infinity;
    round = true;
  }
  const here = i >= 0 ? spot(screen, groups[i], false) : null;
  const there = next ? spot(screen, next, round) : null;

  if (!live) { // waiting at the cursor
    const s = here || there;
    if (s) mascot(screen, s.x, s.top - (calm ? 0 : Math.abs(Math.sin(now / 420)) * 3), 0, 1, o);
    return;
  }
  if (!here && !there) return;
  const gap = (due - (i >= 0 ? groups[i].t : t)) / rate;
  const age = i >= 0 ? (t - groups[i].t) / rate : 9;
  const left = (due - t) / rate;
  const hop = Math.min(0.36, gap * 0.72);

  // Where it is now: on its note, or sweeping across the strings of a chord.
  const at = here || there;
  const sweep = at.chord ? ease(age / Math.min(0.1, gap * 0.4)) : 0;
  let x = at.x;
  let y = at.up ? lerp(at.bottom, at.top - 2, sweep) : lerp(at.top, at.chord ? at.bottom : at.top, here ? sweep : 0);
  let turn = at.up && here ? Math.PI : 0;
  let squash = 1;
  const jump = calm || !there ? 0 : clamp(1 - left / hop, 0, 1);
  if (here && !here.chord && age < 0.09 && !calm) squash = 1 - 0.3 * (1 - age / 0.09);
  const back = here && here.chord && !here.up && age > 0.12; // it comes back up after a down strum
  if (back && !jump) {
    const k = ease((age - 0.12) / 0.16);
    y = lerp(y, here.top - 3, k);
    x += Math.sin(k * Math.PI) * 5;
  }
  if (!jump && !calm) y -= Math.abs(Math.sin(o.pulse * Math.PI)) * 1.6;
  if (jump) {
    const from = back ? here.top - 3 : y;
    const to = there.up ? there.bottom : there.top - (there.soft ? 5 : 0);
    const k = ease(jump);
    const high = 4 * jump * (1 - jump) * Math.min(13, 4 + hop * 26);
    turn = lerp(turn, there.up ? Math.PI : 0, k) + (gap > 0.62 ? 2 * Math.PI * k : 0); // time for a somersault
    if (at.r === there.r && there.x >= at.x - 1) {
      x = lerp(at.x, there.x, k);
      y = lerp(from, to, k) - high;
    } else if (jump < 0.5) { // out on the right, and in again on the left of the other line
      x = lerp(at.x, screen.W + 12, jump * 2);
      y = from - high;
    } else {
      x = lerp(-12, there.x, jump * 2 - 1);
      y = to - high;
    }
  }
  mascot(screen, x, y, turn, squash, o);
}

function outline() {
  pen.beginPath();
  pen.moveTo(0, 0);
  pen.bezierCurveTo(-2, 0, -3.4, -1.8, -4.4, -3.8);
  pen.lineTo(-7, -9.4);
  pen.bezierCurveTo(-8.4, -13, -6.4, -15, -3, -15);
  pen.lineTo(3, -15);
  pen.bezierCurveTo(6.4, -15, 8.4, -13, 7, -9.4);
  pen.lineTo(4.4, -3.8);
  pen.bezierCurveTo(3.4, -1.8, 2, 0, 0, 0);
  pen.closePath();
}

/** The pick with its tip at x, y: a dark shape with a light edge and a face. */
function mascot(screen, x, y, turn, squash, o) {
  const layer = (draw) => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, BOX, BOX);
    pen.translate(HALF, HALF);
    pen.rotate(turn);
    pen.scale(2 - squash, squash);
    draw();
    return pen.getImageData(0, 0, BOX, BOX).data;
  };
  pen.fillStyle = pen.strokeStyle = '#000';
  const edge = layer(() => {
    outline();
    pen.lineWidth = 2.6;
    pen.stroke();
    pen.fill();
  });
  const body = layer(() => {
    outline();
    pen.fill();
  });
  const blink = !o.calm && (o.now % 3400 < 130 || (o.sleepy && o.now % 1500 < 700));
  const look = o.live || o.calm ? 0.8 : Math.sin(o.now / 900) * 0.9;
  const features = layer(() => {
    for (const side of [-1, 1]) pen.fillRect(side * 3.5 - 1 + look, blink ? -10.2 : -11.6, 2, blink ? 1.1 : 2.4);
    pen.lineWidth = 1.3;
    pen.beginPath();
    if (o.wow) pen.arc(look, -7, 1.3, 0, 7);
    else {
      pen.moveTo(look - 2.4, -8.2);
      pen.lineTo(look, -6.7);
      pen.lineTo(look + 2.4, -8.2);
    }
    pen.stroke();
  });
  const left = Math.round(x) - HALF;
  const top = Math.round(y) - HALF;
  for (let j = 0; j < BOX; j++) {
    for (let i = 0; i < BOX; i++) {
      const a = (j * BOX + i) * 4 + 3;
      if (edge[a] < 110) continue;
      screen.off(left + i, top + j);
      if (body[a] > 127 && features[a] < 127) screen.px(left + i, top + j);
    }
  }
}
