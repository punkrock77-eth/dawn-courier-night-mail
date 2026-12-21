// touch.js — flying with thumbs.
//
// The courier's pilot may only have a phone, so the whole aeroplane
// answers to touch: a virtual stick under the left thumb for pitch
// and roll, a throttle slider under the right, and big honest
// buttons for flaps, the mailbag, brake, camera and pause. This
// module is the pure maths — stick deflection with a dead zone,
// slider position to throttle, merging touch with keyboard input —
// while main.js owns the DOM and pointer events. Unit-tested.

import { clamp } from './math3d.js';

export const TOUCH_DEAD_ZONE = 0.10;

// Stick offset in pixels from its centre, radius in pixels.
// Returns pitch/roll in -1..1: drag right to bank right, drag
// down (toward you) to pull the nose up, like a real stick.
export function stickVector(dx, dy, radius) {
  const nx = clamp(dx / radius, -1.25, 1.25);
  const ny = clamp(dy / radius, -1.25, 1.25);
  const mag = Math.hypot(nx, ny);
  if (mag < TOUCH_DEAD_ZONE) return { pitch: 0, roll: 0 };
  const scaled = Math.min(1, (mag - TOUCH_DEAD_ZONE)
    / (1 - TOUCH_DEAD_ZONE));
  const ux = nx / mag;
  const uy = ny / mag;
  return {
    pitch: clamp(uy * scaled, -1, 1),
    roll: clamp(ux * scaled, -1, 1),
  };
}

// Throttle slider: y within the track, top is full power.
export function throttleFromSlider(y, trackTop, trackHeight) {
  if (trackHeight <= 0) return 0;
  return clamp(1 - (y - trackTop) / trackHeight, 0, 1);
}

export function sliderYForThrottle(throttle, trackTop, trackHeight) {
  return trackTop + (1 - clamp(throttle, 0, 1)) * trackHeight;
}

// Merge keyboard/mouse input with touch state. Touch wins where it
// is actively held; a set throttle slider pins the target, the
// brake button ORs with the key.
export function mergeTouchInput(base, touch) {
  if (!touch || !touch.active) return base;
  return {
    pitch: touch.stickHeld
      ? clamp(base.pitch + touch.pitch, -1, 1) : base.pitch,
    roll: touch.stickHeld
      ? clamp(base.roll + touch.roll, -1, 1) : base.roll,
    rudder: base.rudder,
    throttleDelta: touch.throttleTarget == null
      ? base.throttleDelta : 0,
    throttleTarget: touch.throttleTarget,
    brake: base.brake || touch.brakeHeld,
  };
}

// Coach wording on touch devices: thumbs, not keys.
export const TOUCH_COACH = {
  throttle: { key: 'THR', text: 'Slide the throttle up to start rolling' },
  rotate: { key: 'STICK', text: 'Speed is alive — pull the stick down gently to lift off' },
  bank: { key: 'STICK', text: 'Push the stick sideways to bank toward the gold ring' },
  ring: { key: '◎', text: 'Thread the ring through its centre to build your combo' },
  drop: { key: 'DROP', text: 'Village below — tap DROP to drop the mailbag on the circle' },
  land: { key: 'FLAPS', text: 'Final approach: tap FLAPS, ease the stick back to flare' },
};

export function coachForTouch(step) {
  if (!step) return null;
  const touch = TOUCH_COACH[step.id];
  return touch ? { id: step.id, ...touch } : step;
}
