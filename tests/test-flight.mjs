// Headless playtest of the pure flight model and contract scoring.
// Run: node tests/test-flight.mjs
import assert from 'node:assert';
import { FlightModel } from '../game/src/flight.js';
import { MISSIONS, ContractRun } from '../game/src/missions.js';
import { terrainHeight, AIRFIELDS, onRunway, thermalLift, PALETTES } from '../game/src/world.js';
import { v3, angleDelta, clamp } from '../game/src/math3d.js';
import { WeatherSystem, WEATHER_PRESETS } from '../game/src/weather.js';
import { AtcQueue, PRIORITY, trafficCall, routeDeviation } from '../game/src/atc.js';
import { papiLamps, papiVerdict, approachEnd, evaluateApproach, bestApproach, reilBrightness } from '../game/src/approach.js';
import { LandmarkCard, FreeFlightSession, nextTimeOfDay, LANDMARKS } from '../game/src/freeflight.js';
import { RescueBoat } from '../game/src/rescue.js';
import { allTraffic, nearestTraffic } from '../game/src/traffic.js';
import { PhotoCamera, orbitShellOk } from '../game/src/photomode.js';
import { FREE_FLIGHT } from '../game/src/missions.js';
import { Coach } from '../game/src/coach.js';
import {
  shakeAmplitude, touchdownImpulse, vignetteOpacity, fovKick,
  AccelerationTracker, engineLoad, windLevel,
} from '../game/src/feel.js';
import {
  stickVector, throttleFromSlider, sliderYForThrottle,
  mergeTouchInput, coachForTouch,
} from '../game/src/touch.js';

const idle = { pitch: 0, roll: 0, rudder: 0, throttleDelta: 0, brake: false };
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

check('airfields sit on graded flat ground', () => {
  for (const field of Object.values(AIRFIELDS)) {
    assert(Math.abs(terrainHeight(field.cx, field.cz) - field.elev) < 2.5);
    assert(onRunway(field, field.cx, field.cz));
  }
});

check('full throttle take-off roll lifts off', () => {
  const f = new FlightModel();
  let airborne = false;
  for (let t = 0; t < 40 && !airborne; t += 1 / 60) {
    const input = { ...idle, throttleDelta: 0.62, pitch: f.speed > 27 ? 0.8 : 0 };
    const events = f.step(1 / 60, input, { wind: v3() });
    if (events.includes('takeoff')) airborne = true;
  }
  assert(airborne && !f.onGround && f.speed > 24, `speed ${f.speed}`);
});

check('banked turn changes heading and stall drops the nose', () => {
  const f = new FlightModel();
  f.placeAt(v3(0, 400, 0), 0, 0, 0, 62);
  f.throttle = 0.75;
  const startHeading = f.heading;
  for (let t = 0; t < 6; t += 1 / 60) {
    f.step(1 / 60, { ...idle, roll: 0.85 }, { wind: v3() });
  }
  assert(angleDelta(f.heading, startHeading) > 28, `heading ${f.heading}`);
  const slow = new FlightModel();
  slow.placeAt(v3(0, 400, 0), 0, 14, 0, 17);
  slow.throttle = 0;
  let stalled = false;
  for (let t = 0; t < 3; t += 1 / 60) {
    if (slow.step(1 / 60, idle, { wind: v3() }).includes('stall')) stalled = true;
  }
  assert(stalled && slow.pitch < 6, `pitch ${slow.pitch}`);
});

check('ring pass scores by accuracy and builds combo', () => {
  const run = new ContractRun(MISSIONS[0]);
  const ring = run.nextRing;
  const before = v3(ring.pos.x, ring.pos.y, ring.pos.z + 60);
  const after = v3(ring.pos.x, ring.pos.y, ring.pos.z - 60);
  const event = run.checkRing(before, after);
  assert(event && event.type === 'ring' && event.accuracy > 0.95);
  assert(run.score >= 950 && run.combo === 1 && run.ringIndex === 1);
});

