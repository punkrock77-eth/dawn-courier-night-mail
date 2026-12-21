// plane.js — the mail plane itself, built from primitives: cream fuselage
// with a red cowl and tail, high wing with struts, spinning prop, lit nav
// lamps, plus the particle system for exhaust, spray and wingtip trails.

import { MeshBuilder } from './mesh-builder.js';
import { hexColor, matScale, v3, vAdd, vScale, clamp } from './math3d.js';

const CREAM = hexColor('#f6ead2');
const CREAM_SHADE = hexColor('#e2d2b2');
const RED = hexColor('#c63b2a');
const RED_DARK = hexColor('#9c2b1e');
const GLASS = hexColor('#1d3d4d');
const DARK = hexColor('#2b2f36');
const TYRE = hexColor('#1c1e22');
const BRASS = hexColor('#c9973f');

export function buildPlaneMesh() {
  const b = new MeshBuilder();
  // Fuselage: nose at z=-5.6, tail at z=+6.2. Colour by station.
  const profile = [
    [-5.6, 0.55], [-5.2, 1.02], [-4.2, 1.18], [-2.6, 1.24], [-0.6, 1.22],
    [1.2, 1.08], [2.8, 0.88], [4.4, 0.60], [5.6, 0.36], [6.2, 0.16],
  ];
  b.latheZ(profile, 14, (s) => (s <= 2 ? RED : s >= 8 ? RED_DARK : CREAM));
  // Brass cheatline stripe along each flank.
  for (const sideSign of [-1, 1]) {
    b.pose(v3(sideSign * 1.16, -0.18, 0.4), 0, 0, sideSign * 4);
    b.box(-0.05, -0.16, -3.4, 0.05, 0.16, 3.6, BRASS);
    b.identity();
  }
  // Canopy glass and frame.
  b.sphere(0, 0.92, -0.75, 1.02, 12, 8, GLASS, 0.82);
  b.pose(v3(0, 1.62, -0.75), 0, 0, 0);
  b.box(-0.09, -0.1, -1.05, 0.09, 0.16, 1.05, RED_DARK);
  b.identity();
  // High wing: right half, then mirrored left half; red tips.
  const wingOnce = () => {
    b.wing(0.7, 7.6, 2.7, 1.7, 0.30, -0.55, CREAM, CREAM_SHADE);
    b.box(6.5, -0.17, -1.62, 7.62, 0.17, 0.42, RED);
    b.box(1.4, -0.20, 0.55, 6.4, -0.06, 0.95, CREAM_SHADE); // flap/aileron hint
  };
  b.pose(v3(0, 1.28, 0), 0, 0, -3.2); wingOnce(); b.identity();
  // Left wing: same geometry mirrored in x, vertex order swapped so the
  // faces still point outward after the mirror.
  const mirrored = new MeshBuilder();
  mirrored.pose(v3(0, 1.28, 0), 0, 0, -3.2);
  mirrored.wing(0.7, 7.6, 2.7, 1.7, 0.30, -0.55, CREAM, CREAM_SHADE);
  mirrored.box(6.5, -0.17, -1.62, 7.62, 0.17, 0.42, RED);
  mirrored.box(1.4, -0.20, 0.55, 6.4, -0.06, 0.95, CREAM_SHADE);
  const src = mirrored.data;
  for (let i = 0; i < src.length; i += 27) {
    for (const k of [0, 18, 9]) {
      const o = i + k;
      b.data.push(-src[o], src[o + 1], src[o + 2],
        -src[o + 3], src[o + 4], src[o + 5], src[o + 6], src[o + 7], src[o + 8]);
    }
  }
  b.identity();
  // Wing struts down to the fuselage.
  for (const sideSign of [-1, 1]) {
    b.pose(v3(sideSign * 2.5, 0.35, -0.7), 0, 0, sideSign * 52);
    b.box(-0.09, -2.1, -0.28, 0.09, 2.1, 0.28, RED_DARK);
    b.identity();
  }
  // Tailplane and fin with a cream rudder flash.
  b.pose(v3(0, 0.42, 5.35), 0, 0, 0);
  b.wing(0.2, 3.1, 1.7, 1.15, 0.20, 0, RED, RED_DARK);
  b.identity();
  const fin = (x) => [v3(x, 0.35, 4.15), v3(x, 2.75, 5.15), v3(x, 2.9, 6.15), v3(x, 0.4, 6.25)];
  const fl = fin(-0.11), fr = fin(0.11);
  b.quad(fl[0], fl[1], fl[2], fl[3], RED);
  b.quad(fr[3], fr[2], fr[1], fr[0], RED);
  b.quad(fl[1], fr[1], fr[2], fl[2], RED_DARK);
  b.quad(fl[3], fr[3], fr[2], fl[2], CREAM);
  // Landing gear: legs, spats and wheels; tail wheel.
  for (const sideSign of [-1, 1]) {
    b.pose(v3(sideSign * 1.55, -1.55, -1.55), 0, 0, sideSign * 16);
    b.box(-0.14, -0.9, -0.14, 0.14, 0.95, 0.14, DARK);
    b.identity();
    b.pose(v3(sideSign * 1.85, -2.35, -1.55), 0, 0, 90);
    b.latheY([[-0.34, 0.78], [0.34, 0.78]], 12, TYRE);
    b.latheY([[-0.38, 0.34], [0.38, 0.34]], 10, BRASS);
    b.identity();
    b.box(sideSign * 1.85 - 0.42, -2.15, -2.45, sideSign * 1.85 + 0.42, -1.35, -0.75, RED);
  }
  b.box(-0.16, -0.75, 5.75, 0.16, -0.1, 6.05, DARK);
  // Mail sacks visible behind the canopy, exhaust stubs, pitot tube.
  b.sphere(0, 0.55, 1.55, 0.78, 9, 6, hexColor('#a97c50'), 0.8);
  for (const sideSign of [-1, 1]) {
    b.pose(v3(sideSign * 0.95, -0.85, -4.3), 0, 78, 0);
    b.latheY([[0, 0.17], [1.1, 0.13]], 7, DARK);
    b.identity();
  }
  b.pose(v3(-4.6, 0.95, -1.9), 0, 90, 0);
  b.latheY([[0, 0.06], [1.3, 0.04]], 5, BRASS);
  b.identity();
  return b.build();
}

