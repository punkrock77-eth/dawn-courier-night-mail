// atc.js — the Ember Isles tower, with a proper message queue.
//
// The original tower had one trick: showToast the first time a
// milestone happened. That meant two milestones in the same second
// stomped on each other, and the tower never said anything twice —
// no weather updates, no traffic warnings, no "say again" when the
// pilot drifted off the route.
//
// This module is the tower's brain, kept DOM-free so it can be unit
// tested: a priority queue with per-topic cooldowns, a minimum gap
// between transmissions so messages never overlap, and a library of
// contextual lines for every phase of a contract. main.js decides
// *when* something is worth saying; the queue decides *what* gets
// said next and what can wait or be dropped.

export const PRIORITY = {
  EMERGENCY: 0, // stall, engine out, traffic conflict
  WARNING: 1,   // low fuel, off route, weather closing in
  ROUTINE: 2,   // clearances, milestones, weather broadcasts
  CHATTER: 3,   // colour: village gossip, gulls, the kettle
};

const CALLSIGN = 'Courier One';
const TOWER = 'Ember Tower';

// Lines are functions so numbers (wind, distance, ring count) can be
// folded in at enqueue time. Each topic lists several phrasings; the
// queue rotates through them so the tower does not sound like a tape.
export const TOWER_LINES = {
  airborne: [
    (c) => `${CALLSIGN}, airborne ${c.time}. ${c.windNote} Good hunting.`,
    (c) => `${CALLSIGN} away. Mind the ${c.hazard}, and the kettle is on for your return.`,
    (c) => `Airborne, ${CALLSIGN}. The village waved. I saw it from here.`,
  ],
  halfway: [
    (c) => `${CALLSIGN}, half the route done. ${c.ringsLeft} rings to go.`,
    (c) => `Halfway, ${CALLSIGN}. Fuel and cargo check when you can.`,
    (c) => `${CALLSIGN}, the lighthouse keeper reports you looking splendid.`,
  ],
  final: [
    (c) => `${c.field} tower: cleared to land, wind ${c.windKnots} knots. PAPI is lit for you.`,
    (c) => `${CALLSIGN}, cleared final at ${c.field}. Four lights, two red two white, and grease her on.`,
    (c) => `Cleared to land, ${CALLSIGN}. Strip is yours, gulls have been warned.`,
  ],
  fuel: [
    () => `${CALLSIGN}, tanks look thin from here. Bring her home.`,
    () => `Fuel state, ${CALLSIGN}? The gauge and I are both nervous.`,
    () => `${CALLSIGN}, nearest strip is the smart strip. No shame in it.`,
  ],
  weather: [
    (c) => `${CALLSIGN}, weather update: ${c.spoken}.`,
    (c) => `Latest from the hill, ${CALLSIGN}: ${c.spoken}.`,
    (c) => `${CALLSIGN}, the front is moving. Now ${c.spoken}.`,
  ],
  traffic: [
    (c) => `${CALLSIGN}, traffic ${c.clock} o'clock, ${c.distance} metres, ${c.relative}. Keep a lookout.`,
    (c) => `Traffic advisory, ${CALLSIGN}: ${c.trafficName} ${c.clock} o'clock, ${c.relative}.`,
    (c) => `${CALLSIGN}, mind ${c.trafficName} off your ${c.side}. She is on her usual circuit.`,
  ],
  offRoute: [
    (c) => `${CALLSIGN}, you are drifting ${c.side} of the route. The next ring is ${c.bearing} degrees.`,
    (c) => `Route check, ${CALLSIGN}: ring bears ${c.bearing}, ${c.distanceKm} kilometres.`,
    (c) => `${CALLSIGN}, sightseeing is lovely, but the mail has a schedule.`,
  ],
  thermal: [
    () => `${CALLSIGN}, gulls are circling over the ridge. Free lift if you want it.`,
    () => `Thermal working by the crater, ${CALLSIGN}. Save the fuel.`,
  ],
  drop: [
    (c) => `${CALLSIGN}, the village is watching for the bag. Lead the circle.`,
    (c) => `Drop zone in sight soon, ${CALLSIGN}. Wind will push the bag ${c.drift}.`,
  ],
  rescue: [
    (c) => `${CALLSIGN}, distress beacon bearing ${c.bearing}, signal ${c.signal}. She is taking water.`,
    (c) => `Rescue update: the boat is drifting ${c.drift}. Beacon ${c.signal} and strengthening.`,
    (c) => `${CALLSIGN}, they can hear your engine. Put the medical bag close.`,
  ],
  night: [
    () => `${CALLSIGN}, strip lights stay on for you. Fly the instruments.`,
    () => `Moon is up, ${CALLSIGN}. Approach bars are burning bright.`,
  ],
  chatter: [
    () => `${CALLSIGN}, no rush. The postmistress is still sorting.`,
    () => `Tower to ${CALLSIGN}: somebody's goat is on the coast road again. Not your problem.`,
    () => `${CALLSIGN}, tea when you land. The good biscuits, even.`,
    () => `Quiet up here, ${CALLSIGN}. The isles look fine today.`,
  ],
  freeFlight: [
    () => `${CALLSIGN}, free flight approved. The isles are yours, squawk when you land.`,
    () => `No route, no schedule, ${CALLSIGN}. Try the lighthouse at golden hour.`,
    (c) => `${CALLSIGN}, ${c.landmarksLeft} landmarks still unvisited on your card.`,
  ],
};

