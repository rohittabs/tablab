// Turns a Guitar Pro score, as the alphaTab library reads it, into a TabLab song. No page needed here.
//
// TabLab has one line of music per song and fewer note lengths than Guitar Pro, so repeats are written
// out, voices are merged and long or odd lengths are split or rounded, always so that every bar stays
// as long as it was. What cannot be kept is counted in `lost` and told to the person.

import { MAX_BEND, applyBend } from './bends.js';
import { DURATIONS, MAX_TEMPO, MIN_TEMPO, TPQ, WHOLE } from './constants.js';
import { FORMAT, VERSION, beatTicks, fitDuration, normalizeSong, tsTicks, uid } from './model.js';
import { buildTimeline, connectedNote } from './timing.js';

const LENGTHS = DURATIONS.flatMap((duration) => [
  { duration, dotted: true, triplet: false },
  { duration, dotted: false, triplet: false },
  { duration, dotted: false, triplet: true },
]).map((l) => ({ ...l, ticks: beatTicks(l) })).sort((a, b) => b.ticks - a.ticks);

const NONE = { ticks: 0 };
const NATURAL = 1; // alphaTab's HarmonicType
const SLIDE_TO = [1, 2]; // SlideOutType: shift and legato slides to the next note
const SLIDE_DOWN = 4; // SlideOutType: slide out downwards
// The sounds for the General MIDI guitars that Guitar Pro plays its tracks with. Any other instrument gets the first
// sound, and a bass the clean amp.
const SOUND_OF = { 24: 'classical', 25: 'acoustic', 26: 'electric', 27: 'electric', 28: 'electric', 29: 'distortion', 30: 'distortion', 31: 'electric' };
const soundOf = ({ program } = {}) => (program >= 32 && program < 40 ? 'electric' : SOUND_OF[program]);

// Guitar Pro 3 to 5 files do not say how their text is stored. It is nearly always Windows text; some apps
// write UTF-8, which then reads as "Ã©" where an accent should be.
const garbled = (score) => /[\u00c3\u00c2][\u0080-\u00bf]/.test([score.title, score.artist, ...score.tracks.map((t) => t.name)].join(' '));

/**
 * Read a Guitar Pro file of any version from 3 to 8 with the alphaTab library:
 * { score, order, sync, audio }. `order` is the bars as they are played, `audio` the recording inside.
 */
export function readGuitarPro(alphaTab, bytes) {
  const settings = new alphaTab.Settings();
  const load = (encoding) => {
    settings.importer.gp3To5encoding = encoding;
    return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  };
  let score = load('windows-1252');
  if (garbled(score)) {
    const again = load('utf-8');
    if (!garbled(again)) score = again;
  }
  const { AlphaSynthMidiFileHandler, MidiFile, MidiFileGenerator } = alphaTab.midi;
  const player = new MidiFileGenerator(score, settings, new AlphaSynthMidiFileHandler(new MidiFile()));
  player.generate();
  const audio = score.backingTrack && score.backingTrack.rawAudioFile;
  return {
    score,
    order: player.tickLookup.masterBars.map((b) => b.masterBar.index),
    audio: audio && audio.length ? audio : null,
    sync: audio && audio.length ? score.exportFlatSyncPoints() : null,
  };
}

/** The tracks that can be shown as tab: [{ name, staff, tuning, sound, notes }]. */
export function tabTracks(score) {
  return score.tracks.flatMap((track, i) =>
    track.staves
      .filter((staff) => !staff.isPercussion && staff.tuning.length >= 3 && staff.tuning.length <= 8)
      .map((staff) => ({
        name: (track.name || '').trim() || `Track ${i + 1}`,
        staff,
        tuning: Array.from(staff.tuning),
        sound: soundOf(track.playbackInfo),
        notes: staff.bars.reduce((sum, bar) => sum + bar.voices.reduce((n, v) => n + v.beats.reduce((k, b) => k + b.notes.length, 0), 0), 0),
      })),
  );
}

/** The length of a Guitar Pro beat in ticks. */
function exactTicks(beat) {
  let t = beat.duration < 0 ? WHOLE * -beat.duration : WHOLE / beat.duration;
  if (beat.dots) t *= beat.dots > 1 ? 1.75 : 1.5;
  return beat.hasTuplet ? (t * beat.tupletDenominator) / beat.tupletNumerator : t;
}

