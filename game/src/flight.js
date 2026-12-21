// flight.js — arcade-simulation flight model: throttle, lift, stall, banked
// turns, wind, fuel, ground roll, take-off rotation and landing impacts.
// Pure logic with no DOM, so the node test-suite can fly it headlessly.

import { clamp, lerp, v3, vAdd, vScale, vLen, poseBasis, headingOf, wrapDeg, DEG } from './math3d.js';
import { terrainHeight, onRunway, runwayLocal, AIRFIELDS, WATER_LEVEL } from './world.js';

export const STALL_SPEED = 23;      // m/s, clean
export const MAX_SAFE_SPEED = 94;   // m/s before the airframe complains
export const GEAR_HEIGHT = 3.05;    // plane origin height above the ground

export class FlightModel {
  constructor() { this.reset(AIRFIELDS.ember); }

  reset(field) {
    const startU = -field.length / 2 + 60;
    const hx = Math.sin(field.heading * DEG), hz = -Math.cos(field.heading * DEG);
    this.pos = v3(field.cx + hx * startU, field.elev + GEAR_HEIGHT, field.cz + hz * startU);
    this.vel = v3(0, 0, 0);
    this.yaw = field.heading;
    this.pitch = 0;
    this.roll = 0;
    this.throttle = 0;
    this.flaps = 0;            // 0 up, 1 down
    this.brake = false;
    this.fuel = 100;
    this.hull = 100;
    this.onGround = true;
    this.airborneOnce = false;
    this.stalled = false;
    this.buffet = 0;           // 0..1 shake amount for the camera
    this.gForce = 1;
    this.engineOn = true;
    this.crashed = null;       // reason string once wrecked
    this.touchdown = null;     // last touchdown report for scoring
    this.time = 0;
  }

  get speed() { return vLen(this.vel); }
  get speedKnots() { return this.speed * 1.944; }
  get altitudeFeet() { return Math.max(0, this.pos.y) * 3.281; }
  get heading() { return wrapDeg(this.yaw); }
  get vsiFpm() { return this.vel.y * 196.85; }
  basis() { return poseBasis(this.yaw, this.pitch, this.roll); }

  // input: {pitch, roll, rudder in -1..1, throttleDelta, brake}
  // env:   {wind: v3, lift: m/s of rising air} — returns event strings.
  step(dt, input, env = { wind: v3() }) {
    const events = [];
    if (this.crashed) return events;
    this.time += dt;
    const basis = this.basis();
    const airVel = v3(this.vel.x - env.wind.x, this.vel.y, this.vel.z - env.wind.z);
    const airSpeed = vLen(airVel);

    // Throttle spools like a real engine, and dies with the tanks dry.
    this.throttle = clamp(this.throttle + (input.throttleDelta || 0) * dt, 0, 1);
    if (input.throttleTarget != null) {
      // Touch slider: the lever goes where the thumb put it, fast
      // enough to feel direct, slow enough to stay smooth.
      const diff = clamp(input.throttleTarget, 0, 1) - this.throttle;
      const step = clamp(diff, -1.6 * dt, 1.6 * dt);
      this.throttle = clamp(this.throttle + step, 0, 1);
    }
    if (this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - (0.35 + 1.15 * Math.pow(this.throttle, 1.3)) * 0.16 * dt);
      if (this.fuel === 0) { this.engineOn = false; events.push('fuel-empty'); }
    }
    const thrust = this.engineOn ? this.throttle * 16.5 : 0;

    // Control authority grows with airflow; a stalled wing barely answers.
    const authority = clamp(airSpeed / 34, 0.12, 1);
    this.stalled = !this.onGround && airSpeed < STALL_SPEED - this.flaps * 4;
    if (this.stalled) events.push('stall');

