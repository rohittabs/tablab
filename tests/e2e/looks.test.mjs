// Browser tests for the themes: choosing one, playing and writing in On Stage and Retro, the signs of the tab in
// them, phones, and what every theme has: Open, the sounds and the Loop section.

import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newSong, openLibrary, setup, song } from './helpers.mjs';
import { symbols } from '../symbols.mjs';

let env;
before(async () => {
  env = await setup();
});
afterEach(() => env.closePages());
after(async () => {
  await env.close();
});

const open = (options) => env.open({ look: 'classic', ...options });
const root = (page) => page.evaluate(() => ({ look: document.documentElement.dataset.look, view: document.documentElement.dataset.view, theme: document.documentElement.dataset.theme }));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('tablab.prefs')) || {});
const playing = (page) => page.waitForFunction(() => window.tablab.engine.isPlaying());
const stopped = (page) => page.waitForFunction(() => !window.tablab.engine.isPlaying());

/** TabLab in a theme, chosen through the picker. */
async function openIn(look, options) {
  const page = await open(options);
  await choose(page, look);
  return page;
}
async function choose(page, look) {
  await page.click('#btn-look');
  await page.check(`#dlg-look input[name=look][value=${look}]`, { force: true });
  await page.click('#dlg-look button[value=ok]');
  await page.waitForFunction((l) => document.documentElement.dataset.look === l && (l === 'classic' || !!window.tablab.looks.show), look);
  // The dialog's close event comes a moment after it shuts, and gives the keys back to the tab or stage.
  // Keys pressed before that would go to the Theme button.
  await page.waitForFunction(() => !document.querySelector('#dlg-look').open && ['score', 'show'].includes(document.activeElement && document.activeElement.id));
}

/** Wait until the pedals of Retro have landed and its screen is on. */
const landed = (page) => page.waitForFunction(() => !document.body.classList.contains('hello'));

describe('choosing a theme', () => {
  it('changes the theme, remembers it, and goes back to Classic without leaving anything behind', async () => {
    const page = await openIn('classic');
    const before = await page.evaluate(() => [document.body.childElementCount, document.documentElement.getAttribute('style') || '', document.querySelector('meta[name="theme-color"]').content]);
    for (const look of ['stage', 'retro']) {
      await choose(page, look);
      assert.deepEqual(await root(page), { look, view: 'show', theme: look === 'stage' ? 'dark' : 'light' });
      assert.equal((await saved(page)).look, look);
      await page.reload();
      await page.evaluate(() => window.tablab.ready);
      assert.equal((await root(page)).look, look, 'still there after a reload');
      assert.ok(await page.isVisible('#show'));
    }
    await choose(page, 'classic');
    assert.deepEqual(await root(page), { look: 'classic', view: 'write', theme: 'light' });
    assert.ok(await page.isHidden('#show'));
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => [document.body.childElementCount, document.documentElement.getAttribute('style') || '', document.querySelector('meta[name="theme-color"]').content]);
    assert.deepEqual(after, before);
    assert.deepEqual(page.errors, []);
  });

  it('keeps a song in its own colours until a colour is picked', async () => {
    const page = await openIn('stage');
    const floor = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--floor'));
    const own = await floor();
    await page.click('#btn-look');
    await page.check('#look-shades input[value=blue]', { force: true });
    assert.notEqual(await floor(), own);
    assert.deepEqual((await saved(page)).colours, { stage: 'blue', retro: null });
    await page.check('#look-shades input[value=""]', { force: true });
    assert.equal(await floor(), own);
    assert.deepEqual(page.errors, []);
  });

  it('opens with settings that are damaged', async () => {
    const page = await open();
    for (const prefs of [{ look: 'purple' }, { look: 'stage', view: 7, colours: null }, { look: 'retro', colours: 'red' }, { look: 'constructor' }]) {
      await page.evaluate((p) => localStorage.setItem('tablab.prefs', JSON.stringify(p)), prefs);
      await page.reload();
      await page.evaluate(() => window.tablab.ready);
      assert.equal((await root(page)).look, ['stage', 'retro'].includes(prefs.look) ? prefs.look : 'classic');
    }
    assert.deepEqual(page.errors, []);
  });

  it('is shared with the About page and the tour', async () => {
    const page = await open();
    await page.goto(env.base + 'about.html');
    await page.check('#themes input[value=retro]', { force: true });
    assert.equal((await root(page)).look, 'retro');
    await page.goto(env.base + 'slides.html');
    assert.equal((await root(page)).look, 'retro');
    await page.goto(env.base + '?nosw');
    await page.evaluate(() => window.tablab.ready);
    assert.equal((await root(page)).look, 'retro');
    assert.deepEqual(page.errors, []);
  });
});