// Moving control surfaces, each built around its own hinge line at
// the origin so main.js can rotate them by the pilot's input: the
// ailerons answer roll (opposite ways), the elevator answers pitch,
// the rudder answers yaw. Deflection is small but readable from the
// chase camera, which is exactly where a player looks for it.
export function buildAileronMesh(sideSign) {
  const b = new MeshBuilder();
  const x0 = sideSign > 0 ? 3.7 : -6.45;
  const x1 = sideSign > 0 ? 6.45 : -3.7;
  b.box(x0, -0.09, 0, x1, 0.09, 0.52,
    sideSign > 0 ? CREAM_SHADE : CREAM);
  b.box(x0, -0.10, 0.44, x1, 0.10, 0.54, RED_DARK);
  return b.build();
}

export function buildElevatorMesh() {
  const b = new MeshBuilder();
  b.box(-3.05, -0.08, 0, 3.05, 0.08, 0.58, RED);
  b.box(-3.05, -0.09, 0.50, 3.05, 0.09, 0.60, CREAM);
  return b.build();
}

export function buildRudderMesh() {
  const b = new MeshBuilder();
  // Hinge at the fin's trailing edge; the surface sweeps back and up.
  const pts = [
    v3(0, -0.1, 0), v3(0, 2.35, -0.55),
    v3(0, 2.45, 0.42), v3(0, -0.05, 0.55),
  ];
  b.quad(pts[0], pts[1], pts[2], pts[3], CREAM);
  b.quad(pts[3], pts[2], pts[1], pts[0], CREAM_SHADE);
  b.box(-0.07, 0.75, 0.30, 0.07, 1.55, 0.48, RED);
  return b.build();
}