/** Lengths that add up to `ticks`, longest first and triplets only when needed, or null when nothing fits. */
function split(ticks) {
  if (Math.abs(ticks - Math.round(ticks)) > 0.01) return null;
  for (const lengths of [LENGTHS.filter((l) => !l.triplet), LENGTHS]) {
    const out = [];
    let left = Math.round(ticks);
    for (const l of lengths) {
      while (l.ticks <= left) {
        out.push(l);
        left -= l.ticks;
      }
    }
    if (!left) return out;
  }
  return null;
}

/**
 * Round a run of odd lengths (five in the time of four, say) so each starts as near as can be and the run
 * ends on time. When there are more notes than fit, some get no length at all.
 */
function roundRun(run) {
  let states = new Map([[0, { cost: 0, path: [] }]]);
  let target = 0;
  for (const ticks of run) {
    target += ticks;
    const next = new Map();
    for (const [pos, { cost, path }] of states) {
      for (const l of [NONE, ...LENGTHS]) {
        const at = pos + l.ticks;
        const c = cost + Math.abs(at - target) + (l === NONE ? WHOLE : 0);
        if (!next.has(at) || next.get(at).cost > c) next.set(at, { cost: c, path: [...path, l] });
      }
    }
    // Only the nearest few can still be part of the best answer.
    states = new Map([...next].sort(([a], [b]) => Math.abs(a - target) - Math.abs(b - target)).slice(0, 24));
  }
  const [, best] = [...states].sort(([a, x], [b, y]) => Math.abs(a - target) - Math.abs(b - target) || x.cost - y.cost)[0];
  return best.path.map((l) => (l === NONE ? [] : [l]));
}

/** One voice of a bar as [{ start, ticks, beat }], with lengths TabLab can write. */
function readVoice(voice, lost) {
  const beats = voice.beats.filter((b) => {
    if (b.graceType && b.notes.length) lost.grace = true;
    return !b.graceType && !b.isEmpty;
  });
  const lengths = beats.map((b) => split(exactTicks(b)));
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i]) continue;
    let end = i;
    while (end < lengths.length && !lengths[end]) end++;
    lost.rhythm = true;
    lengths.splice(i, end - i, ...roundRun(beats.slice(i, end).map(exactTicks)));
    i = end;
  }
  let start = 0;
  return beats.map((beat, i) => {
    const ticks = lengths[i].reduce((sum, l) => sum + l.ticks, 0);
    start += ticks;
    return { start: start - ticks, ticks, beat };
  }).filter((e) => e.ticks);
}

/** How a Guitar Pro bend moves: how far in semitones, and whether it starts bent and comes back. */
function readBend(n) {
  const points = n.hasBend && n.bendPoints ? n.bendPoints.map((p) => p.value) : [];
  const top = Math.max(0, ...points); // in quarter tones
  if (!top) return null;
  return { bend: Math.min(MAX_BEND, top / 2), prebend: points[0] > 0, release: points.at(-1) < top };
}

function readNote(n, strings, heads, lost) {
  const note = { string: strings - n.string, fret: n.fret };
  const bend = readBend(n);
  const head = n.isTieDestination && n.tieOrigin ? heads.get(n.tieOrigin) : null;
  if (head) {
    note.tie = true;
    heads.set(n, head);
    // A bend that goes on in a held note belongs to the note that was picked.
    if (bend && !head.bend) applyBend(head, bend.bend, { release: bend.release });
    else if (bend && bend.release) head.release = true;
  } else {
    heads.set(n, note);
    if (bend) applyBend(note, bend.bend, bend);
  }
  if (n.isHammerPullOrigin) note.hammer = true;
  if (SLIDE_TO.includes(n.slideOutType)) note.slide = 'to';
  else if (n.slideOutType === SLIDE_DOWN) note.slide = 'out';
  if (n.vibrato || n.beat.vibrato) note.vibrato = true;
  if (n.isDead) note.dead = true;
  if (n.isGhost) note.ghost = true;
  if (n.isStaccato) note.staccato = true;
  if (n.harmonicType === NATURAL) note.harmonic = true;
  else if (n.harmonicType) lost.harmonics = true;
  return note;
}

