// A song that uses every sign TabLab can write, for the tests of how each theme draws them.

const DURATIONS = { w: 1, h: 2, q: 4, e: 8, s: 16, t: 32 };

/**
 * One beat from a short text: its length (w h q e s t, with "." for dotted and "3" for a triplet), then
 * its notes as string:fret with the signs of the note behind them, or nothing for a rest.
 */
function beat(text, more = {}) {
  const [length, ...notes] = text.split(' ');
  return {
    duration: DURATIONS[length[0]],
    dotted: length.includes('.'),
    triplet: length.includes('3'),
    notes: notes.map((note) => {
      const [, string, fret, signs] = note.match(/^(\d):(\d+)(.*)$/);
      const out = { string: Number(string), fret: Number(fret) };
      for (const sign of signs.split(',').filter(Boolean)) {
        const [name, value] = sign.split('=');
        out[name] = value ? Number(value) : true;
      }
      return out;
    }),
    ...more,
  };
}

const PM = { palmMute: true };
const E5 = '5:0 4:2 3:2';
const EM = '0:0 1:0 2:0 3:2 4:2 5:0';
const C = '0:0 1:1 2:0 3:2 4:3';
const STAB = '0:3,staccato 1:3,staccato 2:4,staccato';

export const symbols = () => ({
  format: 'tablab',
  version: 1,
  id: 'symbols',
  title: 'Every symbol',
  artist: '',
  instrument: 'guitar',
  tuning: [64, 59, 55, 50, 45, 40],
  capo: 0,
  key: 0,
  tempo: 90,
  timeSignature: [4, 4],
  measures: [
    { section: 'Riff', beats: [...Array.from({ length: 6 }, () => beat(`e ${E5}`, PM)), beat(`e ${E5}`), beat('e 4:3 3:5 2:5')] },
    { beats: [beat('s 5:0', PM), beat('s 5:0', PM), beat(`e ${E5}`), beat('s 5:0', PM), beat('s 5:0', PM), beat(`e ${E5}`), beat('e'), beat('e 5:3', PM), beat('e 5:3', PM), beat('e 5:5', PM)] },
    { beats: [beat('e 5:0', PM), beat('e 5:0', PM), beat('q'), beat('e'), beat('s 4:2'), beat('s'), beat('q')] },
    { section: 'Bends', beats: [beat('q 2:7,bend=2'), beat('q 2:7,bend=1,release'), beat('e 2:9,bend=2,prebend'), beat('e 2:9,bend=2,prebend,release'), beat('q 1:8,bend=0.5')] },
    { beats: [beat('q 1:10,bend=3,vibrato'), beat('q 2:9,vibrato'), beat('h 0:12,bend=4,release')] },
    { section: 'Legato', beats: [beat('e 2:5,hammer'), beat('e 2:7,hammer'), beat('e 2:5,slide'), beat('e 2:9,slide'), beat('e 2:7'), beat('q 1:8,slide'), beat('e 0:5,hammer')] },
    { beats: [beat('e 0:8'), beat('e 3:5,dead 4:5,dead'), beat('s 3:5,dead'), beat('s 3:5,dead'), beat('e 2:5,ghost'), beat('e 2:12,ghost'), beat('q 0:12,harmonic 1:12,harmonic'), beat('e 2:7,harmonic')] },
    {
      section: 'Strum',
      timeSignature: [3, 4],
      beats: [beat(`q ${EM}`, { strum: 'down', text: 'Em' }), beat(`e ${EM}`, { strum: 'down', ...PM }), beat(`e ${EM}`, { strum: 'up', ...PM }), beat(`e3 ${C}`, { strum: 'down', text: 'Cmaj7' }), beat(`e3 ${C}`, { strum: 'up' }), beat(`e3 ${C}`, { strum: 'down' })],
    },
    { timeSignature: [6, 8], beats: [beat('q. 5:3 4:2 3:0'), beat('e. 2:0'), beat('s 2:2'), beat('e')] },
    { timeSignature: [12, 8], beats: [beat('h. 5:0 4:2 3:2'), beat('h.')] },
    { timeSignature: [4, 4], beats: [beat('h'), beat('q. 1:3'), beat('t 1:3'), beat('t'), beat('s')] },
    { beats: [beat('w')] },
    { section: 'Short', beats: [beat('e 2:5,staccato'), beat('e 2:7,staccato'), beat(`e ${STAB}`, { strum: 'down' }), beat(`e ${STAB}`, { strum: 'up' }), beat('q 0:5 5:5,staccato'), beat('q 1:5 0:12,harmonic,staccato')] },
    { beats: [beat('w 5:0 4:2 3:2')] },
    { beats: [beat('w 5:0,tie 4:2,tie 3:2,tie')] },
  ],
  backingTrack: null,
});
