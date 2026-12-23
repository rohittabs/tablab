import { test } from 'node:test';
import assert from 'node:assert/strict';

import { computePeaks, mixToMono } from '../../js/audio/analysis.js';

const SR = 44100;

test('waveform peaks', () => {
  const x = new Float32Array(SR);
  x[100] = 0.8;
  x[SR / 2] = -0.6;
  const p = computePeaks(x, SR, 100);
  assert.equal(p.min.length, 100);
  assert.ok(Math.abs(p.max[0] - 0.8) < 1e-6);
  assert.ok(Math.abs(p.min[50] + 0.6) < 1e-6);
  const stereo = mixToMono([new Float32Array([1, 1]), new Float32Array([0, -1])]);
  assert.deepEqual(Array.from(stereo), [0.5, 0]);
});
