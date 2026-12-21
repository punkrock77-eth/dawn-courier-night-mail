# Dawn Courier — Sky Mail over the Ember Isles

**One click and you're rolling.** Fly the mail across a waking low-poly
archipelago, dawn to midnight — thread the gold rings, ride the thermals,
drop the mailbag on the village circle, and grease the landing home.

### ▶ [Play now in your browser](https://punkrock77-eth.github.io/dawn-courier-night-mail/)

Free, no install, no account. Keyboard + mouse on desktop, full touch
controls on phones (thumb stick, throttle slider, big buttons), sound on.

![Dawn Courier cover](screenshots/1-cover.jpg)

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Entered in the [make.fun best flight game bounty](https://make.fun/bounty/best-flight-game-20261220-1200).
A complete, original flight game in vanilla JavaScript + WebGL — no
libraries, no network requests, runs offline from static files. Five
contracts, free flight with switchable time of day and weather, dynamic
storms with lightning, PAPI/REIL approach lights, a tower radio with real
traffic, photo mode, and a coach that teaches you in the moment instead of
burying you in a manual.

## The contracts

1. **Dawn Mail** — first light, light airs. Seven rings past the volcano,
   Ember Field to Gullhaven.
2. **Midday Crosswind** — a stiff westerly, nine rings around the lighthouse
   and over the crater, landing back at Ember heading south.
3. **Dusk Storm Run** — rain, gusts, three-quarter tanks and twelve rings
   around the whole archipelago at last light.
4. **Night Mail** — the midnight run by moonlight and lamplight: eight rings
   over the sleeping villages, home to the lit strip on instruments,
   landing light and approach bars.
5. **Storm Rescue** — the fishing boat *Maren* is drifting engineless in a
   dusk storm. Follow the rings out, ride her distress beacon through the
   rain, drop the medical bag right alongside her, and bring the plane home.

**Free Flight** needs no contract at all: take off from Ember, change the
time of day with **T** (dawn, midday, dusk, midnight), stir the weather
with **G**, and collect the eight-landmark card — lighthouse, crater,
turbine ridge, both villages, both cays and the far north islet. Landing
anywhere tops up fuel and patches the airframe; the logbook keeps score.

Centre hits build a combo multiplier; clipped rings lose it. Every contract
carries fragile cargo — sustained hard turns, clipped rings and hard
arrivals break it, and intact cargo pays a bonus. Each route also has a
mail-drop circle on a village green: lead the target, mind the wind drift,
and put the bag inside the ring for up to 1,300 bonus points. Thermals
rise over the crater and the sun-warmed ridges (look for the circling
gulls); circling in one climbs for free and saves fuel. Landing points
come from touchdown sink, centreline, heading and speed, with bonuses for
fuel, airframe and cargo remaining and for beating par time. Contracts
unlock in order and best scores are saved on the device.

The sky is alive now. A weather front drifts over the isles during every
flight: visibility breathes, rain showers build and fade, gusts veer, and
the storm contracts crackle with distant lightning and delayed thunder.
Both strips carry working **PAPI** glide-slope lights (two red, two white
means you are on the slope) and flashing **REIL** threshold strobes,
mirrored in the HUD. Ember Tower runs a proper radio queue — clearances,
weather broadcasts, traffic advisories for the ferry, the crop-sprayer and
Tomas's floatplane, route checks and the odd word about the postmistress's
biscuits — and never talks over itself.

New pilots are coached in the moment, not buried in a manual: one click
on **Fly now** and short prompts appear exactly when each control is first
needed — throttle, rotate, bank, ring, drop, flare — then retire for good
once a contract is completed. The airframe talks back, too: camera shake
from turbulence, stall buffet and overspeed, a touchdown thump scaled by
sink rate, a G vignette in hard turns, an FOV kick in the dive, rain
streaking the cockpit windscreen, control surfaces that move with your
hands, and score popups where the points were earned.

## Flying

- **W / S** throttle (Shift / Ctrl also work)
- **Arrow keys or mouse** pitch and roll — bank to turn
- **A / D** rudder, **F** flaps, **X** drop the bag, **B** brake
- **C** chase / cockpit camera, **P** pause, **M** mute
- **H** photo mode (HUD hides, mouse orbits, wheel zooms, **1–5** presets)
- **T** time of day, **G** weather — dawn to midnight, clear to sea fog

The flight model rewards throttle and turn discipline: lift fades toward the
stall, banked turns need back-pressure, flaps lower the stall speed but add
drag, overspeed shakes the airframe apart, and hard arrivals cost hull.
Wind and gusts push the plane off the ring line, so crab into the crosswind
on final.

The HUD carries a compass strip, speed and altitude tapes, a brass
instrument cluster (airspeed, attitude, altimeter, heading, climb, fuel and
hull), a minimap with the ring route, traffic, landmarks and the distressed
boat, a weather report, a PAPI indicator, the tower's radio strip and an
objective banner. Every sound — radial engine, slipstream, ring chimes that
climb with the combo, tyre chirp, rain on the canopy, thunder, the rescue
beacon's pip, dawn pad — is synthesized with WebAudio; there are no audio
or image assets.

## Run it

Serve the `game/` folder with any static server, or:

```sh
node serve.ts        # then open http://localhost:8080
```

Screenshot scenes are staged at `?shot=cover`, `?shot=title`,
`?shot=cockpit`, `?shot=rings`, `?shot=rescue` and `?shot=free`. Headless
playtest of the flight model, weather, tower, approach lights, landmark
card, rescue boat, traffic and photo camera:

```sh
node tests/test-flight.mjs
```

## Structure

- `game/src/gl-engine.js` — small WebGL1 renderer (lambert sun, hemisphere
  ambient, fog, sky dome, animated water, emissive lamps)
- `game/src/mesh-builder.js` — merged low-poly geometry primitives
- `game/src/world.js` — analytic island terrain shared by rendering and
  collision, airfields, villages, trees, lighthouse, turbines, clouds
- `game/src/plane.js` — the mail plane, prop, nav lights, particles
- `game/src/flight.js` — flight model: lift, stall, banked turns, wind,
  fuel, ground roll, take-off and landing impacts (DOM-free, unit-tested)
- `game/src/missions.js` — five contracts plus free flight, ring routes,
  scoring and the graded debrief
- `game/src/weather.js` — the drifting front: visibility, rain, gusts,
  turbulence, lightning and thunder timing (deterministic, unit-tested)
- `game/src/atc.js` — Ember Tower's priority radio queue, traffic calls
  and route-deviation checks
- `game/src/approach.js` — PAPI glide-slope maths and REIL strobes
- `game/src/freeflight.js` — landmark card, time-of-day cycle, logbook
- `game/src/rescue.js` — the Maren: drift, swell, beacon signal, drop scoring
- `game/src/traffic.js` — the ferry, crop-sprayer and floatplane circuits
- `game/src/photomode.js` — orbit camera, presets and dolly for photo mode
- `game/src/coach.js` — contextual first-flight prompts, one lesson at a time
- `game/src/feel.js` — shake, touchdown impulse, G vignette, FOV kick and
  engine-load curves (pure, unit-tested)
- `game/src/hud.js` — compass, tapes, instrument cluster, minimap, weather
  and PAPI readouts, tower strip
- `game/src/audio.js` — synthesized engine, wind, rain, thunder, chimes, pad
- `game/src/main.js` — game shell: state, input, cameras, render loop

## License

MIT — see [LICENSE](LICENSE). Built for the make.fun "best flight game"
bounty. If you fork it, a credit to the Ember Isles Air Mail is appreciated.
