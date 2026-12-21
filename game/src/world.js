// world.js — the Ember Isles: analytic terrain shared by rendering and
// collision, two airfields, villages, trees, a lighthouse, wind turbines,
// clouds, and the three times of day the contracts fly in.

import { MeshBuilder } from './mesh-builder.js';
import { clamp, lerp, smoothstep, fbm, makeRng, hexColor, mixColor, v3, DEG } from './math3d.js';

export const WORLD_SIZE = 7600;
export const WATER_LEVEL = 0;

export const AIRFIELDS = {
  ember: { id: 'ember', name: 'Ember Field', cx: 0, cz: 1250, heading: 0, length: 580, width: 48, elev: 16 },
  gull: { id: 'gull', name: 'Gullhaven Strip', cx: 1750, cz: -1250, heading: 90, length: 540, width: 46, elev: 18 },
};

// Local runway coordinates: u along the heading, v to the right of it.
export function runwayLocal(field, x, z) {
  const dx = x - field.cx, dz = z - field.cz;
  const hx = Math.sin(field.heading * DEG), hz = -Math.cos(field.heading * DEG);
  const rx = Math.cos(field.heading * DEG), rz = Math.sin(field.heading * DEG);
  return { u: dx * hx + dz * hz, v: dx * rx + dz * rz };
}
export function runwayPoint(field, u, v, y = field.elev) {
  const hx = Math.sin(field.heading * DEG), hz = -Math.cos(field.heading * DEG);
  const rx = Math.cos(field.heading * DEG), rz = Math.sin(field.heading * DEG);
  return v3(field.cx + hx * u + rx * v, y, field.cz + hz * u + rz * v);
}
export function onRunway(field, x, z, margin = 0) {
  const { u, v } = runwayLocal(field, x, z);
  return Math.abs(u) <= field.length / 2 + margin && Math.abs(v) <= field.width / 2 + margin;
}

const ISLANDS = [
  { x: 0, z: 1050, r: 1550, amp: 165 },      // home island, Ember Field
  { x: 1750, z: -1250, r: 1080, amp: 140 },  // Gullhaven
  { x: -1750, z: -1350, r: 1150, amp: 185 }, // pine island, lighthouse
  { x: 250, z: -250, r: 680, amp: 330 },     // the old volcano
  { x: 2450, z: 650, r: 720, amp: 110 },     // east cay
  { x: -2500, z: 350, r: 800, amp: 125 },    // west cay
  { x: -650, z: -2600, r: 650, amp: 95 },    // far north islet
  { x: 1500, z: 2350, r: 700, amp: 80 },     // far south islet
];

function flattenMask(field, x, z) {
  const { u, v } = runwayLocal(field, x, z);
  const du = Math.max(Math.abs(u) - field.length / 2 - 70, 0);
  const dv = Math.max(Math.abs(v) - field.width / 2 - 110, 0);
  const d = Math.hypot(du, dv);
  return Math.exp(-(d / 210) * (d / 210));
}

export function terrainHeight(x, z) {
  let h = -30;
  let land = 0;
  for (const isl of ISLANDS) {
    const d = Math.hypot(x - isl.x, z - isl.z) / isl.r;
    if (d < 1.35) {
      const t = Math.max(0, 1 - d * d);
      h += isl.amp * Math.pow(t, 1.55);
      land = Math.max(land, t);
    }
  }
  // Rolling detail and ridges, only where there is island to hold them.
  const detail = fbm(x * 0.0016 + 7.3, z * 0.0016 - 2.1, 4);
  const ridge = 1 - Math.abs(fbm(x * 0.0009 - 4.0, z * 0.0009 + 9.0, 3));
  h += land * (detail * 34 + ridge * ridge * 46 - 16);
  // Volcano crater.
  const crater = Math.hypot(x - 250, z + 250);
  if (crater < 300) h -= 58 * Math.exp(-(crater / 150) * (crater / 150));
  // Airfields and villages sit on graded ground.
  for (const field of Object.values(AIRFIELDS)) {
    const m = flattenMask(field, x, z);
    if (m > 0.003) h = lerp(h, field.elev, Math.min(1, m * 1.25));
  }
  const village = (vx, vz, r, elev) => {
    const d = Math.hypot(x - vx, z - vz);
    const m = Math.exp(-(d / r) * (d / r));
    h = lerp(h, elev, Math.min(1, m * 1.1));
  };
  village(230, 1480, 300, 15);
  village(1750, -920, 280, 17);
  village(-1500, -1080, 260, 22);
  return h;
}

