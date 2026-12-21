// approach.js — PAPI glide-slope lights and REIL threshold strobes.
//
// Real airfields talk to an arriving pilot in light. A PAPI (precision
// approach path indicator) is a row of four lamps beside the touchdown
// zone: all white means too high, all red too low, two-and-two means
// you are riding the three-degree glide slope home. REILs are the
// paired flashing strobes that mark the threshold itself, so the end
// of the runway announces itself through rain and dusk.
//
// The maths here is pure and testable; main.js turns the lamp states
// into emissive spheres in the world and mirrors them in the HUD.

import { clamp, DEG, angleDelta } from './math3d.js';
import { runwayLocal, runwayPoint } from './world.js';

export const GLIDE_SLOPE_DEG = 3.0;
// Standard PAPI transition angles: each lamp flips white->red as the
// pilot's eye drops through its setting, spread around the slope.
const LAMP_ANGLES = [3.50, 3.17, 2.83, 2.50];

// Which lamps are white for a given eye angle above the aiming point.
// Returns an array of four booleans, left (far) to right (near) as
// the pilot sees them: [white, white, red, red] is on-slope.
export function papiLamps(eyeAngleDeg) {
  return LAMP_ANGLES.map((angle) => eyeAngleDeg >= angle);
}

export function papiVerdict(lamps) {
  const whites = lamps.filter(Boolean).length;
  if (whites === 4) return 'too-high';
  if (whites === 3) return 'slightly-high';
  if (whites === 2) return 'on-slope';
  if (whites === 1) return 'slightly-low';
  return 'too-low';
}

// Geometry of one approach end. `direction` is +1 when landing along
// the field's published heading, -1 for the reciprocal end. The
// aiming point sits 90 m past the threshold, where a tidy touchdown
// belongs; the PAPI row sits left of the strip as the pilot sees it.
export function approachEnd(field, direction) {
  const s = direction >= 0 ? 1 : -1;
  const thresholdU = -s * (field.length / 2);
  const aimU = thresholdU + s * 90;
  const papiV = -s * (field.width / 2 + 14);
  const heading = ((field.heading + (s > 0 ? 0 : 180)) % 360 + 360) % 360;
  return {
    field,
    direction: s,
    heading,
    threshold: runwayPoint(field, thresholdU, 0),
    aim: runwayPoint(field, aimU, 0),
    thresholdU,
    aimU,
    papiV,
    // Four lamp positions, spaced 9 m apart along the strip.
    lampPositions: [0, 1, 2, 3].map((i) => runwayPoint(
      field, aimU - s * 6 + s * i * 9, papiV, field.elev + 1.1)),
    // REIL strobes flank the threshold corners.
    reilPositions: [-1, 1].map((side) => runwayPoint(
      field, thresholdU - s * 4, side * (field.width / 2 + 5),
      field.elev + 1.4)),
  };
}

export function bothEnds(field) {
  return [approachEnd(field, 1), approachEnd(field, -1)];
}

// Evaluate one approach end from the pilot's seat: how far out, how
// far off centreline, what eye angle the PAPI sees, and whether this
// end is even a sensible one to be aiming at right now.
export function evaluateApproach(end, pos, heading) {
  const { u, v } = runwayLocal(end.field, pos.x, pos.z);
  const s = end.direction;
  // Along-track distance still to fly before the aiming point.
  const distanceToAim = s * (end.aimU - u);
  const heightAboveField = pos.y - end.field.elev;
  const eyeAngle = distanceToAim > 12
    ? Math.atan2(Math.max(heightAboveField, 0), distanceToAim) / DEG
    : 90;
  const lamps = papiLamps(eyeAngle);
  const headingError = Math.abs(angleDelta(heading, end.heading));
  return {
    end,
    distanceToAim,
    centreline: Math.abs(v),
    heightAboveField,
    eyeAngle,
    lamps,
    verdict: papiVerdict(lamps),
    headingError,
    // Sensible to display when the pilot is out front of the strip,
    // roughly aligned, and close enough for the lamps to matter.
    relevant: distanceToAim > 60 && distanceToAim < 3400
      && headingError < 62 && Math.abs(v) < 900
      && heightAboveField < 620,
    // Ideal height on the three-degree slope at this distance, for
    // HUD guidance and the tests.
    idealHeight: Math.tan(GLIDE_SLOPE_DEG * DEG) * Math.max(distanceToAim, 0),
    heightError: heightAboveField
      - Math.tan(GLIDE_SLOPE_DEG * DEG) * Math.max(distanceToAim, 0),
  };
}

// Pick the approach end (across both fields) the pilot is most
// plausibly flying, or null when none is relevant. Prefers the
// destination field, then the best alignment.
export function bestApproach(fields, pos, heading, preferredId = null) {
  let best = null;
  for (const field of Object.values(fields)) {
    for (const end of bothEnds(field)) {
      const ev = evaluateApproach(end, pos, heading);
      if (!ev.relevant) continue;
      const score = ev.headingError * 4
        + ev.centreline * 0.55
        + ev.distanceToAim * 0.02
        - (field.id === preferredId ? 260 : 0);
      if (!best || score < best.score) best = { ...ev, score };
    }
  }
  return best;
}

// REIL strobes fire in a quick double-flash, once a second, the two
// lamps alternating. Returns 0..1 brightness for each side.
export function reilBrightness(time) {
  const phase = time % 1.0;
  const pulse = (centre) => {
    const d = Math.abs(phase - centre);
    return clamp(1 - d * 14, 0, 1);
  };
  return {
    left: Math.max(pulse(0.04), pulse(0.16)),
    right: Math.max(pulse(0.54), pulse(0.66)),
  };
}

// A short spoken-style summary the tower (or HUD) can use on final.
export function approachCallout(evaluation) {
  if (!evaluation) return null;
  const { verdict, distanceToAim, centreline } = evaluation;
  const km = (distanceToAim / 1000).toFixed(1);
  const slope = {
    'too-high': 'well above the slope, ease her down',
    'slightly-high': 'a touch high',
    'on-slope': 'on the slope, two red two white',
    'slightly-low': 'a touch low, add a little power',
    'too-low': 'below the slope, climb or go around',
  }[verdict];
  const line = centreline > 90 ? ', and drifting off centreline'
    : centreline > 40 ? ', nearly centred' : ', centred';
  return `${km} kilometres out, ${slope}${line}.`;
}
