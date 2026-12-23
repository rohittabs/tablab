// Measures how well a backing track and the song clock line up, at several practice speeds.
// A click track goes through the real audio path; a tap in the audio graph timestamps every
// click it hears, and each timestamp is compared with where the song clock says it should be.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER, setup, wav } from './helpers.mjs';

const SR = 44100;
const FIRST = 1.0; // first click, and bar 1, in the recording
const STEP = 0.5; // one click per beat at 120 BPM
// The audio graph's sample rate. Sound cards differ (44100 and 48000 are both common), so
// run this file with TEST_SAMPLE_RATE=48000 too. 0 keeps the browser's own choice.
const GRAPH_RATE = Number(process.env.TEST_SAMPLE_RATE || 0);

/** A click track. `keep(t)` can leave out some clicks, so that playing the wrong part of it shows. */
function pulses(seconds = 12, keep = () => true, extra = []) {
  const out = new Float32Array(seconds * SR);
  const times = [];
  for (let t = FIRST; t < seconds - 0.2; t += STEP) if (keep(t)) times.push(t);
  for (const t of [...times, ...extra]) {
    const s0 = Math.round(t * SR);
    for (let j = 0; j < 0.03 * SR; j++) out[s0 + j] = 0.9 * Math.exp(-j / (0.004 * SR)) * (j < 30 ? 1 : Math.sign(Math.sin(j * 0.7)));
  }
  return wav(out, SR);
}

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

/** exact: false plays the recording with the browser's <audio> element, as when TabLab cannot stretch it itself. */
async function prepare(speed, songTempo = 120, { exact = true, keep, extra } = {}) {
  const page = await env.open({ sampleRate: GRAPH_RATE });
  await page.evaluate(
    ({ FIRST, songTempo, exact }) => {
      const measures = [];
      for (let m = 0; m < 8; m++) measures.push({ beats: [0, 1, 2, 3].map(() => ({ duration: 4, dotted: false, triplet: false, notes: [{ string: 0, fret: 0 }] })) });
      window.tablab.openSong({ format: 'tablab', version: 1, id: 'sync-test', title: 'Sync test', instrument: 'guitar', tuning: [64, 59, 55, 50, 45, 40], capo: 0, tempo: songTempo, timeSignature: [4, 4], measures, backingTrack: { fileName: 'pulses.wav', offset: FIRST, tempo: 120, tempoFrom: 'hand', volume: 1, syncPoints: [] } });
      window.tablab.prefs.countIn = 0;
      window.tablab.engine.useStretch = exact;
    },
    { FIRST, songTempo, exact },
  );
  await page.click('#btn-track');
  await page.setInputFiles('#file-audio', { name: 'pulses.wav', mimeType: 'audio/wav', buffer: pulses(12, keep, extra) });
  await page.waitForFunction(() => window.tablab.engine.track && window.tablab.engine.track.peaks, null, { timeout: 10000 });
  await page.evaluate(async (speed) => {
    const e = window.tablab.engine;
    const ctx = e.ctx;
    // A click starts where the signal first goes over 0.15 after at least 0.2 s below it.
    // Low noise between clicks (from resampling or time stretching) cannot hide a click.
    const code = `class Tap extends AudioWorkletProcessor {
      constructor() { super(); this.since = 1e9; this.gap = Math.round(0.2 * sampleRate); }
      process(inputs) {
        const ch = inputs[0] && inputs[0][0];
        if (ch) for (let i = 0; i < ch.length; i++) {
          if (Math.abs(ch[i]) > 0.15) {
            if (this.since > this.gap) this.port.postMessage((currentFrame + i) / sampleRate);
            this.since = 0;
          } else this.since++;
        }
        return true;
      }
    }
    registerProcessor('tap', Tap);`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const tap = new AudioWorkletNode(ctx, 'tap');
    const mute = ctx.createGain();
    mute.gain.value = 0;
    e.trackBus.connect(tap);
    tap.connect(mute);
    mute.connect(ctx.destination);
    window.__onsets = [];
    tap.port.onmessage = (m) => window.__onsets.push(m.data);
    window.tablab.setSpeed(speed);
  }, speed);
  await page.focus('#score');
  return page;
}

