import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Play, RotateCcw, Zap, Shield, Trophy, HeartPulse } from "lucide-react";

const W = 420;
const H = 720;
const LANES = [86, 156, 226, 296];
const ROAD_X = 55;
const ROAD_W = 310;
const ROAD_RIGHT = ROAD_X + ROAD_W;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const vehicleColors = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#38bdf8", "#a855f7", "#f43f5e"];

export default function HighwayHavoc() {
  const canvasRef = useRef(null);
  const [running, setRunning] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [best, setBest] = useState(0);
  const [hud, setHud] = useState({ health: 100, boost: 100, score: 0, msg: "HIGHWAY HAVOC" });

  // All game state in refs — no stale closures, no per-frame re-renders.
  const sRef = useRef({
    player: { x: LANES[1], y: 575, w: 36, h: 68, inv: 0, attack: 0, attackCd: 0, boostActive: false },
    cars: [], enemies: [], pickups: [], particles: [],
    lines: [0, 160, 320, 480, 640],
    spawn: { car: 0, enemy: 120, pickup: 260 },
    health: 100, boost: 100, score: 0,
    msg: "HIGHWAY HAVOC",
    running: false, gameOver: false,
    idCounter: 0,
  });
  const keysRef = useRef({});
  const attackPulseRef = useRef(false);
  const lastTimeRef = useRef(performance.now());
  const hudClockRef = useRef(0);

  const newId = () => ++sRef.current.idCounter;
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  const reset = () => {
    const s = sRef.current;
    s.player = { x: LANES[1], y: 575, w: 36, h: 68, inv: 0, attack: 0, attackCd: 0, boostActive: false };
    s.cars = []; s.enemies = []; s.pickups = []; s.particles = [];
    s.lines = [0, 160, 320, 480, 640];
    s.spawn = { car: 0, enemy: 120, pickup: 260 };
    s.health = 100; s.boost = 100; s.score = 0;
    s.msg = "SURVIVE THE HIGHWAY";
    s.running = true; s.gameOver = false;
    setHud({ health: 100, boost: 100, score: 0, msg: s.msg });
    setRunning(true);
    setGameOver(false);
    lastTimeRef.current = performance.now();
  };

  // Keyboard — edge-trigger attack to fix infinite-attack bug
  useEffect(() => {
    const down = (e) => {
      const k = e.key.toLowerCase();
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(k)) e.preventDefault();
      if ((k === " " || k === "f") && !keysRef.current[k]) attackPulseRef.current = true;
      keysRef.current[k] = true;
    };
    const up = (e) => { keysRef.current[e.key.toLowerCase()] = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Single RAF loop, mounted once
  useEffect(() => {
    let rafId;
    const loop = (now) => {
      const dt = Math.min(32, now - lastTimeRef.current) / 16.67;
      lastTimeRef.current = now;
      const s = sRef.current;
      if (s.running && !s.gameOver) update(dt);
      render();
      // Push HUD ~10Hz instead of every frame
      hudClockRef.current += dt;
      if (hudClockRef.current > 6) {
        hudClockRef.current = 0;
        setHud({
          health: Math.floor(s.health),
          boost: Math.floor(s.boost),
          score: Math.floor(s.score),
          msg: s.msg,
        });
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  function damagePlayer(amount, text) {
    const s = sRef.current;
    if (s.player.inv > 0) return;
    s.player.inv = 45;
    s.health = Math.max(0, s.health - amount);
    s.msg = text;
    if (s.health <= 0) {
      s.gameOver = true;
      s.running = false;
      s.msg = "WRECKED OUT";
      setBest((b) => Math.max(b, Math.floor(s.score)));
      setRunning(false);
      setGameOver(true);
    }
  }

  function update(dt) {
    const s = sRef.current;
    const p = s.player;
    const k = keysRef.current;
    const boosting = (k.shift) && s.boost > 4;
    p.boostActive = boosting;
    const speed = boosting ? 9.5 : 6.3;

    if (k.arrowleft || k.a) p.x -= speed * dt;
    if (k.arrowright || k.d) p.x += speed * dt;
    if (k.arrowup || k.w) p.y -= 3.4 * dt;
    if (k.arrowdown || k.s) p.y += 3.4 * dt;
    p.x = clamp(p.x, ROAD_X + 8, ROAD_RIGHT - 44);
    p.y = clamp(p.y, 430, 620);

    if (p.inv > 0) p.inv -= dt;
    if (p.attack > 0) p.attack -= dt;
    if (p.attackCd > 0) p.attackCd -= dt;
    if (attackPulseRef.current && p.attackCd <= 0) {
      p.attack = 10;
      p.attackCd = 22;
    }
    attackPulseRef.current = false;

    s.boost = clamp(s.boost + (boosting ? -1.0 : 0.34) * dt, 0, 100);
    const worldSpeed = boosting ? 11.5 : 7.4;

    s.lines = s.lines.map((y) => (y + worldSpeed * dt) % 800);

    s.spawn.car -= dt; s.spawn.enemy -= dt; s.spawn.pickup -= dt;
    if (s.spawn.car <= 0) {
      const lane = pick(LANES);
      s.cars.push({ id: newId(), x: lane - 3, y: -105, w: 44, h: 82, color: pick(vehicleColors), speed: rand(1.2, 3.2) });
      s.spawn.car = rand(32, 58);
    }
    if (s.spawn.enemy <= 0) {
      const lane = pick(LANES);
      s.enemies.push({ id: newId(), x: lane, y: -90, w: 36, h: 68, color: pick(["#dc2626", "#9333ea", "#ea580c"]), hp: 2, speed: rand(2, 4.2), drift: rand(-0.55, 0.55) });
      s.spawn.enemy = rand(115, 190);
    }
    if (s.spawn.pickup <= 0) {
      s.pickups.push({ id: newId(), x: pick(LANES) + 5, y: -40, type: Math.random() > 0.45 ? "boost" : "health" });
      s.spawn.pickup = rand(230, 360);
    }

    for (const c of s.cars) c.y += (worldSpeed - c.speed) * dt;
    for (const e of s.enemies) {
      e.y += (worldSpeed - e.speed) * dt;
      e.x += e.drift * dt;
      if (Math.abs(e.y - p.y) < 145) e.x += Math.sign(p.x - e.x) * 0.45 * dt;
      // bounce drift off road edges
      if (e.x <= ROAD_X + 8) { e.x = ROAD_X + 8; e.drift = Math.abs(e.drift); }
      else if (e.x >= ROAD_RIGHT - 44) { e.x = ROAD_RIGHT - 44; e.drift = -Math.abs(e.drift); }
    }
    for (const u of s.pickups) u.y += worldSpeed * dt;
    for (const q of s.particles) q.life -= dt;

    const pr = { x: p.x, y: p.y, w: p.w, h: p.h };
    for (const c of s.cars) {
      if (overlap(pr, c)) {
        s.particles.push({ x: p.x - 3, y: p.y - 12, life: 28 });
        damagePlayer(27, "CAR HIT!");
        c.y = H + 200;
      }
    }
    for (const e of s.enemies) {
      const er = { x: e.x, y: e.y, w: e.w, h: e.h };
      if (p.attack > 0) {
        const ab = { x: p.x + 24, y: p.y + 12, w: 68, h: 42 };
        if (overlap(ab, er)) {
          e.hp -= 1;
          e.x += 28;
          p.attack = 0;
          s.msg = "TAKEDOWN HIT!";
          if (e.hp <= 0) {
            s.particles.push({ x: e.x, y: e.y, life: 28 });
            e.y = H + 200;
            s.score += 300;
          }
        }
      }
      if (overlap(pr, er)) {
        s.particles.push({ x: p.x, y: p.y, life: 28 });
        damagePlayer(18, "BIKER CRASH!");
        e.y = H + 160;
      }
    }
    for (const u of s.pickups) {
      if (overlap(pr, { x: u.x, y: u.y, w: 28, h: 28 })) {
        if (u.type === "health") {
          s.health = clamp(s.health + 18, 0, 100);
          s.msg = "HEALTH PICKUP";
        } else {
          s.boost = clamp(s.boost + 30, 0, 100);
          s.msg = "BOOST PICKUP";
        }
        u.y = H + 100;
      }
    }

    s.cars = s.cars.filter((c) => c.y < H + 140);
    s.enemies = s.enemies.filter((e) => e.y < H + 140);
    s.pickups = s.pickups.filter((u) => u.y < H + 80);
    s.particles = s.particles.filter((q) => q.life > 0);

    s.score += (boosting ? 2.5 : 1.4) * dt;
  }

  function render() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const s = sRef.current;

    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0f172a");
    sky.addColorStop(1, "#020617");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, ROAD_X, H);
    ctx.fillRect(ROAD_RIGHT, 0, W - ROAD_RIGHT, H);

    ctx.fillStyle = "#27272a";
    ctx.fillRect(ROAD_X, 0, ROAD_W, H);
    ctx.fillStyle = "rgba(248,250,252,0.65)";
    ctx.fillRect(ROAD_X, 0, 5, H);
    ctx.fillRect(ROAD_RIGHT - 5, 0, 5, H);

    ctx.fillStyle = "rgba(234,179,8,0.75)";
    for (const x of [125, 195, 265]) for (const y of s.lines) ctx.fillRect(x, y - 70, 7, 70);

    for (const u of s.pickups) {
      ctx.fillStyle = u.type === "boost" ? "rgba(14,165,233,0.85)" : "rgba(34,197,94,0.85)";
      ctx.beginPath(); ctx.arc(u.x + 14, u.y + 14, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(u.type === "boost" ? "⚡" : "+", u.x + 14, u.y + 14);
    }
    for (const c of s.cars) drawCar(ctx, c);
    for (const e of s.enemies) drawEnemy(ctx, e);
    for (const q of s.particles) drawExplosion(ctx, q);

    const p = s.player;
    const flicker = p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0;
    ctx.globalAlpha = flicker ? 0.45 : 1;
    drawBike(ctx, p);
    ctx.globalAlpha = 1;
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2; if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }
  function drawBike(ctx, p) {
    ctx.save(); ctx.translate(p.x, p.y);
    if (p.boostActive) {
      ctx.fillStyle = "rgba(56,189,248,0.45)";
      ctx.beginPath(); ctx.ellipse(18, 62, 12, 22, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = p.inv > 0 ? "#fb7185" : "#111827"; roundRect(ctx, 7, 16, 22, 48, 9);
    ctx.fillStyle = p.inv > 0 ? "#fecdd3" : "#2563eb"; roundRect(ctx, 9, 20, 18, 35, 8);
    ctx.fillStyle = "#0f172a"; ctx.beginPath(); ctx.arc(18, 10, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#facc15"; ctx.fillRect(13, 1, 10, 8);
    ctx.fillStyle = "#e5e7eb"; ctx.fillRect(4, 18, 6, 16); ctx.fillRect(28, 18, 6, 16);
    ctx.fillStyle = "#94a3b8"; ctx.beginPath(); ctx.arc(18, 13, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#020617"; roundRect(ctx, 9, 58, 18, 9, 4); roundRect(ctx, 8, -2, 20, 6, 3);
    if (p.attack > 0) {
      ctx.fillStyle = "#f8fafc"; roundRect(ctx, 31, 18, 42, 7, 3);
      ctx.fillStyle = "#f97316"; ctx.beginPath(); ctx.arc(75, 21, 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function drawEnemy(ctx, e) {
    ctx.save(); ctx.translate(e.x, e.y);
    ctx.fillStyle = "#3f3f46"; roundRect(ctx, 7, 16, 22, 48, 9);
    ctx.fillStyle = e.color; roundRect(ctx, 9, 20, 18, 35, 8);
    ctx.fillStyle = "#111827"; ctx.beginPath(); ctx.arc(18, 10, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ef4444"; ctx.fillRect(13, 1, 10, 8);
    ctx.fillStyle = "#020617"; roundRect(ctx, 8, 58, 20, 9, 4); roundRect(ctx, 8, -2, 20, 6, 3);
    ctx.restore();
  }
  function drawCar(ctx, c) {
    ctx.save(); ctx.translate(c.x, c.y);
    ctx.fillStyle = "#111827"; roundRect(ctx, 0, 0, 44, 82, 12);
    ctx.fillStyle = c.color; roundRect(ctx, 4, 8, 36, 66, 10);
    ctx.fillStyle = "rgba(255,255,255,0.55)"; roundRect(ctx, 9, 12, 26, 16, 4);
    ctx.fillStyle = "rgba(15,23,42,0.45)"; roundRect(ctx, 9, 51, 26, 15, 4);
    ctx.fillStyle = "#fef3c7"; ctx.fillRect(3, 8, 6, 13); ctx.fillRect(35, 8, 6, 13);
    ctx.fillStyle = "#7f1d1d"; ctx.fillRect(3, 63, 6, 10); ctx.fillRect(35, 63, 6, 10);
    ctx.restore();
  }
  function drawExplosion(ctx, q) {
    const a = clamp(q.life / 28, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = "rgba(251,146,60,0.4)";
    ctx.beginPath(); ctx.arc(q.x + 20, q.y + 20, 34 - q.life * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(250,204,21,0.7)";
    ctx.beginPath(); ctx.arc(q.x + 20, q.y + 20, 20 - q.life * 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="grid lg:grid-cols-[460px_360px] gap-5 items-start">
        <div className="bg-slate-900/80 border border-slate-700 shadow-2xl rounded-2xl overflow-hidden">
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h1 className="text-2xl font-black tracking-tight">Highway Havoc</h1>
                <p className="text-slate-400 text-sm">Modern arcade biker combat MVP</p>
              </div>
              <div className="text-right text-sm">
                <div className="font-bold text-cyan-300">Score {hud.score}</div>
                <div className="text-slate-400">Best {best}</div>
              </div>
            </div>

            <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-700" style={{ width: W, height: H }}>
              <canvas ref={canvasRef} width={W} height={H} className="absolute inset-0" />

              {!running && !gameOver && (
                <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center text-center p-8">
                  <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                    <h2 className="text-4xl font-black mb-2">HIGHWAY HAVOC</h2>
                    <p className="text-slate-300 mb-5">Dodge traffic. Fight bikers. Survive the highway.</p>
                    <button onClick={reset} className="inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-lg font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950">
                      <Play className="h-5 w-5" /> Start Game
                    </button>
                  </motion.div>
                </div>
              )}
              {gameOver && (
                <div className="absolute inset-0 bg-red-950/65 backdrop-blur-sm flex items-center justify-center text-center p-8">
                  <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
                    <h2 className="text-4xl font-black mb-2">WRECKED OUT</h2>
                    <p className="text-red-100 mb-1">Final Score: {hud.score}</p>
                    <p className="text-red-200 mb-5">Best: {best}</p>
                    <button onClick={reset} className="inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-lg font-bold bg-rose-500 hover:bg-rose-400 text-slate-950">
                      <RotateCcw className="h-5 w-5" /> Restart
                    </button>
                  </motion.div>
                </div>
              )}

              <div className="absolute top-3 left-3 right-3 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-950/70 rounded-xl p-2 border border-white/10">
                  <div className="flex justify-between mb-1"><span>Health</span><span>{hud.health}%</span></div>
                  <div className="h-2 bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-rose-500" style={{ width: `${hud.health}%` }} /></div>
                </div>
                <div className="bg-slate-950/70 rounded-xl p-2 border border-white/10">
                  <div className="flex justify-between mb-1"><span>Boost</span><span>{hud.boost}%</span></div>
                  <div className="h-2 bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-cyan-400" style={{ width: `${hud.boost}%` }} /></div>
                </div>
              </div>
              <div className="absolute bottom-3 left-3 right-3 text-center">
                <div className="inline-block px-4 py-2 rounded-full bg-slate-950/75 border border-white/10 text-sm font-bold text-yellow-200">{hud.msg}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-900/80 border border-slate-700 rounded-2xl p-5">
            <h2 className="text-xl font-black mb-3">Controls</h2>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="bg-slate-800 rounded-2xl p-3">Move<br/><b>WASD / Arrows</b></div>
              <div className="bg-slate-800 rounded-2xl p-3">Attack<br/><b>Space / F</b></div>
              <div className="bg-slate-800 rounded-2xl p-3">Boost<br/><b>Shift</b></div>
              <div className="bg-slate-800 rounded-2xl p-3">Restart<br/><b>Button</b></div>
            </div>
          </div>
          <div className="bg-slate-900/80 border border-slate-700 rounded-2xl p-5">
            <h2 className="text-xl font-black mb-3">Game Systems Built</h2>
            <div className="space-y-3 text-sm text-slate-300">
              <div className="flex gap-3"><Zap className="h-5 w-5 text-cyan-300" /> Nitro boost with energy meter</div>
              <div className="flex gap-3"><HeartPulse className="h-5 w-5 text-rose-300" /> Health, crashes, pickups</div>
              <div className="flex gap-3"><Shield className="h-5 w-5 text-yellow-300" /> Enemy biker combat, takedowns</div>
              <div className="flex gap-3"><Trophy className="h-5 w-5 text-emerald-300" /> Score, best score, restart loop</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