check('autopilot flies the dawn route through every ring', () => {
  const mission = MISSIONS[0];
  const f = new FlightModel();
  f.reset(AIRFIELDS[mission.start]);
  f.fuel = mission.fuel;
  const run = new ContractRun(mission);
  let prev = { ...f.pos };
  for (let t = 0; t < 420 && !run.ringsDone && !f.crashed; t += 1 / 60) {
    const target = run.nextRing.pos;
    const wantHeading = f.headingTo(target);
    const headingError = angleDelta(wantHeading, f.heading);
    const dist = Math.hypot(target.x - f.pos.x, target.z - f.pos.z);
    let wantPitch = clamp(Math.atan2(target.y - f.pos.y, Math.max(dist, 60)) * 57.3, -14, 16);
    const clearance = f.pos.y - Math.max(terrainHeight(f.pos.x, f.pos.z), 0);
    if (!f.onGround && clearance < 58) wantPitch = Math.max(wantPitch, 11);
    const desiredRoll = clamp(headingError * 2.1, -50, 50);
    const input = {
      pitch: f.onGround ? (f.speed > 27 ? 0.85 : 0)
        : clamp((wantPitch - f.pitch) / 9, -1, 1),
      roll: clamp((desiredRoll - f.roll) / 26, -1, 1),
      rudder: 0,
      throttleDelta: f.speed < 57 ? 0.62 : f.speed > 67 ? -0.62 : 0,
      brake: false,
    };
    f.step(1 / 60, input, { wind: mission.wind });
    run.checkRing(prev, f.pos);
    prev = { ...f.pos };
    run.time += 1 / 60;
  }
  assert(!f.crashed, f.crashed || '');
  assert(run.ringsDone, `only ${run.ringIndex}/${mission.rings.length} rings in ${run.time.toFixed(0)}s`);
  assert(f.fuel > 25, `fuel ${f.fuel}`);
  console.log(`   autopilot: ${run.ringsHit} rings, score ${run.score}, `
    + `${run.time.toFixed(0)}s, fuel ${f.fuel.toFixed(0)}%`);
});

check('gentle touchdown grades better than a slam', () => {
  const grade = (sink) => {
    const run = new ContractRun(MISSIONS[0]);
    run.ringIndex = MISSIONS[0].rings.length;
    run.ringsHit = MISSIONS[0].rings.length;
    run.score = 5200; run.time = 240;
    const f = new FlightModel();
    f.fuel = 55; f.hull = 100;
    return run.gradeLanding({
      field: 'gull', sink, speed: 31, centreline: 3, headingError: 2,
    }, f);
  };
  assert(grade(1.1).landingPoints > grade(5.8).landingPoints + 350);
});

check('thermals lift, and only where the columns are', () => {
  assert(thermalLift(250, 400, -250) > 4, 'crater thermal should be strong');
  assert(thermalLift(250, 900, -250) === 0, 'above the top there is no lift');
  assert(thermalLift(-3000, 300, 3000) === 0, 'open sea has no thermal');
  // A gliding plane in the crater column gains height without power.
  const f = new FlightModel();
  f.placeAt(v3(250, 420, -250), 0, 0, 0, 52);
  f.throttle = 0; f.fuel = 0; f.engineOn = false;
  const startY = f.pos.y;
  for (let i = 0; i < 60 * 6; i++) {
    f.step(1 / 60, idle, { wind: v3(), lift: thermalLift(f.pos.x, f.pos.y, f.pos.z) });
  }
  assert(f.pos.y > startY - 12, `thermal glide sank to ${f.pos.y.toFixed(0)} from ${startY}`);
});

check('fragile cargo and the mailbag drop score as briefed', () => {
  const run = new ContractRun(MISSIONS[0]);
  assert(run.cargo === 100);
  assert(run.damageCargo(45) !== null && run.cargo === 55);
  const bullseye = run.scoreDrop(12);
  assert(bullseye.points > 1100, `bullseye ${bullseye.points}`);
  const run2 = new ContractRun(MISSIONS[0]);
  assert(run2.scoreDrop(400).points === 0);
  assert(run2.scoreDrop(120).points > 250);
});

