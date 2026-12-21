// missions.js — the four mail contracts, their ring routes over the isles,
// and the scoring: ring accuracy, combos, the fragile cargo, the mail-drop
// bonus, landing grade, fuel and time.

import { clamp, v3, vSub, vDot, vLerp, vDist, DEG } from './math3d.js';
import { AIRFIELDS } from './world.js';
import { rescueDebrief, RescueBoat } from './rescue.js';

const ring = (x, y, z, heading) => ({ pos: v3(x, y, z), heading });

export const MISSIONS = [
  {
    id: 'dawn-mail',
    name: '1 · Dawn Mail',
    route: 'Ember Field → Gullhaven',
    palette: 'dawn',
    start: 'ember', destination: 'gull',
    wind: v3(2.5, 0, 1.5), gust: 1.2,
    fuel: 100, ringRadius: 31, parTime: 265, parScore: 6800,
    brief: 'First light, light airs. Thread seven gold rings past the volcano '
      + 'and put her down eastbound at Gullhaven. Centre hits build your combo. '
      + 'Bonus: drop the mailbag (X) on the lit circle at Gullhaven village.',
    dropZone: { x: 1750, z: -920, name: 'Gullhaven village' },
    rings: [
      ring(60, 115, 930, 356), ring(-60, 160, 540, 348), ring(-620, 235, 60, 318),
      ring(-420, 305, -760, 14), ring(380, 325, -1150, 78), ring(1080, 215, -1330, 96),
      ring(1390, 118, -1250, 90),
    ],
  },
  {
    id: 'crosswind',
    name: '2 · Midday Crosswind',
    route: 'Ember Field → Ember Field',
    palette: 'midday',
    start: 'ember', destination: 'ember',
    wind: v3(9, 0, -3), gust: 3.4,
    fuel: 100, ringRadius: 27, parTime: 330, parScore: 8600,
    brief: 'A stiff westerly is bending the windsock. Round the lighthouse, '
      + 'over the crater, and land back at Ember heading south — into the '
      + 'crosswind, so mind your drift on final. The crater thermal will '
      + 'carry you up for free if you circle in it.',
    dropZone: { x: -1500, z: -1080, name: 'Lighthouse village' },
    rings: [
      ring(-700, 195, 700, 302), ring(-1600, 245, 100, 284), ring(-2280, 235, -1500, 352),
      ring(-1400, 325, -1900, 82), ring(-300, 385, -1500, 96), ring(250, 445, -250, 152),
      ring(900, 305, 450, 168), ring(350, 195, 650, 212), ring(0, 108, 745, 180),
    ],
  },
  {
    id: 'storm-run',
    name: '3 · Dusk Storm Run',
    route: 'Ember Field → Ember Field',
    palette: 'dusk',
    start: 'ember', destination: 'ember',
    wind: v3(-7, 0, 6), gust: 6.5, rain: true,
    fuel: 84, ringRadius: 25, parTime: 430, parScore: 11200,
    brief: 'Last light, rain on the windscreen, tanks three-quarter full. '
      + 'Twelve rings around the whole archipelago. Fly the throttle like '
      + 'you mean it — there is no spare fuel for sightseeing. '
      + 'The cargo is fragile: hard turns and hard arrivals break it.',
    dropZone: { x: 230, z: 1480, name: 'Ember village' },
    rings: [
      ring(650, 185, 850, 56), ring(1500, 235, 700, 86), ring(2350, 265, 250, 348),
      ring(2050, 305, -650, 328), ring(1750, 155, -1250, 0), ring(900, 325, -2100, 298),
      ring(-100, 365, -2450, 268), ring(-1200, 305, -2050, 248), ring(-2050, 245, -1200, 192),
      ring(-1500, 225, -100, 152), ring(-500, 185, 350, 148), ring(0, 108, 730, 180),
    ],
  },
  {
    id: 'night-mail',
    name: '4 · Night Mail',
    route: 'Ember Field → Ember Field',
    palette: 'night', night: true,
    start: 'ember', destination: 'ember',
    wind: v3(4, 0, -5), gust: 2.6,
    fuel: 92, ringRadius: 26, parTime: 400, parScore: 12400,
    brief: 'The midnight run, by moonlight and lamplight. Eight rings over '
      + 'the sleeping villages, then home to the lit strip at Ember. '
      + 'Your landing light and the approach bars are all you get — '
      + 'fly the instruments and trust the compass.',
    dropZone: { x: 1750, z: -920, name: 'Gullhaven village' },
    rings: [
      ring(-700, 190, 650, 300), ring(-1500, 240, -200, 262), ring(-900, 300, -1300, 138),
      ring(300, 340, -1700, 82), ring(1300, 280, -1100, 38), ring(1500, 215, -100, 348),
      ring(700, 175, 500, 298), ring(0, 108, 745, 180),
    ],
  },
  {
    id: 'storm-rescue',
    name: '5 · Storm Rescue',
    route: 'Ember → the Maren → Ember',
    palette: 'dusk', rain: true, rescue: true,
    start: 'ember', destination: 'ember',
    wind: v3(-8, 0, 5), gust: 7.5,
    fuel: 96, ringRadius: 27, parTime: 470, parScore: 12800,
    brief: 'The fishing boat Maren has lost her engine east of the '
      + 'volcano and is drifting in the storm with a sick crewman '
      + 'aboard. Follow the rings out, ride her distress beacon in '
      + 'through the rain, and drop the medical bag (X) right '
      + 'alongside her. Then bring the plane home to Ember.',
    dropZone: { x: 1980, z: -420, name: 'the Maren' },
    rings: [
      ring(620, 200, 820, 58), ring(1280, 260, 260, 72),
      ring(1720, 240, -260, 66), ring(2050, 190, -760, 128),
      ring(1500, 260, -1250, 262), ring(700, 300, -900, 238),
      ring(-200, 215, 300, 196), ring(0, 108, 745, 180),
    ],
  },
];