    if (this.onGround) {
      this.stepGround(dt, input, thrust, events);
    } else {
      // Attitude: pitch and roll chase the pilot's input, bank turns the nose.
      const pitchRate = input.pitch * 34 * authority;
      this.pitch = clamp(this.pitch + pitchRate * dt, -42, 38);
      const rollTarget = input.roll * 68;
      this.roll += clamp(rollTarget - this.roll, -128 * dt * authority - 14 * dt, 128 * dt * authority + 14 * dt);
      if (this.stalled) {
        this.pitch = clamp(this.pitch - 26 * dt, -42, 38);
        this.roll += Math.sin(this.time * 7.3) * 14 * dt;
      }
      const turnRate = Math.tan(clamp(this.roll, -72, 72) * DEG) * 13.7 / Math.max(airSpeed, 22);
      this.yaw = wrapDeg(this.yaw + (turnRate / DEG + input.rudder * 7 * authority) * dt);
      this.gForce = lerp(this.gForce, 1 / Math.max(0.35, Math.cos(this.roll * DEG))
        + input.pitch * authority * 0.7, dt * 3);

      // Forces: thrust along the nose, quadratic drag, gravity, and lift
      // along the wing's up axis (which is what makes banked turns work).
      const dragK = 0.00215 + this.flaps * 0.0011 + Math.abs(input.rudder) * 0.0005
        + (input.brake ? 0.0016 : 0);
      const liftFactor = Math.pow(clamp(airSpeed / 34, 0, 1.12), 2)
        * (1 + this.flaps * 0.28) * (this.stalled ? 0.5 : 1);
      let accel = vScale(basis.fwd, thrust);
      accel = vAdd(accel, vScale(airVel, -dragK * airSpeed));
      accel = vAdd(accel, v3(0, -9.8, 0));
      accel = vAdd(accel, vScale(basis.up, 9.8 * liftFactor));
      this.vel = vAdd(this.vel, vScale(accel, dt));
      // Rising air carries the whole plane up with it (thermals).
      if (env.lift) this.vel.y += env.lift * dt * 2.4;
      // The velocity vector weathervanes toward where the nose points.
      const align = clamp(dt * (0.85 + airSpeed / 95), 0, 0.65);
      const target = vScale(basis.fwd, this.speed);
      this.vel = v3(lerp(this.vel.x, target.x, align),
        lerp(this.vel.y, target.y, align * 0.82),
        lerp(this.vel.z, target.z, align));
      this.pos = vAdd(this.pos, vScale(this.vel, dt));
      this.buffet = this.stalled ? 0.8
        : airSpeed > MAX_SAFE_SPEED ? clamp((airSpeed - MAX_SAFE_SPEED) / 18, 0, 1) : 0;
      if (airSpeed > MAX_SAFE_SPEED + 14) {
        this.hull -= dt * 2.2;
        if (this.hull <= 0) this.wreck('The airframe came apart at overspeed.', events);
      }
      this.checkGroundContact(dt, events);
    }
    return events;
  }

  stepGround(dt, input, thrust, events) {
    const basis = this.basis();
    const forwardSpeed = this.vel.x * basis.fwd.x + this.vel.z * basis.fwd.z;
    const dragK = input.brake || this.brake ? 0.055 : 0.006;
    let accel = thrust - forwardSpeed * dragK * Math.max(forwardSpeed, 4) * 0.14
      - (input.brake || this.brake ? 5.5 : 0);
    if (forwardSpeed <= 0 && thrust < 1.2) accel = Math.min(accel, 0);
    const speed = Math.max(0, forwardSpeed + accel * dt);
    // Nose-wheel steering from rudder and roll keys while rolling.
    if (speed > 1) {
      this.yaw = wrapDeg(this.yaw + (input.rudder * 16 + input.roll * 9)
        * clamp(14 / Math.max(speed, 6), 0.25, 1) * dt);
    }
    const dir = this.basis().fwd;
    this.vel = v3(dir.x * speed, 0, dir.z * speed);
    this.pos = vAdd(this.pos, vScale(this.vel, dt));
    const ground = Math.max(terrainHeight(this.pos.x, this.pos.z), WATER_LEVEL);
    this.pos.y = ground + GEAR_HEIGHT;
    this.roll = lerp(this.roll, 0, dt * 4);
    this.pitch = lerp(this.pitch, speed > 4 ? 1.5 : 0, dt * 3);
    this.buffet = speed > 18 ? 0.14 : 0;
    // Rotation: pull back once the wing can carry her.
    const rotateSpeed = STALL_SPEED + 4 - this.flaps * 4;
    if (speed > rotateSpeed && input.pitch > 0.25) {
      this.onGround = false;
      this.airborneOnce = true;
      this.pitch = 9;
      this.vel.y = 3.2;
      this.pos.y += 0.4;
      events.push('takeoff');
    }
    if (speed > 52 && !onRunway(AIRFIELDS.ember, this.pos.x, this.pos.z, 30)
      && !onRunway(AIRFIELDS.gull, this.pos.x, this.pos.z, 30)) {
      this.hull -= dt * 6;
      events.push('rough-ground');
      if (this.hull <= 0) this.wreck('The gear collapsed on rough ground.', events);
    }
  }

  checkGroundContact(dt, events) {
    const ground = terrainHeight(this.pos.x, this.pos.z);
    const floor = Math.max(ground, WATER_LEVEL) + GEAR_HEIGHT;
    if (this.pos.y > floor) return;
    const sink = -this.vel.y;
    const speed = this.speed;
    const field = onRunway(AIRFIELDS.ember, this.pos.x, this.pos.z, 6) ? AIRFIELDS.ember
      : onRunway(AIRFIELDS.gull, this.pos.x, this.pos.z, 6) ? AIRFIELDS.gull : null;
    const inWater = ground < WATER_LEVEL + 0.4;
    this.touchdown = {
      field: field ? field.id : null,
      sink, speed, roll: Math.abs(this.roll), pitch: this.pitch,
      centreline: field ? Math.abs(runwayLocal(field, this.pos.x, this.pos.z).v) : null,
      // Either direction down the strip counts; error is to the nearer one.
      headingError: field ? Math.min(
        Math.abs(((this.heading - field.heading + 540) % 360) - 180),
        Math.abs(((this.heading - field.heading + 360) % 360) - 180)) : null,
      inWater,
    };
    if (inWater) {
      if (speed < 34 && sink < 3.2 && Math.abs(this.roll) < 14) {
        this.hull = Math.min(this.hull, 32);
        this.wreck('You ditched in the bay. The mail is soggy, but you are afloat.', events, true);
      } else {
        this.wreck('You hit the water hard and cartwheeled.', events);
      }
      return;
    }
    if (Math.abs(this.roll) > 27 || this.pitch < -11 || sink > 8.5) {
      this.wreck(sink > 8.5 ? 'You slammed into the ground nose-first.'
        : 'A wingtip dug in and flipped the plane.', events);
      return;
    }
    if (!field && (sink > 4.6 || speed > 52)) {
      this.hull -= 42;
      events.push('hard-landing');
      if (this.hull <= 0) { this.wreck('The rough field tore the gear off.', events); return; }
    } else if (sink > 5.6) {
      this.hull -= 24;
      events.push('hard-landing');
      if (this.hull <= 0) { this.wreck('That arrival broke the airframe.', events); return; }
    } else {
      events.push(sink < 1.6 ? 'greased-landing' : 'touchdown');
    }
    // Roll out on the ground.
    this.onGround = true;
    this.pos.y = floor;
    this.vel.y = 0;
    this.pitch = Math.min(this.pitch, 4);
  }

  wreck(reason, events, survived = false) {
    if (this.crashed) return;
    this.crashed = reason;
    this.survived = survived;
    this.vel = v3(0, 0, 0);
    events.push('crash');
  }

  // Scripted pose for screenshot staging and the title-screen flypast.
  placeAt(pos, yaw, pitch, roll, speed) {
    this.pos = { ...pos };
    this.yaw = yaw; this.pitch = pitch; this.roll = roll;
    const fwd = poseBasis(yaw, pitch, roll).fwd;
    this.vel = vScale(fwd, speed);
    this.onGround = false;
    this.airborneOnce = true;
    this.throttle = 0.72;
  }

  headingTo(point) {
    return headingOf(v3(point.x - this.pos.x, 0, point.z - this.pos.z));
  }
}