check('night mail contract is complete and flyable on paper', () => {
  const night = MISSIONS[3];
  assert(night && night.palette === 'night' && PALETTES.night.night === 1);
  assert(night.rings.length === 8 && night.dropZone);
  for (const mission of MISSIONS) {
    assert(mission.dropZone, `${mission.id} needs a drop zone`);
    for (const r of mission.rings) {
      const ground = terrainHeight(r.pos.x, r.pos.z);
      assert(r.pos.y > ground + 42,
        `${mission.id} ring at ${r.pos.x},${r.pos.z} only ${(r.pos.y - ground).toFixed(0)} m over terrain`);
    }
  }
});

check('weather evolves deterministically and storms flash', () => {
  const a = new WeatherSystem('storm-run', 42);
  const b = new WeatherSystem('storm-run', 42);
  let flashes = 0;
  for (let t = 0; t < 240; t += 0.5) {
    const events = a.update(0.5);
    b.update(0.5);
    if (events.includes('lightning')) flashes++;
  }
  assert(flashes > 3, `only ${flashes} lightning strikes in 4 minutes`);
  assert(Math.abs(a.state.rain - b.state.rain) < 1e-9, 'same seed, same sky');
  assert(a.state.rain > 0.35 && a.state.visibility < 0.85);
  const calm = new WeatherSystem('dawn-mail', 7);
  calm.update(30);
  assert(calm.state.rain === 0 && calm.state.visibility > 0.9);
  const fogged = new WeatherSystem('free-flight', 3);
  fogged.setPreset('fog');
  fogged.update(30);
  const palette = fogged.applyToPalette({
    fog: [0.8, 0.85, 0.9], fogNear: 3000, fogFar: 11000,
    skyTop: [0.2, 0.4, 0.8], skyHorizon: [0.8, 0.9, 0.97],
    skyAmbient: [0.5, 0.6, 0.7], sunColor: [1, 1, 1],
  });
  assert(palette.fogFar < 5200, `fog far ${palette.fogFar}`);
  const report = a.describe(v3(-8, 0, 5));
  assert(report.windKnots > 0 && report.text.includes('kt'));
  assert(WEATHER_PRESETS.storm.lightningEvery > 0);
});

check('atc queue respects priority, gap and cooldown', () => {
  const q = new AtcQueue({ minGap: 3 });
  assert(q.enqueue('chatter', {}, { now: 0, priority: PRIORITY.CHATTER }));
  assert(q.enqueue('fuel', {}, { now: 0, priority: PRIORITY.WARNING }));
  const first = q.update(0);
  assert(first.topic === 'fuel', 'warning jumps chatter');
  assert(q.update(1) === null, 'minimum gap holds');
  const second = q.update(4);
  assert(second.topic === 'chatter');
  assert(!q.enqueue('fuel', {}, { now: 5, cooldown: 60 }),
    'cooldown refuses a repeat');
  const call = trafficCall(
    { pos: v3(0, 200, 0), heading: 0 },
    { pos: v3(300, 210, -520) });
  assert(call.clock === 1 && call.side === 'right');
  assert(routeDeviation(0, 95, 2000).severity === 'lost');
  assert(routeDeviation(0, 12, 2000).severity === 'on-route');
});

check('papi lamps read the glide slope correctly', () => {
  assert(papiVerdict(papiLamps(4.2)) === 'too-high');
  assert(papiVerdict(papiLamps(3.0)) === 'on-slope');
  assert(papiVerdict(papiLamps(2.0)) === 'too-low');
  const field = AIRFIELDS.ember;
  const end = approachEnd(field, -1); // landing south, heading 180
  assert(end.heading === 180);
  const onSlope = evaluateApproach(
    end, v3(0, field.elev + 105, -950), 180);
  assert(onSlope.relevant && onSlope.verdict === 'on-slope',
    `eye angle ${onSlope.eyeAngle}`);
  const high = evaluateApproach(
    end, v3(0, field.elev + 260, -950), 180);
  assert(high.verdict === 'too-high' && high.heightError > 80);
  const best = bestApproach(AIRFIELDS, v3(4, 122, 618), 179, 'ember');
  assert(best && best.end.field.id === 'ember');
  const reil = reilBrightness(0.04);
  assert(reil.left > 0.9 && reil.right < 0.2);
});

