# Dawn Courier - Night Mail

A small flight game about delivering mail by plane over a low-poly
archipelago, dawn to midnight. Thread the gold rings, ride thermals over
the crater, drop the mailbag on the village circle, land without bending
the plane. Vanilla JavaScript and WebGL, no libraries, no assets - the
terrain, sound and weather are all generated in code.

**[Play it in the browser](https://punkrock77-eth.github.io/dawn-courier-night-mail/)**
- free, no install, no account.

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Entered in make.fun's best flight game bounty (December 2026) and finished
outside the paid places. The first version's touch controls did not work on
a real phone - headless tests passed, thumbs did not - so the current build
has a proper thumb stick, throttle slider and buttons, plus a guide panel
on the title screen. Desktop keyboard and mouse still fly better.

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

Scoring, briefly: centre hits build a combo multiplier, clipped rings
lose it. Cargo is fragile - hard turns, clipped rings and heavy landings
break it, intact cargo pays a bonus. The mail-drop circle scores up to
1,300 points if you lead the target and mind the wind drift. Thermals over
the crater and sun-warmed ridges climb for free (look for the circling
gulls). Landing points come from sink rate, centreline, heading and speed.
Contracts unlock in order; best scores are saved on the device.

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
