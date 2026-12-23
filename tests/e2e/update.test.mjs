// Browser tests for updates of the website. GitHub Pages lets a browser use a file again for ten minutes without
// asking for it, and still one reload has to bring the new version, complete.

import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

let env;
let server;
let base;
let updated; // whether the new version is there

/** A file as GitHub Pages sends it. In the old version every script and style sheet leaves a mark. */
async function send(req, res) {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
  let body = await readFile(join(ROOT, path)).catch(() => null);
  if (!body) return res.writeHead(404).end();
  if (!updated && /\.(html|m?js|css)$/.test(path)) {
    body = String(body).replace(/\?v=\d+/g, '?v=1').replace(/^const VERSION = \d+;$/m, 'const VERSION = 1;');
    if (path.endsWith('.css')) body += '\n:root { --old: yes; }\n';
    else if (!path.endsWith('.html')) body += `\n(globalThis.old ??= []).push('${path}');\n`;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }).end(body);
}

before(async () => {
  env = await setup();
  server = createServer(send);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
});
afterEach(() => env.closePages());
after(async () => {
  await env.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

describe('an update, while TabLab is open', () => {
  const old = (page) => page.evaluate(() => [...(globalThis.old || []), ...(getComputedStyle(document.documentElement).getPropertyValue('--old') ? ['a style sheet'] : [])]);

  it('arrives as a whole with one reload', async () => {
    updated = false;
    const page = await (await env.browser.newContext()).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const ready = async () => {
      await page.evaluate(() => window.tablab.ready);
      await page.waitForFunction(() => !!window.tablab.looks.show);
    };
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => window.tablab.looks.set('stage')));
    await page.reload();
    await ready();
    const before = await old(page);
    assert.ok(before.length > 30 && before.includes('js/main.js') && before.includes('js/looks/stage.js') && before.includes('a style sheet'), before.join(' '));

    updated = true;
    await page.reload();
    await ready();
    assert.deepEqual(await old(page), []);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.look), 'stage');
    assert.deepEqual(errors, []);
  });

  it('arrives as a whole on the About page and the tour', async () => {
    updated = false;
    const page = await (await env.browser.newContext()).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); // the app brings the service worker
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    for (const path of ['about.html', 'slides.html']) {
      updated = false;
      await page.goto(base + path);
      await page.waitForSelector('html[data-ready]');
      assert.ok((await old(page)).includes('js/tour.js'), path);
      updated = true;
      await page.reload();
      await page.waitForSelector('html[data-ready]');
      assert.deepEqual(await old(page), [], path);
    }
    assert.deepEqual(errors, []);
  });
});