export function terrainSlope(x, z) {
  const e = 14;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

const C = {
  sand: hexColor('#e8d29a'), grass: hexColor('#5da653'), meadow: hexColor('#7fb95c'),
  forest: hexColor('#2f6b3e'), rock: hexColor('#8a7a68'), cliff: hexColor('#6f6154'),
  snow: hexColor('#f4f1e8'), seabed: hexColor('#c9b98a'), scrub: hexColor('#9aa855'),
};

function terrainColor(x, z, h, slope) {
  const n = fbm(x * 0.004 + 31, z * 0.004 - 17, 3) * 0.5 + 0.5;
  let col;
  if (h < 1.5) col = mixColor(C.seabed, C.sand, clamp((h + 14) / 16, 0, 1));
  else if (h < 6) col = C.sand;
  else {
    col = mixColor(C.meadow, C.grass, n);
    if (n > 0.62 && h > 14) col = mixColor(col, C.forest, smoothstep(0.62, 0.85, n));
    if (h > 95) col = mixColor(col, C.scrub, smoothstep(95, 150, h));
    if (h > 175) col = mixColor(col, C.rock, smoothstep(175, 240, h));
    if (h > 265) col = mixColor(col, C.snow, smoothstep(265, 315, h));
  }
  if (slope > 0.55) col = mixColor(col, C.cliff, smoothstep(0.55, 1.15, slope));
  const shade = 0.87 + n * 0.26;
  return [col[0] * shade, col[1] * shade, col[2] * shade];
}

export function buildTerrainMesh() {
  const seg = 190, step = WORLD_SIZE / seg, half = WORLD_SIZE / 2;
  const b = new MeshBuilder();
  const heights = new Float32Array((seg + 1) * (seg + 1));
  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      heights[j * (seg + 1) + i] = terrainHeight(-half + i * step, -half + j * step);
    }
  }
  const at = (i, j) => v3(-half + i * step, heights[j * (seg + 1) + i], -half + j * step);
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = at(i, j), c = at(i + 1, j + 1);
      const hAvg = (a.y + c.y) / 2;
      const slope = Math.abs(heights[j * (seg + 1) + i + 1] - heights[(j + 1) * (seg + 1) + i]) / step;
      const col = terrainColor((a.x + c.x) / 2, (a.z + c.z) / 2, hAvg, slope);
      // Alternate the diagonal so hills do not crease in one direction.
      if ((i + j) % 2 === 0) b.quad(a, at(i, j + 1), c, at(i + 1, j), col);
      else b.quad(at(i + 1, j), a, at(i, j + 1), c, col);
    }
  }
  return b.build();
}

export function buildWaterMesh() {
  const b = new MeshBuilder();
  const S = 15000;
  b.quad(v3(-S, 0, -S), v3(-S, 0, S), v3(S, 0, S), v3(S, 0, -S), hexColor('#146b7d'));
  return b.build();
}

export function buildSkyMesh() {
  const b = new MeshBuilder();
  b.sphere(0, 0, 0, 9200, 24, 14, [1, 1, 1]);
  return b.build();
}

