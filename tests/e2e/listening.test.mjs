// A recording has its own tempo, and TabLab finds it by listening, so that the recording can follow the song.
// These tests use the riff that showed what goes wrong without that: the tab is at 60 BPM, and the recording
// was made at 90 (see ../recordings.mjs).

import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compareAttacks, heardTrack, listenIn, loadRecording, setup, song, wav } from './helpers.mjs';
import { perform, riffSong } from '../recordings.mjs';

const SR = 22050;
const START = 0.013; // where bar 1 starts in the recording
const RIFF = wav(perform(riffSong(), { bpm: 90, offset: START, parts: ['guitar', 'drums'] }), SR);

let env;
before(async () => {
  env = await setup();
});
afterEach(() => env.closePages());
after(async () => {
  await env.close();
});

async function open(s = riffSong()) {
  const page = await env.open();
  await page.evaluate((raw) => {
    window.tablab.openSong(raw);
    window.tablab.prefs.countIn = 0;
  }, s);
  return page;
}

const backing = async (page) => (await song(page)).backingTrack;
const toast = (page) => page.textContent('#toast');
const status = async (page) => (await page.textContent('#track-follow-text')).trim();
const rate = (page) => page.evaluate(() => window.tablab.map.playRate(1));

async function type(page, box, value) {
  await page.fill(box, String(value));
  await page.press(box, 'Enter');
}

/** The recording is known to be at 90 BPM with bar 1 where it is, and plays at the tempo of the song. */
async function inTime(page, tempo) {
  const s = await song(page);
  assert.equal(s.tempo, tempo, 'the tempo of the song');
  assert.equal(s.backingTrack.tempo, 90, 'the tempo of the recording');
  assert.ok(Math.abs(s.backingTrack.offset - START) < 0.005, `bar 1 at ${s.backingTrack.offset}`);
  assert.ok(Math.abs((await rate(page)) - tempo / 90) < 1e-9, `plays ${await rate(page)} times as fast`);
}

async function done(page) {
  assert.deepEqual(page.errors, []);
  await page.context().close();
}

