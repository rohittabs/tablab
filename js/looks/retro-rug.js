// Retro: the rug under the pedals, woven knot by knot with a pattern for every set of colours, and the
// patch leads between the boxes.

import { clamp } from './score.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16));
const REPEAT = [26, 22, 30, 20, 24, 28]; // knots before each pattern repeats

/** colours: [field, dark, light, accent, second accent]. kind: 0 to 5, which pattern. */
function weave(canvas, w, h, dpr, colours, kind) {
  const knot = w < 700 ? 4 : 5;
  const C = colours.map(rgb);
  const nx = Math.ceil(w / knot);
  const ny = Math.ceil(h / knot);
  let seed = 7 + kind * 31;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Some rows of wool are a little darker or lighter than the rest.
  let shade = 0;
  const rows = Array.from({ length: ny }, () => {
    if (random() < 0.16) shade = (random() - 0.5) * 0.17;
    return shade;
  });

  const P = REPEAT[kind];
  const fold = (x, n) => Math.abs((Math.abs(x - Math.round(n / 2)) % P) - P / 2); // the pattern starts in the middle
  const colourAt = (x, y) => {
    const ex = Math.min(x, nx - 1 - x);
    const ey = Math.min(y, ny - 1 - y);
    const edge = Math.min(ex, ey);
    if (edge < 1) return 1;
    if (edge < 2) return 2;
    if (edge < 7) { // a border of steps
      const q = (ex < ey ? y : x) % 8;
      return edge - 2 <= (q < 4 ? q : 7 - q) ? 3 : 1;
    }
    if (edge < 8) return 2;
    if (kind === 1) { // zigzags
      const z = (Math.abs((x % 16) - 8) + y) % 18;
      return z < 2 ? 2 : z < 6 ? 0 : z < 8 ? 3 : z < 13 ? 1 : 4;
    }
    if (kind === 3) { // stripes with diamonds
      const z = y % 26;
      if (z < 2 || z === 12) return 2;
      if (z < 12) {
        const q = Math.abs((x % 12) - 6) + Math.abs(z - 7);
        return q < 2 ? 3 : q < 5 ? 4 : 0;
      }
      return (x + (z % 2) * 2) % 4 < 2 && z % 4 < 2 ? 3 : 1;
    }
    const dx = fold(x, nx);
    const dy = fold(y, ny);
    const m = Math.floor(dx / 2) * 2 + Math.floor(dy / 2) * 2;
    if (kind === 4) return m < 4 ? 3 : m < 8 ? 2 : m < 12 ? 1 : m < 14 ? 2 : 0;
    if (m < 16) return m < 3 ? 3 : m < 6 ? 2 : m < 10 ? 1 : m < 12 ? 2 : 4;
    return dx > P / 2 - 3 && dy > P / 2 - 3 ? 3 : 0;
  };

  const small = document.createElement('canvas');
  small.width = nx;
  small.height = ny;
  const sg = small.getContext('2d');
  const image = sg.createImageData(nx, ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const c = C[colourAt(x, y)];
      const light = 1 + rows[y] + (random() - 0.5) * 0.17;
      const i = (y * nx + x) * 4;
      for (let k = 0; k < 3; k++) image.data[i + k] = clamp(c[k] * light, 0, 255);
      image.data[i + 3] = 255;
    }
  }
  sg.putImageData(image, 0, 0);

  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  const z = Math.max(1, Math.round(knot * dpr));
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, nx * z, ny * z);
  // Every knot is round, with its light side up.
  const tile = document.createElement('canvas');
  tile.width = tile.height = z;
  const tg = tile.getContext('2d');
  for (let x = 0; x < z; x++) {
    for (let y = 0; y < z; y++) {
      const u = (x + 0.5) / z - 0.5;
      const v = (y + 0.5) / z - 0.5 + u * 0.3;
      const l = 1 - 3.4 * u * u - 3.1 * v * v;
      tg.fillStyle = l > 0.62 ? `rgba(255,255,255,${(l - 0.62) * 0.32})` : `rgba(0,0,0,${(0.62 - l) * 0.62})`;
      tg.fillRect(x, y, 1, 1);
    }
  }
  g.fillStyle = g.createPattern(tile, 'repeat');
  g.fillRect(0, 0, canvas.width, canvas.height);
  // One lamp, high on the left.
  const lamp = g.createRadialGradient(canvas.width * 0.2, 0, 0, canvas.width * 0.3, canvas.height * 0.2, Math.hypot(canvas.width, canvas.height));
  lamp.addColorStop(0, 'rgba(255,238,205,.2)');
  lamp.addColorStop(0.4, 'rgba(0,0,0,0)');
  lamp.addColorStop(1, 'rgba(12,6,10,.55)');
  g.fillStyle = lamp;
  g.fillRect(0, 0, canvas.width, canvas.height);
}

