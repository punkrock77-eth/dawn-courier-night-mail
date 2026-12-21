// main.js — Dawn Courier game shell: state machine, input, cameras, the
// render loop, mission flow, screenshot staging and playtest hooks.

import { Renderer, MODE } from './gl-engine.js';
import { MeshBuilder } from './mesh-builder.js';
import {
  buildTerrainMesh, buildWaterMesh, buildSkyMesh, buildScenery, buildClouds,
  terrainHeight, AIRFIELDS, runwayPoint, PALETTES, THERMALS, thermalLift,
} from './world.js';
import {
  buildPlaneMesh, buildPropMesh, buildPropBlurMesh, buildNavLightsMesh,
  buildBlobShadowMesh, ParticleSystem,
} from './plane.js';
import { FlightModel } from './flight.js';
import { MISSIONS, ContractRun, formatTime } from './missions.js';
import { Hud } from './hud.js';
import { SoundEngine } from './audio.js';
import {
  clamp, lerp, v3, vAdd, vSub, vScale, vLen, vDist, matMultiply, matPerspective,
  matLookAt, matTranslate, matScale, matRotateZ, matFromPose, poseBasis, headingOf,
  hexColor, DEG, angleDelta,
} from './math3d.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const renderer = new Renderer($('gl'));
const hud = new Hud();
const sound = new SoundEngine();
const flight = new FlightModel();
const particles = new ParticleSystem(1100);

// ---- static world meshes (built once) ----
const meshes = {
  terrain: renderer.upload(buildTerrainMesh()),
  water: renderer.upload(buildWaterMesh()),
  sky: renderer.upload(buildSkyMesh()),
  clouds: renderer.upload(buildClouds()),
  plane: renderer.upload(buildPlaneMesh()),
  prop: renderer.upload(buildPropMesh()),
  propBlur: renderer.upload(buildPropBlurMesh()),
  navLights: renderer.upload(buildNavLightsMesh()),
  blobShadow: renderer.upload(buildBlobShadowMesh()),
  particles: renderer.uploadDynamic(1100 * 6),
};
const scenery = buildScenery();
meshes.scenery = renderer.upload(scenery.solid);
meshes.lamps = renderer.upload(scenery.lamps);

// Windsock: striped cone pointing downwind.
function buildWindsockMesh() {
  const b = new MeshBuilder();
  b.latheZ([[0, 1.45], [3.5, 1.25], [7, 0.95], [10.5, 0.6], [13, 0.34]], 10,
    (s) => (s % 2 ? hexColor('#f6f1de') : hexColor('#f2762e')));
  return b.build();
}
meshes.windsock = renderer.upload(buildWindsockMesh());
// Turbine rotor: three blades in the XY plane.
function buildRotorMesh() {
  const b = new MeshBuilder();
  for (const angle of [0, 120, 240]) {
    b.pose(v3(0, 0, 0), 0, 0, angle);
    b.box(-0.75, 2.5, -0.35, 0.75, 27, 0.35, hexColor('#f7f3e8'));
    b.box(-0.75, 23.5, -0.37, 0.75, 27, 0.37, hexColor('#c63b2a'));
    b.identity();
  }
  b.sphere(0, 0, 0, 2.6, 10, 7, hexColor('#e8e2d2'));
  return b.build();
}
meshes.rotor = renderer.upload(buildRotorMesh());
// Lighthouse beam: a long translucent cone along +z.
function buildBeamMesh() {
  const b = new MeshBuilder();
  b.latheZ([[0, 1.2], [300, 30]], 12, [1, 0.92, 0.66]);
  return b.build();
}
meshes.beam = renderer.upload(buildBeamMesh());
// Beacon pillar for the next ring.
function buildBeaconMesh() {
  const b = new MeshBuilder();
  b.latheY([[-300, 3.2], [300, 3.2]], 10, hexColor('#ffc95e'));
  return b.build();
}
meshes.beacon = renderer.upload(buildBeaconMesh());

