// coach.js — the first ten seconds, taught in the moment.
//
// A new pilot does not need a wall of controls; they need the next
// one thing, exactly when it matters. The coach watches the flight
// and speaks in short prompts with the key in a chip: throttle to
// roll, pull back to rotate, bank toward the ring, drop the bag
// over the circle, flare to land. Each prompt fires once per flight
// (and the whole set retires after a completed contract), so a
// returning courier is never nagged.
//
// Pure logic: main.js feeds a snapshot in, the coach answers with
// the prompt to show, or null for silence. Unit-tested headlessly.

export const COACH_STEPS = [
  {
    id: 'throttle',
    key: 'W',
    text: 'Hold W to open the throttle and start rolling',
  },
  {
    id: 'rotate',
    key: '↑',
    text: 'Speed is alive — pull back gently to lift off',
  },
  {
    id: 'bank',
    key: '← →',
    text: 'Bank with the arrow keys to turn toward the gold ring',
  },
  {
    id: 'ring',
    key: '◎',
    text: 'Thread the ring through its centre to build your combo',
  },
  {
    id: 'drop',
    key: 'X',
    text: 'Village below — press X to drop the mailbag on the circle',
  },
  {
    id: 'land',
    key: 'F',
    text: 'Final approach: F for flaps, ease back to flare, grease her on',
  },
];

export class Coach {
  constructor(retired = false) {
    this.retired = retired;
    this.shown = new Set();
    this.current = null;
    this.currentSince = 0;
  }

  retire() {
    this.retired = true;
    this.current = null;
  }

  reset() {
    this.shown.clear();
    this.current = null;
  }

  // snapshot: { onGround, airborneOnce, throttle, speedKnots, pitch,
  //   roll, ringIndex, ringsTotal, ringsDone, dropReady, dropDistance,
  //   heightAboveGround, freeFlight, time }
  // Returns the step to display (held for at least 2.6 s so it can
  // be read), or null when the pilot needs no help right now.
  update(s) {
    if (this.retired) return null;
    const wanted = this.pick(s);
    if (wanted && wanted.id !== this.current?.id) {
      this.current = wanted;
      this.currentSince = s.time;
      this.shown.add(wanted.id);
    }
    if (this.current && s.time - this.currentSince > 7) {
      this.current = null;
    }
    if (!wanted && this.current
      && s.time - this.currentSince > 2.6) {
      this.current = null;
    }
    return this.current;
  }

  pick(s) {
    const fresh = (id) => !this.shown.has(id)
      || this.current?.id === id;
    const step = (id) => COACH_STEPS.find((c) => c.id === id);
    // On the runway, engine idling: the very first thing.
    if (s.onGround && !s.airborneOnce && s.throttle < 0.55
      && fresh('throttle')) {
      return step('throttle');
    }
    // Rolling fast but still glued to the strip.
    if (s.onGround && s.speedKnots > 48 && fresh('rotate')) {
      return step('rotate');
    }
    // Just airborne and flying straight: teach the turn.
    if (!s.onGround && s.airborneOnce && Math.abs(s.roll) < 9
      && s.ringIndex === 0 && !s.freeFlight && fresh('bank')) {
      return step('bank');
    }
    // First ring coming up.
    if (!s.onGround && s.ringIndex === 0 && !s.freeFlight
      && s.targetDistance != null && s.targetDistance < 900
      && fresh('ring')) {
      return step('ring');
    }
    // Over the drop circle with the bag still aboard.
    if (!s.onGround && s.dropReady && s.dropDistance != null
      && s.dropDistance < 520 && fresh('drop')) {
      return step('drop');
    }
    // Rings done, low, and pointed home: the landing lesson.
    if (!s.onGround && s.ringsDone && !s.freeFlight
      && s.heightAboveGround < 190 && fresh('land')) {
      return step('land');
    }
    return null;
  }
}