check('free flight landmark card and time cycle', () => {
  assert(nextTimeOfDay('dawn') === 'midday');
  assert(nextTimeOfDay('night') === 'dawn');
  assert(FREE_FLIGHT.freeFlight && FREE_FLIGHT.rings.length === 0);
  const card = new LandmarkCard();
  const lighthouse = LANDMARKS[0];
  assert(card.check(v3(lighthouse.pos.x, 900, lighthouse.pos.z), true) === null,
    'too high does not count as a visit');
  const got = card.check(
    v3(lighthouse.pos.x + 60, 220, lighthouse.pos.z), true, 100);
  assert(got && got.id === 'lighthouse' && card.score === got.points);
  assert(card.check(lighthouse.pos, true) === null, 'no double counting');
  const near = card.nearest(v3(0, 200, 1250));
  assert(near && near.distance > 0 && near.bearing >= 0);
  const session = new FreeFlightSession();
  assert(session.cycleTime() === 'midday');
  const f = new FlightModel();
  f.fuel = 22; f.hull = 61;
  assert(session.serviceStop(f) && f.fuel === 100 && f.hull === 100);
});

check('storm rescue boat drifts, signals and scores', () => {
  assert(MISSIONS.length === 5 && MISSIONS[4].rescue);
  const boat = new RescueBoat();
  const start = boat.posAt(0);
  const later = boat.posAt(360);
  assert(later.x > start.x + 220, 'storm pushes her east');
  assert(Math.hypot(later.x - start.x, later.z - start.z) < 1600,
    'but she stays in her sea room');
  const far = boat.signalAt(v3(0, 300, 1250), 60, 0.9);
  const nearPos = boat.posAt(60);
  const near = boat.signalAt(
    v3(nearPos.x - 500, 150, nearPos.z + 300), 60, 0.9);
  assert(near.signal > far.signal + 0.3);
  assert(boat.found, 'a close low pass finds her');
  assert(RescueBoat.dropPoints(30) > 1600);
  assert(RescueBoat.dropPoints(500) === 0);
  const run = new ContractRun(MISSIONS[4]);
  run.rescueBoat = boat;
  assert(run.scoreRescueDrop(45).points > 1500);
});

check('traffic flies its circuits and photo orbit stays sane', () => {
  const planes = allTraffic(120);
  assert(planes.length === 3);
  for (const plane of planes) {
    assert(plane.pos.y > 60 && plane.pos.y < 420);
    assert(Number.isFinite(plane.heading));
  }
  const moved = allTraffic(180)[0];
  assert(Math.hypot(moved.pos.x - planes[0].pos.x,
    moved.pos.z - planes[0].pos.z) > 400, 'traffic actually moves');
  assert(nearestTraffic(planes[0].pos, 120, 300) !== null);
  const camera = new PhotoCamera();
  camera.enter(90);
  camera.preset(4);
  camera.update(2);
  assert(orbitShellOk(camera, v3(0, 200, 0), 90));
  camera.steer(1, -1);
  camera.dolly(120);
  camera.update(2);
  assert(orbitShellOk(camera, v3(0, 200, 0), 90));
  assert(camera.hint().includes('Photo mode'));
});

check('coach teaches one thing at a time, then retires', () => {
  const coach = new Coach();
  const base = {
    onGround: true, airborneOnce: false, throttle: 0, speedKnots: 0,
    pitch: 0, roll: 0, ringIndex: 0, ringsTotal: 7, ringsDone: false,
    dropReady: true, dropDistance: 3000, targetDistance: 2400,
    heightAboveGround: 0, freeFlight: false, time: 0,
  };
  assert(coach.update(base).id === 'throttle');
  assert(coach.update({ ...base, throttle: 1, speedKnots: 58, time: 4 }).id
    === 'rotate');
  assert(coach.update({
    ...base, onGround: false, airborneOnce: true, throttle: 0.8,
    speedKnots: 90, heightAboveGround: 120, time: 9,
  }).id === 'bank');
  assert(coach.update({
    ...base, onGround: false, airborneOnce: true, roll: 24,
    targetDistance: 700, heightAboveGround: 180, time: 14,
  }).id === 'ring');
  assert(coach.update({
    ...base, onGround: false, airborneOnce: true, ringIndex: 3,
    dropDistance: 380, heightAboveGround: 160, time: 40,
  }).id === 'drop');
  assert(coach.update({
    ...base, onGround: false, airborneOnce: true, ringIndex: 7,
    ringsDone: true, dropReady: false, heightAboveGround: 120, time: 90,
  }).id === 'land');
  coach.retire();
  assert(coach.update({ ...base, time: 120 }) === null);
  assert(new Coach(true).update(base) === null);
});