describe('On Stage', () => {
  it('plays from the stage, and edits nothing until Write is pressed', async () => {
    const page = await openIn('stage');
    const before = await song(page);
    for (const key of ['5', 'Delete', 'h', 'Enter', 'Control+x']) await page.keyboard.press(key);
    assert.deepEqual((await song(page)).measures, before.measures);
    await page.keyboard.press('c'); // two bars
    await page.keyboard.press('c'); // off
    await page.keyboard.press('Space');
    await playing(page);
    assert.equal(await page.textContent('#btn-play .word'), 'Stop');
    await page.keyboard.press('PageDown');
    await stopped(page);
    await page.keyboard.press('w');
    assert.equal((await root(page)).view, 'write');
    await page.keyboard.press('7');
    assert.notDeepEqual((await song(page)).measures, before.measures);
    assert.deepEqual(page.errors, []);
  });

  it('fills the room while a song plays, and remembers it for that song', async () => {
    const page = await openIn('stage');
    const fill = () => page.evaluate(() => window.tablab.looks.show.fill);
    const empty = await fill();
    await page.evaluate(() => window.tablab.startPlayback(0, { countIn: 0 }));
    await page.waitForFunction((was) => window.tablab.looks.show.fill > was, empty);
    const later = await fill();
    await page.evaluate(() => window.tablab.stopPlayback());
    await page.waitForTimeout(300);
    assert.ok((await fill()) < later + 0.02, 'nobody comes in while it is quiet');
    assert.deepEqual(page.errors, []);
  });
});