describe('the tempo of a recording', () => {
  it('sounds in time: a recording at 90 BPM with a tab at 60, also after another change', async () => {
    const page = await open();
    await loadRecording(page, RIFF);
    await inTime(page, 60);
    assert.match(await toast(page), /Riff\.wav was recorded at 90 BPM\. It now plays at your 60 BPM, in time with the tab\./);
    assert.equal(await status(page), 'Recorded at 90 BPM, plays at your 60 BPM');
    const tape = await listenIn(page);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(8300);
    await type(page, '#in-tempo', 75);
    const changed = await page.evaluate(() => window.tablab.engine.ctx.currentTime);
    await page.waitForTimeout(6500);
    await page.focus('#score');
    await page.keyboard.press('Space');
    const sound = await tape();
    const parts = compareAttacks(sound).filter((p) => p.at + 2 < changed - sound.start || p.at > changed - sound.start + 0.5);
    console.log(`  the recording after the tab, every 2 s: ${parts.map((p) => `${(p.late * 1000).toFixed(0)} ms (${p.match.toFixed(2)})`).join(', ')}`);
    assert.ok(parts.length >= 5, `${parts.length} parts`);
    for (const p of parts) {
      assert.ok(Math.abs(p.late) <= 0.012, `at ${p.at} s the recording is ${(p.late * 1000).toFixed(0)} ms late`);
      assert.ok(p.match > 0.4, `at ${p.at} s the recording plays something else (${p.match.toFixed(2)})`);
    }
    await done(page);
  });

  it('follows the tempo of the song, whether it is changed before or after loading', async () => {
    const page = await open(riffSong({ tempo: 90 }));
    await loadRecording(page, RIFF);
    await inTime(page, 90);
    assert.match(await toast(page), /recorded at 90 BPM, the tempo of your song, and is in time with the tab/);
    assert.equal(await status(page), 'Recorded at 90 BPM, the tempo of your song');
    assert.equal(await page.isHidden('#btn-match-track'), true);
    await type(page, '#in-tempo', 60);
    await inTime(page, 60);
    assert.equal(await status(page), 'Recorded at 90 BPM, plays at your 60 BPM');
    // Loading it again changes nothing.
    await loadRecording(page, RIFF);
    await inTime(page, 60);
    // One press plays it as it was recorded, and undo goes back.
    await page.click('#btn-match-track');
    await inTime(page, 90);
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    await inTime(page, 60);
    // Taking the recording away and loading it into the slower song.
    await page.click('#btn-remove-audio');
    assert.equal(await page.isHidden('#track-follow'), true);
    await loadRecording(page, RIFF);
    await inTime(page, 60);
    await done(page);
  });

  it('asks what is meant when the recording is given a tempo that it does not have', async () => {
    const page = await open(riffSong({ tempo: 90 }));
    await loadRecording(page, RIFF);
    await type(page, '#in-sync-tempo', 60);
    await page.waitForSelector('#dlg-tempo[open]');
    assert.match(await page.textContent('#tempo-what'), /TabLab hears 90 BPM in Riff\.wav\. To play at 60 BPM, change the tempo of your song: the recording slows down with it/);
    await page.click('#tempo-song');
    await page.waitForFunction(() => window.tablab.editor.song.tempo === 60);
    await inTime(page, 60);
    assert.equal(await page.inputValue('#in-sync-tempo'), '90');
    // Never mind.
    await type(page, '#in-sync-tempo', 70);
    await page.waitForSelector('#dlg-tempo[open]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#in-sync-tempo').value === '90');
    await inTime(page, 60);
    // The person knows better.
    await type(page, '#in-sync-tempo', 45);
    await page.waitForSelector('#dlg-tempo[open]');
    await page.click('#tempo-track');
    await page.waitForFunction(() => window.tablab.editor.song.backingTrack.tempo === 45);
    assert.equal((await song(page)).tempo, 60, 'the song keeps its tempo');
    assert.equal((await backing(page)).tempoFrom, 'hand');
    // Close to what is heard is a correction, and needs no question.
    await type(page, '#in-sync-tempo', 90.5);
    assert.equal(await page.evaluate(() => document.querySelector('#dlg-tempo').open), false);
    assert.equal((await backing(page)).tempo, 90.5);
    await done(page);
  });

  it('puts a song right that an older version saved with the wrong tempo', async () => {
    const page = await open();
    await loadRecording(page, RIFF);
    await page.waitForTimeout(400);
    // As it was kept until now: the tempo of the song as the tempo of the recording, and the audio as a Blob.
    const context = page.context();
    await page.close();
    const other = await context.newPage();
    await other.goto(`${env.base}about.html?nosw`);
    const blobs = await other.evaluate(() => new Promise((resolve) => {
      const key = 'tablab.song.riff';
      const saved = JSON.parse(localStorage.getItem(key));
      saved.backingTrack = { fileName: 'Riff.wav', offset: 0, tempo: 60, volume: 0.9, syncPoints: [] };
      localStorage.setItem(key, JSON.stringify(saved));
      const req = indexedDB.open('tablab', 1);
      req.onsuccess = () => {
        const store = req.result.transaction('tracks', 'readwrite').objectStore('tracks');
        store.get('riff').onsuccess = ({ target }) => {
          const { bytes, name, type } = target.result;
          const put = store.put({ blob: new Blob([bytes], { type }), name, type, saved: 0 }, 'riff');
          put.onsuccess = () => resolve(true);
          put.onerror = () => resolve(false); // Safari in a private window, where songs with a Blob cannot exist
        };
      };
    }));
    const errors = [];
    other.on('pageerror', (e) => errors.push(e.message));
    await other.goto(`${env.base}?nosw`);
    await heardTrack(other);
    await inTime(other, 60);
    assert.equal((await backing(other)).tempoFrom, 'audio');
    assert.match(await toast(other), /Riff\.wav was recorded at 90 BPM, not 60\. TabLab now slows it down to your 60 BPM, so it stays in time with the tab\./);
    // It is kept, so the next time there is nothing to say.
    await other.waitForTimeout(400);
    await other.reload();
    await heardTrack(other);
    await inTime(other, 60);
    assert.doesNotMatch(await toast(other), /recorded/);
    assert.deepEqual(errors, []);
    console.log(`  the older audio record was ${blobs ? 'a Blob' : 'not possible in this browser'}`);
    await context.close();
  });

  it('keeps what was set by hand, until Auto sync is pressed', async () => {
    const page = await open();
    await loadRecording(page, RIFF);
    await page.click('[data-beats="1"]');
    const late = START + 60 / 90;
    assert.ok(Math.abs((await backing(page)).offset - late) < 0.005, 'bar 1 is a beat later');
    assert.equal((await backing(page)).tempoFrom, 'hand');
    // The same file again, and a reload.
    await loadRecording(page, RIFF);
    assert.ok(Math.abs((await backing(page)).offset - late) < 0.005);
    assert.match(await toast(page), /as they were set/);
    await page.waitForTimeout(400);
    await page.reload();
    await heardTrack(page);
    assert.ok(Math.abs((await backing(page)).offset - late) < 0.005);
    await page.click('#btn-detect');
    await page.waitForFunction(() => window.tablab.editor.song.backingTrack.tempoFrom === 'audio');
    await inTime(page, 60);
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    assert.ok(Math.abs((await backing(page)).offset - late) < 0.005, 'undo brings it back');
    // The beat buttons move pinned bars along.
    await page.evaluate(() => {
      window.tablab.editor.song.backingTrack.syncPoints = [{ measure: 4, time: 12 }];
      window.tablab.songChanged();
    });
    const at = (m) => page.evaluate((i) => window.tablab.map.tickToTime(window.tablab.timeline.measures[i].start), m);
    const [first, fourth] = [await at(0), await at(4)];
    const beat = (fourth - first) / 16;
    await page.click('[data-beats="-1"]');
    assert.ok(Math.abs((await at(0)) - (first - beat)) < 0.002);
    assert.ok(Math.abs((await at(4)) - (fourth - beat)) < 0.002);
    await done(page);
  });

  it('gives a song without notes the tempo of the recording, and lines it up once there are notes', async () => {
    const full = riffSong();
    const page = await open({ ...full, tempo: 100, measures: [{ beats: [{ duration: 1, dotted: false, triplet: false, notes: [] }] }] });
    await loadRecording(page, RIFF);
    let s = await song(page);
    assert.equal(s.backingTrack.tempoFrom, 'beat');
    assert.equal(s.tempo, s.backingTrack.tempo, 'the recording plays as it was recorded');
    assert.ok([45, 90, 180].includes(s.tempo), `${s.tempo} BPM`);
    assert.match(await toast(page), /was recorded at about \d+ BPM\. Once your song has notes, TabLab listens again/);
    assert.match(await status(page), /^Recorded at about \d+ BPM, the tempo of your song$/);
    // Twice or half as fast: the song goes along.
    await page.click('#btn-double');
    const { tempo } = await song(page);
    assert.equal(tempo, 2 * s.tempo);
    assert.equal(await rate(page), 1);
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    // The riff is written, and the song slowed down.
    await page.evaluate((measures) => {
      window.tablab.editor.commit();
      window.tablab.editor.song.measures = measures;
      window.tablab.songChanged();
    }, full.measures);
    await type(page, '#in-tempo', 60);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.tablab.engine.state === 'playing', null, { timeout: 10000 });
    await inTime(page, 60);
    assert.equal(await page.evaluate(() => window.tablab.engine.rate), 60 / 90);
    s = await song(page);
    assert.equal(s.backingTrack.tempoFrom, 'audio');
    await page.keyboard.press('Space');
    await done(page);
  });

  it('plays a recording without a beat as it is, and says so', async () => {
    const page = await open();
    const hum = new Float32Array(SR * 6);
    for (let i = 0; i < hum.length; i++) hum[i] = 0.3 * Math.sin((2 * Math.PI * 110 * i) / SR) * Math.min(1, i / SR);
    await loadRecording(page, wav(hum, SR), 'hum.wav');
    assert.equal((await backing(page)).tempoFrom, 'song');
    assert.match(await toast(page), /No steady beat heard in hum\.wav/);
    assert.equal(await status(page), 'No steady beat heard, so the recording plays at its own speed');
    assert.equal(await rate(page), 1);
    // Tapping along says how fast it is.
    await page.evaluate(async () => {
      for (let i = 0; i < 5; i++) {
        document.querySelector('#btn-tap').click();
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    const { tempo } = await backing(page);
    assert.ok(Math.abs(tempo - 120) < 3, `tapped ${tempo} BPM`);
    assert.match(await status(page), /^Recorded at 1[12]\d(\.\d)? BPM, plays at your 60 BPM$/);
    await done(page);
  });

  it('takes the tempo it hears when somebody taps along, also while the recording is slowed down', async () => {
    const page = await open();
    await loadRecording(page, RIFF);
    const tap = (every) => page.evaluate(async (ms) => {
      let at = performance.now();
      for (let i = 0; i < 5; i++) {
        document.querySelector('#btn-tap').click();
        at += ms;
        await new Promise((r) => setTimeout(r, at - performance.now()));
      }
    }, every);
    await type(page, '#in-sync-tempo', 91);
    await tap(660); // 90.9 BPM: about 90
    assert.equal((await backing(page)).tempo, 90);
    await type(page, '#in-sync-tempo', 91);
    await type(page, '#in-tempo', 60);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(2300);
    await tap(1000); // 60 BPM is what is heard now
    assert.equal((await backing(page)).tempo, 90);
    assert.equal((await song(page)).tempo, 60);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await done(page);
  });

  it('waits with playing until the tempo is known, and play can be called off', async () => {
    const page = await open();
    await page.evaluate(() => {
      const { engine } = window.tablab;
      const listen = engine.listen.bind(engine);
      engine.listen = async (...args) => {
        await new Promise((r) => (window.go = r));
        return listen(...args);
      };
    });
    await page.click('#btn-track');
    await page.setInputFiles('#file-audio', { name: 'Riff.wav', mimeType: 'audio/wav', buffer: RIFF });
    await page.waitForFunction(() => window.go, null, { timeout: 10000 });
    assert.equal(await status(page), 'Listening to the recording to find its tempo and bar 1');
    const state = () => page.evaluate(() => window.tablab.engine.state);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    assert.equal(await state(), 'stopped');
    await page.keyboard.press('Space');
    await page.waitForTimeout(100);
    await page.keyboard.press('Space');
    await page.evaluate(() => window.go());
    await page.waitForFunction(() => window.tablab.engine.state === 'playing', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.tablab.engine.rate), 60 / 90);
    await inTime(page, 60);
    await page.keyboard.press('Space');
    assert.equal(await state(), 'stopped');
    await done(page);
  });

  it('joins in when play was pressed before the recording was there', async () => {
    const page = await open();
    await loadRecording(page, RIFF);
    await page.waitForTimeout(400);
    await page.addInitScript(() => {
      const { decodeAudioData } = BaseAudioContext.prototype;
      BaseAudioContext.prototype.decodeAudioData = function (...args) {
        return new Promise((r) => (window.go = r)).then(() => decodeAudioData.apply(this, args));
      };
    });
    await page.reload();
    await page.waitForFunction(() => window.go, null, { timeout: 10000 });
    await page.evaluate(() => (window.tablab.prefs.countIn = 0));
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.tablab.engine.state === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.go());
    await heardTrack(page);
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => {
      const { engine } = window.tablab;
      return { time: engine.timeAt(engine.ctx.currentTime), ...engine.trackPosition() };
    });
    assert.equal(st.playing, true);
    assert.equal(st.rate, 60 / 90);
    assert.ok(st.time > 0.8 && Math.abs(st.time - st.heard) < 0.1, JSON.stringify(st));
    await page.keyboard.press('Space');
    await done(page);
  });

  it('listens on the page itself where a worker cannot run', async () => {
    const page = await open();
    await page.evaluate(() => {
      window.Worker = class {
        constructor() {
          throw new Error('no workers here');
        }
      };
    });
    await loadRecording(page, RIFF);
    await inTime(page, 60);
    await done(page);
  });
});
