// Shared setup for the browser tests: a local server, a browser, and a page that records errors.

import { createRequire } from 'node:module';
import { startServer } from '../../tools/serve.mjs';

const require = createRequire(import.meta.url);

/** The theme to run the whole suite in: TABLAB_LOOK=stage or TABLAB_LOOK=retro. Classic when it is not set. */
export const LOOK = process.env.TABLAB_LOOK || 'classic';

/** The browser to run it in: TABLAB_BROWSER=webkit (Safari's engine) or firefox. Chromium when it is not set. */
export const BROWSER = process.env.TABLAB_BROWSER || 'chromium';

/** For a test that needs something Playwright can only do in Chromium: it('...', chromiumOnly('printing to a PDF'), ...). */
export const chromiumOnly = (what) => ({ skip: BROWSER !== 'chromium' && `Playwright has ${what} in Chromium only` });

export async function setup() {
  const server = await startServer(0);
  const { address, port } = server.address();
  const options = {};
  if (BROWSER === 'chromium') {
    options.args = (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean);
    if (process.env.CHROMIUM_PATH) options.executablePath = process.env.CHROMIUM_PATH;
  }
  const browser = await require('playwright')[BROWSER].launch(options);
  const base = `http://127.0.0.1:${port}/`;
  return {
    base,
    browser,
    /**
     * Take the connection away, or give it back: nobody answers at the server's address meanwhile.
     * (Playwright's own way of doing it goes past the service worker in WebKit, and WebKit on Linux can crash when
     * a request is accepted and then dropped.)
     */
    async connect(on) {
      if (on === server.listening) return;
      if (on) await new Promise((r) => server.listen(port, address, r));
      else {
        await new Promise((r) => {
          server.close(r);
          server.closeAllConnections();
        });
      }
    },
    /** Close every page that is open: a theme goes on drawing for as long as its page is there. */
    async closePages() {
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    async close() {
      await browser.close();
      await new Promise((r) => server.close(r));
    },
    /** A fresh page (new storage) with TabLab loaded. Errors are collected in page.errors. */
    async open({ query = '?nosw', theme = 'light', viewport = { width: 1280, height: 800 }, context: ctxOpts = {}, clear = true, sampleRate = 0, look = LOOK } = {}) {
      const context = await browser.newContext({ viewport, colorScheme: theme, acceptDownloads: true, ...ctxOpts });
      if (sampleRate) {
        // Run the audio graph at a chosen rate, as on a sound card that prefers it.
        await context.addInitScript((rate) => {
          const Base = window.AudioContext;
          window.AudioContext = class extends Base {
            constructor(options = {}) {
              super({ ...options, sampleRate: rate });
            }
          };
        }, sampleRate);
      }
      if (look !== 'classic') {
        await context.addInitScript((name) => {
          if (!localStorage.getItem('tablab.prefs')) localStorage.setItem('tablab.prefs', JSON.stringify({ look: name, view: 'write' }));
        }, look);
      }
      const page = await context.newPage();
      page.errors = [];
      page.on('console', (m) => {
        if (m.type() === 'error') page.errors.push('console: ' + m.text());
      });
      page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
      await page.goto(base + query);
      // Ready, and the tab has been drawn once more at its final width.
      await page.evaluate(() => window.tablab.ready);
      await drawn(page);
      if (clear) await page.evaluate(() => document.querySelector('#toast').classList.remove('show'));
      page.context = () => context;
      return page;
    },
  };
}

/** Song data from the page. */
export function song(page) {
  return page.evaluate(() => JSON.parse(JSON.stringify(window.tablab.editor.song)));
}

export function cursor(page) {
  return page.evaluate(() => ({ ...window.tablab.editor.cursor }));
}

/** Open the list of songs. The button is in the top bar, or in the player on a phone in the other themes. */
export const openLibrary = (page) => page.locator('#btn-library, #btn-setlist').filter({ visible: true }).click();

/** Open the New song dialog. On a phone its button can be in the list of songs. */
export async function openNewSong(page) {
  if (await page.isVisible('#btn-new')) await page.click('#btn-new');
  else {
    await openLibrary(page);
    await page.click('#btn-new-here');
  }
}

/** Start a new empty song through the New song dialog. */
export async function newSong(page, { instrument = 'guitar', title = 'Test song', tempo = 120 } = {}) {
  await openNewSong(page);
  await page.fill('#form-song input[name=title]', title);
  await page.check(`#form-song input[name=instrument][value=${instrument}]`);
  await page.fill('#form-song input[name=tempo]', String(tempo));
  await page.click('#song-ok');
  await page.waitForFunction((t) => window.tablab.editor.song.title === t, title);
  await drawn(page);
  await page.focus('#score');
}

/** Wait until the tab shows the last change: it is drawn on the next frame. */
export const drawn = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** A WAV file (16-bit mono) as a Buffer. */
export function wav(samples, sampleRate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return buf;
}

/**
 * A simple drum-like backing track: a click on every beat (accented on beat 1) starting at `offset`
 * seconds, with a quiet hum underneath, so tempo detection has something real to find.
 */
export function clickTrack({ bpm = 100, offset = 0.5, seconds = 12, sampleRate = 22050 } = {}) {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) out[i] = 0.02 * Math.sin((2 * Math.PI * 110 * i) / sampleRate);
  const beat = 60 / bpm;
  for (let k = 0; offset + k * beat < seconds - 0.1; k++) {
    const start = Math.round((offset + k * beat) * sampleRate);
    const amp = k % 4 === 0 ? 0.9 : 0.6;
    const f = k % 4 === 0 ? 1500 : 1000;
    for (let j = 0; j < 0.05 * sampleRate && start + j < out.length; j++) {
      out[start + j] += amp * Math.exp(-j / (0.008 * sampleRate)) * Math.sin((2 * Math.PI * f * j) / sampleRate);
    }
  }
  return wav(out, sampleRate);
}