// Thermal column: a wide, faint cylinder of rising air.
function buildThermalMesh() {
  const b = new MeshBuilder();
  b.latheY([[0, 150], [420, 120], [760, 70]], 14, hexColor('#fff3d0'));
  return b.build();
}
meshes.thermal = renderer.upload(buildThermalMesh());
// Mail-drop target: a flat white ring laid on the village green.
function buildDropRingMesh() {
  const b = new MeshBuilder();
  b.torus(58, 1.6, 40, 6, hexColor('#ffffff'));
  b.torus(26, 1.3, 32, 6, hexColor('#ffc95e'));
  return b.build();
}
meshes.dropRing = renderer.upload(buildDropRingMesh());
// The mailbag itself: a canvas sack with a red stripe.
function buildMailbagMesh() {
  const b = new MeshBuilder();
  b.box(-1.1, -1.5, -0.8, 1.1, 1.5, 0.8, hexColor('#c9b083'));
  b.box(-1.15, -0.35, -0.85, 1.15, 0.35, 0.85, hexColor('#c63b2a'));
  b.box(-0.5, 1.5, -0.4, 0.5, 2.1, 0.4, hexColor('#8a6f45'));
  return b.build();
}
meshes.mailbag = renderer.upload(buildMailbagMesh());
// A gull: two swept wing triangles and a body sliver, flapped by scaling.
function buildBirdMesh() {
  const b = new MeshBuilder();
  const white = hexColor('#f4f6f8'), grey = hexColor('#b9c4cc');
  b.tri(v3(0, 0, 2.6), v3(-0.7, 0, -1.8), v3(0.7, 0, -1.8), white);
  b.tri(v3(0, 0.15, 0.6), v3(-6.4, 1.5, -1.4), v3(-0.4, 0, -1.2), grey);
  b.tri(v3(0, 0.15, 0.6), v3(0.4, 0, -1.2), v3(6.4, 1.5, -1.4), grey);
  return b.build();
}
meshes.bird = renderer.upload(buildBirdMesh());
// Landing light: a warm cone thrown ahead of the nose after dark.
function buildLandingLightMesh() {
  const b = new MeshBuilder();
  b.latheZ([[0, 0.8], [95, 17]], 12, [1, 0.9, 0.66]);
  return b.build();
}
meshes.landingLight = renderer.upload(buildLandingLightMesh());

function buildRingMesh(radius, color) {
  const b = new MeshBuilder();
  b.torus(radius, 1.15, 44, 10, color);
  // Four small fins so the ring reads as built hardware, not a halo.
  for (const angle of [45, 135, 225, 315]) {
    const x = Math.cos(angle * DEG) * radius, y = Math.sin(angle * DEG) * radius;
    b.pose(v3(x, y, 0), 0, 0, angle);
    b.box(-0.5, -0.5, -2.6, 0.5, 3.4, 2.6, color);
    b.identity();
  }
  return renderer.upload(b.build());
}

// ---- progress (unlocks + best scores) ----
const progress = (() => {
  try {
    return JSON.parse(localStorage.getItem('dawn-courier-progress'))
      || { unlocked: 1, best: {} };
  } catch { return { unlocked: 1, best: {} }; }
})();
function saveProgress() {
  try { localStorage.setItem('dawn-courier-progress', JSON.stringify(progress)); } catch { /* private mode */ }
}

// ---- game state ----
let state = 'title'; // title | flying | paused | result | shot
let missionIndex = 0;
let run = new ContractRun(MISSIONS[0]);
let palette = PALETTES.dawn;
let ringMeshes = null;
let cameraMode = 'chase'; // chase | cockpit
let cameraPos = v3(-160, 60, 1560);
let cameraTarget = v3(0, 30, 1250);
let propAngle = 0;
let elapsed = 0;
let crashTimer = -1;
let warningBeepTimer = 0;
let exhaustAccumulator = 0;
let resultShown = false;
let mailbag = null;          // {pos, vel, spin} while it falls
let radioFlags = {};         // tower lines already spoken this contract
let thermalToastAt = -99;
let smokeAccumulator = 0;

function setupMission(index) {
  missionIndex = index;
  const mission = MISSIONS[index];
  palette = PALETTES[mission.palette];
  run = new ContractRun(mission);
  flight.reset(AIRFIELDS[mission.start]);
  flight.fuel = mission.fuel;
  ringMeshes = {
    next: buildRingMesh(mission.ringRadius, hexColor('#ffc95e')),
    upcoming: buildRingMesh(mission.ringRadius, hexColor('#57c8d8')),
    done: buildRingMesh(mission.ringRadius, hexColor('#51d88a')),
  };
  crashTimer = -1;
  resultShown = false;
  mailbag = null;
  radioFlags = {};
  particles.items.length = 0;
}

// Tower radio: one squelch-blipped line per milestone per contract.
function radio(key, line) {
  if (radioFlags[key]) return;
  radioFlags[key] = true;
  sound.radio();
  hud.showToast(`Tower: “${line}”`, 2.6);
}

function refreshMissionList() {
  const list = $('mission-list');
  list.innerHTML = '';
  MISSIONS.forEach((mission, i) => {
    const locked = i >= progress.unlocked && !SHOT;
    const best = progress.best[mission.id];
    const card = document.createElement('button');
    card.className = 'mission-card' + (i === missionIndex ? ' selected' : '')
      + (locked ? ' locked' : '');
    card.innerHTML = `
      <div class="mission-head"><span class="mission-name">${mission.name}</span>
      <span class="mission-meta">${mission.route} · ${mission.rings.length} RINGS · PAR ${formatTime(mission.parTime)}</span></div>
      <div class="mission-desc">${locked ? 'Complete the previous contract to unlock this route.' : mission.brief}</div>
      ${best ? `<div class="mission-best">BEST ${best.score} · GRADE ${best.grade}</div>` : ''}`;
    card.addEventListener('click', () => {
      if (locked) return;
      sound.ensureStarted(); sound.click();
      setupMission(i);
      refreshMissionList();
    });
    list.appendChild(card);
  });
}

