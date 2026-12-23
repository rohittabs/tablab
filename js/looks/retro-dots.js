// Retro: the dots of the screen. Everything is drawn on a tiny canvas, one pixel for every dot, then
// blown up with gaps between the dots and a soft shadow behind them. Dots take a moment to darken and
// to fade, like the real thing.

// Fret numbers, 7 by 9 dots ("1" is 4 wide). The last one is a dead note.
const BIG = (() => {
  const rows = `
.#####. ..## .#####. .#####. ....##. ####### ..####. ####### .#####. .#####. .......
##...## .### ##...## ##...## ...###. ##..... .##.... .....## ##...## ##...## ##...##
##...## #### .....## .....## ..####. ##..... ##..... ....##. ##...## ##...## .##.##.
##...## ..## ....##. .....## .##.##. ######. ######. ....##. ##...## ##...## ..###..
##...## ..## ...##.. ..####. ##..##. .....## ##...## ...##.. .#####. ##...## ..###..
##...## ..## ..##... .....## ####### .....## ##...## ...##.. ##...## .###### ..###..
##...## ..## .##.... .....## ....##. .....## ##...## ..##... ##...## .....## .##.##.
##...## ..## ##..... ##...## ....##. ##...## ##...## ..##... ##...## ....##. ##...##
.#####. ..## ####### .#####. ....##. .#####. .#####. ..##... .#####. .####.. .......`.trim().split('\n').map((r) => r.split(' '));
  const glyphs = rows[0].map((_, i) => rows.map((r) => r[i]));
  return Object.fromEntries([...'0123456789x'].map((c, i) => [c, glyphs[i]]));
})();

// The same without one of the rows that are twice there, for strings that are close together.
const LOW = Object.fromEntries(Object.entries(BIG).map(([c, rows]) => [c, rows.filter((_, i) => i !== (c === 'x' ? 4 : 6))]));

// Letters, 5 dots wide and 7 high. Each pair of hex digits is one column, with its lowest bit on top.
const SMALL = Object.fromEntries(`
A7C1211127C B7F49494936 C3E41414122 D7F4141413E E7F49494941 F7F09090901 G3E41415173 H7F0808087F I00417F4100
J2040413F01 K7F08142241 L7F40404040 M7F021C027F N7F0408107F O3E4141413E P7F09090906 Q3E4151215E R7F09192946
S2649494932 T01017F0101 U3F4040403F V1F2040201F W3F4038403F X6314081463 Y0304780403 Z6159494D43
a2054545478 b7F48444438 c3844444428 d384444487F e3854545418 f087E090102 g0C5252523E h7F08040478 i00447D4000
j2040443D00 k7F10284400 l00417F4000 m7C04180478 n7C08040478 o3844444438 p7C14141408 q081414187C r7C08040408
s4854545420 t043F444020 u3C4040207C v1C2040201C w3C4030403C x4428102844 y0C5050503C z4464544C44
03E5149453E 100427F4000 27249494946 32141494D33 41814127F10 52745454539 63C4A494931 74121110907 83649494936
94649291E00 #147F147F14 %2313086462 -0808080808 .0060600000 ,0050300000 !00005F0000 ?0201590906 /2010080402
+08083E0808 '0000030000 "0007000700 (001C224100 )0041221C00 <0814224100 >0041221408 =1414141414 *14083E0814
:0036360000 ;0056360000 &3649552250 _4040404040 [007F414100 ]0041417F00 °0609090600`
  .trim().split(/\s+/).map((g) => [g[0], [0, 2, 4, 6, 8].map((i) => parseInt(g.substr(1 + i, 2), 16))]));

const SAME = { '♯': '#', '♭': 'b', '’': "'", '‘': "'", '“': '"', '”': '"', '\u2013': '-', '\u2014': '-', '…': '...', '·': '.', '×': 'x', '¼': '1/4', '½': '1/2', '¾': '3/4' };
const FOREIGN = '600 9px system-ui, sans-serif';
const INK = [22, 28, 16];
const spelt = new Map();

/** The letters of a text that this screen knows, or null when it has others, like Hindi or Japanese. */
function spell(text) {
  if (!spelt.has(text)) {
    if (spelt.size > 400) spelt.clear();
    const plain = [...text.replace(/(\d)([¼½¾])/g, '$1 $2')].map((c) => SAME[c] || c).join('').normalize('NFKD').replace(/\p{M}/gu, '');
    spelt.set(text, /^[\x20-\x7e°]*$/.test(plain) ? [...plain].map((c) => (c === ' ' || SMALL[c] ? c : '?')) : null);
  }
  return spelt.get(text);
}

/** How many dots wide a fret number is. */
export const numberWidth = (t) => [...t].reduce((w, c) => w + BIG[c][0].length + 1, -1);

/** The rows of one big number, for the little red displays on the pedals. */
export const digit = (c) => BIG[c];