describe('Retro', () => {
  it('has six pedals that work with the keys 1 to 6', async () => {
    const page = await openIn('retro');
    await page.keyboard.press('2');
    await page.waitForFunction(() => document.querySelector('#in-speed').value === '0.6');
    await page.keyboard.press('2');
    await page.waitForFunction(() => document.querySelector('#in-speed').value === '1');
    const pressed = (id) => page.getAttribute(id, 'aria-pressed');
    const click = await pressed('#btn-metronome');
    await page.keyboard.press('4');
    assert.notEqual(await pressed('#btn-metronome'), click);
    await page.keyboard.press('3');
    assert.equal(await pressed('#btn-loop'), 'true');
    await page.keyboard.press('3');
    assert.equal(await pressed('#btn-loop'), 'false');
    await page.keyboard.press('1');
    await playing(page);
    await page.keyboard.press('1');
    await stopped(page);
    await page.keyboard.press('5');
    assert.ok(await page.isVisible('#dlg-library'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('6');
    assert.equal((await root(page)).view, 'write');
    assert.deepEqual(page.errors, []);
  });

  it('loops from one press of Loop to the next', async () => {
    const page = await openIn('retro');
    await page.evaluate(() => {
      window.tablab.setSpeed(1.5);
      return window.tablab.startPlayback(0, { countIn: 0 });
    });
    await page.keyboard.press('PageUp');
    await page.waitForFunction(() => window.tablab.looks.show.arm === 0);
    await page.waitForFunction(() => (window.tablab.engine.position() || { tick: 0 }).tick > 960 * 4 + 200, null, { timeout: 15000 });
    await page.keyboard.press('PageUp');
    await page.waitForFunction(() => !!window.tablab.engine.loop);
    const { start, end, bars } = await page.evaluate(() => {
      const { engine, looks } = window.tablab;
      return { start: engine.loop.startTick, end: engine.loop.endTick, bars: looks.show.score.bars.map((b) => Math.round((b.t + b.d) * 960)) };
    });
    assert.equal(start, 0);
    assert.equal(end, bars[1], 'two bars');
    assert.deepEqual(page.errors, []);
  });
});

for (const look of ['stage', 'retro']) {
  describe(`${look} on every screen`, () => {
    it('starts a new song in the tab', async () => {
      const page = await openIn(look);
      await page.click('#btn-new');
      await page.keyboard.press('Escape');
      assert.equal((await root(page)).view, 'show');
      await newSong(page, { instrument: 'ukulele' });
      assert.equal((await root(page)).view, 'write');
      await page.keyboard.press('3');
      assert.equal((await song(page)).measures[0].beats[0].notes[0].fret, 3);
      await page.keyboard.press('w');
      await page.evaluate(() => window.tablab.startPlayback(0, { countIn: 0 }));
      await page.waitForTimeout(400);
      assert.deepEqual(page.errors, []);
    });

    it('fits phones, tablets and laptops, upright and sideways, with big enough buttons', async () => {
      const page = await openIn(look, { context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, viewport: { width: 390, height: 844 } });
      await landed(page);
      for (const view of ['show', 'write']) {
        await page.evaluate((v) => window.tablab.looks.setView(v), view);
        for (const [width, height] of [[320, 568], [390, 844], [844, 390], [820, 1180], [1180, 820], [1440, 900]]) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(200);
          const { wide, out, small } = await page.evaluate(() => {
            const buttons = [...document.querySelectorAll('.topbar button, .player button, .pedals button')].filter((el) => el.checkVisibility() && el.getBoundingClientRect().width);
            const name = (el) => `${el.id || el.className} ${JSON.stringify(el.getBoundingClientRect())}`;
            return {
              wide: document.documentElement.scrollWidth - innerWidth,
              out: buttons.filter((el) => { const r = el.getBoundingClientRect(); return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }).map(name),
              small: buttons.filter((el) => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map(name),
            };
          });
          assert.deepEqual({ wide, out, small }, { wide: 0, out: [], small: [] }, `${view} at ${width} by ${height}`);
        }
      }
      assert.deepEqual(page.errors, []);
    });

    it('opens its menus on top of everything, the number pad too', async () => {
      const page = await openIn(look, { context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, viewport: { width: 844, height: 390 } });
      for (const view of ['show', 'write']) {
        await page.evaluate((v) => window.tablab.looks.setView(v), view);
        for (const [button, menu] of [['#btn-export', '#menu-export'], ['#btn-mixer', '#mixer']]) {
          await page.click(button);
          const covered = await page.$$eval(`${menu} :is(button, input)`, (all) => all.filter((el) => {
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !top || !(el.contains(top) || top.closest('label')?.contains(el));
          }).map((el) => el.id || el.textContent));
          assert.deepEqual(covered, [], `${menu} in ${view}`);
          await page.keyboard.press('Escape');
        }
      }
      assert.deepEqual(page.errors, []);
    });

    it('opens offline, ready to play', async () => {
      const page = await open({ query: '' });
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await page.evaluate(() => window.tablab.ready);
      await page.evaluate(() => window.tablab.engine.getSound());
      await page.waitForFunction(async () => !!(await caches.match('assets/sounds/acoustic.mp3')));
      await env.connect(false);
      try {
        await choose(page, look);
        await page.reload();
        await page.evaluate(() => window.tablab.ready);
        assert.equal((await root(page)).look, look);
        assert.ok(await page.evaluate(() => [...document.fonts].some((f) => f.status === 'loaded')), 'the fonts are there too');
        await page.keyboard.press('Space');
        await playing(page);
        assert.deepEqual(page.errors, []);
      } finally {
        await env.connect(true);
      }
    });
  });
}

describe('the signs of the tab', () => {
  const STACCATO = [[0, 2], [0.5, 2], [1, 0], [1.5, 0], [2, 5], [3, 0]]; // bar 13: the beat and the string of every dot
  /** Go to a bar, where `wanted` has to be drawn. Returns every text that is. */
  const texts = async (page, bar, ...wanted) => {
    await page.evaluate((m) => {
      window.__texts = new Set();
      window.tablab.editor.setCursor(m - 1, 0);
    }, bar);
    await page.waitForFunction((all) => window.__texts.size > 0 && all.every((text) => window.__texts.has(text)), wanted, { timeout: 5000 }).catch(() => {});
    const drawn = await page.evaluate(() => [...window.__texts]);
    assert.deepEqual(wanted.filter((text) => !drawn.includes(text)), [], `missing in bar ${bar}, which has ${drawn.join(' ')}`);
    return drawn;
  };

  it('On Stage has palm mutes, the size of bends, ghost notes, bar numbers and time signatures', async () => {
    const page = await openIn('stage');
    await page.evaluate(() => {
      window.__texts = new Set();
      window.__discs = [];
      const { arc, fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        if (this.globalAlpha > 0.05) window.__texts.add(String(text));
        return fillText.call(this, text, ...rest);
      };
      CanvasRenderingContext2D.prototype.arc = function (x, y, r, ...rest) {
        if (this.globalAlpha > 0.05) window.__discs.push([x, y, r]);
        return arc.call(this, x, y, r, ...rest);
      };
    });
    await page.evaluate((s) => window.tablab.openSong(s), symbols());
    await texts(page, 1, 'P.M.', '4/4', '1', '2', 'Riff', 'e', 'E');
    await texts(page, 4, 'full', '½', '4', 'Bends');
    await texts(page, 5, '1½', '2', '12');
    await texts(page, 6, 'H', 'P', 'Legato');
    await texts(page, 7, 'x', '(5)', '(12)');
    await texts(page, 8, '3/4', 'Em', 'Cmaj7', 'P.M.', '9');
    await texts(page, 9, '6/8', '12/8');
    assert.ok(!(await texts(page, 12, '12')).includes('P.M.'), 'no palm mute where nothing is muted');
    await texts(page, 13, 'Short');
    const dotted = await page.evaluate(async () => {
      window.__discs = [];
      window.tablab.looks.show.songChanged();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const { score, strings } = window.tablab.looks.show;
      const bar = score.bars[12];
      const has = (n) => window.__discs.some(([x, y, r]) => r > 1 && Math.abs(x - strings.along(n.t)) < 1 && y < strings.y(n.s) - strings.r && y > strings.y(n.s) - strings.r * 2);
      const notes = score.groups.filter((q) => q.t >= bar.t && q.t < bar.t + bar.d).flatMap((q) => q.notes);
      return notes.filter(has).map((n) => [n.t - bar.t, n.s]);
    });
    assert.deepEqual(dotted, STACCATO, 'the staccato dots');
    assert.deepEqual(page.errors, []);
  });

  it('Retro has them on its screen', async () => {
    const page = await openIn('retro');
    await landed(page);
    await page.evaluate((s) => window.tablab.openSong(s), symbols());
    await page.evaluate(() => {
      window.__texts = new Set();
      const { screen } = window.tablab.looks.show;
      const { text } = screen;
      screen.text = function (letters, ...rest) {
        window.__texts.add(letters);
        return text.call(this, letters, ...rest);
      };
    });
    /** Whether a sign is somewhere on the screen: its dots dark, and the ones between them mostly light. */
    const shows = (name, args) => page.evaluate(async ([fn, more]) => {
      const { screen } = window.tablab.looks.show;
      const signs = await import(new URL('js/looks/retro-signs.js', location.href));
      const dots = new Set();
      const keep = (x, y, w = 1, h = 1) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) dots.add(`${Math.round(x) + i} ${Math.round(y) + j}`); };
      signs[fn](Object.assign(Object.create(screen), { px: keep, off() {} }), ...more, 20, 20, 1);
      const places = [...dots].map((dot) => dot.split(' ').map(Number));
      const [xs, ys] = [0, 1].map((i) => places.map((place) => place[i]));
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const between = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (!dots.has(`${x} ${y}`)) between.push([x, y]);
      const { width, height } = screen.x.canvas;
      const { data } = screen.x.getImageData(0, 0, width, height);
      const dark = (x, y) => data[(y * width + x) * 4 + 3] > 60;
      for (let y = -y0; y + y1 < height; y++) {
        for (let x = -x0; x + x1 < width; x++) {
          if (places.every(([a, b]) => dark(a + x, b + y)) && between.filter(([a, b]) => dark(a + x, b + y)).length <= between.length / 4) return true;
        }
      }
      return false;
    }, [name, args]);
    await texts(page, 1, 'Riff', 'e', 'E');
    assert.ok(await shows('drawMuteWord', []), 'P.M.');
    assert.ok(await shows('drawTime', [[4, 4]]), '4/4');
    await texts(page, 4, 'full', '½', 'Bends');
    await texts(page, 6, 'H', 'P', 'Legato');
    await texts(page, 7, '(5)', '<12>');
    await texts(page, 8, 'Em', 'Cmaj7');
    assert.ok(await shows('drawMuteWord', []), 'P.M. under a chord name');
    assert.ok(await shows('drawTime', [[3, 4]]), '3/4');
    await texts(page, 11);
    for (const rest of [{ duration: 2 }, { duration: 32 }, { duration: 16 }]) assert.ok(await shows('drawRest', [rest]), `the rest 1/${rest.duration}`);
    assert.ok(!(await shows('drawMuteWord', [])), 'no P.M. where nothing is muted');
    await texts(page, 13);
    const dotted = await page.evaluate(() => {
      const { score, screen } = window.tablab.looks.show;
      const bar = score.bars[12];
      const row = screen.rows.findIndex((i) => screen.lines[i] && bar.t >= screen.lines[i].t0 && bar.t < screen.lines[i].t1);
      const line = screen.lines[screen.rows[row]];
      const { width, height } = screen.x.canvas;
      const { data } = screen.x.getImageData(0, 0, width, height);
      /** Going up from the number: nothing, then a dot, then nothing again. */
      const has = (n) => {
        const x = Math.round(screen.at(line, n.t));
        const y = screen.ry[row] + n.s * screen.sp;
        const column = [6, 7, 8, 9, 10, 11, 12].map((up) => (data[((y - up) * width + x) * 4 + 3] > 60 ? '#' : ' ')).join('');
        return /^ +##+ /.test(column);
      };
      const notes = score.groups.filter((q) => q.t >= line.t0 && q.t < Math.min(line.t1, bar.t + bar.d)).flatMap((q) => q.notes);
      return { until: line.t1 - bar.t, dots: notes.filter((n) => n.t >= bar.t && has(n)).map((n) => [n.t - bar.t, n.s]) };
    });
    assert.deepEqual(dotted.dots, STACCATO.filter(([t]) => t < dotted.until), 'the staccato dots');
    assert.deepEqual(page.errors, []);
  });
});