function showTitle() {
  state = 'title';
  setupMission(missionIndex);
  $('hud').classList.add('hidden');
  $('title-screen').classList.remove('hidden');
  $('pause-screen').classList.add('hidden');
  $('result-screen').classList.add('hidden');
  refreshMissionList();
  sound.stopFlight();
}

function startMission(index) {
  setupMission(index);
  state = 'flying';
  cameraMode = 'chase';
  $('title-screen').classList.add('hidden');
  $('result-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  sound.ensureStarted();
  hud.showToast(`${MISSIONS[index].name} — good hunting, courier`, 2.2);
  // Snap the chase camera behind the parked plane.
  const back = poseBasis(flight.yaw, 0, 0).fwd;
  cameraPos = vAdd(flight.pos, vAdd(vScale(back, -34), v3(0, 11, 0)));
  cameraTarget = { ...flight.pos };
}

function showResult(crashed) {
  state = 'result';
  resultShown = true;
  sound.stopFlight();
  const mission = MISSIONS[missionIndex];
  $('result-screen').classList.remove('hidden');
  if (crashed) {
    $('result-kicker').textContent = 'CONTRACT LOST';
    $('result-title').textContent = flight.survived ? 'Ditched' : 'Wrecked';
    $('result-grade').textContent = '—';
    $('result-table').innerHTML = [
      ['Rings', `${run.ringsHit} / ${mission.rings.length}`],
      ['Score', `${run.score}`],
      ['Time', formatTime(run.time)],
    ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
    $('result-note').textContent = flight.crashed;
    $('next-button').classList.add('hidden');
  } else {
    const landing = run.landing;
    $('result-kicker').textContent = 'CONTRACT COMPLETE';
    $('result-title').textContent = 'Mail delivered';
    $('result-grade').textContent = landing.grade;
    $('result-table').innerHTML = landing.rows
      .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
    $('result-note').textContent = landing.note;
    $('next-button').classList.toggle('hidden', missionIndex >= MISSIONS.length - 1);
    sound.fanfare(landing.grade);
    progress.unlocked = Math.max(progress.unlocked, Math.min(MISSIONS.length, missionIndex + 2));
    const best = progress.best[mission.id];
    if (!best || run.score > best.score) {
      progress.best[mission.id] = { score: run.score, grade: landing.grade };
    }
    saveProgress();
  }
}

// ---- input ----
const keys = new Set();
let mouseSteer = { x: 0, y: 0, active: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (state === 'title' && (e.code === 'Enter' || e.code === 'Space')) startMission(missionIndex);
  else if (state === 'flying' && (e.code === 'KeyP' || e.code === 'Escape')) pauseGame();
  else if (state === 'paused' && (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Enter')) resumeGame();
  else if (state === 'flying' && e.code === 'KeyF') {
    flight.flaps = flight.flaps ? 0 : 1;
    hud.showToast(flight.flaps ? 'Flaps down' : 'Flaps up', 1.1);
    sound.click();
  } else if (state === 'flying' && e.code === 'KeyX') {
    dropMailbag();
  } else if (state === 'flying' && e.code === 'KeyC') {
    cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
    hud.showToast(cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.1);
  } else if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    hud.showToast(sound.muted ? 'Sound off' : 'Sound on', 1.1);
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => {
  mouseSteer.x = clamp((e.clientX / innerWidth - 0.5) * 2.4, -1, 1);
  mouseSteer.y = clamp((0.5 - e.clientY / innerHeight) * 2.4, -1, 1);
  mouseSteer.active = Math.abs(mouseSteer.x) > 0.14 || Math.abs(mouseSteer.y) > 0.14;
});
addEventListener('pointerdown', () => sound.ensureStarted());
addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'flying') pauseGame();
});

function readInput() {
  const pitchKeys = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
  const rollKeys = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  return {
    pitch: clamp(pitchKeys + (mouseSteer.active ? mouseSteer.y : 0), -1, 1),
    roll: clamp(rollKeys + (mouseSteer.active ? mouseSteer.x : 0), -1, 1),
    rudder: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    throttleDelta: ((keys.has('KeyW') || keys.has('ShiftLeft') ? 1 : 0)
      - (keys.has('KeyS') || keys.has('ControlLeft') ? 1 : 0)) * 0.62,
    brake: keys.has('KeyB') || keys.has('Space'),
  };
}

// Throw the mailbag out: it keeps the plane's velocity, then gravity and
// drag take it. Lead the circle — the bag drifts with the wind.
function dropMailbag() {
  if (run.drop || mailbag || flight.onGround) {
    if (!flight.onGround) hud.showToast('The bag is already away', 1.2);
    return;
  }
  const basis = flight.basis();
  mailbag = {
    pos: vAdd(flight.pos, vAdd(vScale(basis.up, -3.4), vScale(basis.fwd, -1))),
    vel: { ...flight.vel },
    spin: 0,
  };
  sound.dropWhistle();
  hud.showToast(`Mailbag away — ${MISSIONS[missionIndex].dropZone.name} below`, 1.8);
}

function pauseGame() {
  if (state !== 'flying') return;
  state = 'paused';
  $('pause-screen').classList.remove('hidden');
  sound.stopFlight();
}
function resumeGame() {
  if (state !== 'paused') return;
  state = 'flying';
  $('pause-screen').classList.add('hidden');
  sound.ensureStarted();
}

$('start-button').addEventListener('click', () => { sound.ensureStarted(); startMission(missionIndex); });
$('resume-button').addEventListener('click', resumeGame);
$('restart-button').addEventListener('click', () => startMission(missionIndex));
$('quit-button').addEventListener('click', showTitle);
$('retry-button').addEventListener('click', () => startMission(missionIndex));
$('menu-button').addEventListener('click', showTitle);
$('next-button').addEventListener('click', () => startMission(Math.min(MISSIONS.length - 1, missionIndex + 1)));

// ---- flight events -> sound, toasts, particles ----
function handleEvents(events) {
  for (const event of events) {
    if (event === 'takeoff') { sound.takeoff(); hud.showToast('Airborne — climb to the first ring', 1.8); }
    else if (event === 'touchdown') { sound.touchdown(false); }
    else if (event === 'greased-landing') {
      sound.touchdown(true);
      hud.showToast('Greased it on', 1.6);
    } else if (event === 'hard-landing') {
      sound.hardLanding();
      hud.showToast('Hard arrival — check the airframe', 1.8);
      const warn = run.damageCargo(16);
      if (warn) hud.showToast(warn, 1.8);
      particles.burst(flight.pos, 26, 9, 0.9, 1.6, [0.55, 0.48, 0.4]);
    } else if (event === 'fuel-empty') {
      hud.showToast('Tanks dry — glide her in', 2.4);
    } else if (event === 'crash') {
      sound.crash();
      crashTimer = 1.5;
      particles.burst(flight.pos, 90, 17, 1.6, 2.6, [0.98, 0.55, 0.22]);
      particles.burst(flight.pos, 60, 10, 2.6, 3.4, [0.24, 0.22, 0.22]);
    }
  }
}

function stepFlight(dt) {
  const mission = MISSIONS[missionIndex];
  const gust = mission.gust * Math.sin(elapsed * 0.7) * Math.sin(elapsed * 0.23 + 1.7);
  const wind = vAdd(mission.wind, v3(gust, 0, gust * 0.6));
  const lift = flight.onGround ? 0 : thermalLift(flight.pos.x, flight.pos.y, flight.pos.z);
  if (lift > 1.2) {
    run.thermalTime += dt;
    if (elapsed - thermalToastAt > 14) {
      thermalToastAt = elapsed;
      sound.thermal();
      hud.showToast('Thermal lift — circle to climb for free', 1.8);
    }
  }
  const prev = { ...flight.pos };
  const input = readInput();
  // Sub-step for stable ground contact at low frame rates.
  const steps = Math.max(1, Math.ceil(dt / (1 / 90)));
  const sub = dt / steps;
  let events = [];
  for (let i = 0; i < steps; i++) events = events.concat(flight.step(sub, input, { wind, lift }));
  handleEvents(events.filter((e) => e !== 'stall' && e !== 'rough-ground'));
  run.time += dt;

  // Ring passing.
  const ringEvent = run.checkRing(prev, flight.pos);
  if (ringEvent && ringEvent.type === 'ring') {
    sound.ringChime(run.combo - 1, ringEvent.accuracy > 0.82);
    hud.showToast(ringEvent.accuracy > 0.82
      ? `Dead centre +${ringEvent.points}`
      : `Ring +${ringEvent.points} · combo ×${run.comboMultiplier().toFixed(2)}`, 1.5);
    const ringPos = mission.rings[run.ringIndex - 1].pos;
    particles.burst(ringPos, 34, 13, 0.85, 1.5, [1, 0.8, 0.36]);
    if (run.ringsDone) hud.showToast(`All rings — land at ${AIRFIELDS[mission.destination].name}`, 2.4);
  } else if (ringEvent && ringEvent.type === 'clipped') {
    sound.clipped();
    hud.showToast('Clipped the ring — combo lost', 1.5);
    flight.hull = Math.max(1, flight.hull - 3);
    const warn = run.damageCargo(6);
    if (warn) hud.showToast(warn, 1.8);
  }

  // Fragile cargo: sustained hard manoeuvring shakes the freight apart.
  if (!flight.onGround && flight.gForce > 2.15) {
    const warn = run.damageCargo((flight.gForce - 2.15) * dt * 7);
    if (warn) hud.showToast(warn, 1.8);
  }

  // Mailbag ballistics.
  if (mailbag) {
    mailbag.spin += dt * 5;
    mailbag.vel.y -= 9.8 * dt;
    const drag = Math.exp(-dt * 0.55);
    mailbag.vel.x = wind.x + (mailbag.vel.x - wind.x) * drag;
    mailbag.vel.z = wind.z + (mailbag.vel.z - wind.z) * drag;
    mailbag.vel.y *= Math.exp(-dt * 0.35);
    mailbag.pos = vAdd(mailbag.pos, vScale(mailbag.vel, dt));
    const ground = Math.max(terrainHeight(mailbag.pos.x, mailbag.pos.z), 0);
    if (mailbag.pos.y <= ground + 1.2) {
      const dz = mission.dropZone;
      const dist = Math.hypot(mailbag.pos.x - dz.x, mailbag.pos.z - dz.z);
      const result = run.scoreDrop(dist);
      sound.dropThud(result.points > 0);
      hud.showToast(result.points > 0
        ? `Mailbag ${dist.toFixed(0)} m from the circle +${result.points}`
        : `Mailbag ${dist.toFixed(0)} m wide — no bonus`, 2.4);
      particles.burst(mailbag.pos, 22, 7, 0.8, 1.4, [0.85, 0.78, 0.6]);
      mailbag = null;
    }
  }

  // Tower radio milestones.
  if (flight.airborneOnce && !flight.onGround) {
    radio('airborne', mission.night
      ? 'Night mail away. Strip lights stay on for you.'
      : 'Courier away. Winds as briefed, good hunting.');
  }
  if (run.ringIndex === Math.ceil(mission.rings.length / 2)) {
    radio('halfway', 'Half the route done. Village is watching for the bag.');
  }
  if (run.ringsDone && !flight.onGround) {
    radio('final', `${AIRFIELDS[mission.destination].name} tower: cleared to land, wind ${Math.round(vLen(mission.wind) * 1.94)} knots.`);
  }
  if (flight.fuel < 18 && flight.fuel > 0) {
    radio('fuel', 'Tanks look thin from here. Bring her home.');
  }

  // Stall / low-fuel beeper.
  warningBeepTimer -= dt;
  if ((flight.stalled || flight.fuel < 12) && warningBeepTimer <= 0) {
    sound.warningBeep();
    warningBeepTimer = flight.stalled ? 0.55 : 1.4;
  }

  // Exhaust, wingtip vapour, ground spray, storm rain.
  const basis = flight.basis();
  exhaustAccumulator += dt * (6 + flight.throttle * 26);
  while (exhaustAccumulator > 1) {
    exhaustAccumulator -= 1;
    const exhaustPos = vAdd(flight.pos, vAdd(vScale(basis.fwd, -4.6), vScale(basis.up, -0.9)));
    particles.spawn(exhaustPos,
      vAdd(vScale(flight.vel, 0.82), v3(0, 1.2, 0)), 0.85, 0.85,
      flight.throttle > 0.85 ? [0.42, 0.4, 0.42] : [0.82, 0.82, 0.84], 3.4);
  }
  if (!flight.onGround && (flight.gForce > 1.55 || Math.abs(flight.roll) > 48)) {
    for (const sideSign of [-1, 1]) {
      const tip = vAdd(flight.pos, vAdd(vScale(basis.right, sideSign * 7.4), vScale(basis.up, 1.4)));
      particles.spawn(tip, vScale(flight.vel, 0.9), 0.7, 0.65, [0.96, 0.97, 0.99], 2.6);
    }
  }
  if (flight.onGround && flight.speed > 16) {
    particles.spawn(vAdd(flight.pos, v3(0, -2.6, 0)),
      vAdd(vScale(flight.vel, -0.25), v3(0, 3.5, 0)), 0.6, 1.1, [0.78, 0.72, 0.6], 3);
  }
  if (mission.rain && !flight.onGround) {
    for (let i = 0; i < 7; i++) {
      const around = vAdd(cameraPos, v3((Math.random() - 0.5) * 90,
        Math.random() * 46, (Math.random() - 0.5) * 90));
      particles.spawn(around, vAdd(wind, v3(0, -38, 0)), 0.55, 0.32, [0.75, 0.85, 0.95], 0);
    }
  }

  sound.updateFlight(flight.throttle, flight.speed, flight.engineOn);

  // Contract completion / stranded checks.
  if (flight.crashed && crashTimer > 0) {
    crashTimer -= dt;
    if (crashTimer <= 0 && !resultShown) showResult(true);
  } else if (!flight.crashed && flight.onGround && flight.airborneOnce && flight.speed < 3.2) {
    if (run.ringsDone && flight.touchdown) {
      run.gradeLanding(flight.touchdown, flight);
      showResult(false);
    } else if (flight.fuel <= 0 && flight.throttle < 0.05) {
      flight.crashed = 'Out of fuel and stopped short of the contract. The mail walks from here.';
      flight.survived = true;
      showResult(true);
    }
  }
}

// ---- cameras ----
function updateCamera(dt) {
  const basis = flight.basis();
  if (state === 'title' || (SHOT === 'title')) {
    const field = AIRFIELDS.ember;
    const t = SHOT ? 0.65 : elapsed * 0.045;
    const orbit = runwayPoint(field, -278 + Math.sin(t) * 24, -76 + Math.cos(t * 0.8) * 14,
      field.elev + 19 + Math.sin(t * 1.3) * 5);
    cameraPos = orbit;
    // Aim past the plane so it sits in the right third, clear of the card.
    cameraTarget = vAdd(flight.pos, v3(-34, 2, -34));
    return;
  }
  if (cameraMode === 'cockpit') {
    cameraPos = vAdd(flight.pos, vAdd(vScale(basis.up, 2.35), vScale(basis.fwd, 3.7)));
    cameraTarget = vAdd(cameraPos, vAdd(vScale(basis.fwd, 120), vScale(basis.up, -5.5)));
    return;
  }
  // Chase: damped position behind and above, looking past the nose.
  const flat = poseBasis(flight.yaw, clamp(flight.pitch, -16, 20), 0);
  const sideOffset = SHOT === 'cover' ? 12 : SHOT === 'rings' ? 13 : 0;
  const desired = vAdd(flight.pos,
    vAdd(vScale(flat.fwd, -36), vAdd(vScale(flat.right, sideOffset), v3(0, 11.5, 0))));
  const blend = SHOT ? 1 : 1 - Math.exp(-dt * 3.4);
  cameraPos = v3(lerp(cameraPos.x, desired.x, blend),
    lerp(cameraPos.y, desired.y, blend), lerp(cameraPos.z, desired.z, blend));
  const minY = Math.max(terrainHeight(cameraPos.x, cameraPos.z), 0) + 4;
  if (cameraPos.y < minY) cameraPos.y = minY;
  const shake = flight.buffet * 0.55 + (crashTimer > 0 ? 0.8 : 0);
  const jitter = shake > 0 && !SHOT
    ? v3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0) : v3();
  cameraTarget = vAdd(flight.pos, vAdd(vScale(basis.fwd, 46), vAdd(v3(0, 2.2, 0), jitter)));
}