export class AtcQueue {
  constructor(options = {}) {
    this.minGap = options.minGap ?? 3.2;      // seconds between calls
    this.maxQueue = options.maxQueue ?? 6;
    this.queue = [];
    this.lastSpokenAt = -99;
    this.cooldowns = new Map();               // topic -> earliest repeat
    this.phrasing = new Map();                // topic -> rotation index
    this.spoken = 0;
    this.dropped = 0;
    this.current = null;                      // {text, until}
  }

  // Queue a line. Returns true if it was accepted. A topic on
  // cooldown, or a queue already full of more important traffic,
  // gets a polite refusal instead of a pile-up.
  enqueue(topic, context = {}, options = {}) {
    const priority = options.priority ?? PRIORITY.ROUTINE;
    const now = options.now ?? 0;
    const cooldown = options.cooldown ?? 45;
    const readyAt = this.cooldowns.get(topic) ?? -99;
    if (now < readyAt && priority > PRIORITY.WARNING) {
      this.dropped += 1;
      return false;
    }
    if (this.queue.some((m) => m.topic === topic)) {
      this.dropped += 1;
      return false;
    }
    const lines = TOWER_LINES[topic];
    if (!lines || lines.length === 0) return false;
    const index = this.phrasing.get(topic) ?? 0;
    this.phrasing.set(topic, index + 1);
    const text = lines[index % lines.length](context);
    const message = {
      topic,
      text: `${TOWER}: “${text}”`,
      priority,
      queuedAt: now,
      expiresAt: now + (options.ttl ?? 40),
    };
    if (this.queue.length >= this.maxQueue) {
      // Make room only for something more important than the tail.
      const tail = this.queue[this.queue.length - 1];
      if (priority >= tail.priority) {
        this.dropped += 1;
        return false;
      }
      this.queue.pop();
      this.dropped += 1;
    }
    this.queue.push(message);
    this.queue.sort((a, b) => a.priority - b.priority
      || a.queuedAt - b.queuedAt);
    this.cooldowns.set(topic, now + cooldown);
    return true;
  }

  // Advance time. Returns the message to display now, or null.
  // Emergencies jump the gap; everything else waits its turn so the
  // pilot can actually read one call before the next lands.
  update(now) {
    this.queue = this.queue.filter((m) => m.expiresAt > now);
    if (this.current && now < this.current.until) return null;
    this.current = null;
    const next = this.queue[0];
    if (!next) return null;
    const gapOk = now - this.lastSpokenAt >= this.minGap;
    if (!gapOk && next.priority > PRIORITY.EMERGENCY) return null;
    this.queue.shift();
    this.lastSpokenAt = now;
    this.spoken += 1;
    const readSeconds = Math.min(6.5, Math.max(2.6, next.text.length / 24));
    this.current = { ...next, until: now + readSeconds };
    return this.current;
  }

  get pending() {
    return this.queue.length;
  }

  clear() {
    this.queue = [];
    this.current = null;
    this.cooldowns.clear();
  }
}

// "Traffic, two o'clock, slightly below" — the clock-face position of
// another aircraft relative to the pilot's nose, plus a plain-words
// height comparison. Pure geometry, easy to test.
export function trafficCall(pilot, other) {
  const dx = other.pos.x - pilot.pos.x;
  const dz = other.pos.z - pilot.pos.z;
  const distance = Math.hypot(dx, dz, other.pos.y - pilot.pos.y);
  const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  let relative = ((bearing - pilot.heading) % 360 + 360) % 360;
  if (relative > 180) relative -= 360;
  const clock = ((Math.round(relative / 30) % 12) + 12) % 12 || 12;
  const dy = other.pos.y - pilot.pos.y;
  const vertical = dy > 45 ? 'above you'
    : dy < -45 ? 'below you' : 'at your level';
  return {
    clock,
    distance: Math.round(distance / 50) * 50,
    bearing: Math.round(bearing),
    relative: vertical,
    side: relative >= 0 ? 'right' : 'left',
    conflict: distance < 420 && Math.abs(dy) < 70,
  };
}

// Is the pilot meaningfully off the route to the next ring? Compares
// the heading to the ring against the nose, with distance factored
// in so a wide swing close to the ring does not nag.
export function routeDeviation(heading, bearingToRing, distanceToRing) {
  let error = ((bearingToRing - heading) % 360 + 360) % 360;
  if (error > 180) error -= 360;
  const severity = Math.abs(error) > 85 && distanceToRing > 700 ? 'lost'
    : Math.abs(error) > 55 && distanceToRing > 1100 ? 'drifting'
      : 'on-route';
  return {
    error: Math.round(error),
    side: error >= 0 ? 'left' : 'right',
    severity,
  };
}
