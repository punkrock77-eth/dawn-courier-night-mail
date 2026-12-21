// feel.js — the numbers behind the seat-of-the-pants.
//
// A flight game lives or dies on whether the airframe talks back.
// This module turns flight state into camera and overlay amounts:
// shake from turbulence, stall buffet and overspeed; a touchdown
// thump scaled by sink rate that decays like a sprung gear leg; a
// G vignette that closes in during hard turns; and an FOV kick when
// the plane accelerates or tips into a dive. All pure functions of
// state and time, so the tests can pin the curves down and the
// renderer just applies them.

import { clamp } from './math3d.js';

// Total camera shake amplitude in metres. Sources add, then clamp,
// so a stalled plane in storm turbulence at overspeed shakes hard
// but never nauseatingly.
export function shakeAmplitude(state) {
  const {
    buffet = 0, turbulence = 0, speed = 0, onGround = false,
    groundSpeed = 0, touchdownImpulse = 0,
  } = state;
  let shake = buffet * 0.55 + turbulence * 0.38;
  if (speed > 88) shake += (speed - 88) / 60; // overspeed judder
  if (onGround && groundSpeed > 14) {
    shake += 0.10 + groundSpeed / 420; // runway rumble
  }
  shake += touchdownImpulse;
  return clamp(shake, 0, 1.35);
}

// A touchdown is an impulse: big at the chirp, gone in a second,
// with a little spring overshoot as the gear rebounds.
export function touchdownImpulse(sinkRate, secondsSince) {
  if (secondsSince < 0 || secondsSince > 1.4) return 0;
  const strength = clamp(0.16 + sinkRate * 0.13, 0.16, 0.95);
  const decay = Math.exp(-secondsSince * 4.2);
  const spring = 1 + Math.sin(secondsSince * 17) * 0.35
    * Math.exp(-secondsSince * 3);
  return strength * decay * spring;
}

// G vignette opacity 0..0.85. Nothing at 1 G, a gentle darkening
// in a steep turn, tunnel vision as the limit approaches.
export function vignetteOpacity(gForce) {
  const excess = Math.max(0, gForce - 1.55);
  return clamp(Math.pow(excess, 1.35) * 0.30, 0, 0.85);
}

// FOV kick in degrees: the world stretches a little as speed builds
// or the nose drops into a dive, and settles back in the climb.
export function fovKick(speed, pitchDeg, acceleration = 0) {
  const speedPart = clamp((speed - 52) / 9, 0, 6.5);
  const divePart = clamp(-pitchDeg / 7, 0, 4.5);
  const accelPart = clamp(acceleration * 0.55, -1.5, 2.5);
  return clamp(speedPart + divePart + accelPart, -1.5, 10);
}

// Smoothed speed derivative for the FOV kick and engine load, so a
// single noisy frame never jerks the camera.
export class AccelerationTracker {
  constructor() {
    this.lastSpeed = null;
    this.value = 0;
  }

  update(speed, dt) {
    if (this.lastSpeed == null || dt <= 0) {
      this.lastSpeed = speed;
      return this.value;
    }
    const instant = (speed - this.lastSpeed) / dt;
    this.lastSpeed = speed;
    const blend = 1 - Math.exp(-dt * 3.2);
    this.value += (clamp(instant, -14, 14) - this.value) * blend;
    return this.value;
  }
}

// Engine load 0..1 for audio: throttle does most of it, but a hard
// turn or a steep climb makes the radial work audibly harder.
export function engineLoad(throttle, gForce, climbRate) {
  return clamp(
    throttle * 0.82
    + Math.max(0, gForce - 1) * 0.13
    + clamp(climbRate / 60, 0, 0.12),
    0, 1.15);
}

// Wind volume curve: quiet on the ground roll, a rising rush with
// airspeed, and a buffet growl layered in when stalled.
export function windLevel(speed, stalled) {
  const rush = Math.pow(clamp(speed / 95, 0, 1.3), 2) * 0.17;
  return clamp(rush + (stalled ? 0.045 : 0), 0, 0.30);
}