export function buildPropMesh() {
  const b = new MeshBuilder();
  b.pose(v3(0, 0, -5.85), 0, -90, 0);
  b.cone(0, 0, 0, 0.52, 1.15, 10, BRASS);
  b.identity();
  for (const angle of [18, 198]) {
    b.pose(v3(0, 0, -5.72), 0, 0, angle);
    b.box(-0.30, 0.45, -0.07, 0.30, 2.85, 0.07, hexColor('#4a3220'));
    b.box(-0.30, 2.45, -0.075, 0.30, 2.85, 0.075, hexColor('#f3d9a4'));
    b.identity();
  }
  return b.build();
}

export function buildPropBlurMesh() {
  const b = new MeshBuilder();
  b.pose(v3(0, 0, -5.78), 0, 0, 0);
  b.disc(2.95, 26, [0.16, 0.13, 0.10]);
  b.identity();
  return b.build();
}

export function buildNavLightsMesh() {
  const b = new MeshBuilder();
  b.sphere(-7.62, 1.62, -0.6, 0.30, 8, 6, hexColor('#ff4a3d')); // port red
  b.sphere(7.62, 1.62, -0.6, 0.30, 8, 6, hexColor('#51ff7a'));  // starboard green
  b.sphere(0, 3.0, 5.7, 0.26, 8, 6, hexColor('#fff6da'));       // tail white
  b.sphere(0, -0.4, -5.35, 0.34, 8, 6, hexColor('#ffe9a8'));    // landing lamp
  return b.build();
}

export function buildBlobShadowMesh() {
  const b = new MeshBuilder();
  b.groundDisc(0, 0, 0, 8.5, 20, [0.02, 0.05, 0.05]);
  return b.build();
}

// ---- particles: exhaust puffs, water spray, wingtip vapour, rain, sparks ----
export class ParticleSystem {
  constructor(capacity = 900) {
    this.capacity = capacity;
    this.items = [];
  }
  spawn(pos, vel, life, size, color, grow = 1.6, gravity = 0) {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push({ pos: { ...pos }, vel: { ...vel }, life, maxLife: life, size, color, grow, gravity });
  }
  burst(pos, count, speed, life, size, color, rng = Math.random) {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2, up = rng() * 0.9;
      this.spawn(pos, v3(Math.cos(a) * speed * rng(), up * speed, Math.sin(a) * speed * rng()),
        life * (0.5 + rng() * 0.8), size * (0.6 + rng() * 0.9), color, 2.2, -3.5);
    }
  }
  update(dt) {
    for (const p of this.items) {
      p.life -= dt;
      p.vel.y += p.gravity * dt;
      p.pos = vAdd(p.pos, vScale(p.vel, dt));
      p.size += p.grow * dt;
    }
    this.items = this.items.filter((p) => p.life > 0);
  }
  // Billboard quads facing the camera, alpha baked into colour darkening is
  // avoided: the renderer draws them ghosted at fixed alpha, fade via size.
  buildVertices(camRight, camUp) {
    const out = new Float32Array(this.items.length * 6 * 9);
    let o = 0;
    for (const p of this.items) {
      const fade = clamp(p.life / p.maxLife, 0, 1);
      const s = p.size * (0.35 + 0.65 * fade);
      const r = vScale(camRight, s), u = vScale(camUp, s);
      const corners = [
        vAdd(vAdd(p.pos, vScale(r, -1)), vScale(u, -1)),
        vAdd(vAdd(p.pos, r), vScale(u, -1)),
        vAdd(vAdd(p.pos, r), u),
        vAdd(vAdd(p.pos, vScale(r, -1)), u),
      ];
      const idx = [0, 1, 2, 0, 2, 3];
      for (const k of idx) {
        const c = corners[k];
        out[o++] = c.x; out[o++] = c.y; out[o++] = c.z;
        out[o++] = 0; out[o++] = 1; out[o++] = 0;
        out[o++] = p.color[0]; out[o++] = p.color[1]; out[o++] = p.color[2];
      }
    }
    return out;
  }
}
