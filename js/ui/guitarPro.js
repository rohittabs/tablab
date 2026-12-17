// Opens Guitar Pro files, versions 3 to 8. The library that reads them is large, so it is fetched
// only when such a file is opened (the service worker keeps it for offline use).

import { matchTuning, noteName } from '../core/constants.js';
import { describeLost, readGuitarPro, songFromTrack, tabTracks } from '../core/guitarPro.js';

const $ = (sel) => document.querySelector(sel);
const MAX_SIZE = 100 * 1024 * 1024; // Guitar Pro 8 files can have a recording inside

export const isGuitarPro = (name) => /\.(gp[3-8x]?|gtp)$/i.test(name);

let library = null;

function loadLibrary() {
  library ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/alphatab/alphaTab.min.js';
    script.onload = () => resolve(window.alphaTab);
    script.onerror = () => {
      library = null; // so the next try asks again
      script.remove();
      reject(new Error('The part of TabLab that reads Guitar Pro files could not be loaded. Check your internet connection and try again.'));
    };
    document.head.append(script);
  });
  return library;
}

function describeTuning(tuning) {
  const known = matchTuning('guitar', tuning) || matchTuning('ukulele', tuning);
  return `${tuning.length} strings, ${known ? known.name : tuning.slice().reverse().map(noteName).join(' ')}`;
}

/** Ask which track to open. Resolves to null when the window is closed. */
function chooseTrack(tracks, title) {
  const dlg = $('#dlg-tracks');
  $('#tracks-what').textContent = `${title} has ${tracks.length} tracks with tab. TabLab opens one at a time. To get another one, open the file again.`;
  return new Promise((resolve) => {
    $('#tracks-list').replaceChildren(...tracks.map((track, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<div class="info"><span class="name" id="track-${i}"></span><span class="meta"></span></div><button class="btn" type="submit" value="${i}" aria-describedby="track-${i}">Open</button>`;
      li.querySelector('.name').textContent = track.name;
      li.querySelector('.meta').textContent = `${describeTuning(track.tuning)}, ${track.notes} note${track.notes > 1 ? 's' : ''}`;
      return li;
    }));
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(tracks[dlg.returnValue || -1] || null), { once: true });
    dlg.showModal();
    $('#tracks-list button').focus();
  });
}

/**
 * Read a Guitar Pro file: { song, note, recording }, or null when no track was chosen. `note` says what
 * TabLab could not keep, `recording` is the audio that came inside the file.
 */
export async function openGuitarPro(file) {
  if (file.size > MAX_SIZE) throw new Error('That file is too large to be a Guitar Pro song.');
  const [alphaTab, bytes] = await Promise.all([loadLibrary(), file.arrayBuffer()]);
  let read;
  try {
    read = readGuitarPro(alphaTab, new Uint8Array(bytes));
  } catch (e) {
    console.warn('Guitar Pro file not read:', e);
    // Guitar Pro scrambles the music in a file that was saved with a password, and names this part in it.
    if (new TextDecoder('latin1').decode(bytes).includes('editLocked')) throw new Error(`${file.name} is locked with a password. Open it in Guitar Pro, save it without the password and try again.`);
    throw new Error(`${file.name} could not be read. TabLab opens Guitar Pro files from version 3 to 8.`);
  }
  const title = read.score.title.trim() || file.name.replace(/\.\w+$/, '');
  const tracks = tabTracks(read.score).filter((t) => t.notes);
  if (!tracks.length) throw new Error(`${file.name} has no guitar, bass or ukulele tab in it.`);
  const track = tracks.length > 1 ? await chooseTrack(tracks, title) : tracks[0];
  if (!track) return null;
  const { song, lost } = songFromTrack(read.score, track, { order: read.order, sync: read.sync, title });
  let recording = null;
  if (read.audio) {
    const wav = read.audio[0] === 0x52; // "RIFF"
    recording = new Blob([read.audio], { type: wav ? 'audio/wav' : 'audio/mpeg' });
    song.backingTrack.fileName = `${title}.${wav ? 'wav' : 'mp3'}`;
  }
  return { song, note: describeLost(lost), recording };
}