/** The beat's own marks: strum, text and palm mute. */
function readMarks(beat) {
  const marks = {};
  const stroke = beat.brushType ? (beat.brushType % 2 ? 'up' : 'down') : ['', 'up', 'down'][beat.pickStroke];
  if (stroke) marks.strum = stroke;
  const text = [beat.chord && beat.chord.name, beat.text].filter(Boolean).join(' ').trim();
  if (text) marks.text = text;
  if (beat.notes.some((n) => n.isPalmMute)) marks.palmMute = true;
  return marks;
}

/** Beats that last `ticks`: the first has the notes and marks, the rest hold the notes. */
function pushBeats(beats, ticks, notes, marks) {
  (split(ticks) || [fitDuration(ticks) || LENGTHS.at(-1)]).forEach((l, i, all) => {
    const { ticks: _, ...length } = l;
    beats.push({
      ...length,
      ...(i ? {} : marks),
      notes: notes.map((n) => {
        const { hammer, slide, ...rest } = n;
        const note = i ? { string: n.string, fret: n.fret, tie: true } : rest;
        // What leads to the next note goes with the last part.
        if (i === all.length - 1) Object.assign(note, hammer && { hammer }, slide && { slide });
        return note;
      }),
    });
  });
}

function readBar(bar, masterBar, strings, heads, lost) {
  const ts = [masterBar.timeSignatureNumerator, masterBar.timeSignatureDenominator];
  const capacity = tsTicks(ts);
  const beats = [];
  const voices = bar.voices.filter((v) => v.beats.some((b) => b.notes.length && !b.graceType)).map((v) => readVoice(v, lost));
  for (const v of voices) {
    for (const e of v) {
      e.notes = e.beat.notes.map((n) => readNote(n, strings, heads, lost));
      if (e.beat.hasWhammyBar) lost.whammy = true;
    }
  }
  const length = Math.max(0, ...voices.map((v) => v.at(-1).start + v.at(-1).ticks));
  // A pickup bar starts with the rest that Guitar Pro leaves out.
  const rest = masterBar.isAnacrusis || !voices.length ? capacity - length : 0;
  if (rest > 0) pushBeats(beats, rest, [], {});
  // Every moment where a voice starts something begins a new beat; notes of the other voices are held.
  const starts = [...new Set(voices.flatMap((v) => v.map((e) => e.start)))].sort((a, b) => a - b);
  starts.forEach((t, i) => {
    const notes = new Map();
    const marks = {};
    for (const v of voices) {
      const e = v.findLast((x) => x.start <= t);
      if (!e || e.start + e.ticks <= t) continue;
      if (e.start === t) Object.assign(marks, readMarks(e.beat));
      const held = e.start < t;
      for (const n of e.notes) {
        const other = notes.get(n.string);
        // One string sounds one note: what is picked now wins from what another voice still holds.
        if (!other || (other.tie && !held && !n.tie)) notes.set(n.string, held ? { string: n.string, fret: n.fret, tie: true } : n);
      }
    }
    pushBeats(beats, (starts[i + 1] ?? length) - t, [...notes.values()], marks);
  });
  if (!masterBar.isAnacrusis && length && length < capacity) pushBeats(beats, capacity - length, [], {});
  const section = masterBar.section ? (masterBar.section.text || masterBar.section.marker || '').trim() : '';
  return { beats, timeSignature: ts, ...(section && { section }) };
}

/** Guitar Pro can hold a note over beats that do not show it. Here every beat in between holds it. */
function holdThrough(beats) {
  const last = []; // the last beat that has each string
  beats.forEach((beat, i) => {
    for (const note of beat.notes.slice()) {
      const { string, fret } = note;
      const from = last[string] ?? i;
      if (note.tie && i - from <= 32 && beats[from].notes.some((n) => n.string === string && n.fret === fret)) {
        for (const between of beats.slice(from + 1, i)) between.notes.push({ string, fret, tie: true });
      }
      last[string] = i;
    }
  });
}

