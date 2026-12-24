// Browser tests for what the strings sound like: the recordings are loaded, in tune and on time, staccato is short,
// a sound can be chosen for a song, and there is still music when a recording cannot be had.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listenIn, openNewSong, setup, song } from './helpers.mjs';

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

const GUITAR = [64, 59, 55, 50, 45, 40];
const UKULELE = [69, 64, 60, 67];

/** One bar of quarter notes at 100 BPM, each [string, fret] and with a short rest behind it. */
const tune = (sound, notes) => {
  const instrument = sound === 'ukulele' ? 'ukulele' : 'guitar';
  const beats = notes.flatMap(([string, fret]) => [{ duration: 4, notes: [{ string, fret }] }, { duration: 8, notes: [] }]);
  return { format: 'tablab', version: 1, id: `test-${sound}`, title: `In tune: ${sound}`, artist: '', instrument, sound, tuning: instrument === 'guitar' ? GUITAR : UKULELE, capo: 0, tempo: 100, timeSignature: [6, 4], measures: [{ beats }], backingTrack: null };
};
const EVERY = 0.9; // seconds from one note to the next

async function openWith(songData, options) {
  const page = await env.open(options);
  await page.evaluate((s) => {
    window.tablab.openSong(s);
    window.tablab.prefs.countIn = 0;
    window.tablab.engine.debug.keep = true;
  }, songData);
  return page;
}

const scheduled = (page) => page.evaluate(() => window.tablab.engine.debug.scheduled.map((x) => ({ ...x })));

/** How far a sound is above the pitch `midi`, in cents: how its strongest partial turns from one moment to the next. */
function centsOff(x, rate, midi) {
  const n = Math.round(rate * 0.2);
  const step = Math.round(rate * 0.1);
  const partial = (f, from) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const v = x[from + i] * (1 - Math.cos((2 * Math.PI * i) / n));
      const w = (2 * Math.PI * f * (from + i)) / rate;
      re += v * Math.cos(w);
      im -= v * Math.sin(w);
    }
    return { level: Math.hypot(re, im), angle: Math.atan2(im, re) };
  };
  const partials = [1, 2, 3].map((k) => k * 440 * 2 ** ((midi - 69) / 12)).map((f) => ({ f, ...partial(f, 0) }));
  const { f, angle } = partials.reduce((a, b) => (b.level > a.level ? b : a));
  const turned = partial(f, step).angle - angle;
  const off = (Math.atan2(Math.sin(turned), Math.cos(turned)) * rate) / (2 * Math.PI * step); // in Hz
  return 1200 * Math.log2(1 + off / f);
}

const rms = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

