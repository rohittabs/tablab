// Browser tests for the backing track: loading, dragging bar lines, playing in sync. Finding the tempo of a
// recording has its own tests in listening.test.mjs.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clickTrack, loadRecording, setup } from './helpers.mjs';

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

function songData({ tempo = 80, bars = 8, backing = null } = {}) {
  const measures = [];
  for (let m = 0; m < bars; m++) measures.push({ beats: [0, 1, 2, 3].map((b) => ({ duration: 4, dotted: false, triplet: false, notes: [{ string: 2, fret: (m + b) % 5 }] })) });
  return { format: 'tablab', version: 1, id: 'backing-' + Math.random().toString(16).slice(2, 10), title: 'Play along', instrument: 'guitar', tuning: [64, 59, 55, 50, 45, 40], capo: 0, tempo, timeSignature: [4, 4], measures, backingTrack: backing };
}

async function withTrack({ song = songData(), track = { bpm: 100, offset: 0.5, seconds: 12 }, countIn = 0 } = {}) {
  const page = await env.open();
  await page.evaluate(
    ({ s, countIn }) => {
      window.tablab.openSong(s);
      window.tablab.prefs.countIn = countIn;
    },
    { s: song, countIn },
  );
  await page.click('#btn-track');
  assert.equal(await page.isVisible('#sync-panel'), true);
  await loadRecording(page, clickTrack(track), 'clicks.wav');
  await page.evaluate(() => window.tablab.engine.getSound()); // the first Play waits for it
  await page.focus('#score');
  return page;
}

/** The song clock and the recording, as the audio thread reports it (see engine.trackPosition). */
const clocks = (page) => page.evaluate(() => {
  const e = window.tablab.engine;
  const p = e.position();
  return { time: p ? p.time : null, inCountIn: p ? p.inCountIn : false, ctx: e.ctx.currentTime, ...e.trackPosition() };
});

const bt = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.tablab.editor.song.backingTrack)));
const tempo = (page) => page.evaluate(() => window.tablab.editor.song.tempo);

/** Drag in the waveform from song time t by dx pixels. */
async function dragWave(page, t, dx) {
  const box = await page.locator('#wave').boundingBox();
  const x = await page.evaluate((tt) => window.tablab.syncPanel._x(tt), t);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + x, y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + dx / 2, y, { steps: 3 });
  await page.mouse.move(box.x + x + dx, y, { steps: 3 });
  await page.mouse.up();
  return page.evaluate(() => window.tablab.syncPanel.view.pps);
}

