// A one-shot press (the dodge) has to reach exactly one step of the game. The page reads controls
// once per drawn frame, but the game steps 60 times a second: on a 120 Hz screen half the frames
// run no step, and a press read in one of those was thrown away. Presses wait here until a step
// takes them. keep: how long (ms) a press may wait, so one made while paused does not fire later.
export class TapLatch {
  constructor(keep = 250) { this.keep = keep; this.at = new Map(); }
  press(id, now) { this.at.set(id, now); }
  // true once per press, and only if a step comes for it in time
  take(id, now) { const t = this.at.get(id); if (t === undefined) return false; this.at.delete(id); return now - t <= this.keep; }
  clear() { this.at.clear(); }
}
