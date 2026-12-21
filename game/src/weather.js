// weather.js — a living sky for the Ember Isles.
//
// Every contract used to fly in one frozen set of conditions: a fixed
// wind vector, a fixed fog range, rain either on or off. This module
// replaces that with a slowly evolving weather state. A front drifts
// across the archipelago over several minutes, visibility breathes,
// rain showers build and fade, gusts veer, and the storm contracts get
// distant lightning with delayed thunder.
//
// The simulation is deterministic: the same seed and the same clock
// always produce the same sky, so the headless tests can pin it down
// and screenshot staging stays reproducible. Nothing here touches the
// DOM; main.js feeds the clock in and reads the results out.

import { clamp, lerp, v3, makeRng, headingOf } from './math3d.js';

// Named conditions the free-flight pilot can cycle through with G, and
// the starting points each contract's front evolves from. Visibility is
// a multiplier on the palette fog range; rain and turbulence are 0..1;
// lightning is the mean seconds between distant strikes (0 = none).
export const WEATHER_PRESETS = {
  clear: {
    label: 'Clear',
    visibility: 1.12,
    rain: 0,
    turbulence: 0.05,
    gustiness: 0.35,
    lightningEvery: 0,
    cloudCover: 0.25,
    grey: 0,
  },
  breeze: {
    label: 'Sea breeze',
    visibility: 1.0,
    rain: 0,
    turbulence: 0.18,
    gustiness: 0.8,
    lightningEvery: 0,
    cloudCover: 0.45,
    grey: 0.08,
  },
  showers: {
    label: 'Passing showers',
    visibility: 0.72,
    rain: 0.45,
    turbulence: 0.38,
    gustiness: 1.15,
    lightningEvery: 0,
    cloudCover: 0.75,
    grey: 0.34,
  },
  storm: {
    label: 'Storm front',
    visibility: 0.48,
    rain: 0.9,
    turbulence: 0.78,
    gustiness: 1.9,
    lightningEvery: 9,
    cloudCover: 0.95,
    grey: 0.55,
  },
  fog: {
    label: 'Sea fog',
    visibility: 0.30,
    rain: 0.08,
    turbulence: 0.10,
    gustiness: 0.3,
    lightningEvery: 0,
    cloudCover: 0.6,
    grey: 0.62,
  },
};

export const WEATHER_ORDER = ['clear', 'breeze', 'showers', 'storm', 'fog'];

// Which preset each contract starts in. The front then wanders around
// that anchor instead of jumping to a different kind of day.
const MISSION_WEATHER = {
  'dawn-mail': 'clear',
  crosswind: 'breeze',
  'storm-run': 'storm',
  'night-mail': 'breeze',
  'storm-rescue': 'storm',
  'free-flight': 'breeze',
};

export function presetForMission(missionId) {
  return MISSION_WEATHER[missionId] || 'breeze';
}

function blendPreset(a, b, t) {
  const out = { label: t < 0.5 ? a.label : b.label };
  for (const key of ['visibility', 'rain', 'turbulence', 'gustiness',
    'cloudCover', 'grey']) {
    out[key] = lerp(a[key], b[key], t);
  }
  out.lightningEvery = a.lightningEvery && b.lightningEvery
    ? lerp(a.lightningEvery, b.lightningEvery, t)
    : (t < 0.5 ? a.lightningEvery : b.lightningEvery);
  return out;
}

// Smooth pseudo-noise from layered sines: cheap, deterministic, and it
// never repeats on a human timescale because the periods are coprime.
function drift(seed, t, period) {
  return Math.sin(t / period + seed) * 0.55
    + Math.sin(t / (period * 0.37) + seed * 1.7) * 0.30
    + Math.sin(t / (period * 0.13) + seed * 2.9) * 0.15;
}

export class WeatherSystem {
  constructor(missionId = 'free-flight', seed = 20261221) {
    this.rng = makeRng(seed);
    this.seedPhase = this.rng() * Math.PI * 2;
    this.anchorName = presetForMission(missionId);
    this.anchor = WEATHER_PRESETS[this.anchorName];
    this.currentName = this.anchorName;
    this.current = { ...this.anchor };
    this.from = { ...this.anchor };
    this.to = { ...this.anchor };
    this.transition = 1;          // 0..1 progress toward `to`
    this.transitionSeconds = 45;  // fronts take their time
    this.time = 0;
    this.lightningTimer = 6 + this.rng() * 8;
    this.flash = 0;               // 0..1 sky flash right now
    this.flashAge = 99;
    this.pendingThunder = -1;     // seconds until the rumble arrives
    this.strikes = 0;
    this.manual = false;          // pilot picked a preset with G
  }

  // Free flight: step to the next preset in the cycle.
  cycle() {
    const i = WEATHER_ORDER.indexOf(this.currentName);
    const next = WEATHER_ORDER[(i + 1) % WEATHER_ORDER.length];
    this.setPreset(next);
    return next;
  }

  setPreset(name) {
    if (!WEATHER_PRESETS[name]) return this.currentName;
    this.from = { ...this.current };
    this.to = { ...WEATHER_PRESETS[name] };
    this.currentName = name;
    this.transition = 0;
    this.transitionSeconds = 18; // a chosen change arrives faster
    this.manual = true;
    return name;
  }

