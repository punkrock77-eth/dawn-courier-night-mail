// traffic.js — the isles have other aeroplanes in them now.
//
// Three neighbours share the sky: the Gullhaven ferry doing her
// island circuit, a crop-sprayer working the home-island fields in
// long straight runs, and old Tomas in his floatplane touring the
// lighthouse and back. They fly deterministic routes from the clock
// alone — no state, no randomness — so the tower's traffic calls,
// the tests, and the renderer all agree about where everybody is.
//
// Routes are closed loops of waypoints with a cruise height and
// speed; position is arc-length interpolation with a gentle bank
// into each turn, which reads beautifully from another cockpit.

import { v3, vDist, headingOf, clamp } from './math3d.js';

function makeRoute(name, callsign, waypoints, speed, colour) {
  const legs = [];
  let total = 0;
  for (let i = 0; i < waypoints.length; i++) {
    const a = waypoints[i];
    const b = waypoints[(i + 1) % waypoints.length];
    const length = vDist(a, b);
    legs.push({ a, b, length, start: total });
    total += length;
  }
  return { name, callsign, waypoints, legs, total, speed, colour };
}

export const TRAFFIC = [
  makeRoute(
    'Gullhaven ferry',
    'Ferry Two',
    [
      v3(120, 210, 980), v3(900, 260, 120), v3(1620, 190, -1020),
      v3(1900, 230, -1480), v3(1050, 300, -1750), v3(-250, 280, -900),
      v3(-700, 230, 250),
    ],
    46,
    'teal',
  ),
  makeRoute(
    'crop-sprayer',
    'Sprayer',
    [
      v3(-520, 95, 1620), v3(560, 95, 1620), v3(720, 130, 1180),
      v3(560, 95, 760), v3(-520, 95, 760), v3(-700, 135, 1180),
    ],
    34,
    'yellow',
  ),
  makeRoute(
    "Tomas's floatplane",
    'Floatplane',
    [
      v3(-350, 180, 1500), v3(-1500, 240, 500), v3(-2280, 200, -1420),
      v3(-1650, 280, -1980), v3(-500, 320, -1550), v3(420, 260, -420),
      v3(300, 210, 700),
    ],
    39,
    'white',
  ),
];

// Where one traffic aircraft is at time t, with heading, bank and
// a phase offset per aircraft so the sky never looks synchronised.
export function trafficAt(route, t, phase = 0) {
  const travelled = ((t * route.speed + phase * route.total)
    % route.total + route.total) % route.total;
  let leg = route.legs[route.legs.length - 1];
  for (const candidate of route.legs) {
    if (travelled >= candidate.start
      && travelled < candidate.start + candidate.length) {
      leg = candidate;
      break;
    }
  }
  const f = leg.length > 0
    ? (travelled - leg.start) / leg.length : 0;
  // Ease the corners: blend toward the next leg near each waypoint
  // so turns are arcs, not kinks.
  const pos = v3(
    leg.a.x + (leg.b.x - leg.a.x) * f,
    leg.a.y + (leg.b.y - leg.a.y) * f
      + Math.sin(t * 0.7 + phase * 9) * 2.2,
    leg.a.z + (leg.b.z - leg.a.z) * f,
  );
  const heading = headingOf(v3(leg.b.x - leg.a.x, 0, leg.b.z - leg.a.z));
  const nextLeg = route.legs[
    (route.legs.indexOf(leg) + 1) % route.legs.length];
  const nextHeading = headingOf(
    v3(nextLeg.b.x - nextLeg.a.x, 0, nextLeg.b.z - nextLeg.a.z));
  let turn = ((nextHeading - heading) % 360 + 360) % 360;
  if (turn > 180) turn -= 360;
  const corner = clamp((f - 0.82) / 0.18, 0, 1);
  const roll = clamp(turn * 0.55, -34, 34) * Math.sin(corner * Math.PI * 0.5);
  const pitch = clamp(
    Math.atan2(leg.b.y - leg.a.y, Math.max(leg.length, 1)) * 57.3,
    -9, 9);
  return {
    name: route.name,
    callsign: route.callsign,
    colour: route.colour,
    pos,
    heading: ((heading + turn * corner * 0.45) % 360 + 360) % 360,
    pitch,
    roll,
    speed: route.speed,
  };
}

const PHASES = [0.13, 0.57, 0.81];

export function allTraffic(t) {
  return TRAFFIC.map((route, i) => trafficAt(route, t, PHASES[i]));
}

// The nearest other aircraft to the pilot, for tower advisories.
// Returns null when the sky around the pilot is comfortably empty.
export function nearestTraffic(pilotPos, t, within = 2600) {
  let best = null;
  for (const plane of allTraffic(t)) {
    const distance = vDist(pilotPos, plane.pos);
    if (distance < within && (!best || distance < best.distance)) {
      best = { ...plane, distance };
    }
  }
  return best;
}
