// The parts of a recording that the app draws and listens to (listen.js finds its tempo).
// Pure functions on Float32Array data (no Web Audio), so they run in tests too.

/** Mix channels to mono. */
export function mixToMono(channels) {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  const k = 1 / channels.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** Min/max peaks at `rate` columns per second for drawing a waveform. */
export function computePeaks(mono, sampleRate, rate = 200) {
  const step = sampleRate / rate;
  const count = Math.max(1, Math.ceil(mono.length / step));
  const min = new Float32Array(count);
  const max = new Float32Array(count);
  for (let c = 0; c < count; c++) {
    const a = Math.floor(c * step);
    const b = Math.min(mono.length, Math.floor((c + 1) * step));
    let lo = 0;
    let hi = 0;
    for (let i = a; i < b; i++) {
      const v = mono[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[c] = lo;
    max[c] = hi;
  }
  return { min, max, rate };
}