  // Advance the front. Returns event strings ('lightning', 'thunder')
  // so main.js can flash the sky and roll the thunder sound.
  update(dt) {
    const events = [];
    this.time += dt;
    if (this.transition < 1) {
      this.transition = clamp(this.transition + dt / this.transitionSeconds, 0, 1);
      const eased = this.transition * this.transition * (3 - 2 * this.transition);
      this.current = blendPreset(this.from, this.to, eased);
    }
    // Even a settled preset breathes: visibility and rain wander a
    // little around their anchor values as cells drift overhead.
    const breathe = drift(this.seedPhase, this.time, 95);
    const showerCell = drift(this.seedPhase + 4.2, this.time, 61);
    this.live = {
      ...this.current,
      visibility: clamp(this.current.visibility * (1 + breathe * 0.16), 0.16, 1.3),
      rain: clamp(this.current.rain * (0.72 + Math.max(0, showerCell) * 0.65), 0, 1),
      turbulence: clamp(this.current.turbulence
        + Math.max(0, drift(this.seedPhase + 8.1, this.time, 37)) * 0.14, 0, 1),
    };
    // Lightning: a Poisson-ish countdown while the front is electric.
    this.flashAge += dt;
    this.flash = Math.max(0, 1 - this.flashAge * 5.5)
      + (this.flashAge > 0.16 && this.flashAge < 0.30 ? 0.55 : 0);
    if (this.live.lightningEvery > 0) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.strikes += 1;
        this.flashAge = 0;
        this.flash = 1;
        // Sound lags light: the further the strike, the later and
        // softer the thunder. 0.4..2.8 s of delay reads as distant.
        this.pendingThunder = 0.4 + this.rng() * 2.4;
        this.lightningTimer = this.live.lightningEvery * (0.45 + this.rng() * 1.3);
        events.push('lightning');
      }
    }
    if (this.pendingThunder > 0) {
      this.pendingThunder -= dt;
      if (this.pendingThunder <= 0) {
        this.pendingThunder = -1;
        events.push('thunder');
      }
    }
    return events;
  }

  get state() {
    return this.live || this.current;
  }

  // The wind the flight model should feel: the contract's base wind,
  // veering slowly and gusting in proportion to the front's temper.
  windAt(baseWind, t = this.time) {
    const s = this.state;
    const veer = drift(this.seedPhase + 1.3, t, 140) * 0.38; // radians-ish
    const gust = drift(this.seedPhase + 2.6, t, 17) * s.gustiness;
    const gustCross = drift(this.seedPhase + 5.9, t, 11) * s.gustiness * 0.55;
    const cos = Math.cos(veer), sin = Math.sin(veer);
    const x = baseWind.x * cos - baseWind.z * sin;
    const z = baseWind.x * sin + baseWind.z * cos;
    const speed = Math.hypot(baseWind.x, baseWind.z);
    const along = speed > 0.1 ? gust : gust * 0.4;
    return v3(
      x + (speed > 0.1 ? (x / speed) * along : along),
      0,
      z + (speed > 0.1 ? (z / speed) * along : gustCross) + gustCross * 0.4,
    );
  }

  // A palette copy with the weather folded in: fog closes in as
  // visibility drops, colours grey out under cloud, and a lightning
  // flash lifts the whole sky for a heartbeat.
  applyToPalette(palette) {
    const s = this.state;
    const greyMix = (rgb) => {
      const lum = rgb[0] * 0.35 + rgb[1] * 0.45 + rgb[2] * 0.20;
      return rgb.map((c) => lerp(c, lum * 0.92, s.grey * 0.78)
        * (1 - s.grey * 0.30));
    };
    const flashLift = this.flash * 0.34;
    const lift = (rgb) => rgb.map((c) => c + flashLift);
    return {
      ...palette,
      fog: lift(greyMix(palette.fog)),
      fogNear: Math.max(240, palette.fogNear * s.visibility),
      fogFar: Math.max(1500, palette.fogFar * s.visibility),
      skyTop: lift(greyMix(palette.skyTop)),
      skyHorizon: lift(greyMix(palette.skyHorizon)),
      skyAmbient: lift(greyMix(palette.skyAmbient)),
      sunColor: palette.sunColor.map((c) => c * (1 - s.grey * 0.38) + flashLift),
    };
  }

  // One-line report for the HUD and the tower's weather broadcast,
  // written the way a small island tower would actually say it.
  describe(baseWind) {
    const s = this.state;
    const wind = this.windAt(baseWind);
    const knots = Math.round(Math.hypot(wind.x, wind.z) * 1.944);
    const from = Math.round((headingOf(wind) + 180) % 360);
    const visKm = Math.max(1, Math.round(11 * s.visibility));
    const rainWord = s.rain > 0.65 ? 'heavy rain'
      : s.rain > 0.3 ? 'rain showers'
        : s.rain > 0.08 ? 'drizzle' : 'dry';
    const turbWord = s.turbulence > 0.6 ? 'rough air'
      : s.turbulence > 0.3 ? 'light chop' : 'smooth air';
    return {
      label: s.label,
      windFrom: from,
      windKnots: knots,
      visibilityKm: visKm,
      rain: rainWord,
      turbulence: turbWord,
      text: `${s.label} · wind ${String(from).padStart(3, '0')}°/${knots} kt`
        + ` · vis ${visKm} km · ${rainWord} · ${turbWord}`,
      spoken: `wind ${from} degrees at ${knots} knots, visibility `
        + `${visKm} kilometres, ${rainWord}, ${turbWord}`,
    };
  }

  // How hard the airframe should shake from weather alone (0..1).
  shake() {
    const s = this.state;
    return clamp(s.turbulence * 0.55 + s.rain * 0.12, 0, 0.8);
  }
}
