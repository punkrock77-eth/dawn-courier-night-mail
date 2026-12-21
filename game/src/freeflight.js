// freeflight.js — no route, no schedule, the whole archipelago.
//
// Free flight is the mode for pilots who just want the isles: take
// off from Ember, chase the light with T (dawn, midday, dusk,
// midnight), stir the weather with G, and collect the landmark card —
// eight places worth seeing from the air, each with a height band so
// a flypast at cloud level does not count as "visiting" the harbour.
//
// The tracker is pure logic: feed it the plane's position and it
// reports newly visited landmarks, the nearest unvisited one, and
// the exploration score. main.js owns the flying and the toasts.

import { v3, vDist, headingOf } from './math3d.js';

export const TIMES_OF_DAY = ['dawn', 'midday', 'dusk', 'night'];
export const TIME_LABELS = {
  dawn: 'Dawn',
  midday: 'Midday',
  dusk: 'Dusk',
  night: 'Midnight',
};

export function nextTimeOfDay(current) {
  const i = TIMES_OF_DAY.indexOf(current);
  return TIMES_OF_DAY[(i + 1) % TIMES_OF_DAY.length] || 'dawn';
}

// The landmark card. Positions match the scenery in world.js: the
// lighthouse on its pine island, the crater, both villages, the
// turbine ridge, the two outer cays and the far islets. `radius` is
// how close counts as a visit; `maxHeight` keeps it honest.
export const LANDMARKS = [
  {
    id: 'lighthouse',
    name: 'Pine Island Lighthouse',
    pos: v3(-2350, 90, -1750),
    radius: 420,
    maxHeight: 460,
    points: 600,
    blurb: 'Red and white over the pines, beam sweeping the channel.',
  },
  {
    id: 'crater',
    name: 'The Old Crater',
    pos: v3(250, 430, -250),
    radius: 520,
    maxHeight: 900,
    points: 700,
    blurb: 'Circle the rim and let the thermal do the climbing.',
  },
  {
    id: 'gullhaven',
    name: 'Gullhaven Village',
    pos: v3(1750, 70, -920),
    radius: 460,
    maxHeight: 420,
    points: 450,
    blurb: 'Fishing boats, lit windows, and the far strip beyond.',
  },
  {
    id: 'turbines',
    name: 'Turbine Ridge',
    pos: v3(-620, 150, 520),
    radius: 430,
    maxHeight: 480,
    points: 450,
    blurb: 'Three white rotors turning in the sea breeze.',
  },
  {
    id: 'east-cay',
    name: 'East Cay',
    pos: v3(2450, 120, 650),
    radius: 560,
    maxHeight: 520,
    points: 550,
    blurb: 'The quiet island. Nobody lives here but the gulls.',
  },
  {
    id: 'west-cay',
    name: 'West Cay',
    pos: v3(-2500, 130, 350),
    radius: 560,
    maxHeight: 520,
    points: 550,
    blurb: 'Sunset side of the archipelago, all scrub and shore.',
  },
  {
    id: 'ember-village',
    name: 'Ember Village',
    pos: v3(230, 65, 1480),
    radius: 430,
    maxHeight: 400,
    points: 400,
    blurb: 'Home. The postmistress is probably watching.',
  },
  {
    id: 'north-islet',
    name: 'Far North Islet',
    pos: v3(-650, 110, -2600),
    radius: 600,
    maxHeight: 560,
    points: 650,
    blurb: 'The edge of the chart. Turn back before the fuel does.',
  },
];

export class LandmarkCard {
  constructor(landmarks = LANDMARKS) {
    this.landmarks = landmarks;
    this.visited = new Set();
    this.score = 0;
    this.completedAt = null;
  }

  get visitedCount() {
    return this.visited.size;
  }

  get complete() {
    return this.visited.size >= this.landmarks.length;
  }

  get remaining() {
    return this.landmarks.length - this.visited.size;
  }

  // Check a position; returns the landmark just collected, or null.
  // A visit needs to be inside the radius *and* below the height
  // band, and the plane must actually be flying.
  check(pos, airborne, time = 0) {
    if (!airborne || this.complete) return null;
    for (const mark of this.landmarks) {
      if (this.visited.has(mark.id)) continue;
      const flat = Math.hypot(pos.x - mark.pos.x, pos.z - mark.pos.z);
      if (flat <= mark.radius && pos.y <= mark.maxHeight) {
        this.visited.add(mark.id);
        this.score += mark.points;
        if (this.complete) this.completedAt = time;
        return mark;
      }
    }
    return null;
  }

  // Nearest unvisited landmark with bearing and distance, for the
  // objective banner and the tower's occasional hint.
  nearest(pos) {
    let best = null;
    for (const mark of this.landmarks) {
      if (this.visited.has(mark.id)) continue;
      const distance = vDist(pos, mark.pos);
      if (!best || distance < best.distance) {
        best = {
          landmark: mark,
          distance,
          bearing: Math.round(headingOf(
            v3(mark.pos.x - pos.x, 0, mark.pos.z - pos.z))),
        };
      }
    }
    return best;
  }

  summary() {
    if (this.complete) {
      return `Landmark card complete — all ${this.landmarks.length} `
        + `places visited for ${this.score} points.`;
    }
    return `${this.visitedCount} of ${this.landmarks.length} landmarks `
      + `visited · ${this.score} exploration points`;
  }
}

// Free-flight session state: time of day, refuel/repair stops, and
// the gentle bookkeeping that replaces a contract's score chase.
export class FreeFlightSession {
  constructor() {
    this.timeOfDay = 'dawn';
    this.card = new LandmarkCard();
    this.landings = 0;
    this.refuels = 0;
    this.airborneSeconds = 0;
    this.bestAltitudeFeet = 0;
    this.distanceFlown = 0;
    this.lastPos = null;
  }

  cycleTime() {
    this.timeOfDay = nextTimeOfDay(this.timeOfDay);
    return this.timeOfDay;
  }

  // Called every frame while flying; returns a newly visited
  // landmark or null.
  update(dt, flight) {
    if (this.lastPos && !flight.onGround) {
      this.distanceFlown += vDist(flight.pos, this.lastPos);
      this.airborneSeconds += dt;
    }
    this.lastPos = { ...flight.pos };
    this.bestAltitudeFeet = Math.max(
      this.bestAltitudeFeet, flight.altitudeFeet);
    return this.card.check(
      flight.pos, !flight.onGround, this.airborneSeconds);
  }

  // A full stop on a strip tops up fuel and patches the airframe:
  // free flight should end when the pilot decides, not the gauge.
  serviceStop(flight) {
    const needed = flight.fuel < 92 || flight.hull < 92;
    flight.fuel = 100;
    flight.hull = 100;
    flight.engineOn = true;
    this.landings += 1;
    if (needed) this.refuels += 1;
    return needed;
  }

  logbookLine() {
    const km = (this.distanceFlown / 1000).toFixed(1);
    const minutes = Math.floor(this.airborneSeconds / 60);
    return `${km} km flown · ${minutes} min airborne · `
      + `highest ${Math.round(this.bestAltitudeFeet)} ft · `
      + `${this.landings} landing${this.landings === 1 ? '' : 's'}`;
  }
}