export class Dots {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    const layer = (opts) => document.createElement('canvas').getContext('2d', opts);
    this.x = layer({ willReadFrequently: true }); // which dots should be dark
    this.s = layer(); // how dark they are by now
  }

  /** w by h in CSS pixels, p device pixels for every dot. */
  fit(w, h, dpr, p) {
    const { canvas } = this;
    this.p = p;
    this.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    this.W = Math.floor(canvas.width / p);
    this.H = Math.floor(canvas.height / p);
    this.ox = Math.floor((canvas.width - this.W * p) / 2);
    this.oy = Math.floor((canvas.height - this.H * p) / 2);
    for (const c of [this.x, this.s]) {
      c.canvas.width = this.W;
      c.canvas.height = this.H;
    }
    this.state = new Float32Array(this.W * this.H);
    this.image = this.s.createImageData(this.W, this.H);
    this.still = 0;
    const tile = document.createElement('canvas');
    tile.width = tile.height = p;
    const g = tile.getContext('2d');
    const gap = Math.max(1, Math.round(p * 0.13));
    g.fillStyle = p > 3 ? '#000' : 'rgba(0,0,0,.4)';
    g.fillRect(p - gap, 0, gap, p);
    g.fillRect(0, p - gap, p, gap);
    this.grid = this.g.createPattern(tile, 'repeat');
    this.grid.setTransform(new DOMMatrix().translate(this.ox, this.oy));
  }

  /** The dot under a point in CSS pixels. */
  dot(x, y) {
    return [(x * this.dpr - this.ox) / this.p, (y * this.dpr - this.oy) / this.p];
  }

  px(x, y, w = 1, h = 1, a = 1) {
    this.x.globalAlpha = a;
    this.x.fillRect(Math.round(x), Math.round(y), w, h);
  }

  off(x, y, w = 1, h = 1) {
    this.x.clearRect(Math.round(x), Math.round(y), w, h);
  }

  /** How many dots wide a text is. */
  wide(text) {
    const letters = spell(text);
    if (letters) return letters.reduce((w, c) => w + (c === ' ' ? 4 : 6), -1);
    this.x.font = FOREIGN;
    return Math.ceil(this.x.measureText(text).width);
  }

  /** Small letters with their top left at x, y. With `cut` they are cut out of what is dark. */
  text(text, x, y, a = 1, cut = false) {
    x = Math.round(x);
    y = Math.round(y);
    const letters = spell(text);
    if (!letters) {
      const g = this.x;
      g.globalAlpha = a;
      g.font = FOREIGN;
      if (cut) g.globalCompositeOperation = 'destination-out';
      g.fillText(text, x, y + 7);
      g.globalCompositeOperation = 'source-over';
      return;
    }
    for (const c of letters) {
      if (c === ' ') {
        x += 4;
        continue;
      }
      SMALL[c].forEach((col, i) => {
        for (let j = 0; j < 7; j++) {
          if (!((col >> j) & 1)) continue;
          if (cut) this.off(x + i, y + j);
          else this.px(x + i, y + j, 1, 1, a);
        }
      });
      x += 6;
    }
  }

  /** The text cut short to fit in `room` dots. */
  short(text, room) {
    if (this.wide(text) <= room) return text;
    const letters = [...text];
    while (letters.length && this.wide(`${letters.join('')}...`) > room) letters.pop();
    return letters.length ? `${letters.join('').trimEnd()}...` : '';
  }

  /** Fret numbers, k dots for every dot. With `low` they are 8 dots high instead of 9. */
  big(text, x, y, a = 1, { k = 1, cut = false, low = false } = {}) {
    x = Math.round(x);
    y = Math.round(y);
    for (const c of text) {
      const rows = (low ? LOW : BIG)[c];
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] !== '#') continue;
          if (cut) this.off(x + i * k, y + j * k, k, k);
          else this.px(x + i * k, y + j * k, k, k, a);
        }
      });
      x += (rows[0].length + 1) * k;
    }
  }

  clear() {
    this.x.globalAlpha = 1;
    this.x.fillStyle = '#000';
    this.x.clearRect(0, 0, this.W, this.H);
  }

  /** Put the dots on the page. Returns false once nothing changes any more. */
  show(dt) {
    const { state, image, W, H, p, ox, oy, g, canvas } = this;
    const want = this.x.getImageData(0, 0, W, H).data;
    const out = image.data;
    const up = 1 - Math.exp(-dt / 22);
    const down = 1 - Math.exp(-dt / 62);
    let moving = false;
    for (let i = 0, j = 3; i < state.length; i++, j += 4) {
      const target = want[j] / 255;
      const gap = target - state[i];
      if (gap) {
        state[i] = Math.abs(gap) < 0.02 ? target : state[i] + gap * (gap > 0 ? up : down);
        moving = true;
      }
      out[j - 3] = INK[0];
      out[j - 2] = INK[1];
      out[j - 1] = INK[2];
      out[j] = 9 + state[i] * 236; // a dot that is off still shows a little
    }
    if (!moving && this.still > 2) return false;
    this.still = moving ? 0 : this.still + 1;
    this.s.putImageData(image, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.s.canvas, ox, oy, W * p, H * p);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = this.grid;
    g.globalAlpha = 0.62;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = 0.2;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.s.canvas, ox + p * 0.75, oy + p * 1.1, W * p, H * p);
    g.globalAlpha = 1;
    return true;
  }
}