/** Where the bars sit in a recording that came with the file, as TabLab's backing track keeps it. */
function readSync(points, order) {
  const at = [];
  for (const p of points) {
    if (p.barPosition) continue;
    let seen = -1;
    const measure = order.findIndex((bar) => bar === p.barIndex && ++seen === p.barOccurence);
    if (measure >= 0) at.push({ measure, time: p.millisecondOffset / 1000 });
  }
  const first = at.find((p) => p.measure === 0);
  return { offset: first ? first.time : 0, syncPoints: at.filter((p) => p.measure > 0) };
}

/**
 * One track as a song: { song, lost }. `order` is the bars in the order they are played, so repeats,
 * endings and jumps are written out. `sync` places the recording inside a Guitar Pro 8 file.
 */
export function songFromTrack(score, track, { order, sync = null, title }) {
  const lost = {};
  const heads = new Map(); // a Guitar Pro note to the TabLab note that was picked for it
  const strings = track.tuning.length;
  const measures = order.map((i) => readBar(track.staff.bars[i], score.masterBars[i], strings, heads, lost));
  holdThrough(measures.flatMap((m) => m.beats));
  for (let i = measures.length - 1; i > 0; i--) {
    if (String(measures[i].timeSignature) === String(measures[i - 1].timeSignature)) delete measures[i].timeSignature;
  }
  const newTempo = order.findIndex((i) => score.masterBars[i].tempoAutomations.some((a) => Math.abs(a.value - score.tempo) > 0.01));
  if (newTempo >= 0) lost.tempo = true;
  if (score.masterBars.some((b) => b.tripletFeel)) lost.swing = true;
  // A slide to a note that is not there any more (a grace note, say) would slide away instead.
  measures.forEach((measure, m) => measure.beats.forEach((beat, b) => {
    for (const n of beat.notes) {
      if (!n.slide) continue;
      const next = connectedNote({ measures }, m, b, n.string);
      if (!!next === (n.slide === 'to')) n.slide = true;
      else delete n.slide;
    }
  }));
  const many = tabTracks(score).length > 1;
  const name = (score.title || '').trim() || title;
  const now = new Date().toISOString();
  const song = normalizeSong({
    format: FORMAT,
    version: VERSION,
    id: uid(),
    title: many ? `${name}, ${track.name}` : name,
    artist: score.artist || score.words || '',
    instrument: strings === 4 && Math.min(...track.tuning) >= 48 ? 'ukulele' : 'guitar',
    sound: track.sound,
    tuning: track.tuning,
    capo: track.staff.capo,
    key: track.staff.bars[0].keySignature,
    tempo: score.tempo,
    measures,
    backingTrack: sync && readSync(sync, order),
    created: now,
    updated: now,
  });
  if (song.backingTrack && song.backingTrack.syncPoints.length) {
    song.backingTrack.tempo = recordedTempo(song, newTempo < 0 ? song.measures.length : newTempo);
    song.backingTrack.tempoFrom = 'file';
  }
  return { song, lost };
}

/** The tempo of the recording where the song has its own: up to the bar where the file changes it. */
function recordedTempo(song, until) {
  const timeline = buildTimeline(song);
  const { offset, syncPoints } = song.backingTrack;
  const last = syncPoints.filter((p) => p.measure <= until).pop();
  if (!last || !(last.time > offset)) return song.tempo;
  const tick = last.measure < timeline.measures.length ? timeline.measures[last.measure].start : timeline.totalTicks;
  const tempo = (60 * tick) / TPQ / (last.time - offset);
  return tempo >= MIN_TEMPO && tempo <= MAX_TEMPO ? tempo : song.tempo;
}

const LOST = {
  tempo: 'tempo changes',
  swing: 'the swing feel',
  grace: 'grace notes',
  whammy: 'the whammy bar',
  harmonics: 'pinch and artificial harmonics',
  rhythm: 'unusual tuplets (they are rounded)',
};

/** What a person should know about the copy, or ''. */
export function describeLost(lost) {
  const list = Object.keys(LOST).filter((k) => lost[k]).map((k) => LOST[k]);
  if (!list.length) return '';
  const last = list.pop();
  return `TabLab cannot keep ${list.length ? `${list.join(', ')} or ` : ''}${last}, so the tab differs there.`;
}
