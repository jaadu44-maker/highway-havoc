/*
 * Highway Havoc: Outlaw Riders — MVP vertical slice.
 * Single-file canvas prototype. Top-down racer with side-impact combat.
 */
(() => {
  'use strict';

  const cvs = document.getElementById('game');
  const ctx = cvs.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini.getContext('2d');

  const W = cvs.width;
  const H = cvs.height;

  // World: road runs along Y axis. Y=0 is start line, Y=FINISH_Y is finish.
  const FINISH_Y = 9000;
  const ROAD_WIDTH = 360;   // drivable
  const ROAD_LEFT = (W - ROAD_WIDTH) / 2;
  const ROAD_RIGHT = ROAD_LEFT + ROAD_WIDTH;
  const SHOULDER = 24;

  // Camera follows player; player drawn ~70% down the screen.
  const CAM_PLAYER_Y = H * 0.72;

  // ---------- Input ----------
  const keys = new Set();
  let combatPulse = { left: 0, right: 0, kick: 0 };
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
    keys.add(k);
    if (k === 'j') combatPulse.left = 1;
    if (k === 'l') combatPulse.right = 1;
    if (k === 'k') combatPulse.kick = 1;
    if (k === 'p' && state.phase === 'racing') togglePause();
    if (k === 'p' && state.phase === 'paused') togglePause();
  });
  // Nitro on Shift or N
  function nitroPressed() { return keys.has('shift') || keys.has('n'); }
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  // ---------- Utility ----------
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- Entities ----------
  function makeBike(x, y, color, isPlayer = false) {
    return {
      x, y,
      vx: 0,
      vy: -120,       // negative vy = moving forward (world y decreases when forward)
      hp: 100,
      maxHp: 100,
      color,
      isPlayer,
      width: 22,
      length: 46,
      tilt: 0,        // visual lean
      down: false,    // wiped out
      stunTimer: 0,
      attackCooldown: 0,
      flashTimer: 0,
      lap: 0,
      finishedAt: null,
      nitro: 40,      // 0..100
      maxNitro: 100,
      boosting: false,
      // AI state
      target: 'race',
      laneTarget: 0,
      lastAttack: 0,
    };
  }

  function makeCar(x, y) {
    return {
      x, y,
      vy: -rand(70, 110), // slower than player
      width: 36,
      length: 70,
      color: ['#3a4252','#5a4040','#3d5a4a','#4a3d5a','#5a553a'][(Math.random()*5)|0],
      type: 'car',
    };
  }

  function makeSpark(x, y, color = '#ffd166') {
    return {
      x, y,
      vx: rand(-180, 180),
      vy: rand(-260, -80),
      life: rand(0.35, 0.7),
      maxLife: 0.7,
      color,
    };
  }

  function makeSmoke(x, y) {
    return {
      x, y,
      vx: rand(-30, 30),
      vy: rand(-30, 10),
      life: rand(0.8, 1.4),
      maxLife: 1.4,
      r: rand(8, 14),
    };
  }

  function makeFloat(x, y, text, color = '#ffd166') {
    return { x, y, text, color, life: 1.0, maxLife: 1.0 };
  }

  // ---------- State ----------
  const state = {
    phase: 'menu',   // menu | countdown | racing | paused | end
    countdown: 3,
    elapsed: 0,
    player: null,
    rivals: [],
    cars: [],
    sparks: [],
    smoke: [],
    floats: [],
    cameraY: 0,
    cameraShake: 0,
    laneNoise: 0,
    bestSpeed: 0,
    kos: 0,
    result: null,
    timeScale: 1,       // slow-mo on takedowns
    nearMissCooldown: 0,
    boostFx: 0,         // 0..1 visual boost strength
  };

  function resetWorld() {
    state.elapsed = 0;
    state.cameraShake = 0;
    state.cameraY = 0;
    state.sparks.length = 0;
    state.smoke.length = 0;
    state.floats.length = 0;
    state.bestSpeed = 0;
    state.kos = 0;
    state.result = null;

    // Player starts at world y=0 (start line at the bottom).
    state.player = makeBike(W/2, 0, '#ff5b3a', true);

    // 5 AI rivals ahead, spread across the road
    state.rivals = [];
    const colors = ['#22d3ee','#a78bfa','#4ade80','#f472b6','#fbbf24'];
    for (let i = 0; i < 5; i++) {
      const lane = (i - 2) * 60;
      const r = makeBike(W/2 + lane, -200 - i*180, colors[i]);
      r.laneTarget = lane;
      state.rivals.push(r);
    }

    // Pre-populate traffic ahead of player along the route
    state.cars = [];
    for (let d = -300; d > -FINISH_Y - 500; d -= rand(220, 480)) {
      const lane = (Math.random() < 0.5 ? -1 : 1) * rand(40, ROAD_WIDTH/2 - 30);
      state.cars.push(makeCar(W/2 + lane, d));
    }
  }

  // ---------- Game loop ----------
  let last = performance.now();
  function loop(now) {
    const dtRaw = Math.min(0.033, (now - last) / 1000);
    last = now;

    // ease timeScale back to 1 (slow-mo recovery uses real time)
    state.timeScale = lerp(state.timeScale, 1, dtRaw * 2.5);
    state.boostFx = lerp(state.boostFx, state.player && state.player.boosting ? 1 : 0, dtRaw * 6);

    const dt = dtRaw * state.timeScale;

    if (state.phase === 'racing' || state.phase === 'countdown') update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function triggerSlowMo(intensity = 0.35, recover = 0.8) {
    // intensity = lowest time scale; recover handled by lerp in loop
    state.timeScale = Math.min(state.timeScale, intensity);
  }

  // ---------- Update ----------
  function update(dt) {
    state.elapsed += dt;

    if (state.phase === 'countdown') {
      state.countdown -= dt;
      if (state.countdown <= 0) state.phase = 'racing';
      return;
    }

    const p = state.player;

    // --- Player input -> physics ---
    if (!p.down && p.stunTimer <= 0) {
      const throttle = keys.has('w') || keys.has('arrowup') ? 1 : 0;
      const brake = keys.has('s') || keys.has('arrowdown') ? 1 : 0;
      const steerL = keys.has('a') || keys.has('arrowleft') ? 1 : 0;
      const steerR = keys.has('d') || keys.has('arrowright') ? 1 : 0;
      const wantBoost = nitroPressed() && p.nitro > 4 && throttle;

      p.boosting = wantBoost;
      if (wantBoost) p.nitro = Math.max(0, p.nitro - 28 * dt);
      else p.nitro = Math.min(p.maxNitro, p.nitro + 4 * dt); // passive trickle

      // forward speed (vy is negative = forward through world)
      const boostSpeed = wantBoost ? -520 : 0;
      const targetSpeed = throttle ? (-340 + boostSpeed) : brake ? -60 : -160;
      p.vy = lerp(p.vy, targetSpeed, throttle ? (wantBoost ? 3.2 : 1.6) * dt : brake ? 3 * dt : 0.8 * dt);

      // steering — coupled to speed for feel
      const speedFactor = clamp(Math.abs(p.vy) / 340, 0.4, 1);
      const steerInput = (steerR - steerL);
      p.vx = lerp(p.vx, steerInput * 260 * speedFactor, 6 * dt);
      p.tilt = lerp(p.tilt, steerInput * 0.5, 8 * dt);

      // boost flame particles
      if (wantBoost && Math.random() < 0.7) {
        const flame = makeSpark(p.x + rand(-3, 3), p.y + p.length/2 + 6, Math.random() < 0.5 ? '#ff5b3a' : '#ffd166');
        flame.vy = rand(120, 220);
        flame.vx = rand(-30, 30);
        flame.life = 0.25;
        flame.maxLife = 0.25;
        state.sparks.push(flame);
      }
    } else if (p.down) {
      // Skidding to a halt
      p.vx *= Math.pow(0.001, dt);
      p.vy *= Math.pow(0.05, dt);
      p.stunTimer -= dt;
      if (p.stunTimer <= 0) {
        p.down = false;
        p.tilt = 0;
        p.vy = -120;
      }
    } else if (p.stunTimer > 0) {
      p.stunTimer -= dt;
      p.tilt = lerp(p.tilt, 0, 6 * dt);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Lateral clamp to road + shoulder grind
    const minX = ROAD_LEFT + 12;
    const maxX = ROAD_RIGHT - 12;
    if (p.x < minX) {
      p.x = minX;
      p.vx = Math.max(0, p.vx);
      grindShoulder(p);
    } else if (p.x > maxX) {
      p.x = maxX;
      p.vx = Math.min(0, p.vx);
      grindShoulder(p);
    }

    // Track best speed
    state.bestSpeed = Math.max(state.bestSpeed, Math.abs(p.vy));

    // --- Combat (player) ---
    if (p.attackCooldown > 0) p.attackCooldown -= dt;
    if (p.attackCooldown <= 0 && !p.down) {
      if (combatPulse.left) tryAttack(p, -1, 'punch');
      if (combatPulse.right) tryAttack(p, +1, 'punch');
      if (combatPulse.kick) tryAttack(p, 0, 'kick');
    }
    combatPulse.left = combatPulse.right = combatPulse.kick = 0;

    // --- Rivals AI ---
    for (const r of state.rivals) {
      updateRival(r, dt, p);
    }

    // --- Cars (traffic) ---
    for (const c of state.cars) {
      c.y += c.vy * dt;
    }

    // --- Collisions: player vs cars ---
    for (const c of state.cars) {
      if (overlap(p, c)) {
        const dx = p.x - c.x;
        // sideswipe vs rear-end
        const rearEnd = Math.abs(dx) < (c.width/2 + p.width/2) - 8;
        applyDamage(p, rearEnd ? 28 : 12, 'CAR');
        spawnImpact(p.x, (p.y + c.y)/2, '#ffd166', 14);
        state.cameraShake = Math.max(state.cameraShake, rearEnd ? 14 : 7);
        if (rearEnd) {
          p.down = true; p.stunTimer = 1.4; p.tilt = (Math.random() < 0.5 ? -1 : 1) * 1.3;
        }
        // bump
        p.vx += (dx > 0 ? 1 : -1) * 260;
        p.vy *= 0.55;
        // push car aside slightly
        c.x += (dx > 0 ? -1 : 1) * 4;
      }
    }

    // --- Collisions: rival vs cars ---
    for (const r of state.rivals) {
      if (r.down) continue;
      for (const c of state.cars) {
        if (overlap(r, c)) {
          applyDamage(r, 20, 'CAR');
          spawnImpact(r.x, (r.y + c.y)/2, '#ffd166', 8);
          if (r.hp > 0) {
            r.down = true; r.stunTimer = 1.8;
            r.vy *= 0.4;
          }
        }
      }
    }

    // --- Collisions: rival vs player (passive bump if same y) ---
    for (const r of state.rivals) {
      if (r.down) continue;
      if (overlap(p, r)) {
        const dx = p.x - r.x;
        const push = 120;
        p.vx += (dx > 0 ? 1 : -1) * push * dt * 8;
        r.vx += (dx > 0 ? -1 : 1) * push * dt * 8;
        applyDamage(p, 4 * dt * 10, 'BUMP', true);
      }
    }

    // --- Near-miss rewards (nitro gain when passing close to traffic) ---
    if (state.nearMissCooldown > 0) state.nearMissCooldown -= dt;
    if (state.nearMissCooldown <= 0 && !p.down && Math.abs(p.vy) > 240) {
      for (const c of state.cars) {
        const dx = Math.abs(p.x - c.x);
        const dy = p.y - c.y;
        // close, beside us, and we're moving forward past it
        if (dx > 22 && dx < 44 && dy > -8 && dy < 30) {
          p.nitro = Math.min(p.maxNitro, p.nitro + 14);
          state.floats.push(makeFloat(p.x, p.y - 32, 'NEAR MISS +NITRO', '#22d3ee'));
          state.nearMissCooldown = 0.7;
          break;
        }
      }
    }

    // --- Cull cars far behind ---
    state.cars = state.cars.filter(c => c.y < p.y + 400);
    // Spawn replacement traffic ahead occasionally so road stays populated
    if (state.cars.length < 22 && Math.random() < dt * 1.2) {
      const lane = (Math.random() < 0.5 ? -1 : 1) * rand(40, ROAD_WIDTH/2 - 30);
      state.cars.push(makeCar(W/2 + lane, p.y - rand(700, 1200)));
    }

    // --- Particles ---
    for (const s of state.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 800 * dt; // gravity-ish
      s.life -= dt;
    }
    state.sparks = state.sparks.filter(s => s.life > 0);

    for (const sm of state.smoke) {
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.r += 12 * dt;
      sm.life -= dt;
    }
    state.smoke = state.smoke.filter(sm => sm.life > 0);

    for (const f of state.floats) {
      f.y -= 60 * dt;
      f.life -= dt;
    }
    state.floats = state.floats.filter(f => f.life > 0);

    // Tire smoke trail when hard turning
    if (!p.down && Math.abs(p.vx) > 200 && Math.abs(p.vy) > 200) {
      state.smoke.push(makeSmoke(p.x, p.y + 18));
    }

    // Camera shake decay
    state.cameraShake *= Math.pow(0.001, dt);

    // --- Finish check ---
    if (!p.finishedAt && -p.y >= FINISH_Y) {
      p.finishedAt = state.elapsed;
      finishRace('WIN');
    }
    if (p.hp <= 0 && state.phase === 'racing') {
      finishRace('WRECKED');
    }

    // HUD
    updateHud();
  }

  function grindShoulder(b) {
    if (Math.abs(b.vy) > 120 && Math.random() < 0.45) {
      state.sparks.push(makeSpark(b.x, b.y + 14, '#ffd166'));
    }
  }

  function overlap(a, b) {
    return Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
           Math.abs(a.y - b.y) < (a.length + b.length) / 2;
  }

  function applyDamage(b, dmg, label, silent = false) {
    if (b.down && b.hp <= 0) return;
    b.hp -= dmg;
    b.flashTimer = 0.18;
    if (!silent) {
      state.floats.push(makeFloat(b.x, b.y - 28, `-${Math.round(dmg)} ${label}`, b.isPlayer ? '#ef4444' : '#ffd166'));
    }
    if (b.hp <= 0) {
      b.hp = 0;
      b.down = true;
      b.stunTimer = 999;
      spawnImpact(b.x, b.y, b.color, 26);
      if (!b.isPlayer) {
        state.kos += 1;
        state.floats.push(makeFloat(b.x, b.y - 50, 'TAKEDOWN', '#4ade80'));
        // Slow-motion takedown + nitro refill
        triggerSlowMo(0.25);
        state.cameraShake = Math.max(state.cameraShake, 12);
        if (state.player) {
          state.player.nitro = Math.min(state.player.maxNitro, state.player.nitro + 35);
        }
      }
    }
  }

  function spawnImpact(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      state.sparks.push(makeSpark(x, y, color));
    }
    for (let i = 0; i < count/3; i++) {
      state.smoke.push(makeSmoke(x, y));
    }
  }

  function tryAttack(attacker, dir, kind) {
    attacker.attackCooldown = kind === 'kick' ? 0.55 : 0.35;
    // pick target: any bike within range in that direction
    const reach = 56;
    const yReach = 42;
    const candidates = [...state.rivals];
    if (!attacker.isPlayer) candidates.push(state.player);
    let target = null;
    let bestD = Infinity;
    for (const t of candidates) {
      if (t === attacker || t.down) continue;
      const dx = t.x - attacker.x;
      const dy = t.y - attacker.y;
      if (kind === 'kick') {
        // kick hits anyone behind within yReach
        if (dy > 0 && dy < 90 && Math.abs(dx) < reach) {
          const d = Math.abs(dx) + dy*0.4;
          if (d < bestD) { bestD = d; target = t; }
        }
      } else {
        // punch: side, same direction
        if (Math.sign(dx) === Math.sign(dir) && Math.abs(dx) < reach && Math.abs(dy) < yReach) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d < bestD) { bestD = d; target = t; }
        }
      }
    }
    if (target) {
      const dmg = kind === 'kick' ? 22 : 16;
      applyDamage(target, dmg, kind.toUpperCase());
      // knockback
      const dx = target.x - attacker.x;
      target.vx += (dx > 0 ? 1 : -1) * 180;
      // visual
      spawnImpact((attacker.x + target.x)/2, (attacker.y + target.y)/2, '#ffd166', 7);
      state.cameraShake = Math.max(state.cameraShake, attacker.isPlayer ? 5 : 2);
    } else {
      // whiff puff
      state.smoke.push(makeSmoke(attacker.x + dir * 24, attacker.y));
    }
  }

  function updateRival(r, dt, player) {
    if (r.down) {
      r.vy *= Math.pow(0.05, dt);
      r.vx *= Math.pow(0.001, dt);
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      if (r.hp > 0) {
        r.stunTimer -= dt;
        if (r.stunTimer <= 0) {
          r.down = false;
          r.vy = -180;
        }
      }
      return;
    }

    // Base race speed (slightly varied)
    const baseSpeed = -240 - (Math.sin(state.elapsed * 0.7 + r.x * 0.01) * 30);

    // Lane targeting: drift toward laneTarget but avoid cars and player when close
    let desiredX = W/2 + r.laneTarget;
    // re-pick lane occasionally
    if (Math.random() < dt * 0.15) {
      r.laneTarget = (Math.random() - 0.5) * (ROAD_WIDTH - 80);
    }

    // Dodge cars in front
    for (const c of state.cars) {
      const dy = c.y - r.y;
      if (dy > -260 && dy < 0 && Math.abs(c.x - r.x) < 50) {
        desiredX = c.x + (c.x < W/2 ? 70 : -70);
        break;
      }
    }

    // If near player, attempt attack
    const dxp = player.x - r.x;
    const dyp = player.y - r.y;
    if (Math.abs(dyp) < 60 && Math.abs(dxp) < 90 && r.attackCooldown <= 0 && !player.down) {
      // close in
      desiredX = player.x + (dxp > 0 ? -34 : 34);
      // try side punch toward player
      if (Math.abs(dxp) < 56) {
        tryAttack(r, dxp > 0 ? 1 : -1, 'punch');
      }
    }

    if (r.attackCooldown > 0) r.attackCooldown -= dt;

    // Steer
    const steer = clamp((desiredX - r.x) * 3.2, -260, 260);
    r.vx = lerp(r.vx, steer, 4 * dt);
    r.vy = lerp(r.vy, baseSpeed, 1.2 * dt);
    r.tilt = lerp(r.tilt, clamp(r.vx / 260, -1, 1) * 0.45, 8 * dt);

    r.x += r.vx * dt;
    r.y += r.vy * dt;

    // road clamp
    if (r.x < ROAD_LEFT + 12) { r.x = ROAD_LEFT + 12; r.vx = Math.max(0, r.vx); }
    if (r.x > ROAD_RIGHT - 12) { r.x = ROAD_RIGHT - 12; r.vx = Math.min(0, r.vx); }

    // finish check
    if (!r.finishedAt && -r.y >= FINISH_Y) r.finishedAt = state.elapsed;
  }

  // ---------- Render ----------
  function render() {
    const p = state.player;
    state.cameraY = p ? p.y - (H - CAM_PLAYER_Y) : 0;
    const shakeAmt = state.cameraShake + state.boostFx * 3;
    const shakeX = (Math.random() - 0.5) * shakeAmt;
    const shakeY = (Math.random() - 0.5) * shakeAmt;

    // Background gradient sky->ground
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0a0d18');
    sky.addColorStop(0.55, '#0d1018');
    sky.addColorStop(1, '#070810');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Distant city silhouette (parallax)
    drawSkyline(p ? p.y : 0);

    ctx.save();
    // FOV-like zoom during boost — camera lurches forward
    if (state.boostFx > 0.02) {
      const z = 1 + state.boostFx * 0.07;
      ctx.translate(W/2, CAM_PLAYER_Y);
      ctx.scale(z, z);
      ctx.translate(-W/2, -CAM_PLAYER_Y);
    }
    ctx.translate(shakeX, shakeY);

    drawRoad();
    drawFinishLine();

    // Draw entities sorted by world Y so things further (smaller y in world) draw first
    const entities = [];
    for (const c of state.cars) entities.push({ y: c.y, draw: () => drawCar(c) });
    for (const r of state.rivals) entities.push({ y: r.y, draw: () => drawBike(r) });
    if (p) entities.push({ y: p.y, draw: () => drawBike(p) });
    entities.sort((a, b) => a.y - b.y);
    for (const e of entities) e.draw();

    // Smoke under particles
    drawSmoke();
    drawSparks();
    drawFloats();

    ctx.restore();

    // Boost speed lines (vertical streaks at screen edges) intensify with boost
    if (state.boostFx > 0.02) {
      const a = state.boostFx;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.18 * a})`;
      for (let i = 0; i < 18; i++) {
        const x = (i / 17) * W;
        const edge = 1 - Math.min(1, Math.abs(x - W/2) / (W/2));
        const sideBias = 1 - edge;          // stronger at edges
        if (Math.random() < 0.6) {
          const h = 30 + Math.random() * 80;
          const y = (state.elapsed * 1400 + i * 73) % (H + h) - h;
          ctx.globalAlpha = 0.6 * a * sideBias;
          ctx.fillRect(x, y, 1.5, h);
        }
      }
      ctx.globalAlpha = 1;

      // chromatic edge glow
      const g = ctx.createRadialGradient(W/2, CAM_PLAYER_Y, H * 0.2, W/2, CAM_PLAYER_Y, H * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(255, 91, 58, ${0.22 * a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // Slow-mo color tint
    if (state.timeScale < 0.85) {
      const t = (1 - state.timeScale) * 0.45;
      ctx.fillStyle = `rgba(34, 211, 238, ${t * 0.18})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(255, 255, 255, ${t * 0.05})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Vignette + scanline
    drawVignette();

    // Phase overlays in canvas
    if (state.phase === 'countdown') drawCountdown();
    if (state.phase === 'paused') drawPaused();

    drawMinimap();
  }

  function worldToScreenY(wy) {
    return wy - state.cameraY;
  }

  function drawSkyline(playerY) {
    const offset = (playerY * 0.04) % 200;
    ctx.save();
    ctx.translate(0, 40);
    // far ridges
    ctx.fillStyle = '#11151f';
    ctx.beginPath();
    ctx.moveTo(0, 110);
    for (let x = -200; x <= W + 200; x += 40) {
      const h = 60 + Math.sin((x + offset) * 0.02) * 30 + Math.cos(x * 0.013) * 20;
      ctx.lineTo(x, 110 - h * 0.4);
    }
    ctx.lineTo(W, 110);
    ctx.closePath();
    ctx.fill();

    // city silhouette + windows
    ctx.fillStyle = '#161b27';
    for (let x = -100; x < W + 100; x += 30) {
      const seed = Math.sin(x * 0.31) * 0.5 + 0.5;
      const h = 40 + seed * 80;
      ctx.fillRect(x, 130 - h, 26, h);
    }
    // window dots
    ctx.fillStyle = 'rgba(255, 209, 102, 0.6)';
    for (let x = -100; x < W + 100; x += 30) {
      const seed = Math.sin(x * 0.31) * 0.5 + 0.5;
      const h = 40 + seed * 80;
      for (let wy = 130 - h + 10; wy < 130 - 8; wy += 9) {
        if (((x * wy + Math.floor(state.elapsed * 0.3)) % 7) < 2) {
          ctx.fillRect(x + 6, wy, 3, 3);
        }
      }
    }
    ctx.restore();
  }

  function drawRoad() {
    // shoulder
    ctx.fillStyle = '#1a1d27';
    ctx.fillRect(ROAD_LEFT - SHOULDER, 0, ROAD_WIDTH + SHOULDER * 2, H);
    // road
    const road = ctx.createLinearGradient(ROAD_LEFT, 0, ROAD_RIGHT, 0);
    road.addColorStop(0, '#1c1f29');
    road.addColorStop(0.5, '#22252f');
    road.addColorStop(1, '#1c1f29');
    ctx.fillStyle = road;
    ctx.fillRect(ROAD_LEFT, 0, ROAD_WIDTH, H);

    // edge lines
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ROAD_LEFT + 6, 0); ctx.lineTo(ROAD_LEFT + 6, H);
    ctx.moveTo(ROAD_RIGHT - 6, 0); ctx.lineTo(ROAD_RIGHT - 6, H);
    ctx.stroke();

    // lane dashes — scroll relative to camera
    ctx.strokeStyle = 'rgba(244, 246, 251, 0.6)';
    ctx.lineWidth = 3;
    ctx.setLineDash([24, 28]);
    const dashOffset = (-state.cameraY) % 52;
    ctx.lineDashOffset = dashOffset;
    const laneXs = [W/2 - ROAD_WIDTH/6, W/2 + ROAD_WIDTH/6];
    for (const lx of laneXs) {
      ctx.beginPath();
      ctx.moveTo(lx, 0); ctx.lineTo(lx, H);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // subtle horizontal speed streaks (motion blur)
    const speed = state.player ? Math.abs(state.player.vy) : 0;
    if (speed > 100) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.06, speed / 6000)})`;
      for (let i = 0; i < 22; i++) {
        const y = (i * 30 + (-state.cameraY * 4) % 30) % H;
        ctx.fillRect(ROAD_LEFT + 8, y, ROAD_WIDTH - 16, 1.2);
      }
    }
  }

  function drawFinishLine() {
    const fy = worldToScreenY(-FINISH_Y);
    if (fy < -40 || fy > H + 40) return;
    const tileW = 18;
    const tileH = 18;
    for (let i = 0; i < (ROAD_WIDTH / tileW); i++) {
      ctx.fillStyle = i % 2 === 0 ? '#f4f6fb' : '#0b0d14';
      ctx.fillRect(ROAD_LEFT + i * tileW, fy - tileH, tileW, tileH);
      ctx.fillStyle = i % 2 === 0 ? '#0b0d14' : '#f4f6fb';
      ctx.fillRect(ROAD_LEFT + i * tileW, fy, tileW, tileH);
    }
    // banner text
    ctx.fillStyle = 'rgba(255, 91, 58, 0.9)';
    ctx.fillRect(ROAD_LEFT, fy - 60, ROAD_WIDTH, 18);
    ctx.fillStyle = '#0b0d14';
    ctx.font = 'bold 14px -apple-system, Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FINISH LINE', W/2, fy - 46);
  }

  function drawBike(b) {
    const sy = worldToScreenY(b.y);
    if (sy < -80 || sy > H + 80) return;

    ctx.save();
    ctx.translate(b.x, sy);
    ctx.rotate(b.tilt * 0.18);

    // shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 8, b.width * 0.8, b.length * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (b.down) {
      // crashed: bike sideways
      ctx.rotate(Math.PI / 2);
      ctx.globalAlpha = 0.85;
    }

    // tire trail back
    ctx.fillStyle = '#0b0d14';
    ctx.fillRect(-3, -b.length/2 + 4, 6, 12); // front tire
    ctx.fillRect(-3, b.length/2 - 16, 6, 12); // rear tire

    // frame
    const flash = b.flashTimer > 0;
    if (flash) b.flashTimer -= 0.016;
    ctx.fillStyle = flash ? '#ffffff' : b.color;
    roundRect(ctx, -b.width/2 + 2, -b.length/2 + 12, b.width - 4, b.length - 24, 4);
    ctx.fill();

    // tank/seat detail
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-b.width/2 + 5, -4, b.width - 10, 14);

    // rider
    ctx.fillStyle = '#1a1d27';
    ctx.beginPath();
    ctx.arc(0, -2, 6, 0, Math.PI * 2);
    ctx.fill();
    // helmet visor
    ctx.fillStyle = b.isPlayer ? '#ffd166' : '#6a7384';
    ctx.fillRect(-4, -5, 8, 2);

    // arms / lean
    ctx.strokeStyle = '#1a1d27';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-5, 0); ctx.lineTo(-9, 8);
    ctx.moveTo(5, 0); ctx.lineTo(9, 8);
    ctx.stroke();

    // headlight glow (only forward / on top side since top = forward)
    if (!b.down) {
      const grd = ctx.createRadialGradient(0, -b.length/2, 2, 0, -b.length/2 - 40, 80);
      grd.addColorStop(0, b.isPlayer ? 'rgba(255, 230, 180, 0.65)' : 'rgba(180, 220, 255, 0.45)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.ellipse(0, -b.length/2 - 26, 22, 60, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // health pip above rivals
    if (!b.isPlayer) {
      const pct = b.hp / b.maxHp;
      const w = 30;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(b.x - w/2, sy - b.length/2 - 10, w, 4);
      ctx.fillStyle = pct > 0.5 ? '#4ade80' : pct > 0.25 ? '#ffd166' : '#ef4444';
      ctx.fillRect(b.x - w/2, sy - b.length/2 - 10, w * pct, 4);
    }
  }

  function drawCar(c) {
    const sy = worldToScreenY(c.y);
    if (sy < -80 || sy > H + 80) return;
    ctx.save();
    ctx.translate(c.x, sy);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, -c.width/2 + 2, -c.length/2 + 6, c.width, c.length, 6);
    ctx.fill();

    // body
    ctx.fillStyle = c.color;
    roundRect(ctx, -c.width/2, -c.length/2, c.width, c.length, 6);
    ctx.fill();

    // windshields
    ctx.fillStyle = 'rgba(180, 220, 255, 0.18)';
    roundRect(ctx, -c.width/2 + 4, -c.length/2 + 8, c.width - 8, 18, 3);
    ctx.fill();
    roundRect(ctx, -c.width/2 + 4, c.length/2 - 22, c.width - 8, 14, 3);
    ctx.fill();

    // roof line
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(-c.width/2 + 4, -2, c.width - 8, 4);

    // tail lights (we're driving same direction; rear faces player)
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-c.width/2 + 3, c.length/2 - 4, 8, 3);
    ctx.fillRect(c.width/2 - 11, c.length/2 - 4, 8, 3);

    ctx.restore();
  }

  function drawSparks() {
    for (const s of state.sparks) {
      const sy = worldToScreenY(s.y);
      const a = s.life / s.maxLife;
      ctx.fillStyle = s.color;
      ctx.globalAlpha = a;
      ctx.fillRect(s.x, sy, 2.5, 2.5);
    }
    ctx.globalAlpha = 1;
  }

  function drawSmoke() {
    for (const sm of state.smoke) {
      const sy = worldToScreenY(sm.y);
      const a = (sm.life / sm.maxLife) * 0.35;
      ctx.fillStyle = `rgba(180, 180, 200, ${a})`;
      ctx.beginPath();
      ctx.arc(sm.x, sy, sm.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFloats() {
    ctx.textAlign = 'center';
    for (const f of state.floats) {
      const sy = worldToScreenY(f.y);
      const a = clamp(f.life / f.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#000';
      ctx.font = 'bold 13px -apple-system, Inter, sans-serif';
      ctx.fillText(f.text, f.x + 1, sy + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, sy);
    }
    ctx.globalAlpha = 1;
  }

  function drawVignette() {
    const g = ctx.createRadialGradient(W/2, H/2, H * 0.4, W/2, H/2, H * 0.85);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawCountdown() {
    const n = Math.ceil(state.countdown);
    if (n <= 0) return;
    ctx.fillStyle = 'rgba(7,8,13,0.4)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 140px -apple-system, Inter, sans-serif';
    const scale = 1 + (state.countdown - Math.floor(state.countdown)) * 0.4;
    ctx.save();
    ctx.translate(W/2, H/2);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#0b0d14';
    ctx.fillText(n, 4, 4 + 40);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(n, 0, 40);
    ctx.restore();
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(7,8,13,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f6fb';
    ctx.font = 'bold 44px -apple-system, Inter, sans-serif';
    ctx.fillText('PAUSED', W/2, H/2);
    ctx.font = '13px -apple-system, Inter, sans-serif';
    ctx.fillStyle = '#aab3c2';
    ctx.fillText('Press P to resume', W/2, H/2 + 26);
  }

  function drawMinimap() {
    const w = mini.width, h = mini.height;
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = 'rgba(255,255,255,0.06)';
    mctx.fillRect(0, 0, w, h);

    // finish marker
    const fx = w - 10;
    mctx.fillStyle = '#ffd166';
    mctx.fillRect(fx, 6, 4, h - 12);

    // start marker
    mctx.fillStyle = '#4ade80';
    mctx.fillRect(6, 6, 4, h - 12);

    // player + rivals — map worldY (-FINISH_Y..0) to x (left..right)
    const map = (b) => {
      const t = clamp(-b.y / FINISH_Y, 0, 1);
      return 10 + t * (w - 20);
    };

    if (state.player) {
      for (const r of state.rivals) {
        mctx.fillStyle = r.down ? 'rgba(106, 115, 132, 0.5)' : r.color;
        mctx.beginPath();
        mctx.arc(map(r), h/2, 3, 0, Math.PI * 2);
        mctx.fill();
      }
      mctx.fillStyle = '#ff5b3a';
      mctx.beginPath();
      mctx.arc(map(state.player), h/2, 4, 0, Math.PI * 2);
      mctx.fill();
    }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------- HUD ----------
  const hpFill = document.getElementById('hpFill');
  const distFill = document.getElementById('distFill');
  const nitroFill = document.getElementById('nitroFill');
  const speedEl = document.getElementById('speed');
  const posEl = document.getElementById('position');
  const tipEl = document.getElementById('tip');

  function updateHud() {
    const p = state.player;
    if (!p) return;
    const hpPct = clamp(p.hp / p.maxHp, 0, 1);
    hpFill.style.width = (hpPct * 100) + '%';
    hpFill.classList.toggle('warn', hpPct < 0.5 && hpPct >= 0.25);
    hpFill.classList.toggle('crit', hpPct < 0.25);

    const distPct = clamp(-p.y / FINISH_Y, 0, 1);
    distFill.style.width = (distPct * 100) + '%';

    const nitroPct = clamp(p.nitro / p.maxNitro, 0, 1);
    nitroFill.style.width = (nitroPct * 100) + '%';
    nitroFill.classList.toggle('active', !!p.boosting);

    // crude speed conversion
    const mph = Math.round(Math.abs(p.vy) * 0.45);
    speedEl.firstChild.textContent = mph + ' ';

    // position = 1 + number of rivals further along
    const ahead = state.rivals.filter(r => !r.down && r.y < p.y).length;
    posEl.textContent = (ahead + 1) + '/6';

    if (p.hp < 30) {
      tipEl.textContent = 'CRITICAL — back off, dodge traffic, recover';
    } else if (state.kos >= 3) {
      tipEl.textContent = `OUTLAW STREAK · ${state.kos} riders down`;
    }
  }

  // ---------- Phase control ----------
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayBody = document.getElementById('overlayBody');
  const startBtn = document.getElementById('startBtn');

  function showOverlay(title, body, btn = 'START RACE') {
    overlayTitle.textContent = title;
    overlayBody.innerHTML = body;
    startBtn.textContent = btn;
    overlay.classList.add('show');
  }
  function hideOverlay() { overlay.classList.remove('show'); }

  function startRace() {
    resetWorld();
    state.phase = 'countdown';
    state.countdown = 3.0;
    hideOverlay();
  }

  function togglePause() {
    if (state.phase === 'racing') {
      state.phase = 'paused';
    } else if (state.phase === 'paused') {
      state.phase = 'racing';
    }
  }

  function finishRace(reason) {
    state.phase = 'end';
    const p = state.player;
    const time = p.finishedAt ? p.finishedAt.toFixed(2) + 's' : '—';
    const ahead = state.rivals.filter(r => !r.down && r.y < p.y).length;
    const place = ahead + 1;
    const placeLabel = place === 1 ? '1st' : place === 2 ? '2nd' : place === 3 ? '3rd' : place + 'th';

    let title, body, btn;
    if (reason === 'WIN') {
      title = 'WINNER';
      body = `You crossed the line ${placeLabel} of 6. The outlaws are scattered behind you.`;
      btn = 'RACE AGAIN';
    } else {
      title = 'WRECKED';
      body = `Bike's totaled. Health hit zero before the line. You were running ${placeLabel}.`;
      btn = 'TRY AGAIN';
    }

    body += `
      <div class="result-stats">
        <div class="result-stat"><div class="l">TIME</div><div class="v">${time}</div></div>
        <div class="result-stat"><div class="l">KOs</div><div class="v">${state.kos}</div></div>
        <div class="result-stat"><div class="l">TOP MPH</div><div class="v">${Math.round(state.bestSpeed * 0.45)}</div></div>
      </div>
    `;
    showOverlay(title, body, btn);
  }

  startBtn.addEventListener('click', startRace);

  // Initial overlay already visible from HTML.
  requestAnimationFrame(loop);
})();