check('feel curves shake, thump, vignette and kick sanely', () => {
  const calm = shakeAmplitude({ buffet: 0, turbulence: 0, speed: 55 });
  const rough = shakeAmplitude({
    buffet: 0.8, turbulence: 0.7, speed: 105,
  });
  assert(calm < 0.05 && rough > 0.85 && rough <= 1.35);
  assert(touchdownImpulse(4.5, 0) > touchdownImpulse(1, 0) + 0.25);
  assert(touchdownImpulse(4.5, 2) === 0);
  assert(vignetteOpacity(1) === 0);
  assert(vignetteOpacity(2.4) > 0.15 && vignetteOpacity(4) <= 0.85);
  assert(fovKick(45, 4, 0) <= 0.1);
  assert(fovKick(92, -18, 3) > 6);
  const tracker = new AccelerationTracker();
  tracker.update(40, 0.016);
  let accel = 0;
  for (let i = 0; i < 90; i++) accel = tracker.update(40 + i * 0.22, 0.016);
  assert(accel > 8 && accel < 16, `accel ${accel}`);
  assert(engineLoad(0.8, 2.2, 9) > engineLoad(0.8, 1, 0));
  assert(windLevel(90, false) > windLevel(30, false) * 3);
  assert(windLevel(40, true) > windLevel(40, false));
});

check('touch stick, slider and merge fly the plane', () => {
  assert(stickVector(2, 2, 66).pitch === 0); // dead zone
  const pull = stickVector(0, 66, 66);
  assert(pull.pitch > 0.95 && Math.abs(pull.roll) < 0.01);
  const bank = stickVector(66, 0, 66);
  assert(bank.roll > 0.95 && Math.abs(bank.pitch) < 0.01);
  assert(throttleFromSlider(100, 100, 200) === 1);
  assert(throttleFromSlider(300, 100, 200) === 0);
  assert(Math.abs(throttleFromSlider(
    sliderYForThrottle(0.7, 100, 200), 100, 200) - 0.7) < 1e-9);
  const base = {
    pitch: 0, roll: 0, rudder: 0, throttleDelta: 0.5, brake: false,
  };
  const merged = mergeTouchInput(base, {
    active: true, stickHeld: true, pitch: 0.6, roll: -0.4,
    throttleTarget: 0.85, brakeHeld: true,
  });
  assert(merged.pitch === 0.6 && merged.roll === -0.4);
  assert(merged.throttleTarget === 0.85 && merged.throttleDelta === 0);
  assert(merged.brake === true);
  assert(mergeTouchInput(base, { active: false }) === base);
  const coach = coachForTouch({ id: 'throttle', key: 'W', text: 'x' });
  assert(coach.key === 'THR' && !coach.text.includes('Hold W'));
  // The slider actually moves the throttle in the flight model.
  const f = new FlightModel();
  f.reset(AIRFIELDS.ember);
  for (let i = 0; i < 90; i++) {
    f.step(1 / 60, {
      pitch: 0, roll: 0, rudder: 0, throttleDelta: 0,
      throttleTarget: 1, brake: false,
    }, { wind: { x: 0, z: 0 }, lift: 0 });
  }
  assert(f.throttle > 0.95 && f.speed > 8,
    `throttle ${f.throttle} speed ${f.speed}`);
});

console.log(`\n${passed} checks passed`);