for (const look of ['classic', 'stage', 'retro']) {
  const views = look === 'classic' ? ['write'] : ['show', 'write'];
  const view = (page, v) => look !== 'classic' && page.evaluate((name) => window.tablab.looks.setView(name), v);

  describe(`Open, the sounds and the loop in ${look}`, () => {
    /** The Loop section: the bars it has, the choice that is on, and whether all of it can be used. */
    const loop = (page) => page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // the number pad has made room for it
      const panel = document.querySelector('#loop-panel');
      const pressed = document.querySelector('#btn-loop').getAttribute('aria-pressed') === 'true';
      if (!panel.checkVisibility()) return pressed ? 'on, but hidden' : 'off';
      const covered = [...panel.querySelectorAll('select, #loop-off, #loop-picks [aria-pressed="true"]')].filter((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.height < 24 || r.left < 0 || r.right > innerWidth || !top || !el.contains(top);
      });
      const bar = (id) => document.querySelector(id).selectedOptions[0].textContent;
      const on = [...panel.querySelectorAll('#loop-picks [aria-pressed="true"]')].map((el) => el.textContent);
      return { pressed, bars: [bar('#loop-from'), bar('#loop-to')], on, covered: covered.map((el) => el.id || el.textContent) };
    });
    const looks = (from, to, ...on) => ({ pressed: true, bars: [String(from), String(to)], on, covered: [] });

    it('has a Loop section: bars from and to, this bar, the parts of the song and the whole song', async () => {
      const page = await openIn(look);
      await landed(page);
      for (const v of views) {
        await view(page, v);
        assert.equal(await loop(page), 'off');
        await page.evaluate(() => window.tablab.editor.setCursor(1, 0));
        await page.keyboard.press('Shift+L');
        assert.deepEqual(await loop(page), looks(2, 2, 'This bar'), v);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'loop-from', 'ready to choose the first bar');
        await page.selectOption('#loop-to', { label: '4' });
        assert.deepEqual(await loop(page), looks(2, 4), v);
        await page.selectOption('#loop-from', { label: '7' }); // after the end, which comes along
        assert.deepEqual(await loop(page), looks(7, 8), v);
        await page.click('#loop-picks button:has-text("Melody")');
        assert.deepEqual(await loop(page), looks(1, 4, 'Melody'), v);
        await page.click('#loop-picks button:has-text("Whole song")');
        assert.deepEqual(await loop(page), looks(1, 8, 'Whole song'), v);
        await page.click('#loop-off');
        assert.equal(await loop(page), 'off');
      }
      assert.deepEqual(page.errors, []);
    });

    it('keeps the music inside the loop while it plays, and fits a phone', async () => {
      const page = await openIn(look, { context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, viewport: { width: 390, height: 664 } });
      await landed(page);
      await page.evaluate(() => {
        window.tablab.setSpeed(1.5);
        return window.tablab.startPlayback(0, { countIn: 0 });
      });
      await playing(page);
      await page.evaluate(() => window.tablab.loopBars(1, 1));
      await page.waitForFunction(() => !!window.tablab.engine.loop && window.tablab.engine.isPlaying());
      const [range, bar] = await page.evaluate(() => {
        const { engine, timeline: { measures } } = window.tablab;
        return [[engine.loop.startTick, engine.loop.endTick], [measures[1].start, measures[2].start]];
      });
      assert.deepEqual(range, bar, 'bar 2 exactly');
      assert.deepEqual(await loop(page), looks(2, 2));
      await page.waitForFunction(() => window.tablab.engine.position()?.tick >= window.tablab.engine.loop.startTick);
      await page.waitForTimeout(2000); // two bars at 1.5x: it must have gone round at least once
      const tick = await page.evaluate(() => window.tablab.engine.position().tick);
      assert.ok(tick >= range[0] && tick < range[1], `still inside bar 2 (${tick})`);
      await page.evaluate(() => window.tablab.stopPlayback());
      await stopped(page);
      assert.deepEqual(page.errors, []);
    });

    it('opens songs from a button that says Open', async () => {
      const page = await openIn(look);
      for (const [width, height] of [[1440, 900], [1024, 768], [820, 1180], [390, 844], [844, 390]]) {
        await page.setViewportSize({ width, height });
        for (const v of views) {
          await view(page, v);
          await page.waitForTimeout(100);
          const buttons = await page.$$eval('button', (all) => all.filter((el) => el.checkVisibility() && /^Open\b/.test(el.getAttribute('aria-label') || el.textContent.trim())).length);
          assert.ok(buttons >= 1, `${v} at ${width} by ${height}`);
        }
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      for (const v of views) {
        await view(page, v);
        await openLibrary(page);
        await page.waitForSelector('#dlg-library[open]');
        await page.locator('#lib-examples li', { hasText: 'Campfire Strum' }).locator('button').click();
        await page.waitForFunction(() => window.tablab.editor.song.title === 'Campfire Strum');
        await page.evaluate(() => window.tablab.openSong({ ...window.tablab.editor.song, title: 'Another' }));
      }
      assert.deepEqual(page.errors, []);
    });

    it('offers the sounds next to the player, and keeps the choice with the song', async () => {
      const page = await openIn(look);
      const sound = () => page.evaluate(() => [window.tablab.editor.song.sound, document.querySelector('#sound-name').textContent]);
      for (const v of views) {
        await view(page, v);
        assert.deepEqual(await sound(), ['acoustic', 'Acoustic']);
        await page.click('#btn-mixer');
        assert.deepEqual(await page.$$eval('#sound-list input', (all) => all.map((el) => el.value)), ['acoustic', 'classical', 'electric', 'distortion']);
        for (const [id, name] of [['classical', 'Classical'], ['distortion', 'Distortion'], ['electric', 'Electric']]) {
          await page.click(`#sound-list label:has([value=${id}])`);
          assert.deepEqual(await sound(), [id, name]);
        }
        await page.keyboard.press('Escape');
        assert.ok(await page.isHidden('#mixer'));
        for (let i = 0; i < 3; i++) await page.evaluate(() => window.tablab.editor.undo());
      }
      assert.deepEqual(await sound(), ['acoustic', 'Acoustic'], 'and back again');
      assert.deepEqual(page.errors, []);
    });
  });
}
