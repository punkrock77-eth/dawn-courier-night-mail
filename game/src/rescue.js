// rescue.js — contract five: a boat in trouble, a bag of medicine,
// and weather that is not helping.
//
// The fishing boat *Maren* has lost her engine east of the volcano
// and is drifting with the storm. She carries a distress beacon: the
// closer and lower the courier flies, the stronger the signal the
// tower can relay. The job is to find her through the rain, put the
// medical mailbag close enough for her crew to haul it aboard, and
// bring the plane home to Ember.
//
// The boat drifts, bobs and rolls deterministically from the clock,
// so tests can pin her position and the renderer can draw her
// without any hidden state. Scoring rewards a close drop, a fast
// find, and getting home with the airframe in one piece.

import { clamp, v3, vDist } from './math3d.js';

// Where Maren was when the beacon started, and how the storm pushes
// her: a slow drift east-southeast with a wandering heading, tethered
// loosely so she never leaves the playable sea.
export const RESCUE_ANCHOR = v3(1980, 0, -420);
const DRIFT = {
  east: 2.1,          // metres per second of storm push
  south: 1.15,
  wanderRadius: 260,  // she swings around her drift line
  wanderPeriod: 210,  // seconds per swing
  maxDrift: 950,      // the current slackens beyond this
};

export class RescueBoat {
  constructor(anchor = RESCUE_ANCHOR) {
    this.anchor = { ...anchor };
    this.name = 'Maren';
    this.found = false;
    this.foundAt = null;
    this.bestSignal = 0;
  }

  // Position at time t (seconds since the contract started). The
  // drift eases off as she reaches the edge of her sea room, and a
  // slow circular wander keeps her from being a fixed target.
  posAt(t) {
    const driftT = DRIFT.maxDrift
      * (1 - Math.exp(-t / (DRIFT.maxDrift / DRIFT.east)));
    const swing = (t / DRIFT.wanderPeriod) * Math.PI * 2;
    const x = this.anchor.x + driftT
      + Math.sin(swing) * DRIFT.wanderRadius * Math.min(1, t / 120);
    const z = this.anchor.z + driftT * (DRIFT.south / DRIFT.east)
      + Math.cos(swing * 0.83) * DRIFT.wanderRadius * 0.7
      * Math.min(1, t / 120);
    // Storm swell: she rides up and down a few metres.
    const y = Math.sin(t * 0.55) * 1.6 + Math.sin(t * 0.23 + 1.4) * 1.1;
    return v3(x, y, z);
  }

  // How she sits in the water: roll and pitch from the same swell,
  // plus a slow yaw as the sea turns her.
  poseAt(t) {
    return {
      pos: this.posAt(t),
      yaw: 118 + Math.sin(t / 47) * 26,
      roll: Math.sin(t * 0.55 + 0.6) * 9,
      pitch: Math.sin(t * 0.41) * 4.5,
    };
  }

  // Beacon signal 0..1 as the tower relays it: strong when close
  // and low, faint through rain at distance. The rain factor comes
  // from the weather system so a clearing sky genuinely helps.
  signalAt(planePos, t, rain = 0.8) {
    const boat = this.posAt(t);
    const flat = Math.hypot(planePos.x - boat.x, planePos.z - boat.z);
    const heightPenalty = clamp((planePos.y - 140) / 900, 0, 0.45);
    const rainPenalty = rain * 0.22;
    const signal = clamp(
      1.15 - flat / 3400 - heightPenalty - rainPenalty, 0, 1);
    this.bestSignal = Math.max(this.bestSignal, signal);
    if (!this.found && signal > 0.62 && flat < 1500) {
      this.found = true;
      this.foundAt = t;
    }
    return {
      signal,
      distance: vDist(planePos, boat),
      flatDistance: flat,
      bearing: Math.round(
        ((Math.atan2(boat.x - planePos.x, -(boat.z - planePos.z))
          * 180) / Math.PI + 360) % 360),
      label: signal > 0.75 ? 'strong'
        : signal > 0.5 ? 'clear'
          : signal > 0.28 ? 'faint' : 'barely a whisper',
    };
  }

  // Score the medical drop by splashdown distance from the boat.
  // Inside 60 m the crew can haul it aboard easily; the scoring
  // curve is kinder than the village circle because the sea moves.
  static dropPoints(distance) {
    if (distance >= 320) return 0;
    const base = 1400 * Math.pow(1 - distance / 320, 1.25);
    const closeBonus = distance < 60 ? 500 : distance < 120 ? 220 : 0;
    return Math.round(base + closeBonus);
  }

  static dropVerdict(distance) {
    if (distance < 60) return 'Right alongside — the crew has it already';
    if (distance < 120) return 'Close enough to haul aboard with a line';
    if (distance < 220) return 'A hard swim in this sea, but reachable';
    if (distance < 320) return 'Barely in reach. The beacon did its job';
    return 'Too far. The sea keeps the medicine';
  }
}

// The rescue contract's extra debrief rows, folded into the normal
// landing grade by missions.js. Kept here so the wording and the
// bonuses live with the boat, not scattered through the shell.
export function rescueDebrief(boat, run, time) {
  const rows = [];
  let bonus = 0;
  if (boat.foundAt != null) {
    const findBonus = Math.max(0, Math.round((420 - boat.foundAt) * 1.6));
    bonus += findBonus;
    rows.push(['Boat found',
      `${Math.floor(boat.foundAt / 60)}:${String(Math.floor(boat.foundAt % 60)).padStart(2, '0')}`
      + ` into the flight (+${findBonus})`]);
  } else {
    rows.push(['Boat found', 'never sighted — beacon only']);
  }
  if (run.drop) {
    rows.push(['Medical drop',
      `${run.drop.dist.toFixed(0)} m from ${boat.name} — `
      + RescueBoat.dropVerdict(run.drop.dist)]);
  } else {
    rows.push(['Medical drop', 'still aboard. The crew is still waiting']);
  }
  rows.push(['Beacon best', `${Math.round(boat.bestSignal * 100)}% signal`]);
  return { rows, bonus, time };
}
