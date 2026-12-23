// Listens to a recording away from the page: listen() in a worker, or on the page where that cannot run.

const MOST = 8 * 60; // seconds of the recording: listen() needs no more

/** What listen() in listen.js returns for a recording of a song. */
export function listenAway(mono, sampleRate, song, options = {}) {
  const part = mono.slice(0, Math.ceil(MOST * sampleRate));
  return new Promise((resolve, reject) => {
    const onPage = () => import('./listen.js').then(({ listen }) => resolve(listen(part, sampleRate, song, options))).catch(reject);
    let worker;
    try {
      worker = new Worker(new URL('./listenWorker.js', import.meta.url), { type: 'module' });
    } catch (e) {
      onPage();
      return;
    }
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.heard);
    };
    // Browsers without module workers end up here, and so does a worker file that cannot be loaded.
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      onPage();
    };
    worker.postMessage({ mono: part, sampleRate, song, options });
  });
}