function projectToScreen(point, viewProj) {
  const m = viewProj;
  const x = m[0] * point.x + m[4] * point.y + m[8] * point.z + m[12];
  const y = m[1] * point.x + m[5] * point.y + m[9] * point.z + m[13];
  const w = m[3] * point.x + m[7] * point.y + m[11] * point.z + m[15];
  if (w <= 0.1) return null;
  return { x: (x / w * 0.5 + 0.5) * innerWidth, y: (0.5 - y / w * 0.5) * innerHeight };
}

function updateMarkers(viewProj) {
  const mission = MISSIONS[missionIndex];
  const target = run.nextRing ? run.nextRing.pos
    : runwayPoint(AIRFIELDS[mission.destination], 0, 0, AIRFIELDS[mission.destination].elev + 8);
  const arrow = $('target-arrow');
  const screen = projectToScreen(target, viewProj);
  const margin = 74;
  const offscreen = !screen || screen.x < margin || screen.x > innerWidth - margin
    || screen.y < margin || screen.y > innerHeight - margin;
  if (state !== 'flying' && state !== 'shot') {
    arrow.classList.add('hidden');
    $('path-marker').classList.add('hidden');
    return;
  }
  if (offscreen) {
    const bearing = angleDelta(headingOf(vSub(target, flight.pos)), flight.heading);
    const a = bearing * DEG;
    const cx = innerWidth / 2, cy = innerHeight / 2;
    const rx = innerWidth / 2 - margin, ry = innerHeight / 2 - margin;
    arrow.style.left = `${cx + Math.sin(a) * rx}px`;
    arrow.style.top = `${cy - Math.cos(a) * ry}px`;
    arrow.style.transform = `translate(-50%,-50%) rotate(${bearing}deg)`;
    arrow.classList.remove('hidden');
  } else {
    arrow.classList.add('hidden');
  }
  const pathPoint = vAdd(flight.pos, vScale(flight.vel, 3.2));
  const pathScreen = flight.onGround ? null : projectToScreen(pathPoint, viewProj);
  const marker = $('path-marker');
  if (pathScreen && pathScreen.x > 0 && pathScreen.x < innerWidth
    && pathScreen.y > 0 && pathScreen.y < innerHeight) {
    marker.style.left = `${pathScreen.x}px`;
    marker.style.top = `${pathScreen.y}px`;
    marker.classList.remove('hidden');
  } else {
    marker.classList.add('hidden');
  }
}

