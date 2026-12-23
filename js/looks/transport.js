// What is playing right now, in the units the themes draw in: quarter notes from the start of the song.

import { TPQ } from '../core/constants.js';
import { soundingPitch } from '../core/timing.js';

export class Transport {
  /** app: { engine, map, prefs, cursorTick(), loopTicks() } (see main.js). Stops listening with `signal`. */
  constructor(app, signal) {
    this.app = app;
    this.laps = 0;
    this.from = 0;
    app.engine.addEventListener('play', () => {
      this.laps = 0;
      this.from = app.engine.startTick / TPQ;
    }, { signal });
    app.engine.addEventListener('loop', () => this.laps++, { signal });
  }

  /**
   * { playing, live, t, from, rate, loop, count }
   * live: music is sounding (not counting in). from: notes before this time have not been played.
   * rate: quarter notes per second at this place, as heard. loop: [start, end] or null.
   * count: { n, k, of } while counting in, where k runs 0 to 1 through click n of `of`.
   */
  read() {
    const { engine, map, prefs } = this.app;
    const pos = engine.position();
    const tick = pos ? pos.tick : this.app.cursorTick();
    const range = pos ? engine.loop : this.app.loopTicks();
    let count = null;
    if (pos && pos.inCountIn) {
      const ci = engine.countIn;
      let i = -1;
      while (i + 1 < ci.length && ci[i + 1].time <= pos.time + 0.001) i++;
      if (i >= 0) {
        const end = i + 1 < ci.length ? ci[i + 1].time : engine.startTime;
        count = { n: ci[i].number, k: Math.min(1, (pos.time - ci[i].time) / Math.max(0.001, end - ci[i].time)), of: ci.length };
      } else count = { n: 0, k: 0, of: ci.length };
    }
    return {
      playing: engine.isPlaying(),
      live: !!pos && !pos.inCountIn,
      t: tick / TPQ,
      from: this.laps && range ? Math.min(this.from, range.startTick / TPQ) : this.from,
      rate: map.playRate(prefs.speed) / (map.slopeAt(tick) * TPQ),
      loop: range ? [range.startTick / TPQ, range.endTick / TPQ] : null,
      count,
    };
  }
}

/** Play one string by hand, on top of whatever is playing. */
export function pluck({ engine, song }, string, fret, { after = 0, dur = 1.8 } = {}) {
  try {
    const ctx = engine.ensureContext();
    engine.playNote({ string: `hand${string}`, on: string, midi: soundingPitch(song, { string, fret }), velocity: 0.85 }, ctx.currentTime + 0.005 + after, dur);
  } catch (e) {
    // no sound in this browser
  }
}