// ---- scenery: everything static merged into a handful of meshes ----
const PALETTE = {
  trunk: hexColor('#6b4a2f'), pine: hexColor('#27603a'), pineLight: hexColor('#35804a'),
  leaf: hexColor('#4c9448'), leafWarm: hexColor('#7aa83e'),
  wall: hexColor('#f2e4c8'), wallBlue: hexColor('#bcd6de'), wallRose: hexColor('#e8b7a0'),
  roof: hexColor('#b0512f'), roofSlate: hexColor('#4d6472'), roofTeal: hexColor('#2e7d74'),
  asphalt: hexColor('#3c4147'), asphaltLight: hexColor('#4a5058'),
  paint: hexColor('#f6f1de'), paintGold: hexColor('#ffc95e'),
  hangar: hexColor('#7d8b93'), hangarRoof: hexColor('#a33f2a'),
  white: hexColor('#f7f3e8'), red: hexColor('#c63b2a'), dark: hexColor('#2b2f36'),
};

function buildRunway(b, field) {
  const L = field.length / 2, W = field.width / 2, y = field.elev + 0.22;
  const P = (u, v, yy = y) => runwayPoint(field, u, v, yy);
  // Apron and strip. Winding chosen so faces point up for either heading.
  const quadUp = (u0, v0, u1, v1, col, yy = y) => {
    if (field.heading === 0) b.quad(P(u0, v0, yy), P(u0, v1, yy), P(u1, v1, yy), P(u1, v0, yy), col);
    else b.quad(P(u0, v1, yy), P(u0, v0, yy), P(u1, v0, yy), P(u1, v1, yy), col);
  };
  quadUp(-L - 46, -W - 30, L + 46, W + 30, PALETTE.asphaltLight, y - 0.1);
  quadUp(-L, -W, L, W, PALETTE.asphalt);
  quadUp(-L, -W, L, -W + 1.6, PALETTE.paint);
  quadUp(-L, W - 1.6, L, W, PALETTE.paint);
  for (let u = -L + 34; u < L - 20; u += 46) quadUp(u, -0.9, u + 24, 0.9, PALETTE.paint);
  // Threshold piano keys at both ends.
  for (const end of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      quadUp(end * L - end * 4, i * 6 - 1.6, end * L - end * 30, i * 6 + 1.6, PALETTE.paint);
    }
    quadUp(end * L - end * 64, -W + 5, end * L - end * 58, W - 5, PALETTE.paintGold);
  }
  // Edge lights and approach light bars (emissive mesh gets the lamps).
  return quadUp;
}

function buildAirfieldBuildings(b, lamps, field, rng) {
  const side = field.heading === 0 ? 1 : -1;
  // Hangar with a curved-look roof made of three slabs.
  const hangarAt = runwayPoint(field, -field.length / 2 + 90, side * (field.width / 2 + 58));
  b.pose(hangarAt, field.heading, 0, 0);
  b.box(-34, 0, -20, 34, 15, 20, { top: PALETTE.hangarRoof, side: PALETTE.hangar });
  b.roofPrism(-36, 15, -22, 36, 24, 22, PALETTE.hangarRoof, PALETTE.hangar);
  b.box(-26, 0.4, -21.2, 26, 12.5, -20.4, PALETTE.dark); // open doors, shadow inside
  b.identity();
  // Tower: shaft, glass cab, roof, beacon lamp.
  const towerAt = runwayPoint(field, 40, side * (field.width / 2 + 52));
  b.pose(towerAt, field.heading + 20, 0, 0);
  b.box(-6, 0, -6, 6, 34, 6, PALETTE.wall);
  b.box(-9, 34, -9, 9, 41, 9, hexColor('#274b5c'));
  b.box(-10.5, 41, -10.5, 10.5, 43, 10.5, PALETTE.roof);
  b.identity();
  lamps.sphere(towerAt.x, field.elev + 45, towerAt.z, 1.7, 8, 5, hexColor('#7dffb0'));
  // Fuel drums, crates, a parked spare plane silhouette of boxes.
  for (let i = 0; i < 7; i++) {
    const p = runwayPoint(field, -field.length / 2 + 150 + rng() * 60,
      side * (field.width / 2 + 34 + rng() * 14));
    b.pose(p, rng() * 360, 0, 0);
    b.latheY([[0, 2.1], [4.6, 2.1]], 9, i % 2 ? PALETTE.red : PALETTE.roofTeal);
    b.identity();
  }
  // Windsock pole; the sock itself is dynamic.
  const sockAt = runwayPoint(field, field.length / 2 - 70, -side * (field.width / 2 + 26));
  b.pose(sockAt, 0, 0, 0);
  b.latheY([[0, 0.5], [17, 0.32]], 6, PALETTE.white);
  b.identity();
  return { windsock: v3(sockAt.x, field.elev + 17, sockAt.z) };
}