describe('the sounds', () => {
  const NOTES = {
    acoustic: [[5, 0], [4, 3], [2, 2], [0, 7]],
    classical: [[5, 3], [3, 2], [1, 1], [0, 12]],
    electric: [[5, 5], [3, 7], [1, 8], [0, 15]],
    distortion: [[5, 0], [4, 2], [3, 5], [1, 10]],
    ukulele: [[2, 0], [3, 0], [1, 3], [0, 12]],
  };
  for (const [sound, notes] of Object.entries(NOTES)) {
    it(`${sound}: every note is in tune and on time`, async () => {
      const page = await openWith(tune(sound, notes));
      assert.equal(await page.evaluate(() => window.tablab.engine.getSound()), true, 'the recordings are there');
      const stop = await listenIn(page);
      await page.evaluate(() => window.tablab.startPlayback(0));
      await page.waitForFunction((n) => {
        const { ctx, debug } = window.tablab.engine;
        return debug.scheduled.length >= n && ctx.currentTime > debug.scheduled[n - 1].when + 0.6;
      }, notes.length);
      const { tab, rate, start } = await stop();
      const list = (await scheduled(page)).filter((n) => n.midi !== undefined);
      assert.equal(list.length, notes.length);
      const bright = tab.map((v, i) => Math.abs(v - 2 * (tab[i - 1] || 0) + (tab[i - 2] || 0)));
      const tuning = sound === 'ukulele' ? UKULELE : GUITAR;
      const loud = [];
      list.forEach((n, i) => {
        const [string, fret] = notes[i];
        assert.equal(n.midi, tuning[string] + fret);
        const at = Math.round((n.when - start) * rate);
        const ms = (k) => Math.round((k * rate) / 1000);
        const cents = centsOff(tab.subarray(at + ms(150), at + ms(450)), rate, n.midi);
        assert.ok(Math.abs(cents) < 8, `note ${i + 1} is ${cents.toFixed(1)} cents off`);
        // The pick: where the bright part of the sound gets up. A finger can be heard touching the string just before.
        // The engine starts a note a little early, as the compressor behind it holds everything back by 6 ms.
        const from = at - ms(6 + 15);
        const top = bright.subarray(from, from + ms(75)).reduce((most, v) => Math.max(most, v), 0);
        const late = (bright.subarray(from).findIndex((v) => v > top * 0.35) * 1000) / rate - 15;
        assert.ok(late > -8 && late < 4, `note ${i + 1} is ${late.toFixed(1)} ms late`);
        loud.push(rms(tab.subarray(at, at + ms(400))));
      });
      const spread = 20 * Math.log10(Math.max(...loud) / Math.min(...loud));
      assert.ok(Math.min(...loud) > 0.01 && spread < 9, `equally loud: ${loud.map((v) => v.toFixed(3)).join(' ')}`);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }

  it('a staccato note is over half way, on every sound and without the recordings too', async () => {
    /** Play a long note and a short one, on two strings, and check how much softer each is late in its beat. */
    const check = async (page, sound, recorded) => {
      const notes = [{ string: 1, fret: 3 }, { string: 1, fret: 3, staccato: true }, { string: 2, fret: 2 }, { string: 2, fret: 2, staccato: true }];
      await page.evaluate((s) => {
        window.tablab.openSong(s);
        window.tablab.prefs.countIn = 0;
        Object.assign(window.tablab.engine.debug, { keep: true, scheduled: [] });
      }, { ...tune(sound, []), timeSignature: [4, 4], measures: [{ beats: notes.map((n) => ({ duration: 4, notes: [n] })) }, { beats: [] }] });
      assert.equal(await page.evaluate(() => window.tablab.engine.getSound()), recorded, sound);
      const stop = await listenIn(page);
      await page.evaluate(() => window.tablab.startPlayback(0));
      await page.waitForFunction(() => {
        const { ctx, debug } = window.tablab.engine;
        return debug.scheduled.length >= 4 && ctx.currentTime > debug.scheduled[3].when + 0.7;
      });
      const { tab, rate, start } = await stop();
      await page.evaluate(() => window.tablab.stopPlayback());
      const drops = (await scheduled(page)).slice(0, 4).map(({ when }) => {
        const loud = (from, to) => rms(tab.subarray(Math.round((when - start + from) * rate), Math.round((when - start + to) * rate)));
        return 20 * Math.log10(loud(0.4, 0.55) / loud(0.03, 0.25)); // the beat takes 0.6 s
      });
      const text = `${sound}: ${drops.map((v) => v.toFixed(0)).join(' ')} dB`;
      assert.ok(drops[0] > -14 && drops[2] > -14, `a long note goes on, ${text}`);
      assert.ok(drops[1] < -26 && drops[3] < -26, `a staccato note is over, ${text}`);
    };
    const page = await env.open();
    for (const sound of ['acoustic', 'classical', 'electric', 'distortion', 'ukulele']) await check(page, sound, true);
    assert.deepEqual(page.errors, []);
    await page.context().close();
    const without = await env.open();
    await without.route('**/assets/sounds/*.mp3', (route) => route.abort());
    await check(without, 'electric', false);
    await without.context().close();
  });

  it('a new song asks for its sound, and a ukulele has its own', async () => {
    const page = await env.open();
    await openNewSong(page);
    assert.deepEqual(await page.$$eval('#form-song [name=sound] option', (all) => all.map((el) => el.value)), ['acoustic', 'classical', 'electric', 'distortion']);
    await page.selectOption('#form-song [name=sound]', 'classical');
    await page.fill('#form-song [name=title]', 'Nylon');
    await page.click('#song-ok');
    await page.waitForFunction(() => window.tablab.editor.song.title === 'Nylon');
    assert.equal((await song(page)).sound, 'classical');
    await openNewSong(page);
    await page.check('#form-song [name=instrument][value=ukulele]');
    assert.deepEqual(await page.$$eval('#form-song [name=sound] option', (all) => all.map((el) => el.value)), ['ukulele']);
    await page.fill('#form-song [name=title]', 'Uke');
    await page.click('#song-ok');
    await page.waitForFunction(() => window.tablab.editor.song.title === 'Uke');
    assert.equal((await song(page)).sound, 'ukulele');
    assert.equal(await page.textContent('#sound-name'), 'Ukulele');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('a chord shows what a sound is like, and music that plays goes on with it', async () => {
    const page = await openWith(tune('acoustic', [[1, 1], [1, 1], [1, 1], [1, 1]]));
    const choose = async (id) => {
      if (await page.isHidden('#mixer')) await page.click('#btn-mixer');
      await page.click(`#sound-list label:has([value=${id}])`);
    };
    await choose('classical');
    await page.waitForFunction(() => window.tablab.engine.debug.scheduled.length >= 6);
    assert.deepEqual((await scheduled(page)).map((n) => n.midi), [40, 47, 52, 55, 59, 64], 'E minor, from the lowest string');
    await page.evaluate(() => {
      window.tablab.engine.debug.scheduled = [];
      return window.tablab.startPlayback(0);
    });
    await page.waitForTimeout(700);
    await choose('electric');
    await page.waitForFunction(() => window.tablab.engine.recorded.id === 'electric');
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.tablab.engine.state), 'playing');
    const list = await scheduled(page);
    assert.ok(list.length >= 2 && list.every((n) => n.midi === 60), 'only the notes of the song');
    list.slice(1).forEach((n, i) => assert.ok(Math.abs(n.when - list[i].when - EVERY) < 0.002, 'still in time'));
    // Taking the choice back is one step.
    await page.evaluate(() => window.tablab.stopPlayback());
    await page.evaluate(() => window.tablab.editor.undo());
    assert.equal((await song(page)).sound, 'classical');
    assert.equal(await page.textContent('#sound-name'), 'Classical');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('there is music without the recordings too, a word about it, and another try', async () => {
    const page = await env.open();
    await page.route('**/assets/sounds/*.mp3', (route) => route.abort());
    await page.evaluate((s) => {
      window.tablab.openSong(s);
      window.tablab.prefs.countIn = 0;
    }, tune('electric', [[1, 1], [1, 3], [1, 5], [1, 6]]));
    const stop = await listenIn(page);
    await page.evaluate(() => window.tablab.startPlayback(0));
    await page.waitForFunction(() => /Electric sound could not be loaded/.test(document.querySelector('#toast').textContent));
    assert.equal(await page.evaluate(() => window.tablab.engine.state), 'playing');
    await page.waitForTimeout(1500);
    assert.ok(rms((await stop()).tab) > 0.01, 'the notes can be heard');
    await page.evaluate(() => window.tablab.stopPlayback());
    assert.ok(page.errors.every((e) => /load|fetch|resource|network|sounds/i.test(e)), page.errors.join('\\n'));
    // The connection is back, and the sound is there the next time.
    await page.unroute('**/assets/sounds/*.mp3');
    assert.equal(await page.evaluate(() => window.tablab.engine.getSound()), true);
    await page.context().close();
  });

  it('a sound that was used once is there without a connection', async () => {
    const page = await env.open({ query: '' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.evaluate(() => window.tablab.ready);
    assert.equal(await page.evaluate(() => window.tablab.engine.getSound()), true);
    await page.waitForFunction(async () => !!(await caches.match('assets/sounds/acoustic.mp3')));
    await env.connect(false);
    try {
      await page.reload();
      await page.evaluate(() => window.tablab.ready);
      assert.equal(await page.evaluate(() => window.tablab.engine.getSound()), true, 'the acoustic guitar');
    } finally {
      await env.connect(true);
    }
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
});