/** Load a recording as the backing track, and wait until TabLab has listened to it. */
export async function loadRecording(page, buffer, name = 'Riff.wav') {
  if (await page.isHidden('#sync-panel')) await page.click('#btn-track');
  await page.setInputFiles('#file-audio', { name, mimeType: 'audio/wav', buffer });
  await heardTrack(page);
}

/** Wait until the recording is loaded, and TabLab has listened to it if it had to. */
export async function heardTrack(page) {
  await page.waitForFunction(() => {
    const { editor, engine, listening } = window.tablab;
    return engine.track && !listening && editor.song.backingTrack && editor.song.backingTrack.tempoFrom;
  }, null, { timeout: 20000 });
}

/**
 * Record what the tab's notes and the backing track sound like from now on, apart from each other.
 * Returns a function that gives { tab, track, rate, start }: the sound of each, and when it starts on the audio clock.
 */
export async function listenIn(page) {
  await page.evaluate(async () => {
    const again = !!window.__tape;
    window.__tape = [];
    if (again) return; // the tape is still running
    const e = window.tablab.engine;
    const ctx = e.ensureContext();
    const code = `registerProcessor('tape', class extends AudioWorkletProcessor {
      process(inputs) {
        const both = new Float32Array(256);
        inputs.forEach((input, i) => input[0] && both.set(input[0], i * 128));
        this.port.postMessage({ frame: currentFrame, both }, [both.buffer]);
        return true;
      }
    });`;
    // WebKit on Linux can lock up when a worklet is added just as the sound starts, so hold the sound meanwhile.
    // (On a Mac it cannot: there the audio thread never waits for the worklet.)
    await ctx.suspend();
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    ctx.resume();
    const tape = new AudioWorkletNode(ctx, 'tape', { numberOfInputs: 2, channelCount: 1, channelCountMode: 'explicit' });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    e.synthBus.connect(tape, 0, 0);
    e.trackBus.connect(tape, 0, 1);
    tape.connect(mute);
    mute.connect(ctx.destination);
    tape.port.onmessage = (m) => window.__tape.push(m.data);
  });
  return async () => {
    const { frame, rate, data } = await page.evaluate(() => {
      const parts = window.__tape;
      const from = parts[0].frame;
      const all = new Float32Array((parts.at(-1).frame - from) * 2 + 256);
      for (const p of parts) all.set(p.both, (p.frame - from) * 2); // a busy computer can leave some out
      let text = '';
      const bytes = new Uint8Array(all.buffer);
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { frame: parts[0].frame, rate: window.tablab.engine.ctx.sampleRate, data: btoa(text) };
    });
    const bytes = Buffer.from(data, 'base64');
    const all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const tab = new Float32Array(all.length / 2);
    const track = new Float32Array(all.length / 2);
    for (let i = 0; i < all.length; i++) (i & 128 ? track : tab)[((i >> 8) << 7) + (i & 127)] = all[i];
    return { tab, track, rate, start: frame / rate };
  };
}

/** How loud a sound gets in each millisecond, compared with just before: high where a note starts. */
function attacks(x, rate) {
  const step = rate / 1000;
  const n = Math.floor(x.length / step);
  const level = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    let s = 0;
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) s += (x[j] - x[j - 1]) ** 2; // the bright part, which a pick makes
    level[i] = Math.sqrt(s / step);
  }
  const out = new Float32Array(n);
  for (let i = 10; i < n; i++) {
    let now = 0;
    let before = 0;
    for (let k = 0; k < 5; k++) {
      now += level[i - k];
      before += level[i - 5 - k];
    }
    out[i] = Math.max(0, now - before);
  }
  return out;
}

/**
 * How far the notes in `track` come after those in `tab`, in seconds, for every `window` seconds of the sound:
 * [{ at, late, match }]. match is how much alike they are there, up to 1.
 */
export function compareAttacks({ tab, track, rate }, { window = 2, reach = 0.25 } = {}) {
  const a = attacks(tab, rate);
  const b = attacks(track, rate);
  const size = Math.round(window * 1000);
  const span = Math.round(reach * 1000);
  const out = [];
  for (let from = 0; from + size <= a.length; from += size) {
    let best = -1;
    let late = 0;
    for (let d = -span; d <= span; d++) {
      let ab = 0;
      let aa = 0;
      let bb = 0;
      for (let i = from; i < from + size; i++) {
        const y = b[i + d] || 0;
        ab += a[i] * y;
        aa += a[i] * a[i];
        bb += y * y;
      }
      const match = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
      if (match > best) {
        best = match;
        late = d;
      }
    }
    out.push({ at: from / 1000, late: late / 1000, match: best });
  }
  return out;
}
