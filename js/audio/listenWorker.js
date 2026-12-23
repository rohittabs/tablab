// Runs listen() in a worker, so the page stays smooth meanwhile. See ears.js.

import { listen } from './listen.js';

self.onmessage = ({ data: { mono, sampleRate, song, options } }) => {
  try {
    self.postMessage({ heard: listen(mono, sampleRate, song, options) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