const LEADS = ['#23242a', '#d9d4c5', '#b3342a', '#2b6f8f', '#23242a', '#c98d2a'];

/** Leads from each box to the next one, found from where the boxes really are. */
function plugIn(svg, rects) {
  const R = rects.filter((r) => r.width);
  const out = [];
  for (let i = 0; i + 1 < R.length; i++) {
    const [a, b] = [R[i], R[i + 1]];
    const colour = LEADS[i % LEADS.length];
    if (b.left >= a.right - 2 && Math.abs(b.top - a.top) < a.height * 0.6) { // side by side
      const [x1, y1, x2, y2] = [a.right, b.top + Math.min(a.height, b.height) * 0.3, b.left, b.top + b.height * 0.3];
      const gap = x2 - x1;
      out.push([`M${x1 - 8} ${y1}L${x1 + gap * 0.18} ${y1}C${x1 + gap * 0.7} ${y1} ${x2 - gap * 0.7} ${y2} ${x2 - gap * 0.18} ${y2}L${x2 + 8} ${y2}`, colour, [[x1 - 4, y1], [x2 - 9, y2]]]);
    } else if (b.right > a.right - 8) { // round the side, to the row below
      const [x1, y1, x2, y2] = [a.right, a.top + a.height * 0.62, b.right, b.top + b.height * 0.3];
      out.push([`M${x1 - 8} ${y1}C${x1 + 34} ${y1} ${x2 + 34} ${y2} ${x2 - 8} ${y2}`, colour, [[x1 - 4, y1], [x2 - 4, y2]]]);
    }
  }
  svg.innerHTML = `<defs><linearGradient id="jack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f8f9"/><stop offset=".35" stop-color="#aeb3b8"/><stop offset=".6" stop-color="#6a6f75"/><stop offset="1" stop-color="#cfd3d6"/></linearGradient></defs>${out
    .map(([d, colour, jacks]) => `<path d="${d}" transform="translate(3 7)" stroke="rgba(0,0,0,.38)" stroke-width="11"/><path d="${d}" stroke="${colour}" stroke-width="9"/><path d="${d}" transform="translate(-1 -2)" stroke="rgba(255,255,255,.38)" stroke-width="2"/>${jacks
      .map(([x, y]) => `<rect x="${x}" y="${y - 9}" width="13" height="18" rx="2.5" fill="url(#jack)" stroke="rgba(0,0,0,.5)"/>`)
      .join('')}`)
    .join('')}`;
}

export class Rug {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'floor';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = '<canvas></canvas><canvas></canvas><i class="roll"></i><svg class="leads" xmlns="http://www.w3.org/2000/svg"></svg>';
    this.sheets = [...this.el.querySelectorAll('canvas')];
    this.roll = this.el.querySelector('.roll');
    this.svg = this.el.querySelector('svg');
    this.top = 0;
  }

  /** Lay the rug for a set of colours. With `rolled` it rolls out over the one that is there. */
  lay(colours, kind, rolled) {
    const { innerWidth: w, innerHeight: h } = window;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (rolled) this.top = 1 - this.top;
    const sheet = this.sheets[this.top];
    weave(sheet, w, h, dpr, colours, kind);
    sheet.style.zIndex = 1;
    this.sheets[1 - this.top].style.zIndex = 0;
    if (!rolled || !sheet.animate) return;
    const how = { duration: 620, easing: 'cubic-bezier(.5, 0, .2, 1)' };
    sheet.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], how);
    this.roll.style.background = `linear-gradient(90deg, rgba(0,0,0,.5), rgba(255,255,255,.3) 38%, rgba(0,0,0,.55)), ${colours[1]}`;
    this.roll.animate([{ transform: 'translateX(-60px)', opacity: 1 }, { transform: `translateX(${w}px)`, opacity: 1 }], how);
  }

  /** rects: where the boxes are, in the order of the signal. */
  connect(rects) {
    plugIn(this.svg, rects);
  }
}