function buildVillage(b, lamps, cx, cz, count, rng, chimneys = []) {
  const walls = [PALETTE.wall, PALETTE.wallBlue, PALETTE.wallRose, PALETTE.white];
  const roofs = [PALETTE.roof, PALETTE.roofSlate, PALETTE.roofTeal];
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 40 + Math.pow(rng(), 0.7) * 300;
    const x = cx + Math.cos(angle) * dist, z = cz + Math.sin(angle) * dist;
    const h = terrainHeight(x, z);
    if (h < 4 || terrainSlope(x, z) > 0.5) continue;
    if (onRunway(AIRFIELDS.ember, x, z, 90) || onRunway(AIRFIELDS.gull, x, z, 90)) continue;
    const w = 11 + rng() * 10, d = 10 + rng() * 9, wallH = 7 + rng() * 6;
    b.pose(v3(x, h - 0.6, z), Math.floor(rng() * 8) * 45 + rng() * 14, 0, 0);
    b.box(-w / 2, 0, -d / 2, w / 2, wallH, d / 2, walls[i % walls.length]);
    b.roofPrism(-w / 2 - 1.4, wallH, -d / 2 - 1.4, w / 2 + 1.4, wallH + 4.5 + rng() * 3,
      d / 2 + 1.4, roofs[i % roofs.length], walls[i % walls.length]);
    // Lit windows: tiny emissive panes on two walls.
    b.identity();
    lamps.pose(v3(x, h - 0.6, z), 0, 0, 0);
    lamps.box(-w / 2 + 2, wallH * 0.45, -d / 2 - 0.35, -w / 2 + 4.6, wallH * 0.72, -d / 2 - 0.1,
      hexColor('#ffd98a'));
    lamps.box(w / 2 - 4.6, wallH * 0.45, d / 2 + 0.1, w / 2 - 2, wallH * 0.72, d / 2 + 0.35,
      hexColor('#ffd98a'));
    lamps.identity();
    // A few chimneys per village smoke for the dynamic particle layer.
    if (i % 6 === 0) chimneys.push(v3(x + w * 0.28, h + wallH + 6.5, z));
  }
  return chimneys;
}

function buildTrees(b, count, rng) {
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 14) {
    const x = (rng() - 0.5) * 6800, z = (rng() - 0.5) * 6800;
    const h = terrainHeight(x, z);
    if (h < 5 || h > 190 || terrainSlope(x, z) > 0.62) continue;
    if (onRunway(AIRFIELDS.ember, x, z, 120) || onRunway(AIRFIELDS.gull, x, z, 120)) continue;
    const s = 0.75 + rng() * 0.9;
    const pine = h > 55 || rng() < 0.42;
    b.pose(v3(x, h - 0.4, z), rng() * 360, 0, 0, s);
    b.latheY([[0, 0.85], [5.5, 0.55]], 6, PALETTE.trunk);
    if (pine) {
      const col = rng() < 0.5 ? PALETTE.pine : PALETTE.pineLight;
      b.cone(0, 3.6, 0, 5.6, 10, 8, col);
      b.cone(0, 8.6, 0, 4.1, 8.5, 8, col);
      b.cone(0, 13.2, 0, 2.5, 7, 7, col);
    } else {
      const col = rng() < 0.5 ? PALETTE.leaf : PALETTE.leafWarm;
      b.sphere(0, 9.5, 0, 6.4, 8, 6, col, 0.86);
      b.sphere(3.4, 7.4, 1.6, 4.2, 7, 5, col, 0.9);
    }
    b.identity();
    placed++;
  }
}

