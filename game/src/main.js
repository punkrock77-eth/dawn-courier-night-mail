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
  buildAileronMesh, buildElevatorMesh, buildRudderMesh,
  buildBlobShadowMesh, ParticleSystem,
} from './plane.js';
import { FlightModel } from './flight.js';
import { MISSIONS, FREE_FLIGHT, ContractRun, formatTime } from './missions.js';
import { Hud } from './hud.js';
import { SoundEngine } from './audio.js';
import { WeatherSystem } from './weather.js';
import { AtcQueue, PRIORITY, trafficCall, routeDeviation } from './atc.js';
import { bothEnds, reilBrightness } from './approach.js';
import { FreeFlightSession, TIME_LABELS } from './freeflight.js';
import { RescueBoat, RESCUE_ANCHOR } from './rescue.js';
import { allTraffic, nearestTraffic } from './traffic.js';
import { PhotoCamera } from './photomode.js';
import { Coach } from './coach.js';
import {
  stickVector, throttleFromSlider, mergeTouchInput, coachForTouch,
} from './touch.js';
import {
  shakeAmplitude, touchdownImpulse, vignetteOpacity, fovKick,
  AccelerationTracker, engineLoad, windLevel,
} from './feel.js';
import {
  clamp, lerp, v3, vAdd, vSub, vScale, vLen, vDist, matMultiply, matPerspective,
  matLookAt, matTranslate, matScale, matRotateX, matRotateY, matRotateZ,
  matFromPose, poseBasis, headingOf,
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
  aileronR: renderer.upload(buildAileronMesh(1)),
  aileronL: renderer.upload(buildAileronMesh(-1)),
  elevator: renderer.upload(buildElevatorMesh()),
  rudder: renderer.upload(buildRudderMesh()),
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
// Approach lamps: one sphere geometry, drawn white or red per lamp
// state, scaled up for REIL strobes so they punch through rain.
function buildLampMesh(color) {
  const b = new MeshBuilder();
  b.sphere(0, 0, 0, 1, 10, 7, color);
  b.box(-0.18, -1.5, -0.18, 0.18, 0, 0.18, hexColor('#2b2f36'));
  return b.build();
}
meshes.lampWhite = renderer.upload(buildLampMesh(hexColor('#fff6da')));
meshes.lampRed = renderer.upload(buildLampMesh(hexColor('#ff4a3d')));
// The Maren: a working fishing boat — hull, wheelhouse, mast, boom,
// orange life ring and a distress flare burning at the stern.
function buildBoatMesh() {
  const b = new MeshBuilder();
  const hull = hexColor('#31556b'), hullStripe = hexColor('#c63b2a');
  const cabin = hexColor('#f2e4c8'), roof = hexColor('#4d6472');
  b.box(-3.4, 0.4, -11, 3.4, 3.0, 7.5, hull);
  b.roofPrism(-3.4, 2.6, 7.5, 3.4, 4.4, 12.5, hull, hull);
  b.box(-3.55, 2.2, -11.1, 3.55, 3.05, 7.6, hullStripe);
  b.box(-2.5, 3.0, -6.5, 2.5, 6.4, -1.5, cabin);
  b.box(-2.8, 6.4, -6.9, 2.8, 7.1, -1.1, roof);
  b.box(-2.2, 4.9, -6.65, 2.2, 6.0, -6.4, hexColor('#274b5c'));
  b.pose(v3(0, 3, 1.5), 0, 0, 0);
  b.latheY([[0, 0.32], [13.5, 0.18]], 7, hexColor('#6b4a2f'));
  b.identity();
  b.pose(v3(0, 12.5, 4.6), 0, 58, 0);
  b.latheY([[0, 0.16], [8.5, 0.11]], 6, hexColor('#6b4a2f'));
  b.identity();
  b.pose(v3(2.75, 4.6, -4), 0, 0, 90);
  b.torus(1.05, 0.34, 14, 7, hexColor('#f2762e'));
  b.identity();
  for (let i = 0; i < 5; i++) {
    b.box(-2.4 + i * 1.2, 3.05, 3.4, -1.5 + i * 1.2, 4.15, 5.6,
      i % 2 ? hexColor('#c9b083') : hexColor('#7d8b93'));
  }
  return b.build();
}
meshes.boat = renderer.upload(buildBoatMesh());
function buildFlareMesh() {
  const b = new MeshBuilder();
  b.sphere(0, 0, 0, 1.15, 10, 7, hexColor('#ff9a3d'));
  return b.build();
}
meshes.flare = renderer.upload(buildFlareMesh());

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
let weather = new WeatherSystem('dawn-mail');
let atc = new AtcQueue();
let freeSession = null;      // FreeFlightSession while free flying
let rescueBoat = null;       // RescueBoat during contract five
let rescueSignal = null;     // latest beacon reading
let photo = new PhotoCamera();
let atcTimers = { weather: 55, traffic: 26, chatter: 95, route: 30 };
let beaconPipTimer = 0;
let servicedThisStop = false;
let coach = new Coach(
  typeof localStorage !== 'undefined'
  && localStorage.getItem('dawn-courier-coached') === '1');
let accelTracker = new AccelerationTracker();
let lastInput = { pitch: 0, roll: 0, rudder: 0 };
let surfaceDeflection = { pitch: 0, roll: 0, rudder: 0 };
let touchdownAt = -99;
let touchdownSink = 0;
let lastViewProj = null;
let exhaustPuffArmed = true;

let paletteName = 'dawn';
let activeMission = MISSIONS[0];

function setupMission(index) {
  missionIndex = index;
  const mission = MISSIONS[index];
  activeMission = mission;
  paletteName = mission.palette;
  palette = PALETTES[paletteName];
  run = new ContractRun(mission);
  flight.reset(AIRFIELDS[mission.start]);
  flight.fuel = mission.fuel;
  ringMeshes = {
    next: buildRingMesh(mission.ringRadius, hexColor('#ffc95e')),
    upcoming: buildRingMesh(mission.ringRadius, hexColor('#57c8d8')),
    done: buildRingMesh(mission.ringRadius, hexColor('#51d88a')),
  };
  weather = new WeatherSystem(mission.id);
  atc = new AtcQueue();
  atcTimers = { weather: 55, traffic: 26, chatter: 95, route: 30 };
  freeSession = null;
  rescueBoat = mission.rescue ? new RescueBoat(RESCUE_ANCHOR) : null;
  run.rescueBoat = rescueBoat;
  rescueSignal = null;
  photo.exit();
  $('photo-hint').classList.add('hidden');
  crashTimer = -1;
  resultShown = false;
  mailbag = null;
  radioFlags = {};
  servicedThisStop = false;
  particles.items.length = 0;
}

function setupFreeFlight() {
  activeMission = FREE_FLIGHT;
  paletteName = 'dawn';
  palette = PALETTES.dawn;
  run = new ContractRun(FREE_FLIGHT);
  flight.reset(AIRFIELDS.ember);
  flight.fuel = 100;
  ringMeshes = null;
  weather = new WeatherSystem('free-flight');
  atc = new AtcQueue();
  atcTimers = { weather: 70, traffic: 30, chatter: 80, route: 9999 };
  freeSession = new FreeFlightSession();
  rescueBoat = null;
  rescueSignal = null;
  photo.exit();
  $('photo-hint').classList.add('hidden');
  crashTimer = -1;
  resultShown = false;
  mailbag = null;
  radioFlags = {};
  servicedThisStop = false;
  particles.items.length = 0;
}

function resetFeel() {
  coach.reset();
  touchState.throttleTarget = null;
  touchState.stickHeld = false;
  touchState.brakeHeld = false;
  if (isTouchDevice) {
    $('touch-throttle-fill').style.height = '0%';
    $('touch-throttle-knob').style.bottom = '0';
    $('touch-stick-knob').style.transform = '';
  }
  accelTracker = new AccelerationTracker();
  surfaceDeflection = { pitch: 0, roll: 0, rudder: 0 };
  touchdownAt = -99;
  exhaustPuffArmed = true;
  hud.showCoach(null);
  hud.setVignette(0);
  hud.drawRainGlass(0, 0, 0);
}

function currentMission() {
  return activeMission;
}

// Score juice at the place it was earned, falling back to screen
// centre when the spot is behind the camera.
function popupAt(worldPos, text, big = false) {
  const screen = lastViewProj
    ? projectToScreen(worldPos, lastViewProj) : null;
  hud.scorePopup(text,
    screen ? clamp(screen.x, 90, innerWidth - 90) : innerWidth / 2,
    screen ? clamp(screen.y, 90, innerHeight - 160) : innerHeight * 0.38,
    big);
}

// Tower radio goes through the ATC queue now: priorities, cooldowns
// and a minimum gap, so calls never stomp on each other. `once`
// topics still fire a single time per contract.
function radio(topic, context = {}, options = {}) {
  if (options.once) {
    if (radioFlags[topic]) return false;
    radioFlags[topic] = true;
  }
  return atc.enqueue(topic, context, { now: elapsed, ...options });
}

function pumpAtc() {
  const message = atc.update(elapsed);
  if (message) {
    sound.radio();
    hud.showAtc(message.text, Math.max(2.6, message.until - elapsed));
  }
}

// Periodic tower work: weather broadcasts, traffic advisories,
// route checks and the odd bit of colour, each on its own timer.
function stepAtc(dt) {
  const mission = currentMission();
  for (const key of Object.keys(atcTimers)) atcTimers[key] -= dt;
  if (atcTimers.weather <= 0 && flight.airborneOnce) {
    atcTimers.weather = 95;
    radio('weather', { spoken: weather.describe(mission.wind).spoken },
      { cooldown: 80 });
  }
  if (atcTimers.traffic <= 0 && !flight.onGround) {
    atcTimers.traffic = 34;
    const near = nearestTraffic(flight.pos, elapsed, 2400);
    if (near) {
      const call = trafficCall(
        { pos: flight.pos, heading: flight.heading }, near);
      radio('traffic', {
        clock: call.clock,
        distance: call.distance,
        relative: call.relative,
        trafficName: near.callsign,
        side: call.side,
      }, {
        priority: call.conflict ? PRIORITY.WARNING : PRIORITY.ROUTINE,
        cooldown: call.conflict ? 18 : 55,
      });
    }
  }
  if (atcTimers.route <= 0 && !flight.onGround && run.nextRing) {
    atcTimers.route = 38;
    const target = run.nextRing.pos;
    const bearing = headingOf(vSub(target, flight.pos));
    const deviation = routeDeviation(
      flight.heading, bearing, vDist(flight.pos, target));
    if (deviation.severity !== 'on-route') {
      radio('offRoute', {
        side: deviation.side,
        bearing: Math.round(bearing),
        distanceKm: (vDist(flight.pos, target) / 1000).toFixed(1),
      }, { priority: PRIORITY.WARNING, cooldown: 50 });
    }
  }
  if (atcTimers.chatter <= 0 && flight.airborneOnce && !flight.onGround) {
    atcTimers.chatter = 130;
    radio(freeSession ? 'freeFlight' : 'chatter', {
      landmarksLeft: freeSession ? freeSession.card.remaining : 0,
    }, { priority: PRIORITY.CHATTER, cooldown: 120 });
  }
  pumpAtc();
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
  resetFeel();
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

function startFreeFlight() {
  setupFreeFlight();
  resetFeel();
  state = 'flying';
  cameraMode = 'chase';
  $('title-screen').classList.add('hidden');
  $('result-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  sound.ensureStarted();
  hud.showToast('Free flight — T for time, G for weather, H for photos', 2.6);
  radio('freeFlight', { landmarksLeft: freeSession.card.remaining },
    { cooldown: 60 });
  const back = poseBasis(flight.yaw, 0, 0).fwd;
  cameraPos = vAdd(flight.pos, vAdd(vScale(back, -34), v3(0, 11, 0)));
  cameraTarget = { ...flight.pos };
}

function showResult(crashed) {
  state = 'result';
  resultShown = true;
  sound.stopFlight();
  sound.setRain(0);
  const mission = currentMission();
  $('result-screen').classList.remove('hidden');
  if (crashed) {
    $('result-kicker').textContent = mission.freeFlight
      ? 'FREE FLIGHT OVER' : 'CONTRACT LOST';
    $('result-title').textContent = flight.survived ? 'Ditched' : 'Wrecked';
    $('result-grade').textContent = '—';
    $('result-table').innerHTML = (mission.freeFlight && freeSession
      ? [
        ['Landmarks', `${freeSession.card.visitedCount} / ${freeSession.card.landmarks.length}`],
        ['Exploration', `${run.score} points`],
        ['Logbook', freeSession.logbookLine()],
      ]
      : [
        ['Rings', `${run.ringsHit} / ${mission.rings.length}`],
        ['Score', `${run.score}`],
        ['Time', formatTime(run.time)],
      ]).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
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
    // A completed contract graduates the pilot: coach prompts retire
    // for good, and the strip celebrates with a confetti burst.
    coach.retire();
    try { localStorage.setItem('dawn-courier-coached', '1'); } catch { /* private mode */ }
    hud.showCoach(null);
    hud.setVignette(0);
    for (const colour of [[1, 0.8, 0.36], [0.35, 0.9, 0.85],
      [0.98, 0.45, 0.4]]) {
      particles.burst(
        vAdd(flight.pos, v3(0, 6, 0)), 36, 13, 1.7, 1.5, colour);
    }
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
  if (photo.active && (e.code === 'KeyH' || e.code === 'Escape')) exitPhotoMode();
  else if (photo.active && /^Digit[1-5]$/.test(e.code)) {
    const preset = photo.preset(e.code.slice(5));
    if (preset) $('photo-hint').textContent = photo.hint();
  } else if (state === 'title' && (e.code === 'Enter' || e.code === 'Space')) startMission(missionIndex);
  else if (state === 'flying' && e.code === 'KeyH') enterPhotoMode();
  else if (state === 'flying' && e.code === 'KeyT') cycleTimeOfDay();
  else if (state === 'flying' && e.code === 'KeyG') cycleWeather();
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

// ---- touch controls: thumbs fly the whole aeroplane ----
const isTouchDevice = matchMedia('(pointer: coarse)').matches
  || 'ontouchstart' in window;
const touchState = {
  active: isTouchDevice, stickHeld: false, pitch: 0, roll: 0,
  throttleTarget: null, brakeHeld: false,
};
if (isTouchDevice) {
  document.body.classList.add('touch');
  $('touch-hint').classList.remove('hidden');
  const stickEl = $('touch-stick');
  const knobEl = $('touch-stick-knob');
  const thrEl = $('touch-throttle');
  let stickPointer = null;
  let throttlePointer = null;
  const moveStick = (e) => {
    const rect = stickEl.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const v = stickVector(dx, dy, rect.width / 2);
    touchState.pitch = v.pitch;
    touchState.roll = v.roll;
    const clampPx = rect.width / 2 - 30;
    knobEl.style.transform = `translate(${
      clamp(dx, -clampPx, clampPx)}px, ${clamp(dy, -clampPx, clampPx)}px)`;
  };
  const endStick = () => {
    stickPointer = null;
    touchState.stickHeld = false;
    touchState.pitch = 0;
    touchState.roll = 0;
    knobEl.style.transform = '';
  };
  stickEl.addEventListener('pointerdown', (e) => {
    stickPointer = e.pointerId;
    touchState.stickHeld = true;
    stickEl.setPointerCapture(e.pointerId);
    moveStick(e);
    e.preventDefault();
  });
  stickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickPointer) moveStick(e);
  });
  stickEl.addEventListener('pointerup', endStick);
  stickEl.addEventListener('pointercancel', endStick);
  const moveThrottle = (e) => {
    const rect = thrEl.getBoundingClientRect();
    const value = throttleFromSlider(
      e.clientY, rect.top + 17, rect.height - 34);
    touchState.throttleTarget = value;
    $('touch-throttle-fill').style.height = `${value * 100}%`;
    $('touch-throttle-knob').style.bottom =
      `calc(${value * 100}% - ${value * 34}px)`;
  };
  thrEl.addEventListener('pointerdown', (e) => {
    throttlePointer = e.pointerId;
    thrEl.setPointerCapture(e.pointerId);
    moveThrottle(e);
    e.preventDefault();
  });
  thrEl.addEventListener('pointermove', (e) => {
    if (e.pointerId === throttlePointer) moveThrottle(e);
  });
  const endThrottle = () => { throttlePointer = null; };
  thrEl.addEventListener('pointerup', endThrottle);
  thrEl.addEventListener('pointercancel', endThrottle);
  const tapKey = (id, code) => {
    $(id).addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dispatchEvent(new KeyboardEvent('keydown', { code }));
    });
  };
  tapKey('touch-flaps', 'KeyF');
  tapKey('touch-drop', 'KeyX');
  tapKey('touch-camera', 'KeyC');
  tapKey('touch-pause', 'KeyP');
  const brakeEl = $('touch-brake');
  brakeEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    touchState.brakeHeld = true;
    brakeEl.classList.add('on');
  });
  const endBrake = () => {
    touchState.brakeHeld = false;
    brakeEl.classList.remove('on');
  };
  brakeEl.addEventListener('pointerup', endBrake);
  brakeEl.addEventListener('pointercancel', endBrake);
  brakeEl.addEventListener('pointerleave', endBrake);
}
addEventListener('mousemove', (e) => {
  mouseSteer.x = clamp((e.clientX / innerWidth - 0.5) * 2.4, -1, 1);
  mouseSteer.y = clamp((0.5 - e.clientY / innerHeight) * 2.4, -1, 1);
  mouseSteer.active = Math.abs(mouseSteer.x) > 0.14 || Math.abs(mouseSteer.y) > 0.14;
  if (photo.active) {
    photo.steer((e.clientX / innerWidth - 0.5) * 2,
      (e.clientY / innerHeight - 0.5) * 2);
    $('photo-hint').textContent = photo.hint();
  }
});
addEventListener('wheel', (e) => {
  if (photo.active) photo.dolly(e.deltaY);
}, { passive: true });

