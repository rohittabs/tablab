// Puts the version of TabLab into the address of every script and style sheet: js/main.js?v=7.
//
// GitHub Pages lets a browser use a file again for ten minutes without asking for it. Without the version, a page that
// was open just before an update would start with some old files and some new ones, and might not start at all.
// Scripts go on importing each other by their plain names: the import map in each page knows the addresses.
//
//   node tools/version.mjs       the next version: do this before every update of the website
//   node tools/version.mjs 7     this version: do this after adding or removing a script

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGES = ['index.html', 'about.html', 'slides.html'];
const WORKER = 'sw.js';
const VERSION = /(?<=^const VERSION = )\d+(?=;$)/m; // in sw.js

const read = (name) => readFileSync(join(ROOT, name), 'utf8');

/** Every script in a folder and the folders in it. */
function scripts(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return scripts(path);
    return path.endsWith('.js') ? [path] : [];
  });
}

/** The import map of the pages: the plain name of every module, and its address. */
function importMap(version) {
  const modules = [...scripts('js').sort(), 'vendor/signalsmith/SignalsmithStretch.mjs'];
  const imports = Object.fromEntries(modules.map((path) => [`./${path}`, `./${path}?v=${version}`]));
  return JSON.stringify({ imports }, null, 2).replace(/^/gm, '    ');
}

/** The version in sw.js. */
export function currentVersion() {
  return Number(read(WORKER).match(VERSION)[0]);
}

/** The files that have the version in them, as they are to be: a list of [name, text]. */
export function withVersion(version) {
  const map = importMap(version);
  const page = (html) =>
    html
      .replace(/((?:href|src)="(?:css|js)\/[\w./-]+\.(?:css|js))(?:\?v=\d+)?"/g, `$1?v=${version}"`)
      .replace(/(<script type="importmap">).*?(<\/script>)/s, `$1\n${map}\n  $2`);
  return [[WORKER, read(WORKER).replace(VERSION, version)], ...PAGES.map((name) => [name, page(read(name))])];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = Number(process.argv[2]) || currentVersion() + 1;
  for (const [name, text] of withVersion(version)) writeFileSync(join(ROOT, name), text);
  console.log(`This is version ${version} now.`);
}
