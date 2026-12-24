import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clickTrack, drawn, openLibrary, setup, song } from './helpers.mjs';
import { everyFile, loadAlphaTab, newFile } from '../guitarpro-files.mjs';

const alphaTab = loadAlphaTab();
alphaTab.Logger.logLevel = alphaTab.LogLevel.None;
const file = (name, bytes) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
const said = (page, words) => page.waitForFunction((w) => document.querySelector('#toast').textContent.includes(w), words);

describe('Guitar Pro files', () => {
  let env;
  before(async () => (env = await setup()));
  after(() => env.close());

  it('opens every version from 3 to 8 with the Open button', async () => {
    const page = await env.open();
    for (const [name, bytes] of everyFile(alphaTab)) {
      await page.evaluate(() => (window.tablab.editor.song.title = 'Before'));
      await openLibrary(page);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-open-file')]);
      await chooser.setFiles(file(name, bytes));
      await page.waitForFunction(() => window.tablab.editor.song.title === 'Four Notes');
      const notes = (await song(page)).measures[0].beats.map((b) => b.notes[0]);
      assert.deepEqual(notes.map((n) => n.bend || 0), [0.5, 2, 0, 0], name);
      await drawn(page);
      const dots = name.endsWith('.gp3') ? 0 : 1; // Guitar Pro 3 has no staccato
      assert.equal(notes.filter((n) => n.staccato).length, dots, name);
      assert.equal(await page.locator('#systems .tl-staccato').count(), dots, name);
    }
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('opens a dropped file, and keeps the song after a reload', async () => {
    const page = await env.open();
    await page.evaluate((bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'Dropped.GP5'));
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, Array.from(everyFile(alphaTab)[2][1]));
    await page.waitForFunction(() => window.tablab.editor.song.title === 'Four Notes');
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => window.tablab && window.tablab.editor.song.title === 'Four Notes');
    await page.context().close();
  });

  it('asks which track to open, and keeps a bass tuning when the settings are saved', async () => {
    const page = await env.open({ viewport: { width: 390, height: 844 } });
    const bytes = newFile(alphaTab, '\\title "Band" \\track "Lead" 1.1.1 \\track "Bass" \\tuning (g2 d2 a1 e1) 3.4.2 5.4.2');
    await page.setInputFiles('#file-song', file('band.gp', bytes));
    await page.waitForSelector('#dlg-tracks[open]');
    assert.deepEqual(await page.$$eval('#tracks-list .name', (all) => all.map((n) => n.textContent)), ['Lead', 'Bass']);
    await page.keyboard.press('Escape');
    await said(page, 'Nothing was opened');
    assert.equal((await song(page)).title, 'First Steps');

    await page.setInputFiles('#file-song', file('band.gp', bytes));
    await page.waitForSelector('#dlg-tracks[open]');
    await page.click('#tracks-list li:nth-child(2) button');
    await page.waitForFunction(() => window.tablab.editor.song.title === 'Band, Bass');
    const before = await song(page);
    assert.equal(before.tuning.length, 4);
    await page.evaluate(() => document.querySelector('#btn-song').click());
    await page.waitForSelector('#dlg-song[open]');
    await page.click('#form-song button[value="ok"]');
    await page.waitForSelector('#dlg-song', { state: 'hidden' });
    assert.deepEqual((await song(page)).tuning, before.tuning);
    assert.deepEqual((await song(page)).measures, before.measures);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('uses the recording inside a file as the backing track, also after a reload', async () => {
    const page = await env.open();
    // Guitar Pro 8 keeps the audio in the file. The library reads that but does not write it, so it is added here.
    await page.route('**/alphaTab.min.js', async (route) => {
      const real = await route.fetch();
      const wav = clickTrack({ bpm: 90, offset: 0.5, seconds: 6 }).toString('base64');
      await route.fulfill({ response: real, body: `${await real.text()}
        { const read = alphaTab.importer.ScoreLoader.loadScoreFromBytes;
          alphaTab.importer.ScoreLoader.loadScoreFromBytes = (...a) => { const score = read(...a);
            score.backingTrack = new alphaTab.model.BackingTrack();
            score.backingTrack.rawAudioFile = Uint8Array.from(atob('${wav}'), (c) => c.charCodeAt(0));
            score.exportFlatSyncPoints = () => [{ barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 500 }];
            return score; }; }` });
    });
    await page.setInputFiles('#file-song', file('four.gp', newFile(alphaTab)));
    await said(page, 'with its recording as the backing track');
    const ready = () => page.waitForFunction(() => window.tablab.engine.track);
    await ready();
    const { fileName, offset } = (await song(page)).backingTrack;
    assert.deepEqual([fileName, offset], ['Four Notes.wav', 0.5]);
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => window.tablab && window.tablab.editor.song.title === 'Four Notes');
    await ready();
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  it('says what is wrong with a file it cannot read', async () => {
    const page = await env.open();
    await page.setInputFiles('#file-song', file('broken.gp5', Buffer.alloc(400, 'a')));
    await said(page, 'broken.gp5 could not be read');
    await page.setInputFiles('#file-song', file('drums.gp', newFile(alphaTab, '\\track "Drums" \\instrument percussion \\articulation (defaults) KickHit.1')));
    await said(page, 'has no guitar, bass or ukulele tab');
    assert.equal((await song(page)).title, 'First Steps');
    await page.context().close();
  });
});

describe('bends', () => {
  let env;
  before(async () => (env = await setup()));
  after(() => env.close());

  it('makes a quarter bend with a release in the window', async () => {
    const page = await env.open();
    await page.setInputFiles('#file-song', file('four.gp', newFile(alphaTab)));
    await page.waitForFunction(() => window.tablab.editor.song.title === 'Four Notes');
    await page.evaluate(() => window.tablab.editor.setCursor(0, 3, 1));
    await page.evaluate(() => document.querySelector('.tool[data-cmd="bend"]').click());
    await page.waitForSelector('#dlg-bend[open]');
    await page.check('#form-bend input[name="size"][value="0.5"]', { force: true });
    await page.check('#form-bend input[name="shape"][value="bend-release"]', { force: true });
    await page.click('#form-bend button[value="ok"]');
    await page.waitForFunction(() => window.tablab.editor.song.measures[0].beats[3].notes[0].bend);
    const note = (await song(page)).measures[0].beats[3].notes[0];
    assert.deepEqual([note.bend, note.release], [0.5, true]);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
});