// ---- render ----
function render(dt) {
  renderer.resize();
  updateCamera(dt);
  const fov = cameraMode === 'cockpit' ? 68 : 60 + clamp(flight.speed / 9, 0, 9);
  const proj = matPerspective(fov, renderer.aspect, 0.5, 17000);
  const up = cameraMode === 'cockpit' ? flight.basis().up : v3(0, 1, 0);
  const view = matLookAt(cameraPos, cameraTarget, up);
  const viewProj = matMultiply(proj, view);
  const time = SHOT ? 14.25 : elapsed;
  renderer.beginFrame(viewProj, cameraPos, palette, time);
  const identity = matFromPose(v3(), 0, 0, 0);

  renderer.draw(meshes.sky,
    matMultiply(matTranslate(cameraPos.x, cameraPos.y, cameraPos.z), matScale(-1, 1, 1)), MODE.SKY);
  renderer.draw(meshes.water, identity, MODE.WATER);
  renderer.draw(meshes.terrain, identity, MODE.LIT);
  renderer.draw(meshes.scenery, identity, MODE.LIT);
  renderer.draw(meshes.lamps, identity, MODE.EMISSIVE);

  // Drifting clouds (ping-pong so the wrap never pops).
  const drift = Math.sin(time * 0.008) * 620;
  renderer.draw(meshes.clouds, matTranslate(drift, 0, drift * 0.35), MODE.LIT,
    palette.night ? 0.5 : 0.94);

  // Windsocks point downwind and droop in light air.
  const mission = MISSIONS[missionIndex];
  const windHeading = headingOf(mission.wind);
  const droop = clamp(26 - vLen(mission.wind) * 2.6, 2, 24);
  for (const sock of scenery.windsocks) {
    renderer.draw(meshes.windsock, matFromPose(sock, windHeading + 180, -droop, 0), MODE.LIT);
  }
  // Turbines and the lighthouse beam.
  for (const turbine of scenery.turbines) {
    renderer.draw(meshes.rotor,
      matFromPose(turbine, 215, 0, (time * 95) % 360), MODE.LIT);
  }
  const beamYaw = (time * 21) % 360;
  renderer.draw(meshes.beam, matFromPose(scenery.lighthouseLamp, beamYaw, 1.5, 0), MODE.GHOST, 0.10);
  renderer.draw(meshes.beam, matFromPose(scenery.lighthouseLamp, beamYaw + 180, 1.5, 0), MODE.GHOST, 0.10);

  // Rings and the next ring's beacon.
  if (ringMeshes && (state !== 'title' || SHOT === 'title')) {
    mission.rings.forEach((r, i) => {
      const kind = i < run.ringIndex ? 'done' : i === run.ringIndex ? 'next' : 'upcoming';
      const pulse = kind === 'next' ? 1 + Math.sin(time * 4.2) * 0.028 : 1;
      const alpha = kind === 'done' ? 0.4 : kind === 'upcoming' ? 0.62 : 1;
      renderer.draw(ringMeshes[kind],
        matMultiply(matFromPose(r.pos, r.heading, 0, 0), matScale(pulse, pulse, pulse)),
        MODE.EMISSIVE, alpha);
      if (kind === 'next') {
        renderer.draw(meshes.beacon, matFromPose(r.pos, 0, 0, 0),
          MODE.GHOST, 0.07 + Math.sin(time * 4.2) * 0.02);
      }
    });
  }

  // Thermals: faint rising columns, gulls circling in the lift.
  if (!palette.night) {
    for (const t of THERMALS) {
      const ground = Math.max(terrainHeight(t.x, t.z), 0);
      const s = t.radius / 150;
      renderer.draw(meshes.thermal,
        matMultiply(matFromPose(v3(t.x, ground, t.z), (time * 6) % 360, 0, 0),
          matScale(s, 1, s)),
        MODE.GHOST, 0.045 + Math.sin(time * 1.7 + t.x) * 0.012);
      for (let i = 0; i < 6; i++) {
        const a = time * 0.32 + i * (Math.PI * 2 / 6) + t.x * 0.01;
        const r = t.radius * (0.45 + 0.1 * Math.sin(i * 2.3));
        const birdPos = v3(t.x + Math.cos(a) * r,
          ground + 190 + i * 42 + Math.sin(time * 0.9 + i) * 14,
          t.z + Math.sin(a) * r);
        const flap = 1 + Math.sin(time * 9 + i * 1.7) * 0.35;
        renderer.draw(meshes.bird,
          matMultiply(matFromPose(birdPos, -a / DEG + 90, 0, 24), matScale(1, flap, 1)),
          MODE.LIT);
      }
    }
  }

  // Mail-drop circle on the village green, pulsing until the bag is away.
  if (!run.drop && mission.dropZone && state !== 'title') {
    const dz = mission.dropZone;
    const gy = Math.max(terrainHeight(dz.x, dz.z), 0) + 1.6;
    const pulse = 1 + Math.sin(time * 3.4) * 0.05;
    renderer.draw(meshes.dropRing,
      matMultiply(matFromPose(v3(dz.x, gy, dz.z), 0, 90, 0), matScale(pulse, pulse, pulse)),
      MODE.EMISSIVE, 0.92);
  }
  if (mailbag) {
    renderer.draw(meshes.mailbag,
      matFromPose(mailbag.pos, mailbag.spin * 40, mailbag.spin * 57, 0), MODE.LIT);
  }

  // Chimney smoke drifting from the villages.
  if (!SHOT) {
    smokeAccumulator += dt * 7;
    while (smokeAccumulator > 1) {
      smokeAccumulator -= 1;
      const chimney = scenery.chimneys[Math.floor(Math.random() * scenery.chimneys.length)];
      if (chimney) {
        particles.spawn(chimney, vAdd(mission.wind, v3(0, 4.5, 0)), 3.6, 2.2,
          palette.night ? [0.35, 0.38, 0.48] : [0.88, 0.87, 0.86], 2.2);
      }
    }
  }

  // Blob shadow grounds the plane over terrain and water.
  const groundY = Math.max(terrainHeight(flight.pos.x, flight.pos.z), 0);
  const heightAbove = flight.pos.y - groundY;
  if (heightAbove < 620) {
    const s = clamp(1 + heightAbove / 260, 1, 2.6);
    renderer.draw(meshes.blobShadow,
      matMultiply(matFromPose(v3(flight.pos.x, groundY + 0.5, flight.pos.z), flight.heading, 0, 0),
        matScale(s, 1, s * 1.45)),
      MODE.GHOST, clamp(0.40 - heightAbove / 1500, 0.06, 0.40));
  }

  // The plane, prop blur over blades at power, nav lamps.
  const planePose = matFromPose(flight.pos, flight.yaw, flight.pitch, flight.roll);
  renderer.draw(meshes.plane, planePose, MODE.LIT);
  propAngle = (propAngle + dt * (4 + flight.throttle * 95)) % (Math.PI * 2);
  if (cameraMode !== 'cockpit') {
    renderer.draw(meshes.prop,
      matMultiply(planePose, matRotateZ(propAngle)), MODE.LIT);
  }
  if (flight.throttle > 0.22 || flight.speed > 24) {
    renderer.draw(meshes.propBlur, planePose, MODE.GHOST,
      cameraMode === 'cockpit' ? 0.07 : 0.16 + flight.throttle * 0.14);
  }
  const strobe = (time % 1.15) < 0.09 ? 1 : 0.55;
  renderer.draw(meshes.navLights, planePose, MODE.EMISSIVE, strobe);
  // Landing light after dark (and at dusk).
  if (palette.night || mission.palette === 'dusk') {
    const basis = flight.basis();
    const lampPos = vAdd(flight.pos, vAdd(vScale(basis.fwd, 5.4), vScale(basis.up, -0.6)));
    renderer.draw(meshes.landingLight,
      matFromPose(lampPos, flight.yaw, flight.pitch - 4, flight.roll),
      MODE.GHOST, palette.night ? 0.16 : 0.09);
  }

  // Particles as camera-facing billboards.
  particles.update(state === 'paused' ? 0 : dt);
  const camBasis = poseBasis(headingOf(vSub(cameraTarget, cameraPos)), 0, 0);
  const verts = particles.buildVertices(camBasis.right, v3(0, 1, 0));
  renderer.rewriteDynamic(meshes.particles, verts);
  renderer.draw(meshes.particles, identity, MODE.GHOST, 0.52);

  updateMarkers(viewProj);
}

