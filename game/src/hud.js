// hud.js — compass strip, speed/altitude tapes, the lit brass instrument
// cluster, minimap, objective banner and centre-screen cues.

import { clamp, wrapDeg, DEG } from './math3d.js';
import { terrainHeight, AIRFIELDS } from './world.js';
import { formatTime } from './missions.js';
import { bestApproach, approachCallout } from './approach.js';
import { LANDMARKS } from './freeflight.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.buildCompass();
    this.buildTapes();
    this.buildMinimapBase();
    this.toastTimer = 0;
    this.lastObjective = '';
  }

  buildCompass() {
    const strip = $('compass-strip');
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let html = '';
    for (let copy = 0; copy < 3; copy++) {
      for (let deg = 0; deg < 360; deg += 10) {
        const label = names[deg] || String(deg / 10).padStart(2, '0');
        html += `<span class="${names[deg] ? 'cardinal' : ''}">${label}</span>`;
      }
    }
    strip.innerHTML = html;
  }

  buildTapes() {
    const fill = (id, max, step) => {
      let html = '';
      for (let v = max; v >= 0; v -= step) {
        html += `<div class="${v % (step * 2) === 0 ? 'major' : ''}">${v}</div>`;
      }
      $(id).innerHTML = html;
    };
    fill('speed-strip', 220, 10);
    fill('alt-strip', 6000, 200);
  }

  buildMinimapBase() {
    const c = document.createElement('canvas');
    c.width = c.height = 168;
    const ctx = c.getContext('2d');
    const range = 4200;
    for (let j = 0; j < 84; j++) {
      for (let i = 0; i < 84; i++) {
        const x = (i / 83 - 0.5) * range * 2;
        const z = (j / 83 - 0.5) * range * 2;
        const h = terrainHeight(x, z);
        if (h <= 0) continue;
        ctx.fillStyle = h > 220 ? '#cfc4ae' : h > 90 ? '#7d9b5a' : h > 18 ? '#4e8a52' : '#c9b98a';
        ctx.fillRect(i * 2, j * 2, 2.2, 2.2);
      }
    }
    this.minimapBase = c;
    this.minimapRange = range;
  }

  showToast(text, seconds = 1.6) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    this.toastTimer = seconds;
  }

  // Tower transmissions get their own strip above the instruments so
  // a radio call never fights a scoring toast for the same pixels.
  showAtc(text, seconds = 4) {
    const el = $('atc');
    el.textContent = text;
    el.classList.remove('hidden');
    this.atcTimer = seconds;
  }

  // Contextual coach prompt: one key chip, one short sentence,
  // only while the lesson is actually in front of the pilot.
  showCoach(step) {
    const el = $('coach');
    if (!step) {
      el.classList.add('hidden');
      this.coachId = null;
      return;
    }
    if (this.coachId !== step.id) {
      this.coachId = step.id;
      $('coach-key').textContent = step.key;
      $('coach-text').textContent = step.text;
      el.classList.remove('hidden');
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    }
  }

  // Floating score juice at a screen position (the ring, the drop
  // circle, the landmark) so points land where they were earned.
  scorePopup(text, x, y, big = false) {
    const el = document.createElement('div');
    el.className = big ? 'score-popup big' : 'score-popup';
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    $('score-popups').appendChild(el);
    setTimeout(() => el.remove(), 1550);
  }

  pulseCombo() {
    const el = $('combo-value');
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
  }

  setVignette(opacity) {
    $('g-vignette').style.opacity = opacity.toFixed(3);
  }

  // Rain on the cockpit windscreen: droplets bead, streak upward
  // in the slipstream, and clear when the shower passes. Drawn on
  // a 2D canvas over the 3D view, only in cockpit view.
  drawRainGlass(intensity, speed, dt) {
    const canvas = $('rain-glass');
    if (intensity < 0.06) {
      canvas.classList.add('hidden');
      this.droplets = [];
      return;
    }
    canvas.classList.remove('hidden');
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.droplets = this.droplets || [];
    const target = Math.round(intensity * 130);
    while (this.droplets.length < target) {
      this.droplets.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: 1 + Math.random() * 2.6,
        v: 0.4 + Math.random(),
      });
    }
    this.droplets.length = Math.min(this.droplets.length, target + 20);
    ctx.strokeStyle = 'rgba(210,235,255,.55)';
    ctx.fillStyle = 'rgba(220,242,255,.5)';
    ctx.lineWidth = 1.4;
    for (const d of this.droplets) {
      const streak = d.r * (2 + speed / 14) * d.v;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + streak * 0.22, d.y - streak);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      d.y -= dt * (30 + speed * 3.4) * d.v;
      d.x += dt * speed * 0.55 * d.v;
      if (d.y < -12 || d.x > canvas.width + 12) {
        d.x = Math.random() * canvas.width;
        d.y = canvas.height + 8;
      }
    }
  }

  setWeather(report) {
    if (!report) return;
    const key = report.text;
    if (key === this.lastWeather) return;
    this.lastWeather = key;
    $('weather-box').innerHTML =
      `<b>WEATHER</b><br>${report.label} · wind `
      + `${String(report.windFrom).padStart(3, '0')}°/${report.windKnots} kt<br>`
      + `vis ${report.visibilityKm} km · ${report.rain}<br>${report.turbulence}`;
  }

  // Mirror the world's PAPI lamps in the HUD for the approach the
  // pilot is actually flying; hidden when no approach is relevant.
  updatePapi(flight, preferredFieldId) {
    const box = $('papi-box');
    if (flight.onGround) {
      box.classList.add('hidden');
      return null;
    }
    const evaluation = bestApproach(
      AIRFIELDS, flight.pos, flight.heading, preferredFieldId);
    if (!evaluation) {
      box.classList.add('hidden');
      return null;
    }
    box.classList.remove('hidden');
    const lamps = $('papi-lamps').children;
    evaluation.lamps.forEach((white, i) => {
      lamps[i].className = white ? 'white' : 'red';
    });
    $('papi-verdict').textContent =
      `${evaluation.end.field.name.split(' ')[0].toUpperCase()} `
      + evaluation.verdict.replace('-', ' ').toUpperCase();
    return evaluation;
  }

  update(dt, flight, run, targetDist, extras = {}) {
    this.extras = extras;
    if (extras.weather) this.setWeather(extras.weather);
    if (this.atcTimer > 0) {
      this.atcTimer -= dt;
      if (this.atcTimer <= 0) $('atc').classList.add('hidden');
    }
    this.papi = this.updatePapi(flight, run.mission.destination);
    const heading = flight.heading;
    // Compass: middle copy of the strip, 42 px per 10 degrees.
    $('compass-strip').style.transform =
      `translateX(${210 - 36 * 42 - (heading / 10) * 42 - 21}px)`;
    $('compass-readout').textContent = `${String(Math.round(heading)).padStart(3, '0')}°`;

    const knots = flight.speedKnots;
    const feet = flight.altitudeFeet;
    $('speed-strip').style.transform =
      `translateY(${95 - 13 - (220 - clamp(knots, 0, 220)) / 10 * 26}px)`;
    $('alt-strip').style.transform =
      `translateY(${95 - 13 - (6000 - clamp(feet, 0, 6000)) / 200 * 26}px)`;
    $('speed-value').textContent = Math.round(knots);
    $('alt-value').textContent = Math.round(feet);
    const vsi = Math.round(flight.vsiFpm / 50) * 50;
    $('vsi-value').textContent = `${vsi > 0 ? '+' : ''}${vsi} fpm`;

    $('score-value').textContent = run.score;
    $('combo-value').textContent = `COMBO ×${run.comboMultiplier().toFixed(2)}`;
    $('time-value').textContent = formatTime(run.time);

    const mission = run.mission;
    let objective, sub;
    if (mission.freeFlight) {
      const card = extras.landmarkCard;
      const near = extras.nearestLandmark;
      if (flight.onGround && !flight.airborneOnce) {
        objective = 'Free flight — take off when ready';
        sub = 'T time of day · G weather · H photo mode';
      } else if (card && card.complete) {
        objective = 'Landmark card complete';
        sub = extras.logbook || 'The isles are yours';
      } else if (near) {
        objective = `Visit ${near.landmark.name}`;
        sub = `${card ? card.visitedCount : 0} of ${LANDMARKS.length} landmarks`
          + ` · ${(near.distance / 1000).toFixed(1)} km · bearing ${near.bearing}°`;
      } else {
        objective = 'Free flight';
        sub = extras.logbook || 'Explore the Ember Isles';
      }
    } else if (flight.onGround && !flight.airborneOnce) {
      objective = 'Full throttle, then pull back at 55 knots';
      sub = document.body.classList.contains('touch')
        ? `${mission.route} · slide THR up · pull stick to rotate`
        : `${mission.route} · W/S throttle · ↑ rotate`;
    } else if (mission.rescue && run.ringsDone && !run.drop) {
      objective = 'Drop the medical bag by the Maren';
      sub = extras.rescue
        ? `Beacon ${extras.rescue.label} · ${(extras.rescue.distance / 1000).toFixed(1)} km`
          + ` · bearing ${extras.rescue.bearing}° · X to drop`
        : 'Follow the beacon · X to drop';
    } else if (!run.ringsDone) {
      objective = mission.rescue && run.ringIndex >= 3
        ? 'Find the Maren — follow the beacon'
        : 'Fly through the gold ring';
      sub = `Ring ${run.ringIndex + 1} of ${mission.rings.length}`
        + (targetDist != null ? ` · ${(targetDist / 1000).toFixed(1)} km` : '')
        + (extras.rescue ? ` · beacon ${extras.rescue.label}` : '');
    } else {
      objective = `Land at ${AIRFIELDS[mission.destination].name}`;
      sub = (this.papi ? approachCallout(this.papi)
        : 'Flaps down, 60 knots, grease it on the centreline')
        + (targetDist != null ? ` · ${(targetDist / 1000).toFixed(1)} km` : '');
    }
    const key = objective + sub;
    if (key !== this.lastObjective) {
      this.lastObjective = key;
      $('objective-title').textContent = mission.name.toUpperCase();
      $('objective-text').textContent = objective;
      $('objective-sub').textContent = sub;
    }

    $('throttle-fill').style.height = `${flight.throttle * 100}%`;
    $('throttle-value').textContent = `${Math.round(flight.throttle * 100)}%`;
    $('config-value').textContent =
      `FLAPS ${flight.flaps ? 'DOWN' : 'UP'} · FUEL ${Math.round(flight.fuel)}% · HULL ${Math.max(0, Math.round(flight.hull))}%`
      + (mission.freeFlight
        ? ` · ${extras.timeLabel || ''} · ${extras.weather ? extras.weather.label : ''}`
        : ` · CARGO ${Math.round(run.cargo)}%`
          + (run.drop || !mission.dropZone ? '' : ' · BAG READY (X)'));

    const warning = $('warning');
    let warnText = '';
    if (flight.stalled) warnText = 'STALL';
    else if (flight.fuel <= 0) warnText = 'ENGINE OUT — GLIDE';
    else if (flight.fuel < 18) warnText = 'LOW FUEL';
    else if (flight.buffet > 0.45) warnText = 'OVERSPEED';
    else if (!flight.onGround && flight.pos.y - Math.max(terrainHeight(flight.pos.x, flight.pos.z), 0) < 42
      && flight.vel.y < -7) warnText = 'PULL UP';
    warning.textContent = warnText;
    warning.classList.toggle('hidden', !warnText);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) $('toast').classList.add('hidden');
    }

    this.drawInstruments(flight);
    this.drawMinimap(flight, run);
  }

  drawMinimap(flight, run) {
    const canvas = $('minimap');
    const ctx = canvas.getContext('2d');
    const S = canvas.width, range = this.minimapRange;
    const px = (x) => (x / (range * 2) + 0.5) * S;
    const pz = (z) => (z / (range * 2) + 0.5) * S;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(this.minimapBase, 0, 0);
    // Runways
    ctx.fillStyle = '#f6f1de';
    for (const field of Object.values(AIRFIELDS)) {
      ctx.save();
      ctx.translate(px(field.cx), pz(field.cz));
      ctx.rotate(field.heading * DEG);
      ctx.fillRect(-2, -11, 4, 22);
      ctx.restore();
    }
    // Rings: done green, next gold pulsing, upcoming teal.
    run.mission.rings.forEach((r, i) => {
      ctx.beginPath();
      ctx.arc(px(r.pos.x), pz(r.pos.z), i === run.ringIndex ? 5.5 : 3.6, 0, Math.PI * 2);
      ctx.strokeStyle = i < run.ringIndex ? '#51d88a' : i === run.ringIndex ? '#ffc95e' : '#57c8d8';
      ctx.lineWidth = i === run.ringIndex ? 2.6 : 1.8;
      ctx.stroke();
    });
    // Mail-drop circle: a white target until the bag is away.
    if (!run.drop && run.mission.dropZone) {
      const dz = run.mission.dropZone;
      ctx.beginPath();
      ctx.arc(px(dz.x), pz(dz.z), 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px(dz.x), pz(dz.z), 1.8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    // Free-flight landmarks: gold stars still to visit, green ticks
    // for the ones already on the card.
    if (run.mission.freeFlight && this.extras && this.extras.landmarkCard) {
      const card = this.extras.landmarkCard;
      for (const mark of LANDMARKS) {
        const done = card.visited.has(mark.id);
        ctx.fillStyle = done ? '#51d88a' : '#ffc95e';
        ctx.font = '800 11px ui-monospace, monospace';
        ctx.fillText(done ? '✓' : '★', px(mark.pos.x) - 4, pz(mark.pos.z) + 4);
      }
    }
    // The distressed boat: an orange diamond with a beacon ring.
    if (this.extras && this.extras.boatPos) {
      const bp = this.extras.boatPos;
      ctx.save();
      ctx.translate(px(bp.x), pz(bp.z));
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#f2762e';
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(px(bp.x), pz(bp.z), 9, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(242,118,46,.85)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    // Neighbouring traffic as small pale triangles.
    if (this.extras && this.extras.traffic) {
      for (const plane of this.extras.traffic) {
        ctx.save();
        ctx.translate(px(plane.pos.x), pz(plane.pos.z));
        ctx.rotate(plane.heading * DEG);
        ctx.fillStyle = 'rgba(220,240,255,.9)';
        ctx.beginPath();
        ctx.moveTo(0, -5); ctx.lineTo(3.6, 4); ctx.lineTo(-3.6, 4);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    // Plane arrow
    ctx.save();
    ctx.translate(px(flight.pos.x), pz(flight.pos.z));
    ctx.rotate(flight.heading * DEG);
    ctx.fillStyle = '#fff3da';
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffcf8f';
    ctx.font = '800 12px ui-monospace, monospace';
    ctx.fillText('N', S / 2 - 4, 14);
  }

  gauge(ctx, cx, cy, r, label) {
    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.2, cx, cy, r);
    grad.addColorStop(0, '#2c4a57');
    grad.addColorStop(1, '#10222c');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#c9973f'; ctx.stroke();
    ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,233,196,.55)';
    ctx.beginPath(); ctx.arc(cx, cy, r - 4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffdfae';
    ctx.font = `700 ${Math.max(9, r * 0.24)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + r * 0.62);
  }
  needle(ctx, cx, cy, r, angleDeg, color = '#ffc95e', width = 3) {
    const a = (angleDeg - 90) * DEG;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r * 0.18, cy - Math.sin(a) * r * 0.18);
    ctx.lineTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineWidth = width; ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e8dcc0'; ctx.fill();
  }
  ticks(ctx, cx, cy, r, count, sweep = 270, start = -225) {
    ctx.strokeStyle = 'rgba(255,240,210,.85)';
    for (let i = 0; i <= count; i++) {
      const a = (start + (i / count) * sweep - 90) * DEG;
      const inner = i % 5 === 0 ? 0.72 : 0.82;
      ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * inner, cy + Math.sin(a) * r * inner);
      ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
      ctx.stroke();
    }
  }

  drawInstruments(flight) {
    const canvas = $('instruments');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    // Panel backplate
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(24,44,54,.92)');
    grad.addColorStop(1, 'rgba(10,26,34,.94)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(2, 6, W - 4, H - 12, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,140,.55)';
    ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffcf8f';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EMBER ISLES AIR MAIL', W / 2, 22);

    const cy = 86, r = 47;
    const xs = [58, 143, 228, 313, 398, 472];
    // Airspeed
    this.gauge(ctx, xs[0], cy, r, 'KNOTS');
    this.ticks(ctx, xs[0], cy, r, 20);
    this.needle(ctx, xs[0], cy, r, -225 + clamp(flight.speedKnots, 0, 200) / 200 * 270);
    // Attitude
    this.gauge(ctx, xs[1], cy, r, 'ATTITUDE');
    ctx.save();
    ctx.beginPath(); ctx.arc(xs[1], cy, r - 5, 0, Math.PI * 2); ctx.clip();
    ctx.translate(xs[1], cy);
    ctx.rotate(-flight.roll * DEG);
    const pitchPx = clamp(flight.pitch, -30, 30) * 1.15;
    ctx.fillStyle = '#3f7fb8'; ctx.fillRect(-r, -r + pitchPx, r * 2, r);
    ctx.fillStyle = '#8a6a44'; ctx.fillRect(-r, pitchPx, r * 2, r);
    ctx.fillStyle = '#fff3da'; ctx.fillRect(-r, pitchPx - 1.2, r * 2, 2.4);
    ctx.restore();
    ctx.strokeStyle = '#ffc95e'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(xs[1] - 24, cy); ctx.lineTo(xs[1] - 8, cy); ctx.lineTo(xs[1], cy + 6);
    ctx.lineTo(xs[1] + 8, cy); ctx.lineTo(xs[1] + 24, cy);
    ctx.stroke();
    // Altimeter: long needle hundreds, short thousands
    this.gauge(ctx, xs[2], cy, r, 'FEET');
    this.ticks(ctx, xs[2], cy, r, 10);
    const feet = flight.altitudeFeet;
    this.needle(ctx, xs[2], cy, r * 0.62, (feet / 1000) * 36, '#e8dcc0', 5);
    this.needle(ctx, xs[2], cy, r, (feet % 1000) / 1000 * 360);
    // Heading card
    this.gauge(ctx, xs[3], cy, r, 'HEADING');
    ctx.save();
    ctx.translate(xs[3], cy);
    ctx.rotate(-flight.heading * DEG);
    ctx.fillStyle = '#ffdfae';
    ctx.font = '800 13px ui-monospace, monospace';
    for (const [label, deg] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
      const a = (deg - 90) * DEG;
      ctx.fillText(label, Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66 + 4.5);
    }
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg - 90) * DEG;
      ctx.strokeStyle = 'rgba(255,240,210,.8)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
      ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#ffc95e';
    ctx.beginPath();
    ctx.moveTo(xs[3], cy - r + 3); ctx.lineTo(xs[3] - 6, cy - r + 13); ctx.lineTo(xs[3] + 6, cy - r + 13);
    ctx.closePath(); ctx.fill();
    // Vertical speed
    this.gauge(ctx, xs[4], cy, r, 'CLIMB');
    this.ticks(ctx, xs[4], cy, r, 10, 270, -225);
    this.needle(ctx, xs[4], cy, r, clamp(flight.vsiFpm, -2000, 2000) / 2000 * 135,
      flight.vsiFpm < -900 ? '#ff7a5c' : '#7df0c8');
    // Fuel + hull
    this.gauge(ctx, xs[5], cy, r - 6, 'FUEL');
    this.ticks(ctx, xs[5], cy, r - 6, 10);
    this.needle(ctx, xs[5], cy, r - 6, -225 + clamp(flight.fuel, 0, 100) / 100 * 270,
      flight.fuel < 18 ? '#ff5d47' : '#ffc95e');
    this.needle(ctx, xs[5], cy, (r - 6) * 0.6, -225 + clamp(flight.hull, 0, 100) / 100 * 270,
      '#ff8a7a', 2.4);
    ctx.textAlign = 'left';
  }
}

export { wrapDeg };