// Photo mode freezes the flight and hides every instrument; the
// plane hangs in the light while the pilot composes the shot.
function enterPhotoMode() {
  photo.enter(flight.yaw);
  $('hud').classList.add('hidden');
  $('photo-hint').textContent = photo.hint();
  $('photo-hint').classList.remove('hidden');
  sound.stopFlight();
  sound.setRain(0);
}
function exitPhotoMode() {
  photo.exit();
  $('photo-hint').classList.add('hidden');
  if (state === 'flying') $('hud').classList.remove('hidden');
  sound.ensureStarted();
}

// T cycles the light. In free flight it is the whole point; on a
// contract it still works, because a courier may admire a sunset.
function cycleTimeOfDay() {
  const order = ['dawn', 'midday', 'dusk', 'night'];
  paletteName = freeSession
    ? freeSession.cycleTime()
    : order[(order.indexOf(paletteName) + 1) % order.length];
  palette = PALETTES[paletteName];
  hud.showToast(`${TIME_LABELS[paletteName]} over the Ember Isles`, 1.8);
  sound.click();
  if (paletteName === 'night') {
    radio('night', {}, { cooldown: 90 });
  }
}

// G stirs the front: clear, breeze, showers, storm, sea fog.
function cycleWeather() {
  const name = weather.cycle();
  hud.showToast(`Weather turning: ${weather.state.label}`, 1.8);
  sound.click();
  radio('weather',
    { spoken: weather.describe(currentMission().wind).spoken },
    { cooldown: 20, priority: PRIORITY.WARNING });
  return name;
}
addEventListener('pointerdown', () => sound.ensureStarted());
addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'flying') pauseGame();
});