describe('backing track', () => {
  it('loads an audio file, finds the tempo and bar 1, and plays in sync', async () => {
    const page = await withTrack();
    assert.match(await page.textContent('#track-name'), /clicks\.wav \(0:12\)/);
    assert.equal(await page.isDisabled('#btn-detect'), false);
    const { offset, ...found } = await bt(page);
    assert.deepEqual(found, { fileName: 'clicks.wav', tempo: 100, tempoFrom: 'guess', volume: 0.9, syncPoints: [] }, 'clicks have no notes, so bar 1 is a guess');
    assert.ok(Math.abs(offset - 0.5) < 0.005, 'offset ' + offset);
    assert.equal(await tempo(page), 80, 'the song keeps its tempo');
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    const st = await clocks(page);
    assert.equal(st.playing, true, 'the track plays');
    assert.equal(st.rate, 0.8, 'at the tempo of the song');
    assert.equal(st.exact, true, 'TabLab stretches the recording itself');
    assert.ok(Math.abs(st.time - st.heard) < 0.1, `tab ${st.time} and track ${st.heard} play together`);
    await page.keyboard.press('Space');
    assert.equal((await clocks(page)).playing, false, 'the track stops too');
    assert.deepEqual(page.errors, []);

    // The audio is kept in the browser, so it is back after a reload.
    await page.waitForTimeout(400);
    await page.reload();
    await page.evaluate(() => window.tablab.ready);
    await page.waitForFunction(() => window.tablab.engine.track, null, { timeout: 10000 });
    assert.match(await page.textContent('#track-name'), /clicks\.wav/);
    assert.ok(Math.abs((await bt(page)).offset - 0.5) < 0.02);
    assert.equal(await page.isVisible('#sync-panel'), true, 'the panel stays open');
    await page.context().close();
  });

  it('speeds up or slows down the recording to follow the song tempo', async () => {
    const page = await withTrack({ song: songData({ tempo: 100 }), track: { bpm: 100, offset: 0.5, seconds: 14 } });
    await page.fill('#in-offset', '0.5');
    await page.press('#in-offset', 'Enter');
    assert.equal(await page.textContent('#track-follow-text'), 'Recorded at 100 BPM, the tempo of your song');
    assert.equal(await page.isHidden('#btn-match-track'), true);
    const where = () => page.evaluate(() => {
      const t = window.tablab;
      return t.timeline.measures.map((mt) => t.map.tickToTime(mt.start));
    });
    const bars = await where();
    // A slower song tempo, typed in the player bar.
    await page.fill('#in-tempo', '75');
    await page.press('#in-tempo', 'Enter');
    assert.equal(await tempo(page), 75);
    assert.equal((await bt(page)).tempo, 100, 'the tempo of the recording stays');
    assert.deepEqual(await where(), bars, 'every bar stays on its place in the recording');
    assert.equal(await page.textContent('#track-follow-text'), 'Recorded at 100 BPM, plays at your 75 BPM');
    assert.equal(await page.inputValue('#in-sync-tempo'), '100');
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    const at = () => clocks(page);
    let st = await at();
    assert.equal(st.playing, true, 'the track plays');
    assert.equal(st.rate, 0.75, 'the recording plays at 75%');
    assert.ok(Math.abs(st.time - st.heard) < 0.1, `tab ${st.time} and track ${st.heard} play together`);
    // Faster while it plays: the recording speeds up at once, and the tab stays with it.
    await page.fill('#in-tempo', '125');
    await page.press('#in-tempo', 'Enter');
    await page.waitForTimeout(300);
    const a = await at();
    await page.waitForTimeout(1000);
    st = await at();
    assert.equal(st.playing, true, 'the track plays on');
    assert.equal(st.rate, 1.25, 'the recording plays at 125%');
    const pace = (st.heard - a.heard) / (st.ctx - a.ctx);
    assert.ok(Math.abs(pace - 1.25) < 0.1, 'the recording moves 1.25 s a second: ' + pace);
    assert.ok(Math.abs(st.time - st.heard) < 0.1, `tab ${st.time} and track ${st.heard} still play together`);
    // Practice speed slows both down on top of that.
    await page.evaluate(() => window.tablab.setSpeed(0.5));
    await page.waitForTimeout(300);
    assert.equal((await at()).rate, 0.625);
    await page.keyboard.press('Space');
    // One press brings the recording back to its own speed.
    await page.click('#btn-match-track');
    assert.equal(await tempo(page), 100);
    assert.equal(await page.isHidden('#btn-match-track'), true);
    // Undo brings back the song tempo, and the recording follows it again.
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    assert.equal(await tempo(page), 125);
    // The tempo of the recording moves the bars, and leaves the song tempo that was set.
    await page.click('#btn-half');
    assert.equal((await bt(page)).tempo, 50);
    assert.equal(await tempo(page), 125);
    // Saved with the song.
    await page.waitForTimeout(400);
    await page.reload();
    await page.evaluate(() => window.tablab.ready);
    assert.equal((await bt(page)).tempo, 50);
    assert.equal(await tempo(page), 125);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('starts the recording mid-way when bar 1 is late in the file, through the count-in', async () => {
    const page = await withTrack({ song: songData({ tempo: 100 }), track: { bpm: 100, offset: 3.0, seconds: 14 }, countIn: 1 });
    await page.fill('#in-offset', '3');
    await page.press('#in-offset', 'Enter');
    await page.waitForFunction(() => window.tablab.editor.song.backingTrack.offset === 3);
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    const during = await clocks(page);
    assert.equal(during.inCountIn, true);
    assert.equal(during.playing, true, 'the intro plays under the count-in');
    assert.ok(during.heard > 0, 'the intro is heard: ' + JSON.stringify(during));
    assert.ok(Math.abs(during.time - during.heard) < 0.1, JSON.stringify(during));
    await page.waitForTimeout(2500);
    const later = { ...(await clocks(page)), cursor: await page.evaluate(() => ({ ...window.tablab.editor.cursor })) };
    assert.ok(Math.abs(later.time - later.heard) < 0.1, JSON.stringify(later));
    assert.ok(later.cursor.m >= 0 && later.time > 3.0);
    await page.keyboard.press('Space');
    await page.context().close();
  });

  it('waits for the recording when the count-in starts before it', async () => {
    const page = await withTrack({ song: songData({ tempo: 100 }), track: { bpm: 100, offset: 0.5, seconds: 12 }, countIn: 1 });
    await page.fill('#in-offset', '0.5');
    await page.press('#in-offset', 'Enter');
    await page.focus('#score');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const early = await clocks(page);
    assert.ok(!early.playing || early.heard < 0, 'not yet: the count-in is still before 0:00 ' + JSON.stringify(early));
    await page.waitForTimeout(3000);
    const st = await clocks(page);
    assert.equal(st.playing, true);
    assert.ok(Math.abs(st.time - st.heard) < 0.1, JSON.stringify(st));
    await page.keyboard.press('Space');
    await page.context().close();
  });

  it('drags bar 1 and pins later bars in the waveform', async () => {
    const page = await withTrack();
    await page.fill('#in-offset', '0.5');
    await page.press('#in-offset', 'Enter');
    await page.waitForFunction(() => window.tablab.editor.song.backingTrack.offset === 0.5);
    let pps = await dragWave(page, 0.5, 30);
    let b = await bt(page);
    assert.ok(Math.abs(b.offset - (0.5 + 30 / pps)) < 0.01, `offset ${b.offset}, expected ${0.5 + 30 / pps}`);
    // Pin bar 3.
    const bar3 = await page.evaluate(() => window.tablab.map.tickToTime(window.tablab.timeline.measures[2].start));
    pps = await dragWave(page, bar3, -20);
    b = await bt(page);
    assert.equal(b.syncPoints.length, 1);
    assert.equal(b.syncPoints[0].measure, 2);
    assert.ok(Math.abs(b.syncPoints[0].time - (bar3 - 20 / pps)) < 0.01);
    assert.match(await page.textContent('#pins'), /1 pinned bar/);
    // The bars between are stretched: bar 2 sits halfway between bar 1 and bar 3.
    const bar2 = await page.evaluate(() => window.tablab.map.tickToTime(window.tablab.timeline.measures[1].start));
    assert.ok(Math.abs(bar2 - (b.offset + b.syncPoints[0].time) / 2) < 0.001);
    // Double click unpins, undo pins again.
    const box = await page.locator('#wave').boundingBox();
    const x3 = await page.evaluate((t) => window.tablab.syncPanel._x(t), b.syncPoints[0].time);
    await page.mouse.dblclick(box.x + x3, box.y + box.height / 2);
    assert.equal((await bt(page)).syncPoints.length, 0);
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    assert.equal((await bt(page)).syncPoints.length, 1);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('sets the tempo by tapping, halves and doubles it, and nudges bar 1', async () => {
    const page = await withTrack();
    await page.evaluate(async () => {
      const btn = document.querySelector('#btn-tap');
      for (let i = 0; i < 6; i++) {
        btn.click();
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    const recorded = async () => (await bt(page)).tempo;
    const t = await recorded();
    assert.ok(Math.abs(t - 120) < 1.5, 'tapped tempo ' + t);
    await page.click('#btn-double');
    assert.ok(Math.abs((await recorded()) - 2 * t) < 0.001);
    await page.click('#btn-half');
    assert.ok(Math.abs((await recorded()) - t) < 0.001);
    assert.equal(await tempo(page), 80, 'the song keeps its tempo');
    const { offset } = await bt(page);
    await page.click('[data-nudge="0.01"]');
    await page.click('[data-nudge="0.01"]');
    await page.click('[data-nudge="-0.01"]');
    assert.ok(Math.abs((await bt(page)).offset - offset - 0.01) < 0.0011);
    // One undo step per tap session, not one per tap.
    await page.focus('#score');
    const undoDepth = await page.evaluate(() => window.tablab.editor.undoStack.length);
    assert.ok(undoDepth <= 8, 'undo steps: ' + undoDepth);
    await page.context().close();
  });

  it('sets bar 1 while the track plays', async () => {
    const page = await withTrack();
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
    const before = await page.evaluate(() => window.tablab.engine.position().time);
    await page.click('#btn-set-start');
    const off = (await bt(page)).offset;
    assert.ok(off > before - 0.05 && off < before + 0.3, `offset ${off}, position ${before}`);
    await page.keyboard.press('Space');
    await page.context().close();
  });

  it('removes the track, and undo brings back its sync settings', async () => {
    const page = await withTrack();
    await page.fill('#in-offset', '0.75');
    await page.press('#in-offset', 'Enter');
    await page.click('#btn-remove-audio');
    assert.equal(await page.evaluate(() => window.tablab.engine.track), null);
    assert.equal(await bt(page), null);
    await page.focus('#score');
    await page.keyboard.press('Control+z');
    assert.equal((await bt(page)).offset, 0.75);
    assert.match(await page.textContent('#track-name'), /load it again/);
    await page.context().close();
  });

  it('accepts an audio file dropped on the page', async () => {
    const page = await env.open();
    const b64 = clickTrack({ seconds: 4 }).toString('base64');
    await page.evaluate((data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'dropped.wav', { type: 'audio/wav' }));
      document.querySelector('#score').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, b64);
    await page.waitForFunction(() => window.tablab.engine.track, null, { timeout: 10000 });
    assert.equal(await page.isVisible('#sync-panel'), true);
    assert.match(await page.textContent('#track-name'), /dropped\.wav/);
    await page.context().close();
  });

  it('explains when a file cannot be played', async () => {
    const page = await env.open();
    await page.click('#btn-track');
    await page.setInputFiles('#file-audio', { name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not audio at all') });
    await page.waitForFunction(() => /cannot be played/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.tablab.engine.track), null);
    await page.context().close();
  });
});
