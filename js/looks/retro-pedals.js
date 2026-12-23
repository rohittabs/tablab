// Retro: six big pedals you can hit without putting the guitar down, or press with the keys 1 to 6.

import { clamp } from './score.js';
import { digit, numberWidth } from './retro-dots.js';

const snail = () => {
  let shell = '';
  for (let a = 0; a <= 6 * Math.PI + 0.01; a += 0.2) {
    const r = 3 + (a / (6 * Math.PI)) * 39;
    shell += `${shell ? 'L' : 'M'}${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
  }
  const marks = Array.from({ length: 11 }, (_, i) => {
    const a = ((-135 + i * 27) * Math.PI) / 180;
    const r = i === 6 ? 73 : 67; // the long mark is full speed
    return `M${(92 + Math.sin(a) * 60).toFixed(1)} ${(61.6 - Math.cos(a) * 60).toFixed(1)}L${(92 + Math.sin(a) * r).toFixed(1)} ${(61.6 - Math.cos(a) * r).toFixed(1)}`;
  }).join('');
  return `<svg viewBox="0 0 200 140" aria-hidden="true"><g fill="var(--cream)"><path d="M4 137C32 137 42 119 60 114L142 114C158 114 162 98 160 80C158 60 168 48 181 53C196 59 198 78 194 99C190 123 175 137 148 137Z"/><circle cx="165" cy="23" r="6.5"/><circle cx="194" cy="26" r="6.5"/></g><path d="M174 56L166 26M186 57L193 29" stroke="var(--cream)" stroke-width="5" stroke-linecap="round"/><path d="M178 82q6 6 13-1" stroke="#14807f" stroke-width="4" fill="none" stroke-linecap="round"/><path d="${marks}" stroke="var(--cream)" stroke-width="3.4" stroke-linecap="round"/></svg><div class="knob" role="slider" tabindex="0" aria-label="Slow speed" aria-valuemin="25" aria-valuemax="150"><svg class="shell" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="50" fill="#f3b45a"/><path d="${shell}" fill="none" stroke="#7a3214" stroke-width="8.5" stroke-linecap="round"/><circle cy="-40" r="5.5" fill="var(--cream)"/></svg></div>`;
};

const snake = () => {
  const lamps = Array.from({ length: 24 }, (_, i) => {
    const a = ((27 + i * 12.85) * Math.PI) / 180;
    return `<circle class="lamp" cx="${(Math.sin(a) * 60).toFixed(1)}" cy="${(-Math.cos(a) * 60).toFixed(1)}" r="4.6"/>`;
  }).join('');
  return `<svg viewBox="0 0 200 140" aria-hidden="true"><g transform="translate(100 70)"><path d="M17 -58A60 60 0 1 1 -20 -56.5" fill="none" stroke="var(--brown)" stroke-width="19" stroke-linecap="round"/><path d="M-30 -62C-18 -77 8 -78 18 -66C23 -60 20 -51 10 -48L-18 -43C-33 -41 -38 -52 -30 -62Z" fill="var(--brown)"/><circle cx="-12" cy="-62" r="4.5" fill="#f0ad1b"/><path d="M14 -58l13 -2M27 -60l7 -5M27 -60l8 3" stroke="#c62a1d" stroke-width="3" stroke-linecap="round" fill="none"/>${lamps}</g></svg>`;
};

const METRONOME = '<svg viewBox="0 0 200 140" aria-hidden="true"><path d="M78 8h44l26 126H52Z" fill="var(--brown)" stroke="var(--brown)" stroke-width="8" stroke-linejoin="round"/><path d="M88 20h24l14 78H74Z" fill="#ffd9df"/><path d="M96 32h8M94 46h12M96 60h8M94 74h12" stroke="var(--brown)" stroke-width="3"/><g class="arm"><path d="M100 108V-2" stroke="var(--cream)" stroke-width="6.5" stroke-linecap="round"/><path d="M87 16h26l-5 22H92Z" fill="#d8301f" stroke="var(--brown)" stroke-width="3.5" stroke-linejoin="round"/></g><circle cx="100" cy="110" r="8" fill="var(--cream)"/></svg>';
const RECORD = '<svg viewBox="0 0 200 140" aria-hidden="true"><g transform="translate(100 70)"><circle r="67" fill="#17181b"/><g class="disc"><g fill="none" stroke="#3d4046" stroke-width="1.5"><circle r="60"/><circle r="53"/><circle r="46"/><circle r="39"/></g><path d="M0 0L-30 -58A65 65 0 0 1 2 -65ZM0 0L30 58A65 65 0 0 1 -2 65Z" fill="#fff" opacity=".13"/><circle r="27" fill="var(--lcd)"/><path d="M-14 -13h28" stroke="#17181b" stroke-width="4" stroke-linecap="round"/><circle r="4.5" fill="#f3efe4"/></g></g></svg>';
const PENCIL = '<svg viewBox="0 0 200 140" aria-hidden="true"><path d="M14 128c22-16 30 10 50-3s24 8 42-2" fill="none" stroke="var(--cream)" stroke-width="7" stroke-linecap="round"/><g transform="rotate(-38 100 70)"><path d="M36 54h100v34H36Z" fill="#f6b731"/><path d="M36 65h100v12H36Z" fill="#ffd874"/><path d="M36 54L4 71l32 17Z" fill="#f4dcb4"/><path d="M15 65L4 71l11 6Z" fill="#1d2433"/><path d="M136 54h14v34h-14Z" fill="#dfe3e6"/><path d="M150 54h12a14 17 0 0 1 0 34h-12Z" fill="#f08da0"/></g></svg>';

// [id, name, what it does, picture, has an on and off lamp, has a number display]
export const PEDALS = [
  ['go', 'Go', 'Play or stop'],
  ['slow', 'Slowpoke', 'Slow speed on or off', snail(), true, true],
  ['loop', 'Loop', 'Loop on or off. While the music plays, press where the loop should start, and again where it should end', snake(), true, true],
  ['tick', 'Tick Tick', 'Metronome', METRONOME, true, true],
  ['open', 'Open', 'Open a song', RECORD],
  ['write', 'Write', 'Write the tab', PENCIL],
];

const LATE = new Set(['open', 'write']); // these put something else under your finger, so they wait until it lifts

export class Pedals {
  /**
   * press(id) is called when a pedal is hit, turn(percent) when the knob is turned. awake() tells if sound
   * is already allowed: until then a touch only counts once the finger lifts, which is what phones ask for.
   */
  constructor({ press, turn, awake }) {
    this.press = press;
    this.turn = turn;
    this.slow = 60;
    this.el = document.createElement('section');
    this.el.className = 'board';
    this.el.setAttribute('aria-label', 'Pedals');
    this.el.innerHTML = PEDALS.map(([id, name, what, art, lamp, display], i) => {
      const body = art ? `<div class="art">${art}</div><span class="pname" aria-hidden="true">${name}</span><span class="sw"><i></i></span>` : `<div class="dome" aria-hidden="true"><b>${name}</b></div>`;
      return `<div class="pedal box" data-pedal="${id}"><button class="stomp" type="button" aria-label="${name}. ${what}" title="${what} (${i + 1})" aria-keyshortcuts="${i + 1}"${lamp ? ' aria-pressed="false"' : ''}></button>${body}${lamp ? '<i class="led"></i>' : ''}${display ? '<canvas class="dots" width="162" height="90"></canvas>' : ''}</div>`;
    }).join('');
    this.boxes = [...this.el.children];
    this.lamps = [...this.el.querySelectorAll('.lamp')];
    this.arm = this.el.querySelector('.arm');
    this.disc = this.el.querySelector('.disc');
    // A finger or a mouse acts when it comes down, like a foot. The keyboard and screen readers click.
    let done = false;
    const pedal = (e) => {
      const stomp = e.target.closest('.stomp');
      return stomp ? stomp.parentNode.dataset.pedal : null;
    };
    this.el.addEventListener('pointerdown', (e) => {
      const id = pedal(e);
      if (!id || e.button > 0) return;
      this._down(id);
      done = !LATE.has(id) && (e.pointerType === 'mouse' || awake());
      if (done) press(id);
    });
    this.el.addEventListener('click', (e) => {
      const id = pedal(e);
      if (!id) return;
      if (e.detail === 0) this.stomp(id);
      else if (!done) press(id);
      done = false;
    });
    this._knob(this.el.querySelector('.knob'));
  }

  box(id) {
    return this.boxes.find((b) => b.dataset.pedal === id);
  }

  stomp(id) {
    this._down(id);
    this.press(id);
  }

  _down(id) {
    const box = this.box(id);
    box.classList.add('hit');
    clearTimeout(box.timer);
    box.timer = setTimeout(() => box.classList.remove('hit'), 130);
  }

  _knob(knob) {
    this.knob = knob;
    let from = null;
    const set = (v) => {
      v = clamp(Math.round(v / 5) * 5, 25, 150);
      if (v !== this.slow || !this.slowOn) this.turn(v);
    };
    knob.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      knob.setPointerCapture(e.pointerId);
      from = { x: e.clientX, y: e.clientY, v: this.slow };
    });
    knob.addEventListener('pointermove', (e) => {
      const way = from ? e.clientX - from.x + from.y - e.clientY : 0;
      if (Math.abs(way) > 3) set(from.v + way * 0.55);
    });
    for (const type of ['pointerup', 'pointercancel']) knob.addEventListener(type, () => (from = null));
    knob.addEventListener('wheel', (e) => {
      e.preventDefault();
      set(this.slow - Math.sign(e.deltaY) * 5);
    }, { passive: false });
    knob.addEventListener('keydown', (e) => {
      const step = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      set(this.slow + step);
    });
  }

  /** s: { playing, slow, slowOn, loop, laps, click, bpm } */
  paint(s) {
    this.slow = s.slow;
    this.slowOn = s.slowOn;
    const go = this.box('go');
    const word = s.playing ? 'Stop' : 'Go';
    const label = go.querySelector('b');
    if (label.textContent !== word) label.textContent = word;
    go.classList.toggle('playing', s.playing);
    for (const [id, on, number] of [['slow', s.slowOn, s.slow], ['loop', s.loop, s.laps], ['tick', s.click, s.bpm]]) {
      const box = this.box(id);
      box.querySelector('.led').classList.toggle('on', on);
      box.querySelector('.stomp').setAttribute('aria-pressed', String(on));
      this._display(box.querySelector('.dots'), String(number));
    }
    this.el.querySelector('.shell').style.transform = `rotate(${-135 + ((s.slow - 25) / 125) * 270}deg)`;
    this.knob.setAttribute('aria-valuenow', s.slow);
    this.knob.setAttribute('aria-valuetext', `${s.slow} percent`);
  }

  /** Red numbers, 27 by 15 dots. */
  _display(canvas, text) {
    if (canvas.dataset.text === text) return;
    canvas.dataset.text = text;
    const g = canvas.getContext('2d');
    const dot = (x, y, r) => {
      g.beginPath();
      g.arc(x * 6 + 3, y * 6 + 3, r, 0, 7);
      g.fill();
    };
    g.shadowBlur = 0;
    g.clearRect(0, 0, 162, 90);
    g.fillStyle = 'rgba(255,60,30,.1)';
    for (let y = 0; y < 15; y++) for (let x = 0; x < 27; x++) dot(x, y, 2.1);
    g.shadowColor = '#ff3a1c';
    g.shadowBlur = 7;
    g.fillStyle = '#ff6a45';
    let left = Math.ceil((27 - numberWidth(text)) / 2);
    for (const c of text) {
      const rows = digit(c);
      rows.forEach((row, j) => [...row].forEach((on, i) => on === '#' && dot(left + i, j + 3, 2.6)));
      left += rows[0].length + 1;
    }
  }

  /** The lamps round the loop pedal (0 to 1), the arm of the metronome (degrees) and the record (degrees). */
  move({ ring, arm, disc }) {
    const n = Math.ceil(ring * this.lamps.length);
    if (n !== this.lit) {
      this.lit = n;
      this.lamps.forEach((lamp, i) => lamp.classList.toggle('on', i < n));
    }
    this.arm.setAttribute('transform', `rotate(${arm.toFixed(1)} 100 110)`);
    this.disc.setAttribute('transform', `rotate(${(disc % 360).toFixed(1)})`);
  }
}
