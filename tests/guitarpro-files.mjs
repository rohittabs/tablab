// Small Guitar Pro files of every kind for the tests, written from scratch so that no one else's song is
// in this repository. Each has the same four notes on a guitar: a quarter bend, a full bend with its
// release, a hammer-on and the note it leads to, which is staccato (Guitar Pro 3 has no sign for that), in
// 4/4 at 90 BPM.

import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

/** The library, loaded the way Node can: it is a plain script, and this repository uses modules. */
export function loadAlphaTab() {
  const module = { exports: {} };
  new Function('module', 'exports', readFileSync(new URL('../vendor/alphatab/alphaTab.min.js', import.meta.url), 'utf8'))(module, module.exports);
  return module.exports;
}

const TUNING = [64, 59, 55, 50, 45, 40];
const NOTES = [
  { fret: 7, bend: [0, 25] },
  { fret: 7, bend: [0, 100, 100, 0] },
  { fret: 5, hammer: true },
  { fret: 7, staccato: true },
];

/** A Guitar Pro 3, 4 or 5 file. They are one format that grew. */
export function oldFile(version) {
  const bytes = [];
  const byte = (...v) => bytes.push(...v.map((x) => x & 255));
  const int = (...v) => v.forEach((x) => byte(x, x >> 8, x >> 16, x >> 24));
  const zeros = (n) => byte(...new Array(n).fill(0));
  const text = (s) => (int(s.length + 1), byte(s.length, ...Buffer.from(s))); // both lengths, then the letters
  const fixed = (s, n) => (byte(s.length, ...Buffer.from(s)), zeros(n - s.length));
  const five = version === 5;

  fixed(`FICHIER GUITAR PRO v${version}.${version === 4 ? '06' : '00'}`, 30);
  for (const s of ['Four Notes', '', 'TabLab', '', '', ...(five ? [''] : []), '', '', '']) text(s);
  int(0); // notices
  if (!five) byte(0); // triplet feel
  if (version >= 4) {
    int(1); // lyrics: track, then five lines
    for (let i = 0; i < 5; i++) int(1, 0);
  }
  if (five) {
    zeros(30); // page
    for (let i = 0; i < 10; i++) text('');
    text(''); // name of the tempo
  }
  int(90, 0);
  if (version >= 4) byte(0); // octave
  for (let i = 0; i < 64; i++) (int(25), byte(13, 8, 0, 0, 0, 0, 0, 0));
  if (five) (byte(...new Array(38).fill(255)), int(0)); // no jumps
  int(1, 1); // bars, tracks
  byte(3, 4, 4); // 4/4
  if (five) (byte(2, 2, 2, 2), zeros(3));
  byte(0);
  fixed('Guitar', 40);
  int(6, ...TUNING, 0, 1, 1, 2, 24, 0, 255);
  if (five) zeros(45);

  if (five) byte(0);
  int(NOTES.length);
  for (const n of NOTES) {
    byte(0, 0, 1 << 5); // a quarter note with one note, on string 2
    const short = n.staccato && version >= 4;
    const effects = n.bend || n.hammer || short;
    byte(0x20 | (effects ? 8 : 0), 1, n.fret);
    if (five) byte(0);
    if (effects) {
      byte((n.bend ? 1 : 0) | (n.hammer ? 2 : 0));
      if (version >= 4) byte(short ? 1 : 0);
    }
    if (n.bend) {
      byte(1);
      int(Math.max(...n.bend), n.bend.length);
      n.bend.forEach((v, i) => (int((60 / (n.bend.length - 1)) * i, v), byte(0)));
    }
    if (five) zeros(2);
  }
  if (five) int(0); // the second voice
  return new Uint8Array(bytes);
}

/** A Guitar Pro 7 or 8 file, written by the library from its own text format. */
export function newFile(alphaTab, tex = '\\title "Four Notes" \\artist "TabLab" \\tempo 90 . 7.2{b (0 1)}.4 7.2{b (0 4 4 0)}.4 5.2{h}.4 7.2{st}.4') {
  const settings = new alphaTab.Settings();
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  return new alphaTab.exporter.Gp7Exporter().export(importer.readScore(), settings);
}

/** A Guitar Pro 6 file: the same score text as Guitar Pro 7, in a box of 4096 byte blocks. */
export function gpxFile(alphaTab) {
  const zip = Buffer.from(newFile(alphaTab));
  const at = zip.indexOf('Content/score.gpif') - 30;
  const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const size = zip.readUInt32LE(at + 18);
  const part = zip.subarray(start, start + size);
  const score = zip.readUInt16LE(at + 8) ? inflateRawSync(part) : part;
  const SECTOR = 4096;
  const blocks = Math.ceil(score.length / SECTOR);
  const box = Buffer.alloc(SECTOR * (2 + blocks));
  box.writeInt32LE(2, SECTOR);
  box.write('score.gpif', SECTOR + 4);
  box.writeInt32LE(score.length, SECTOR + 0x8c);
  for (let i = 0; i < blocks; i++) box.writeInt32LE(2 + i, SECTOR + 0x94 + i * 4);
  score.copy(box, SECTOR * 2);
  return new Uint8Array(Buffer.concat([Buffer.from('BCFS'), box]));
}

/** Every kind: [file name, bytes]. */
export function everyFile(alphaTab) {
  return [
    ['four-notes.gp3', oldFile(3)],
    ['four-notes.gp4', oldFile(4)],
    ['four-notes.gp5', oldFile(5)],
    ['four-notes.gpx', gpxFile(alphaTab)],
    ['four-notes.gp', newFile(alphaTab)],
  ];
}