function readInput() {
  const pitchKeys = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
  const rollKeys = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  return mergeTouchInput({
    pitch: clamp(pitchKeys + (mouseSteer.active ? mouseSteer.y : 0), -1, 1),
    roll: clamp(rollKeys + (mouseSteer.active ? mouseSteer.x : 0), -1, 1),
    rudder: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    throttleDelta: ((keys.has('KeyW') || keys.has('ShiftLeft') ? 1 : 0)
      - (keys.has('KeyS') || keys.has('ControlLeft') ? 1 : 0)) * 0.62,
    brake: keys.has('KeyB') || keys.has('Space'),
  }, touchState);
}

// Throw the mailbag out: it keeps the plane's velocity, then gravity and
// drag take it. Lead the circle — the bag drifts with the wind.
function dropMailbag() {
  if (!currentMission().dropZone) {
    hud.showToast('No bag aboard in free flight', 1.2);
    return;
  }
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
  hud.showToast(currentMission().rescue
    ? 'Medical bag away — right alongside her, courier'
    : `Mailbag away — ${currentMission().dropZone.name} below`, 1.8);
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
$('free-button').addEventListener('click', () => { sound.ensureStarted(); startFreeFlight(); });
$('guide-button').addEventListener('click', () => {
  sound.ensureStarted();
  sound.click();
  $('guide-screen').classList.remove('hidden');
  $('guide-card').scrollTop = 0;
});
$('guide-close').addEventListener('click', () => {
  sound.click();
  $('guide-screen').classList.add('hidden');
});
$('guide-screen').addEventListener('click', (e) => {
  if (e.target === $('guide-screen')) {
    $('guide-screen').classList.add('hidden');
  }
});
$('resume-button').addEventListener('click', resumeGame);
$('restart-button').addEventListener('click',
  () => (freeSession ? startFreeFlight() : startMission(missionIndex)));
$('quit-button').addEventListener('click', showTitle);
$('retry-button').addEventListener('click',
  () => (freeSession ? startFreeFlight() : startMission(missionIndex)));
$('menu-button').addEventListener('click', showTitle);
$('next-button').addEventListener('click', () => startMission(Math.min(MISSIONS.length - 1, missionIndex + 1)));

// ---- flight events -> sound, toasts, particles ----
function handleEvents(events) {
  for (const event of events) {
    if (event === 'takeoff') { sound.takeoff(); hud.showToast('Airborne — climb to the first ring', 1.8); }
    else if (event === 'touchdown' || event === 'greased-landing'
      || event === 'hard-landing') {
      touchdownAt = elapsed;
      touchdownSink = flight.touchdown ? flight.touchdown.sink : 2;
      if (event === 'hard-landing') sound.hardLanding();
      else sound.touchdown(event === 'greased-landing', touchdownSink);
      if (event === 'greased-landing') hud.showToast('Greased it on', 1.6);
    }
    if (event === 'hard-landing') {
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
  const mission = currentMission();
  // The front evolves whether the pilot watches it or not; lightning
  // flashes the sky now and the thunder rolls in seconds later.
  for (const event of weather.update(dt)) {
    if (event === 'thunder') sound.thunder();
  }
  sound.setRain(weather.state.rain);
  const wind = weather.windAt(mission.wind, elapsed);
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
  lastInput = input;
  // Control surfaces ease toward the pilot's hands, never snap.
  const ease = 1 - Math.exp(-dt * 11);
  for (const axis of ['pitch', 'roll', 'rudder']) {
    surfaceDeflection[axis] += (input[axis] - surfaceDeflection[axis]) * ease;
  }
  // Sub-step for stable ground contact at low frame rates.
  const steps = Math.max(1, Math.ceil(dt / (1 / 90)));
  const sub = dt / steps;
  let events = [];
  for (let i = 0; i < steps; i++) events = events.concat(flight.step(sub, input, { wind, lift }));
  handleEvents(events.filter((e) => e !== 'stall' && e !== 'rough-ground'));
  run.time += dt;
  if (!flight.onGround) servicedThisStop = false;

  // Free flight: landmark card, logbook, exploration score.
  if (freeSession) {
    const visited = freeSession.update(dt, flight);
    run.score = freeSession.card.score;
    run.combo = freeSession.card.visitedCount;
    if (visited) {
      sound.landmark();
      hud.showToast(
        `★ ${visited.name} +${visited.points} — ${visited.blurb}`, 2.8);
      particles.burst(flight.pos, 30, 11, 0.9, 1.4, [1, 0.85, 0.4]);
      popupAt(visited.pos, `★ +${visited.points}`, true);
      hud.pulseCombo();
      if (freeSession.card.complete) {
        radio('freeFlight', { landmarksLeft: 0 },
          { priority: PRIORITY.ROUTINE, cooldown: 30 });
      }
    }
  }

  // Rescue: track the beacon, pip faster as it strengthens, and
  // let the tower relay bearings while the boat is still unseen.
  if (rescueBoat) {
    rescueSignal = rescueBoat.signalAt(
      flight.pos, run.time, weather.state.rain);
    beaconPipTimer -= dt;
    if (!flight.onGround && beaconPipTimer <= 0) {
      beaconPipTimer = 2.4 - rescueSignal.signal * 1.7;
      sound.beaconPip(rescueSignal.signal);
    }
    if (rescueBoat.found && !radioFlags.rescueFound) {
      radioFlags.rescueFound = true;
      hud.showToast('The Maren in sight — orange flare at her stern', 2.6);
      radio('rescue', {
        bearing: rescueSignal.bearing,
        signal: rescueSignal.label,
        drift: 'east with the storm',
      }, { priority: PRIORITY.WARNING, cooldown: 60 });
    }
  }
  stepAtc(dt);

  // Ring passing.
  const ringEvent = run.checkRing(prev, flight.pos);
  if (ringEvent && ringEvent.type === 'ring') {
    sound.ringChime(run.combo - 1, ringEvent.accuracy > 0.82);
    hud.showToast(ringEvent.accuracy > 0.82
      ? `Dead centre +${ringEvent.points}`
      : `Ring +${ringEvent.points} · combo ×${run.comboMultiplier().toFixed(2)}`, 1.5);
    const ringPos = mission.rings[run.ringIndex - 1].pos;
    particles.burst(ringPos, 34, 13, 0.85, 1.5, [1, 0.8, 0.36]);
    popupAt(ringPos, `+${ringEvent.points}`,
      ringEvent.accuracy > 0.82);
    hud.pulseCombo();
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
      if (mission.rescue && rescueBoat) {
        const boat = rescueBoat.posAt(run.time);
        const dist = Math.hypot(mailbag.pos.x - boat.x, mailbag.pos.z - boat.z);
        const result = run.scoreRescueDrop(dist);
        sound.dropThud(result.points > 0);
        hud.showToast(result.points > 0
          ? `${RescueBoat.dropVerdict(dist)} +${result.points}`
          : RescueBoat.dropVerdict(dist), 3);
        radio('rescue', {
          bearing: rescueSignal ? rescueSignal.bearing : 0,
          signal: rescueSignal ? rescueSignal.label : 'faint',
          drift: 'east with the storm',
        }, { priority: PRIORITY.WARNING, cooldown: 45 });
      } else {
        const dz = mission.dropZone;
        const dist = Math.hypot(mailbag.pos.x - dz.x, mailbag.pos.z - dz.z);
        const result = run.scoreDrop(dist);
        sound.dropThud(result.points > 0);
        hud.showToast(result.points > 0
          ? `Mailbag ${dist.toFixed(0)} m from the circle +${result.points}`
          : `Mailbag ${dist.toFixed(0)} m wide — no bonus`, 2.4);
      }
      particles.burst(mailbag.pos, 22, 7, 0.8, 1.4, [0.85, 0.78, 0.6]);
      if (run.drop && run.drop.points > 0) {
        popupAt(mailbag.pos, `+${run.drop.points}`, run.drop.points > 900);
        hud.pulseCombo();
      }
      mailbag = null;
    }
  }

  // Tower radio milestones, through the queue with real context.
  if (flight.airborneOnce && !flight.onGround && !mission.freeFlight) {
    radio(paletteName === 'night' ? 'night' : 'airborne', {
      time: formatTime(run.time),
      windNote: `Wind ${weather.describe(mission.wind).windKnots} knots.`,
      hazard: mission.rescue ? 'storm cells east of the volcano'
        : 'gulls over the harbour',
    }, { once: true, cooldown: 9999 });
  }
  if (!mission.freeFlight
    && run.ringIndex === Math.ceil(mission.rings.length / 2)) {
    radio('halfway',
      { ringsLeft: mission.rings.length - run.ringIndex },
      { once: true, cooldown: 9999 });
  }
  if (!mission.freeFlight && run.ringsDone && !flight.onGround
    && (!mission.rescue || run.drop)) {
    radio('final', {
      field: AIRFIELDS[mission.destination].name,
      windKnots: weather.describe(mission.wind).windKnots,
    }, { once: true, cooldown: 9999 });
  }
  if (mission.rescue && rescueSignal && !rescueBoat.found
    && run.ringIndex >= 2) {
    radio('rescue', {
      bearing: rescueSignal.bearing,
      signal: rescueSignal.label,
      drift: 'east with the storm',
    }, { cooldown: 75 });
  }
  if (flight.fuel < 18 && flight.fuel > 0 && !mission.freeFlight) {
    radio('fuel', {}, {
      priority: PRIORITY.WARNING, cooldown: 70,
    });
  }

  // Stall / low-fuel beeper.
  warningBeepTimer -= dt;
  if ((flight.stalled || flight.fuel < 12) && warningBeepTimer <= 0) {
    sound.warningBeep();
    warningBeepTimer = flight.stalled ? 0.55 : 1.4;
  }

  // Exhaust, wingtip vapour, ground spray, storm rain. Slamming
  // the throttle open coughs a proper puff of rich-mixture smoke.
  const basis = flight.basis();
  if (flight.throttle > 0.82 && exhaustPuffArmed) {
    exhaustPuffArmed = false;
    const puffPos = vAdd(flight.pos,
      vAdd(vScale(basis.fwd, -4.6), vScale(basis.up, -0.9)));
    particles.burst(puffPos, 16, 5, 1.1, 1.3, [0.36, 0.34, 0.36]);
  } else if (flight.throttle < 0.45) {
    exhaustPuffArmed = true;
  }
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
  if (weather.state.rain > 0.05 && !flight.onGround) {
    const drops = Math.round(2 + weather.state.rain * 11);
    for (let i = 0; i < drops; i++) {
      const around = vAdd(cameraPos, v3((Math.random() - 0.5) * 90,
        Math.random() * 46, (Math.random() - 0.5) * 90));
      particles.spawn(around, vAdd(wind, v3(0, -38, 0)), 0.55, 0.32, [0.75, 0.85, 0.95], 0);
    }
  }

  const acceleration = accelTracker.update(flight.speed, dt);
  flight.acceleration = acceleration;
  sound.updateFlight(
    flight.throttle, flight.speed, flight.engineOn,
    engineLoad(flight.throttle, flight.gForce, flight.vel.y),
    windLevel(flight.speed, flight.stalled));
  hud.setVignette(flight.onGround ? 0 : vignetteOpacity(flight.gForce));

  // The coach: next one thing, exactly when it matters.
  const dropTarget = mission.rescue && rescueBoat
    ? rescueBoat.posAt(run.time) : mission.dropZone;
  const coachStep = coach.update({
    onGround: flight.onGround,
    airborneOnce: flight.airborneOnce,
    throttle: flight.throttle,
    speedKnots: flight.speedKnots,
    pitch: flight.pitch,
    roll: flight.roll,
    ringIndex: run.ringIndex,
    ringsTotal: mission.rings.length,
    ringsDone: run.ringsDone,
    dropReady: !!mission.dropZone && !run.drop && !mailbag,
    dropDistance: dropTarget
      ? Math.hypot(flight.pos.x - dropTarget.x,
        flight.pos.z - dropTarget.z) : null,
    targetDistance: run.nextRing
      ? vDist(flight.pos, run.nextRing.pos) : null,
    heightAboveGround: flight.pos.y
      - Math.max(terrainHeight(flight.pos.x, flight.pos.z), 0),
    freeFlight: !!mission.freeFlight,
    time: elapsed,
  });
  hud.showCoach(isTouchDevice ? coachForTouch(coachStep) : coachStep);

  // Contract completion / stranded checks. Free flight never ends
  // on a landing: a full stop on a strip is a fuel and repair stop.
  if (flight.crashed && crashTimer > 0) {
    crashTimer -= dt;
    if (crashTimer <= 0 && !resultShown) showResult(true);
  } else if (!flight.crashed && flight.onGround && flight.airborneOnce
    && flight.speed < 3.2) {
    if (mission.freeFlight && freeSession) {
      if (!servicedThisStop && flight.touchdown
        && flight.touchdown.field) {
        servicedThisStop = true;
        const serviced = freeSession.serviceStop(flight);
        hud.showToast(serviced
          ? 'Fuelled and patched — the isles are still yours'
          : 'Down safe. Take off again whenever you like', 2.4);
        sound.touchdown(true);
      }
    } else if (run.ringsDone && flight.touchdown) {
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
  if (photo.active) {
    photo.update(dt);
    const floor = Math.max(
      terrainHeight(flight.pos.x, flight.pos.z), 0) + 3.5;
    const frame = photo.frame(flight.pos, flight.yaw, floor);
    cameraPos = frame.eye;
    cameraTarget = frame.target;
    return;
  }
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
    // The pilot's head rides the airframe: buffet, turbulence and
    // the touchdown thump all arrive here, scaled down a touch.
    const headShake = SHOT ? 0 : shakeAmplitude({
      buffet: flight.buffet,
      turbulence: flight.onGround ? 0 : weather.shake(),
      speed: flight.speed,
      onGround: flight.onGround,
      groundSpeed: flight.speed,
      touchdownImpulse: touchdownImpulse(
        touchdownSink, elapsed - touchdownAt),
    }) * 0.16;
    const jitter = headShake > 0.004
      ? v3((Math.random() - 0.5) * headShake,
        (Math.random() - 0.5) * headShake, 0) : v3();
    cameraPos = vAdd(flight.pos,
      vAdd(vScale(basis.up, 2.35), vScale(basis.fwd, 3.7)));
    cameraTarget = vAdd(cameraPos,
      vAdd(vScale(basis.fwd, 120),
        vAdd(vScale(basis.up, -5.5), jitter)));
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
  const shake = shakeAmplitude({
    buffet: flight.buffet,
    turbulence: flight.onGround ? 0 : weather.shake(),
    speed: flight.speed,
    onGround: flight.onGround,
    groundSpeed: flight.speed,
    touchdownImpulse: touchdownImpulse(
      touchdownSink, elapsed - touchdownAt),
  }) + (crashTimer > 0 ? 0.8 : 0);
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
  const mission = currentMission();
  const landmark = freeSession
    ? freeSession.card.nearest(flight.pos) : null;
  const target = run.nextRing ? run.nextRing.pos
    : mission.rescue && rescueBoat && !run.drop
      ? rescueBoat.posAt(run.time)
      : landmark ? landmark.landmark.pos
        : runwayPoint(AIRFIELDS[mission.destination], 0, 0,
          AIRFIELDS[mission.destination].elev + 8);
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
  const kick = SHOT || photo.active ? 0
    : fovKick(flight.speed, flight.pitch, flight.acceleration || 0);
  const fov = photo.active ? 52
    : cameraMode === 'cockpit' ? 68 + kick * 0.55 : 60 + kick;
  const proj = matPerspective(fov, renderer.aspect, 0.5, 17000);
  const up = cameraMode === 'cockpit' && !photo.active
    ? flight.basis().up : v3(0, 1, 0);
  const view = matLookAt(cameraPos, cameraTarget, up);
  const viewProj = matMultiply(proj, view);
  lastViewProj = viewProj;
  const time = SHOT ? 14.25 : elapsed;
  // Weather folds into the palette every frame: fog, greying cloud
  // light, and the lightning flash all arrive through here.
  const livePalette = weather.applyToPalette(palette);
  renderer.beginFrame(viewProj, cameraPos, livePalette, time);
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
    (palette.night ? 0.5 : 0.94)
    * (0.35 + weather.state.cloudCover * 0.65));

  // Windsocks point downwind and droop in light air, following the
  // live veering wind rather than the briefed one.
  const mission = currentMission();
  const liveWind = weather.windAt(mission.wind, time);
  const windHeading = headingOf(liveWind);
  const droop = clamp(26 - vLen(liveWind) * 2.6, 2, 24);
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

  // PAPI rows and REIL strobes at both ends of both strips. Lamp
  // colours come from the pilot's actual eye angle, so the world
  // and the HUD indicator always agree.
  const reil = reilBrightness(time);
  for (const field of Object.values(AIRFIELDS)) {
    for (const end of bothEnds(field)) {
      const aimDist = Math.hypot(
        flight.pos.x - end.aim.x, flight.pos.z - end.aim.z);
      const eyeAngle = Math.atan2(
        Math.max(flight.pos.y - field.elev, 0), Math.max(aimDist, 12))
        / DEG;
      const thresholds = [3.50, 3.17, 2.83, 2.50];
      end.lampPositions.forEach((lampPos, i) => {
        const white = eyeAngle >= thresholds[i];
        renderer.draw(white ? meshes.lampWhite : meshes.lampRed,
          matMultiply(matFromPose(lampPos, end.heading, 0, 0),
            matScale(1.35, 1.35, 1.35)),
          MODE.EMISSIVE);
      });
      end.reilPositions.forEach((lampPos, i) => {
        const bright = i === 0 ? reil.left : reil.right;
        const scale = 0.7 + bright * 2.3;
        renderer.draw(meshes.lampWhite,
          matMultiply(matFromPose(lampPos, end.heading, 0, 0),
            matScale(scale, scale, scale)),
          MODE.EMISSIVE, 0.35 + bright * 0.65);
      });
    }
  }

  // Neighbouring traffic on their circuits, nav lamps and all.
  for (const plane of allTraffic(time)) {
    const pose = matFromPose(plane.pos, plane.heading, plane.pitch,
      plane.roll);
    const scaled = matMultiply(pose, matScale(0.92, 0.92, 0.92));
    renderer.draw(meshes.plane, scaled, MODE.LIT);
    renderer.draw(meshes.navLights, scaled, MODE.EMISSIVE, 0.8);
    renderer.draw(meshes.propBlur, scaled, MODE.GHOST, 0.13);
  }

  // The Maren, rolling in the swell with her flare burning, and a
  // beacon pillar so a searching pilot can pick her out of the rain.
  if (rescueBoat) {
    const boatPose = rescueBoat.poseAt(run.time);
    renderer.draw(meshes.boat,
      matFromPose(boatPose.pos, boatPose.yaw, boatPose.pitch,
        boatPose.roll),
      MODE.LIT);
    const flarePos = v3(boatPose.pos.x, boatPose.pos.y + 8.5,
      boatPose.pos.z);
    const flareScale = 1.4 + Math.sin(time * 7.3) * 0.35;
    renderer.draw(meshes.flare,
      matMultiply(matFromPose(flarePos, 0, 0, 0),
        matScale(flareScale, flareScale, flareScale)),
      MODE.EMISSIVE);
    renderer.draw(meshes.beacon,
      matFromPose(v3(boatPose.pos.x, boatPose.pos.y + 120,
        boatPose.pos.z), 0, 0, 0),
      MODE.GHOST, 0.05 + Math.sin(time * 3.1) * 0.02);
    if (!SHOT && Math.random() < 0.5) {
      particles.spawn(flarePos, v3(2.5, 6.5, 1.5), 1.5, 1.1,
        [1, 0.62, 0.28], 2.4);
    }
  }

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

  // Mail-drop circle on the village green, pulsing until the bag is
  // away. On the rescue contract the circle rides with the boat.
  if (!run.drop && mission.dropZone && state !== 'title') {
    const dz = mission.rescue && rescueBoat
      ? rescueBoat.posAt(run.time) : mission.dropZone;
    const gy = Math.max(terrainHeight(dz.x, dz.z), 0) + 1.6;
    const pulse = 1 + Math.sin(time * 3.4) * 0.05;
    renderer.draw(meshes.dropRing,
      matMultiply(matFromPose(v3(dz.x, gy, dz.z), 0, 90, 0), matScale(pulse, pulse, pulse)),
      MODE.EMISSIVE, 0.92);
  }
  // Free-flight landmark beacons: a soft pillar over the nearest
  // unvisited place, so exploration has a thread to follow.
  if (freeSession && state === 'flying') {
    const near = freeSession.card.nearest(flight.pos);
    if (near) {
      const p = near.landmark.pos;
      renderer.draw(meshes.beacon,
        matFromPose(v3(p.x, p.y + 130, p.z), 0, 0, 0),
        MODE.GHOST, 0.055 + Math.sin(time * 2.6) * 0.02);
    }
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
  // Control surfaces follow the pilot's hands: ailerons oppose,
  // elevator and rudder track pitch and yaw input.
  const surf = surfaceDeflection;
  const hinge = (x, y, z, rot) => matMultiply(planePose,
    matMultiply(matTranslate(x, y, z), rot));
  renderer.draw(meshes.aileronR,
    hinge(0, 1.12, 0.55, matRotateX(-surf.roll * 0.42)), MODE.LIT);
  renderer.draw(meshes.aileronL,
    hinge(0, 1.12, 0.55, matRotateX(surf.roll * 0.42)), MODE.LIT);
  renderer.draw(meshes.elevator,
    hinge(0, 0.42, 5.95, matRotateX(surf.pitch * 0.45)), MODE.LIT);
  renderer.draw(meshes.rudder,
    hinge(0, 0.45, 5.75, matRotateY(surf.rudder * 0.5)), MODE.LIT);
  propAngle = (propAngle + dt * (4 + flight.throttle * 95)) % (Math.PI * 2);
  if (cameraMode !== 'cockpit') {
    renderer.draw(meshes.prop,
      matMultiply(planePose, matRotateZ(propAngle)), MODE.LIT);
  }
  if (flight.throttle > 0.22 || flight.speed > 24) {
    renderer.draw(meshes.propBlur, planePose, MODE.GHOST,
      cameraMode === 'cockpit' ? 0.07
        : 0.10 + flight.throttle * 0.16
          + clamp(flight.speed / 900, 0, 0.07));
  }
  const strobe = (time % 1.15) < 0.09 ? 1 : 0.55;
  renderer.draw(meshes.navLights, planePose, MODE.EMISSIVE, strobe);
  // Landing light after dark (and at dusk).
  if (palette.night || paletteName === 'dusk') {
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
  } else if (name === 'rescue') {
    // Storm Rescue: low over the Maren in rain and failing light,
    // beacon pillar up, medical bag still aboard.
    setupMission(4);
    run.ringIndex = 3; run.score = 5210; run.combo = 3; run.time = 238;
    weather.setPreset('storm');
    weather.update(30);
    const boat = rescueBoat.posAt(run.time);
    rescueSignal = rescueBoat.signalAt(
      v3(boat.x - 300, 96, boat.z + 220), run.time, 0.9);
    flight.placeAt(v3(boat.x - 300, 96, boat.z + 220), 54, -2, -14, 54);
    flight.fuel = 64; flight.throttle = 0.62;
    cameraMode = 'chase';
  } else if (name === 'free') {
    // Free flight at dusk over the lighthouse, landmark card open.
    setupFreeFlight();
    paletteName = 'dusk';
    palette = PALETTES.dusk;
    freeSession.timeOfDay = 'dusk';
    freeSession.card.visited.add('ember-village');
    freeSession.card.visited.add('turbines');
    freeSession.card.score = 850;
    run.score = 850; run.combo = 2; run.time = 402;
    flight.placeAt(v3(-1980, 210, -1380), 318, 1, -22, 58);
    flight.fuel = 78; flight.throttle = 0.66;
    cameraMode = 'chase';
  } else { // rings: midday over the volcano
    setupMission(1);
    run.ringIndex = 5; run.score = 4720; run.combo = 6; run.time = 214;
    flight.placeAt(v3(151, 456, -436), 152, 2, 29, 68);
    flight.fuel = 58; flight.throttle = 0.74;
    cameraMode = 'chase';
  }
  const target = run.nextRing ? vDist(flight.pos, run.nextRing.pos) : 900;
  hud.update(0.016, flight, run, target, {
    weather: weather.describe(currentMission().wind),
    timeLabel: TIME_LABELS[paletteName],
    landmarkCard: freeSession ? freeSession.card : null,
    nearestLandmark: freeSession
      ? freeSession.card.nearest(flight.pos) : null,
    rescue: rescueSignal,
    boatPos: rescueBoat ? rescueBoat.posAt(run.time) : null,
    traffic: allTraffic(14.25),
  });
}

// ---- main loop ----
let lastStamp = performance.now();
function frame(stamp) {
  requestAnimationFrame(frame);
  const dt = clamp((stamp - lastStamp) / 1000, 0, 0.05);
  lastStamp = stamp;
  if (state !== 'paused' && !SHOT && !photo.active) elapsed += dt;
  if (isTouchDevice) {
    $('touch-ui').classList.toggle('hidden',
      state !== 'flying' || photo.active);
    $('touch-hint').classList.toggle('hidden', state !== 'flying');
    $('touch-flaps').classList.toggle('on', !!flight.flaps);
  }
  if (state === 'flying' && !photo.active) {
    stepFlight(dt);
    const mission = currentMission();
    const landmark = freeSession
      ? freeSession.card.nearest(flight.pos) : null;
    const target = run.nextRing ? vDist(flight.pos, run.nextRing.pos)
      : mission.rescue && rescueBoat && !run.drop
        ? vDist(flight.pos, rescueBoat.posAt(run.time))
        : landmark ? landmark.distance
          : vDist(flight.pos,
            v3(AIRFIELDS[mission.destination].cx, flight.pos.y,
              AIRFIELDS[mission.destination].cz));
    hud.update(dt, flight, run, target, {
      weather: weather.describe(mission.wind),
      timeLabel: TIME_LABELS[paletteName],
      landmarkCard: freeSession ? freeSession.card : null,
      nearestLandmark: landmark,
      logbook: freeSession ? freeSession.logbookLine() : null,
      rescue: rescueSignal,
      boatPos: rescueBoat ? rescueBoat.posAt(run.time) : null,
      traffic: allTraffic(elapsed),
    });
    hud.drawRainGlass(
      cameraMode === 'cockpit' ? weather.state.rain : 0,
      flight.speed, dt);
  } else {
    hud.drawRainGlass(0, 0, 0);
    if (state !== 'flying') hud.showCoach(null);
  }
  render(SHOT ? 0.016 : dt);
}

setupMission(0);
if (SHOT) stageShot(SHOT);
else showTitle();
window.__dawnCourier = {
  flight,
  get run() { return run; },
  get state() { return state; },
  get mission() { return currentMission(); },
  get weather() { return weather; },
  get freeSession() { return freeSession; },
  get rescueBoat() { return rescueBoat; },
  MISSIONS,
  startFreeFlight,
  startMission,
};
requestAnimationFrame(frame);