// Free flight is not a contract: no rings, no par, no grade. It
// borrows the mission shape so the shell, HUD and weather can treat
// it uniformly, and flags itself so scoring stays out of the way.
export const FREE_FLIGHT = {
  id: 'free-flight',
  name: 'Free Flight',
  route: 'Ember Field → wherever the light is good',
  palette: 'dawn',
  freeFlight: true,
  start: 'ember', destination: 'ember',
  wind: v3(3, 0, -2), gust: 1.6,
  fuel: 100, ringRadius: 30, parTime: 0, parScore: 1,
  brief: 'No route and no schedule. Change the time of day with T, '
    + 'the weather with G, collect the eight landmarks, and land '
    + 'wherever you like for fuel.',
  dropZone: null,
  rings: [],
};

export class ContractRun {
  constructor(mission) {
    this.mission = mission;
    this.ringIndex = 0;
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.ringsHit = 0;
    this.centreHits = 0;
    this.time = 0;
    this.finished = false;
    this.landing = null;
    this.cargo = 100;        // fragile freight: hard flying breaks it
    this.drop = null;        // {dist, points} once the mailbag is away
    this.thermalTime = 0;    // seconds spent riding rising air
  }

  // Returns a warning string when the cargo crosses a damage threshold.
  damageCargo(amount) {
    const before = this.cargo;
    this.cargo = Math.max(0, this.cargo - amount);
    if (before > 60 && this.cargo <= 60) return 'Cargo shifting — ease the turns';
    if (before > 30 && this.cargo <= 30) return 'Cargo badly knocked about';
    if (before > 0 && this.cargo <= 0) return 'Cargo wrecked — there goes the bonus';
    return null;
  }

  // Score a mailbag drop by its distance from the lit circle's centre.
  scoreDrop(dist) {
    const points = dist >= 230 ? 0
      : Math.round(950 * Math.pow(1 - dist / 230, 1.4)) + (dist < 26 ? 350 : 0);
    this.drop = { dist, points };
    this.score += points;
    return this.drop;
  }
  // The medical bag is scored against a moving boat, on the kinder
  // rescue curve, and remembered for the debrief.
  scoreRescueDrop(dist) {
    const points = RescueBoat.dropPoints(dist);
    this.drop = { dist, points, rescue: true };
    this.score += points;
    return this.drop;
  }
  get nextRing() { return this.mission.rings[this.ringIndex] || null; }
  get ringsDone() { return this.ringIndex >= this.mission.rings.length; }
  comboMultiplier() { return 1 + Math.min(this.combo, 8) * 0.25; }

  // Check the segment prev->now against the next ring's plane.
  // Returns an event object or null.
  checkRing(prev, now) {
    const target = this.nextRing;
    if (!target) return null;
    const n = v3(Math.sin(target.heading * DEG), 0, -Math.cos(target.heading * DEG));
    const dPrev = vDot(vSub(prev, target.pos), n);
    const dNow = vDot(vSub(now, target.pos), n);
    if (!(dPrev < 0 && dNow >= 0)) return null;
    const t = dPrev / (dPrev - dNow);
    const cross = vLerp(prev, now, t);
    const radial = vDist(cross, target.pos);
    const radius = this.mission.ringRadius;
    if (radial <= radius) {
      const accuracy = 1 - radial / radius;
      const points = Math.round((300 + 700 * accuracy * accuracy) * this.comboMultiplier());
      this.score += points;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.ringsHit += 1;
      if (accuracy > 0.82) this.centreHits += 1;
      this.ringIndex += 1;
      return { type: 'ring', points, accuracy, combo: this.combo };
    }
    if (radial <= radius * 1.7) {
      this.combo = 0;
      return { type: 'clipped', radial };
    }
    return null;
  }