// ---- screenshot staging: real scenes, frozen at a flattering moment ----
function stageShot(name) {
  state = 'shot';
  $('title-screen').classList.add('hidden');
  if (name === 'title') {
    setupMission(0);
    state = 'title';
    $('title-screen').classList.remove('hidden');
    $('hud').classList.add('hidden');
    refreshMissionList();
    return;
  }
  $('hud').classList.remove('hidden');
  if (name === 'cover') {
    setupMission(0);
    run.ringIndex = 5; run.score = 3860; run.combo = 5; run.time = 171;
    flight.placeAt(v3(845, 188, -1192), 80, 1.5, -19, 63);
    flight.fuel = 71; flight.throttle = 0.68;
    cameraMode = 'chase';
  } else if (name === 'cockpit') {
    // Night Mail final approach: lit strip, approach bars, moon, stars.
    setupMission(3);
    run.ringIndex = 8; run.score = 8940; run.combo = 5; run.time = 342;
    run.cargo = 88;
    flight.placeAt(v3(6, 122, 618), 179, -3.5, 4, 35);
    flight.flaps = 1; flight.fuel = 31; flight.throttle = 0.34;
    cameraMode = 'cockpit';
  } else { // rings: midday over the volcano
    setupMission(1);
    run.ringIndex = 5; run.score = 4720; run.combo = 6; run.time = 214;
    flight.placeAt(v3(151, 456, -436), 152, 2, 29, 68);
    flight.fuel = 58; flight.throttle = 0.74;
    cameraMode = 'chase';
  }
  const target = run.nextRing ? vDist(flight.pos, run.nextRing.pos) : 900;
  hud.update(0.016, flight, run, target);
}

// ---- main loop ----
let lastStamp = performance.now();
function frame(stamp) {
  requestAnimationFrame(frame);
  const dt = clamp((stamp - lastStamp) / 1000, 0, 0.05);
  lastStamp = stamp;
  if (state !== 'paused' && !SHOT) elapsed += dt;
  if (state === 'flying') {
    stepFlight(dt);
    const target = run.nextRing ? vDist(flight.pos, run.nextRing.pos)
      : vDist(flight.pos, v3(AIRFIELDS[MISSIONS[missionIndex].destination].cx, flight.pos.y,
        AIRFIELDS[MISSIONS[missionIndex].destination].cz));
    hud.update(dt, flight, run, target);
  }
  render(SHOT ? 0.016 : dt);
}

setupMission(0);
if (SHOT) stageShot(SHOT);
else showTitle();
window.__dawnCourier = { flight, get run() { return run; }, get state() { return state; }, MISSIONS };
requestAnimationFrame(frame);