/** Song clock error at each click heard after `fromCtx` (seconds, + means the click came late). */
function errors(page, fromCtx = 0) {
  return page.evaluate(
    ({ FIRST, STEP, fromCtx }) => {
      const e = window.tablab.engine;
      return window.__onsets
        .filter((c) => c >= fromCtx)
        .map((c) => {
          const t = e.timeAt(c);
          const k = Math.round((t - FIRST) / STEP);
          return t - (FIRST + STEP * k);
        });
    },
    { FIRST, STEP, fromCtx },
  );
}

const ms = (x) => (x * 1000).toFixed(1);

describe('backing track sync accuracy', () => {
  /** Play for about 5.5 s and time every click after the first quarter second. */
  async function measure(page, label) {
    const start = await page.evaluate(() => window.tablab.engine.ctx.currentTime);
    await page.keyboard.press('Space');
    // For the log: how far the recording's own clock is from the song clock, every 250 ms.
    const gaps = [];
    for (let i = 0; i < 22; i++) {
      await page.waitForTimeout(250);
      gaps.push(await page.evaluate(() => {
        const e = window.tablab.engine;
        const tp = e.trackPosition();
        return tp.playing ? tp.heard - e.timeAt(e.ctx.currentTime) : NaN;
      }));
    }
    // The first quarter second is left out: a time stretcher fades the sound in there, which can move
    // the very first click's attack (the late start test below covers starting).
    const errs = await errors(page, start + 0.25);
    const st = await page.evaluate(() => ({ rate: window.tablab.engine.rate, exact: window.tablab.engine.exact }));
    await page.keyboard.press('Space');
    assert.ok(errs.length >= 4, 'clicks heard: ' + errs.length);
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    const worst = Math.max(...errs.map(Math.abs));
    console.log(`  ${label} (rate ${st.rate}, ${st.exact ? 'TabLab stretch' : '<audio> element'}): ${errs.length} clicks, mean ${ms(mean)} ms, worst ${ms(worst)} ms, all: ${errs.map(ms).join(' ')}`);
    console.log(`    recording minus song clock as the audio thread reports it, every 250 ms: ${gaps.map(ms).join(' ')}`);
    return { mean, worst, ...st };
  }

  // [practice speed, song tempo]: the recording is at 120 BPM, so a song tempo of 90 plays it at 75%.
  // TabLab stretches the recording on the AudioContext clock (Signalsmith Stretch), so every speed is
  // held to the same few milliseconds.
  for (const [speed, songTempo] of [[1, 120], [0.75, 120], [0.5, 120], [1.25, 120], [1, 90], [1, 180], [1, 240], [0.5, 150], [1.5, 160]]) {
    const rate = (speed * songTempo) / 120;
    it(`clicks line up with the song clock at ${speed * 100}% speed and ${songTempo} BPM`, async () => {
      const page = await prepare(speed, songTempo);
      const r = await measure(page, `speed ${speed}, ${songTempo} BPM`);
      assert.equal(r.exact, true, 'TabLab stretches the recording itself');
      assert.ok(Math.abs(r.rate - rate) < 1e-9, 'rate ' + r.rate);
      assert.ok(Math.abs(r.mean) < 0.005, `average error ${ms(r.mean)} ms`);
      assert.ok(r.worst < 0.01, `worst error ${ms(r.worst)} ms`);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }

  // When TabLab cannot stretch the recording itself, the browser's <audio> element plays it. Its time
  // stretcher places each click a little differently (up to about 14 ms either way), and on some
  // machines its sound also runs about 12 ms ahead of the recording's own clock, which a web page
  // cannot see. So the limits are wider there. They still catch a missing speed correction or drift.
  // Above 1.5 times as fast, Chromium's stretcher skips most of these short clicks.
  // WebKit on Linux plays <audio> with GStreamer, about 0.1 s late. Safari has a player of its own.
  const skip = BROWSER === 'webkit' && process.platform === 'linux' && 'not the player that Safari has';
  for (const [speed, songTempo] of [[1, 120], [0.75, 120], [1, 90], [1, 180]]) {
    const rate = (speed * songTempo) / 120;
    it(`without TabLab's stretch, clicks line up at ${speed * 100}% speed and ${songTempo} BPM`, { skip }, async () => {
      const page = await prepare(speed, songTempo, { exact: false });
      const r = await measure(page, `<audio>, speed ${speed}, ${songTempo} BPM`);
      assert.equal(r.exact, false);
      assert.equal(await page.evaluate(() => window.tablab.engine.media.playbackRate), rate);
      const stretched = rate !== 1;
      assert.ok(Math.abs(r.mean) < (stretched ? 0.015 : 0.008), `average error ${ms(r.mean)} ms`);
      assert.ok(r.worst < (stretched ? 0.03 : 0.015), `worst error ${ms(r.worst)} ms`);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }

  it('locks on when the count-in starts before the recording does', async () => {
    const page = await prepare(1);
    await page.evaluate(() => {
      window.tablab.prefs.countIn = 1; // 2 s of count-in, so it starts 1 s before the file
    });
    await page.keyboard.press('Space');
    await page.waitForTimeout(6000);
    const errs = await errors(page);
    await page.keyboard.press('Space');
    assert.ok(errs.length >= 4, 'clicks heard: ' + errs.length);
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    const worst = Math.max(...errs.map(Math.abs));
    console.log(`  late start: ${errs.length} clicks, mean ${ms(mean)} ms, worst ${ms(worst)} ms`);
    assert.ok(worst < 0.01, `worst error ${ms(worst)} ms`);
    await page.context().close();
  });

  it('stays in sync when a loop jumps back in the recording', async () => {
    const page = await prepare(1);
    await page.evaluate(() => {
      window.tablab.editor.setCursor(1, 0); // loop bar 2: 3.0 s to 5.0 s in the file
    });
    await page.focus('#score');
    await page.keyboard.press('l');
    await page.keyboard.press('Space');
    await page.waitForTimeout(6800);
    const errs = await errors(page);
    const loops = await page.evaluate(() => window.tablab.engine.anchors.length);
    await page.keyboard.press('Space');
    assert.ok(errs.length >= 8, 'clicks heard: ' + errs.length);
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    const worst = Math.max(...errs.map(Math.abs));
    console.log(`  loop: ${errs.length} clicks, ${loops} clock anchors, mean ${ms(mean)} ms, worst ${ms(worst)} ms, all: ${errs.map(ms).join(' ')}`);
    assert.ok(worst < 0.01, `worst error ${ms(worst)} ms`);
    await page.context().close();
  });

  it('stays in sync when the page is too busy to keep up at the end of a loop', async () => {
    // A phone drawing a big score, or garbage collection, can hold up the page for longer than the
    // music is planned ahead. The recording must still jump back at the right moment.
    // An extra click just before bar 2 must never be heard: it is there to catch a jump that comes early.
    const page = await prepare(1, 120, { keep: (t) => t >= 2.9 && t < 4.9, extra: [2.93] });
    await page.evaluate(() => window.tablab.editor.setCursor(1, 0)); // loop bar 2: 3.0 s to 5.0 s in the file
    await page.focus('#score');
    await page.keyboard.press('l');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.tablab.engine.state === 'playing');
    // Freeze the page for 400 ms across each of the next two loop ends.
    const frozen = await page.evaluate(() => new Promise((resolve) => {
      const e = window.tablab.engine;
      const times = [];
      const wrapAt = () => e._ctxAt(e.endTime);
      let next = wrapAt();
      const check = () => {
        const now = e.ctx.currentTime;
        if (now > next - 0.25) {
          const until = performance.now() + 400;
          while (performance.now() < until) { /* busy */ }
          times.push(next);
          if (times.length === 2) return resolve(times);
          next = next + (e.endTime - e.loopStartTime) / e.rate;
        }
        setTimeout(check, 5);
      };
      check();
    }));
    // Then listen for two more seconds. Only bar 2 of the file has clicks, so if the recording jumped back
    // late it would play on into bar 3 and a click would be missing, and if it jumped early the extra
    // click would be heard.
    await page.waitForTimeout(2400);
    const from = frozen[0] - 0.6;
    const errs = await errors(page, from);
    const gaps = await page.evaluate(({ f, to }) => {
      const on = window.__onsets.filter((c) => c >= f && c < to);
      return on.slice(1).map((c, i) => c - on[i]);
    }, { f: from, to: frozen[1] + 2.3 });
    await page.keyboard.press('Space');
    const worst = Math.max(...errs.map(Math.abs));
    console.log(`  busy page at the loop end: worst ${ms(worst)} ms, time between clicks through both freezes: ${gaps.map(ms).join(' ')}`);
    assert.ok(gaps.length >= 9, 'clicks heard: ' + (gaps.length + 1));
    for (const g of gaps) assert.ok(Math.abs(g - STEP) < 0.01, `a click came ${ms(g)} ms after the one before`);
    assert.ok(worst < 0.01, `worst error ${ms(worst)} ms`);
    await page.context().close();
  });

  it("carries on with the browser's own player if TabLab's stretch stops working", { skip }, async () => {
    const page = await prepare(1);
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    const failedAt = await page.evaluate(() => {
      window.tablab.engine._stretchFailed();
      return window.tablab.engine.ctx.currentTime;
    });
    await page.waitForTimeout(3500);
    const st = await page.evaluate(() => ({ exact: window.tablab.engine.exact, playing: window.tablab.engine.state, toast: document.querySelector('#toast').textContent }));
    const errs = await errors(page, failedAt + 0.6);
    await page.keyboard.press('Space');
    const worst = Math.max(...errs.map(Math.abs));
    console.log(`  after the stretch fails: ${errs.length} clicks, worst ${ms(worst)} ms, all: ${errs.map(ms).join(' ')}`);
    assert.deepEqual({ exact: st.exact, playing: st.playing }, { exact: false, playing: 'playing' });
    assert.match(st.toast, /own player/);
    assert.ok(errs.length >= 5, 'clicks heard: ' + errs.length);
    assert.ok(worst < 0.03, `worst error ${ms(worst)} ms`);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('stays in sync when the song tempo changes while playing', async () => {
    const page = await prepare(1);
    await page.keyboard.press('Space');
    await page.waitForTimeout(2000);
    const changedAt = await page.evaluate(() => {
      const input = document.querySelector('#in-tempo');
      input.value = '84';
      input.dispatchEvent(new Event('change'));
      return window.tablab.engine.ctx.currentTime;
    });
    await page.waitForTimeout(5000);
    const errs = await errors(page, changedAt + 1.0);
    const rate = await page.evaluate(() => window.tablab.engine.rate);
    await page.keyboard.press('Space');
    assert.equal(rate, 0.7);
    assert.ok(errs.length >= 3, 'clicks heard after the change: ' + errs.length);
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    console.log(`  120 to 84 BPM: ${errs.length} clicks, mean ${ms(mean)} ms`);
    assert.ok(Math.abs(mean) < 0.005, `average error ${ms(mean)} ms`);
    await page.context().close();
  });

  it('stays in sync when the speed changes while playing', async () => {
    const page = await prepare(1);
    await page.keyboard.press('Space');
    await page.waitForTimeout(2000);
    const changedAt = await page.evaluate(() => {
      window.tablab.setSpeed(0.6);
      return window.tablab.engine.ctx.currentTime;
    });
    await page.waitForTimeout(5000);
    const errs = await errors(page, changedAt + 1.0);
    await page.keyboard.press('Space');
    assert.ok(errs.length >= 3, 'clicks heard after the change: ' + errs.length);
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    console.log(`  1 to 0.6: ${errs.length} clicks, mean ${ms(mean)} ms`);
    assert.ok(Math.abs(mean) < 0.005, `average error ${ms(mean)} ms`);
    await page.context().close();
  });
});