  // Score the arrival once the plane has rolled to a stop (or nearly).
  gradeLanding(touchdown, flight) {
    const dest = AIRFIELDS[this.mission.destination];
    const rows = [];
    let landingPoints = 0;
    let note;
    if (!touchdown || touchdown.field !== this.mission.destination) {
      note = touchdown && touchdown.field
        ? `You put down at ${AIRFIELDS[touchdown.field].name}, but the mail was for ${dest.name}.`
        : `You landed off-strip. The mail was for ${dest.name}.`;
      rows.push(['Landing', 'off contract']);
    } else {
      const sinkScore = clamp(1 - touchdown.sink / 6.5, 0, 1);
      const centreScore = clamp(1 - touchdown.centreline / (dest.width / 2), 0, 1);
      const headingScore = clamp(1 - touchdown.headingError / 26, 0, 1);
      const speedScore = clamp(1 - Math.abs(touchdown.speed - 30) / 34, 0, 1);
      landingPoints = Math.round(1500 * (0.42 * sinkScore + 0.24 * centreScore
        + 0.18 * headingScore + 0.16 * speedScore));
      const verdict = touchdown.sink < 1.4 ? 'A greaser — the passengers would applaud.'
        : touchdown.sink < 3 ? 'A tidy arrival.'
          : touchdown.sink < 5 ? 'Firm, but the mail survived.'
            : 'That one rattled every rivet.';
      note = verdict;
      rows.push(['Touchdown sink', `${touchdown.sink.toFixed(1)} m/s`]);
      rows.push(['Centreline', `${touchdown.centreline.toFixed(0)} m off`]);
      rows.push(['Landing points', `+${landingPoints}`]);
    }
    const fuelBonus = Math.round(flight.fuel * 6);
    const hullBonus = Math.round(Math.max(0, flight.hull) * 4);
    const cargoBonus = Math.round(this.cargo * 5);
    const timeBonus = Math.max(0, Math.round((this.mission.parTime - this.time) * 4));
    this.score += landingPoints + fuelBonus + hullBonus + cargoBonus + timeBonus;
    rows.push(['Rings', `${this.ringsHit} / ${this.mission.rings.length}`
      + (this.centreHits ? ` (${this.centreHits} dead-centre)` : '')]);
    rows.push(['Best combo', `×${(1 + Math.min(this.bestCombo, 8) * 0.25).toFixed(2)}`]);
    rows.push(['Fuel remaining', `${flight.fuel.toFixed(0)}%  (+${fuelBonus})`]);
    rows.push(['Airframe', `${Math.max(0, flight.hull).toFixed(0)}%  (+${hullBonus})`]);
    rows.push(['Cargo intact', `${this.cargo.toFixed(0)}%  (+${cargoBonus})`]);
    if (this.drop && !this.mission.rescue) {
      rows.push(['Mailbag drop', this.drop.points > 0
        ? `${this.drop.dist.toFixed(0)} m from the circle  (+${this.drop.points})`
        : `${this.drop.dist.toFixed(0)} m wide — the village walks for it`]);
    }
    if (this.mission.rescue && this.rescueBoat) {
      const debrief = rescueDebrief(this.rescueBoat, this, this.time);
      this.score += debrief.bonus;
      rows.push(...debrief.rows);
      if (this.drop && this.drop.points > 0) {
        note = 'The Maren has her medicine. The crew will make harbour.';
      }
    }
    if (this.thermalTime > 4) {
      rows.push(['Thermal riding', `${this.thermalTime.toFixed(0)} s of free lift`]);
    }
    rows.push(['Time', `${formatTime(this.time)}  (+${timeBonus})`]);
    rows.push(['Total score', `${this.score}`]);
    const ratio = this.score / this.mission.parScore;
    const grade = ratio >= 0.92 ? 'S' : ratio >= 0.78 ? 'A' : ratio >= 0.62 ? 'B'
      : ratio >= 0.45 ? 'C' : 'D';
    this.finished = true;
    this.landing = { rows, note, grade, landingPoints };
    return this.landing;
  }
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