function buildLighthouse(b, lamps) {
  const x = -2350, z = -1750;
  const h = Math.max(terrainHeight(x, z), 6);
  b.pose(v3(x, h - 2, z), 0, 0, 0);
  b.latheY([[0, 11], [16, 9.4], [17, 9.2], [33, 7.8], [34, 7.6], [50, 6.2]],
    14, (s) => (s % 2 ? PALETTE.red : PALETTE.white));
  b.latheY([[50, 7.6], [52, 7.6]], 14, PALETTE.dark);
  b.cone(0, 58, 0, 7.4, 9, 12, PALETTE.dark);
  b.identity();
  lamps.sphere(x, h + 55, z, 4.6, 10, 7, hexColor('#ffe9a8'));
  return v3(x, h + 55, z);
}

function buildBoats(b, rng) {
  for (let i = 0; i < 9; i++) {
    const spots = [[-900, 300], [900, -700], [-300, -1500], [2600, -300], [-2700, -600],
      [700, 2100], [-1500, 1500], [3100, 1300], [-600, -3100]];
    const [x, z] = spots[i];
    b.pose(v3(x, 0.4, z), rng() * 360, 0, 0, 1.5);
    b.box(-3, 0, -11, 3, 2.6, 8, PALETTE.white);
    b.roofPrism(-3, 2.4, 8, 3, 4.6, 13, PALETTE.red, PALETTE.white);
    b.latheY([[2, 0.35], [21, 0.22]], 5, PALETTE.trunk);
    b.tri(v3(0, 20, 0.4), v3(0, 3.4, 0.4), v3(0, 3.4, 9.5), PALETTE.white);
    b.tri(v3(0, 19, -0.4), v3(0, 3.4, -8.5), v3(0, 3.4, -0.4), hexColor('#f3d9a4'));
    b.identity();
  }
}

export function buildScenery() {
  const rng = makeRng(20261220);
  const solid = new MeshBuilder();
  const lamps = new MeshBuilder();
  const windsocks = [];
  for (const field of Object.values(AIRFIELDS)) {
    buildRunway(solid, field);
    // Runway edge lamps every 58 m.
    for (let u = -field.length / 2; u <= field.length / 2; u += 58) {
      for (const sideSign of [-1, 1]) {
        const p = runwayPoint(field, u, sideSign * (field.width / 2 + 3), field.elev + 1.5);
        lamps.sphere(p.x, p.y, p.z, 0.85, 6, 4, hexColor('#ffd98a'));
      }
    }
    // Approach light bars marching out from each threshold.
    for (const end of [-1, 1]) {
      for (let i = 1; i <= 5; i++) {
        const p = runwayPoint(field, end * (field.length / 2 + i * 42), 0, field.elev + 2);
        lamps.box(p.x - 7, p.y - 0.5, p.z - 0.5, p.x + 7, p.y + 0.5, p.z + 0.5,
          hexColor('#b8ffb0'));
      }
    }
    windsocks.push(buildAirfieldBuildings(solid, lamps, field, rng).windsock);
  }
  const chimneys = [];
  buildVillage(solid, lamps, 230, 1480, 46, rng, chimneys);
  buildVillage(solid, lamps, 1750, -920, 38, rng, chimneys);
  buildVillage(solid, lamps, -1500, -1080, 30, rng, chimneys);
  buildTrees(solid, 1950, rng);
  const lighthouseLamp = buildLighthouse(solid, lamps);
  buildBoats(solid, rng);
  // Wind turbines on the home-island ridge: towers static, blades dynamic.
  const turbines = [];
  for (const [x, z] of [[-620, 520], [-420, 300], [-800, 760]]) {
    const h = terrainHeight(x, z);
    solid.pose(v3(x, h - 1, z), 0, 0, 0);
    solid.latheY([[0, 3.4], [64, 1.9]], 10, PALETTE.white);
    solid.box(-3, 62, -7, 3, 68, 5, PALETTE.white);
    solid.identity();
    turbines.push(v3(x, h + 64, z - 8));
  }
  return {
    solid: solid.build(), lamps: lamps.build(), windsocks, turbines, lighthouseLamp,
    chimneys,
  };
}

