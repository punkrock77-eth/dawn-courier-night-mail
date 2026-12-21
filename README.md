# Dawn Courier — Sky Mail over the Ember Isles

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/punkrock77-eth/dawn-courier-night-mail/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Entered in the [make.fun best flight game bounty](https://make.fun/bounty/best-flight-game-20261220-1200).

A complete, original flight game that runs offline in a desktop browser from
static files. You fly the mail across a low-poly archipelago in a
cream-and-red mail plane, dawn to midnight: thread the gold rings in order,
ride thermals for free altitude, drop the mailbag on the village circle,
keep the fragile cargo whole, manage throttle, fuel, crosswind and
airframe, then grease the landing at the destination strip for a graded
debrief.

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

Centre hits build a combo multiplier; clipped rings lose it. Every contract
carries fragile cargo — sustained hard turns, clipped rings and hard
arrivals break it, and intact cargo pays a bonus. Each route also has a
mail-drop circle on a village green: lead the target, mind the wind drift,
and put the bag inside the ring for up to 1,300 bonus points. Thermals
rise over the crater and the sun-warmed ridges (look for the circling
gulls); circling in one climbs for free and saves fuel. Landing points
come from touchdown sink, centreline, heading and speed, with bonuses for
fuel, airframe and cargo remaining and for beating par time. The tower
talks you round the route on the radio. Contracts unlock in order and best
scores are saved on the device.

## Flying

- **W / S** throttle (Shift / Ctrl also work)
- **Arrow keys or mouse** pitch and roll — bank to turn
- **A / D** rudder, **F** flaps, **X** drop the mailbag, **B** brake
- **C** chase / cockpit camera, **P** pause, **M** mute

The flight model rewards throttle and turn discipline: lift fades toward the
stall, banked turns need back-pressure, flaps lower the stall speed but add
drag, overspeed shakes the airframe apart, and hard arrivals cost hull.
Wind and gusts push the plane off the ring line, so crab into the crosswind
on final.

The HUD carries a compass strip, speed and altitude tapes, a brass
instrument cluster (airspeed, attitude, altimeter, heading, climb, fuel and
hull), a minimap with the ring route, and an objective banner. Every sound —
radial engine, slipstream, ring chimes that climb with the combo, tyre chirp,
dawn pad — is synthesized with WebAudio; there are no audio or image assets.

## Run it

Serve the `game/` folder with any static server, or:

```sh
node serve.ts        # then open http://localhost:8080
```

Screenshot scenes are staged at `?shot=cover`, `?shot=title`,
`?shot=cockpit` and `?shot=rings`. Headless playtest of the flight model
and scoring:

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
- `game/src/missions.js` — the three contracts, ring routes and scoring
- `game/src/hud.js` — compass, tapes, instrument cluster, minimap
- `game/src/audio.js` — synthesized engine, wind, chimes and pad
- `game/src/main.js` — game shell: state, input, cameras, render loop

MIT licensed. Built for the make.fun "best flight game" bounty.
