// photomode.js — press H, the HUD melts away, and the isles pose.
//
// Photo mode freezes the simulation (the mail can wait) and hands
// the camera to the mouse: move to orbit the plane, wheel to dolly,
// number keys for composed presets, H or Esc to step back into the
// cockpit. The orbit maths is pure so the tests can verify the
// camera never ends up under the sea or inside the fuselage.

import { clamp, v3, vAdd, vScale, poseBasis, DEG } from './math3d.js';

export const PHOTO_PRESETS = {
  1: { name: 'Hero three-quarter', yawOffset: 38, pitch: 14, distance: 42 },
  2: { name: 'Wing walker', yawOffset: 92, pitch: 4, distance: 30 },
  3: { name: 'Nose on', yawOffset: 178, pitch: 8, distance: 46 },
  4: { name: 'High survey', yawOffset: -24, pitch: 46, distance: 95 },
  5: { name: 'Low chase', yawOffset: -8, pitch: -4, distance: 26 },
};

export class PhotoCamera {
  constructor() {
    this.active = false;
    this.yawOffset = 38;    // degrees around the plane, 0 = behind
    this.pitch = 14;        // degrees above the plane's horizon
    this.distance = 42;     // metres from the plane
    this.targetYaw = 38;
    this.targetPitch = 14;
    this.targetDistance = 42;
    this.presetName = PHOTO_PRESETS[1].name;
  }

  enter(flightYaw) {
    this.active = true;
    this.baseYaw = flightYaw;
    return this;
  }

  exit() {
    this.active = false;
    return this;
  }

  // Mouse position as -1..1 across the screen steers the orbit
  // target; the actual camera eases after it so pans feel weighted.
  steer(nx, ny) {
    this.targetYaw = clamp(nx, -1, 1) * 175;
    this.targetPitch = clamp(14 - ny * 52, -18, 68);
    this.presetName = 'Free orbit';
  }

  dolly(deltaY) {
    this.targetDistance = clamp(
      this.targetDistance * (deltaY > 0 ? 1.13 : 0.885), 17, 150);
  }

  preset(key) {
    const preset = PHOTO_PRESETS[key];
    if (!preset) return null;
    this.targetYaw = preset.yawOffset;
    this.targetPitch = preset.pitch;
    this.targetDistance = preset.distance;
    this.presetName = preset.name;
    return preset;
  }

  // Ease toward the targets; frame-rate independent smoothing.
  update(dt) {
    const k = 1 - Math.exp(-dt * 5.2);
    this.yawOffset += (this.targetYaw - this.yawOffset) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.distance += (this.targetDistance - this.distance) * k;
  }

  // Camera position and look target for a plane at `pos` flying
  // `flightYaw`. The camera is kept above the water and terrain by
  // the caller passing a floor height.
  frame(pos, flightYaw, floorY = 3) {
    const orbitYaw = flightYaw + 180 + this.yawOffset;
    const basis = poseBasis(orbitYaw, this.pitch, 0);
    const eye = vAdd(pos, vScale(basis.fwd, this.distance));
    eye.y = Math.max(eye.y, floorY);
    // Look slightly ahead of the plane so she sits in the frame
    // with sky to breathe, the way the cover shot is composed.
    const nose = poseBasis(flightYaw, 0, 0).fwd;
    const target = vAdd(pos, vAdd(vScale(nose, 7), v3(0, 1.6, 0)));
    return { eye, target, fov: 52 };
  }

  hint() {
    return `Photo mode · ${this.presetName} · mouse orbits · `
      + 'wheel zooms · 1–5 presets · H to fly again';
  }
}

// Sanity helper for the tests: an orbit at any setting must keep
// the eye within a sane shell around the plane.
export function orbitShellOk(camera, pos, flightYaw) {
  const { eye } = camera.frame(pos, flightYaw, -1000);
  const d = Math.hypot(eye.x - pos.x, eye.y - pos.y, eye.z - pos.z);
  return d > 12 && d < 170 && Number.isFinite(d);
}

export { DEG };