export function buildClouds() {
  const rng = makeRng(777);
  const b = new MeshBuilder();
  for (let i = 0; i < 46; i++) {
    const x = (rng() - 0.5) * 9000, z = (rng() - 0.5) * 9000;
    const y = 430 + rng() * 260;
    const puffs = 7 + Math.floor(rng() * 5);
    for (let p = 0; p < puffs; p++) {
      const px = x + (rng() - 0.5) * 300, pz = z + (rng() - 0.5) * 140;
      const r = 34 + rng() * 54;
      const warm = 1.05 + rng() * 0.05;
      b.sphere(px, y + (rng() - 0.5) * 34, pz, r, 10, 7,
        [warm, warm * 0.975, warm * 0.95], 0.58);
    }
  }
  return b.build();
}

// Times of day. Sun direction points from the scene toward the sun.
export const PALETTES = {
  dawn: {
    sunDir: [-0.62, 0.30, -0.45], sunColor: [1.05, 0.72, 0.46],
    skyAmbient: [0.42, 0.50, 0.62], groundAmbient: [0.30, 0.28, 0.22],
    fog: [0.96, 0.76, 0.60], fogNear: 2600, fogFar: 9800,
    skyTop: [0.24, 0.44, 0.72], skyHorizon: [1.02, 0.74, 0.52],
  },
  midday: {
    sunDir: [0.35, 0.85, -0.30], sunColor: [1.02, 0.98, 0.90],
    skyAmbient: [0.50, 0.60, 0.72], groundAmbient: [0.34, 0.36, 0.28],
    fog: [0.78, 0.87, 0.94], fogNear: 3200, fogFar: 11500,
    skyTop: [0.16, 0.42, 0.80], skyHorizon: [0.80, 0.90, 0.97],
  },
  dusk: {
    sunDir: [0.78, 0.16, 0.28], sunColor: [1.10, 0.55, 0.34],
    skyAmbient: [0.34, 0.36, 0.55], groundAmbient: [0.24, 0.20, 0.20],
    fog: [0.72, 0.52, 0.52], fogNear: 2100, fogFar: 8600,
    skyTop: [0.18, 0.24, 0.52], skyHorizon: [0.98, 0.55, 0.40],
  },
  night: {
    // Moonlight: a cool key light, deep blue ambient, lamps carry the scene.
    sunDir: [-0.45, 0.62, 0.38], sunColor: [0.28, 0.36, 0.55],
    skyAmbient: [0.10, 0.13, 0.24], groundAmbient: [0.05, 0.06, 0.10],
    fog: [0.10, 0.14, 0.26], fogNear: 1500, fogFar: 7200,
    skyTop: [0.015, 0.03, 0.10], skyHorizon: [0.16, 0.22, 0.42],
    night: 1,
  },
};

// Thermals: columns of rising air over sun-warmed slopes and the crater.
// Riding one trades a circling detour for free altitude (and saved fuel).
export const THERMALS = [
  { x: 250, z: -250, radius: 240, lift: 6.5, top: 780 },   // volcano crater
  { x: -620, z: 520, radius: 190, lift: 4.6, top: 620 },   // home-island ridge
  { x: 1500, z: -600, radius: 200, lift: 4.2, top: 600 },  // Gullhaven hills
  { x: -1700, z: -900, radius: 210, lift: 4.8, top: 640 }, // lighthouse isle
  { x: 900, z: 1500, radius: 180, lift: 3.8, top: 560 },   // south meadows
];

// Vertical airspeed (m/s) the thermals give a plane at this position.
export function thermalLift(x, y, z) {
  let lift = 0;
  for (const t of THERMALS) {
    const dx = x - t.x, dz = z - t.z;
    const dist = Math.hypot(dx, dz);
    if (dist < t.radius && y < t.top) {
      const core = 1 - dist / t.radius;
      const fade = clamp((t.top - y) / 180, 0, 1);
      lift = Math.max(lift, t.lift * (0.35 + 0.65 * core) * fade);
    }
  }
  return lift;
}
export { clamp, lerp };
