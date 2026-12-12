// Emberdeep — a lantern maze. Collect ember shards to unlock the exit
// portal while brass gates shift the shortcuts and the Gloom hunts you
// through corridors your lantern has already mapped.
//
// This file owns the game state and rules; maze.js builds the labyrinth,
// render.js draws it, and audio.js synthesises every sound.

import {
  DIRS, generateMaze, canStep, findPath, farthestCell, deadEnds,
  distanceMap, cellIndex, crackedBetween, shuffle, makeRng,
} from "./maze.js";
import { drawBoard, drawMinimap, boardGeometry } from "./render.js";
import { SoundBank } from "./audio.js";

const board = document.getElementById("board");
const minimap = document.getElementById("minimap");
const boardCtx = board.getContext("2d");
const minimapCtx = minimap.getContext("2d");
const overlay = document.getElementById("overlay");
const banner = document.getElementById("banner");
const sound = new SoundBank();

const params = new URLSearchParams(location.search);
const baseSeed = Number(params.get("seed")) || Math.floor(Math.random() * 1e9);
const shotMode = params.get("shot");

const state = {
  mode: "menu",
  level: 1,
  maze: null,
  player: null,
  hunter: null,
  exit: { x: 0, y: 0, open: false },
  shards: [],
  pickups: [],
  flares: [],
  explored: new Set(),
  particles: [],
  floaters: [],
  trail: [],
  aim: null,
  lanternRadius: 4.6,
  oil: 100,
  hearts: 3,
  flareCount: 2,
  pickCount: 1,
  score: 0,
  steps: 0,
  runTime: 0,
  levelTime: 0,
  shiftIn: 14,
  shiftPeriod: 14,
  shake: 0,
  time: 0,
  bannerUntil: 0,
  best: loadBest(),
};
window.__emberdeep = state;

function loadBest() {
  try {
    return JSON.parse(localStorage.getItem("emberdeep-best") || '{"score":0,"level":1}');
  } catch {
    return { score: 0, level: 1 };
  }
}

function saveBest() {
  state.best.score = Math.max(state.best.score, state.score);
  state.best.level = Math.max(state.best.level, state.level);
  try {
    localStorage.setItem("emberdeep-best", JSON.stringify(state.best));
  } catch {
    // Private browsing may refuse storage; the run itself still counts.
  }
}

function levelConfig(level) {
  return {
    width: Math.min(23, 15 + level * 2),
    height: Math.min(15, 9 + level * 2),
    shards: Math.min(5, 2 + level),
    gates: Math.min(8, 2 + level),
    shiftPeriod: Math.max(9, 15 - level),
    hunterSpeed: Math.min(2.95, 1.45 + level * 0.22),
    hunterGrace: Math.max(3.5, 7 - level * 0.6),
    oilDrain: 0.95 + level * 0.09,
  };
}

function newRun() {
  state.level = 1;
  state.score = 0;
  state.hearts = 3;
  state.flareCount = 2;
  state.pickCount = 1;
  state.runTime = 0;
  startLevel(1);
}

function startLevel(level) {
  const config = levelConfig(level);
  state.level = level;
  state.config = config;
  state.maze = generateMaze(
    config.width, config.height, baseSeed + level * 7919, config.gates,
  );
  const maze = state.maze;
  const start = { x: 0, y: maze.height - 1 };
  const exitCell = farthestCell(maze, start.x, start.y);
  state.exit = { x: exitCell.x, y: exitCell.y, open: false };
  state.player = {
    x: start.x, y: start.y,
    px: start.x + 0.5, py: start.y + 0.5,
    target: null, facing: DIRS[1], moving: false, invulnerable: 0,
  };
  state.hunter = {
    active: false, px: exitCell.x + 0.5, py: exitCell.y + 0.5,
    path: [], stunned: 0, grace: config.hunterGrace, repath: 0, warned: false,
  };
  placePickups(config, start);
  state.flares = [];
  state.particles = [];
  state.floaters = [];
  state.trail = [];
  state.explored = new Set();
  state.oil = Math.max(state.oil, 72);
  if (level === 1) state.oil = 100;
  state.steps = 0;
  state.levelTime = 0;
  state.shiftPeriod = config.shiftPeriod;
  state.shiftIn = config.shiftPeriod;
  state.shake = 0;
  revealAroundPlayer();
  showBanner(
    level === 1
      ? "Collect ◆ 3 ember shards to unlock the EXIT"
      : `Level ${level} — deeper, darker, faster`,
    3.4,
  );
  hideOverlay();
  state.mode = "playing";
  updateHud();
}

function placePickups(config, start) {
  const maze = state.maze;
  const rng = makeRng(baseSeed + state.level * 104729);
  const dist = distanceMap(maze, start.x, start.y);
  const taken = new Set([
    cellIndex(maze, start.x, start.y),
    cellIndex(maze, state.exit.x, state.exit.y),
  ]);
  const claim = (cell) => taken.add(cellIndex(maze, cell.x, cell.y));
  const free = (cell) => !taken.has(cellIndex(maze, cell.x, cell.y));

  // Shards hide in far dead ends, spread apart so the route zig-zags.
  const ends = deadEnds(maze)
    .filter(free)
    .sort((a, b) => dist[cellIndex(maze, b.x, b.y)] - dist[cellIndex(maze, a.x, a.y)]);
  state.shards = [];
  for (const cell of ends) {
    if (state.shards.length >= config.shards) break;
    const crowded = state.shards.some(
      (shard) => Math.abs(shard.x - cell.x) + Math.abs(shard.y - cell.y) < 5,
    );
    if (crowded) continue;
    state.shards.push({ x: cell.x, y: cell.y, taken: false });
    claim(cell);
  }
  const farCells = shuffle(
    maze.cells.filter((cell) => free(cell) && dist[cellIndex(maze, cell.x, cell.y)] > 6),
    rng,
  );
  while (state.shards.length < config.shards && farCells.length > 0) {
    const cell = farCells.pop();
    state.shards.push({ x: cell.x, y: cell.y, taken: false });
    claim(cell);
  }

  // Supplies sit on ordinary corridors: oil to see, flares to escape,
  // a pick to cut a corner, and (deeper down) a spare heart.
  const kinds = ["oil", "oil", "flare", "pick"];
  if (state.level >= 2) kinds.push("heart");
  if (state.level >= 3) kinds.push("oil", "flare");
  state.pickups = [];
  for (const kind of kinds) {
    const cell = farCells.pop();
    if (!cell) break;
    state.pickups.push({ x: cell.x, y: cell.y, kind, taken: false });
    claim(cell);
  }
}

function shardsCollected() {
  return state.shards.filter((shard) => shard.taken).length;
}

function showBanner(text, seconds = 2.6) {
  banner.textContent = text;
  banner.classList.remove("hidden");
  state.bannerUntil = state.time + seconds;
}

function hideOverlay() {
  overlay.className = "";
  overlay.innerHTML = "";
}

function showOverlay(html) {
  banner.classList.add("hidden");
  state.bannerUntil = 0;
  overlay.innerHTML = `<div class="card">${html}</div>`;
  overlay.className = "show";
}

function showMenu() {
  state.mode = "menu";
  showOverlay(`
    <h1>EMBERDEEP</h1>
    <p>Your lantern is the only map. Gather the <b>◆ ember shards</b>,
    unlock the <b>exit portal</b>, and stay ahead of the <b>Gloom</b> —
    while the brass gates keep rewriting your shortcuts.</p>
    <div class="rules">
      <div class="rule"><b>◆ Shards first</b>The portal stays locked until every shard is yours.</div>
      <div class="rule"><b>⚙ Gates shift</b>Shortcuts open and close on a timer. Watch the countdown.</div>
      <div class="rule"><b>✦ Tools matter</b>Flares stun the Gloom, picks cut cracked walls, oil is sight.</div>
    </div>
    <button class="big-btn" data-action="start" type="button">▶ Enter the maze</button>
    <p>WASD / arrows move · Shift dash · mouse aims · click throws a flare</p>
  `);
}

function levelCleared() {
  const timeBonus = Math.max(0, 600 - Math.floor(state.levelTime) * 3);
  const gained = 500 + timeBonus + state.hearts * 100;
  state.score += gained;
  saveBest();
  sound.win();
  burst(state.exit.x + 0.5, state.exit.y + 0.5, "#3ee6c4", 46);
  state.mode = "levelclear";
  showOverlay(`
    <h2>LEVEL ${state.level} ESCAPED!</h2>
    <p class="stats-line">⏱ ${formatTime(state.levelTime)} · 👣 ${state.steps} steps · ◆ ${shardsCollected()}/${state.shards.length} shards</p>
    <p>Escape bonus <b>+${gained}</b> (speed +${timeBonus}, hearts +${state.hearts * 100})<br>
    Score <b>${state.score}</b> · best ${state.best.score}</p>
    <p>Level ${state.level + 1} is larger, its gates shift sooner, and the Gloom is faster.</p>
    <button class="big-btn" data-action="next" type="button">▼ Descend to level ${state.level + 1}</button>
  `);
}

function gameOver() {
  saveBest();
  sound.lose();
  state.mode = "gameover";
  showOverlay(`
    <h2>THE GLOOM TAKES YOU</h2>
    <p class="stats-line">Reached level ${state.level} · ⏱ ${formatTime(state.runTime)} · score ${state.score}</p>
    <p>Best score ${state.best.score} · deepest level ${state.best.level}.
    A flare thrown early is worth two hearts later.</p>
    <button class="big-btn" data-action="start" type="button">▶ New run</button>
  `);
}

function burst(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 2.4;
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.7,
      life: 0.9, maxLife: 0.9,
      size: 2 + Math.random() * 3.4,
      color,
    });
  }
}

function floater(x, y, text, color = "#ffe3ae") {
  state.floaters.push({ x, y, text, color, life: 1.5 });
}

function revealAroundPlayer() {
  const { maze, player } = state;
  const radius = state.lanternRadius - 0.35;
  for (const cell of maze.cells) {
    const dist = Math.hypot(cell.x + 0.5 - player.px, cell.y + 0.5 - player.py);
    if (dist <= radius) state.explored.add(cellIndex(maze, cell.x, cell.y));
  }
  for (const flare of state.flares) {
    for (const cell of maze.cells) {
      const dist = Math.hypot(cell.x + 0.5 - flare.x, cell.y + 0.5 - flare.y);
      if (dist <= 3.6) state.explored.add(cellIndex(maze, cell.x, cell.y));
    }
  }
}

// --- Input ---------------------------------------------------------------
const held = new Set();
let bufferedDir = null;
const KEY_DIRS = {
  ArrowUp: DIRS[0], KeyW: DIRS[0],
  ArrowRight: DIRS[1], KeyD: DIRS[1],
  ArrowDown: DIRS[2], KeyS: DIRS[2],
  ArrowLeft: DIRS[3], KeyA: DIRS[3],
};

window.addEventListener("keydown", (event) => {
  sound.unlock();
  if (KEY_DIRS[event.code]) {
    held.add(event.code);
    bufferedDir = KEY_DIRS[event.code];
    event.preventDefault();
  }
  if (event.code === "Space") event.preventDefault();
  if (event.repeat) return;
  if (event.code === "KeyF") throwFlare();
  if (event.code === "KeyE") usePick();
  if (event.code === "KeyM") toggleMute();
  if (event.code === "KeyP" || event.code === "Escape") togglePause();
  if (event.code === "KeyR" && state.mode === "playing") {
    state.hearts = Math.max(1, state.hearts);
    startLevel(state.level);
    showBanner("Level restarted — the Gloom resets too", 2.2);
  }
  if (event.code === "Enter") {
    if (state.mode === "menu" || state.mode === "gameover") newRun();
    else if (state.mode === "levelclear") startLevel(state.level + 1);
  }
});
window.addEventListener("keyup", (event) => held.delete(event.code));

function desiredDir() {
  for (const code of [...held].reverse()) {
    if (KEY_DIRS[code]) return KEY_DIRS[code];
  }
  return bufferedDir;
}

function dashing() {
  return held.has("ShiftLeft") || held.has("ShiftRight") || held.has("Space");
}

let mouseCell = null;
board.addEventListener("mousemove", (event) => {
  const rect = board.getBoundingClientRect();
  const geo = boardGeometry(state.maze);
  const mx = ((event.clientX - rect.left) / rect.width) * board.width;
  const my = ((event.clientY - rect.top) / rect.height) * board.height;
  mouseCell = {
    x: (mx - geo.offsetX) / geo.cell,
    y: (my - geo.offsetY) / geo.cell,
  };
  state.aim = Math.atan2(mouseCell.y - state.player.py, mouseCell.x - state.player.px);
});
board.addEventListener("click", () => {
  sound.unlock();
  throwFlare();
});

overlay.addEventListener("click", (event) => {
  const action = event.target.dataset?.action;
  if (!action) return;
  sound.unlock();
  if (action === "start") newRun();
  if (action === "next") startLevel(state.level + 1);
});
document.getElementById("btn-start").addEventListener("click", () => {
  sound.unlock();
  newRun();
});
document.getElementById("btn-pause").addEventListener("click", togglePause);
document.getElementById("btn-mute").addEventListener("click", () => {
  sound.unlock();
  toggleMute();
});

function togglePause() {
  if (state.mode === "playing") {
    state.mode = "paused";
    showOverlay(`<h2>PAUSED</h2><p>The lantern holds its breath.</p>
      <button class="big-btn" data-action="resume" type="button">▶ Keep going</button>`);
    overlay.querySelector("[data-action=resume]").addEventListener("click", togglePause);
  } else if (state.mode === "paused") {
    state.mode = "playing";
    hideOverlay();
  }
}

function toggleMute() {
  sound.muted = !sound.muted;
  document.getElementById("btn-mute").textContent = sound.muted ? "Sound off" : "Sound on";
}

// --- Tools ---------------------------------------------------------------
function throwFlare() {
  if (state.mode !== "playing") return;
  if (state.flareCount <= 0) {
    floater(state.player.px, state.player.py - 0.7, "No flares!", "#ff5470");
    sound.bump();
    return;
  }
  state.flareCount--;
  const { player, maze } = state;
  let tx = player.px + player.facing.dx * 3;
  let ty = player.py + player.facing.dy * 3;
  if (mouseCell) {
    const dist = Math.hypot(mouseCell.x - player.px, mouseCell.y - player.py);
    const scale = dist > 6 ? 6 / dist : 1;
    tx = player.px + (mouseCell.x - player.px) * scale;
    ty = player.py + (mouseCell.y - player.py) * scale;
  }
  tx = Math.max(0.5, Math.min(maze.width - 0.5, tx));
  ty = Math.max(0.5, Math.min(maze.height - 0.5, ty));
  state.flares.push({ x: tx, y: ty, life: 9 });
  sound.flare();
  burst(tx, ty, "#ffd98a", 22);
  revealAroundPlayer();
  const { hunter } = state;
  if (hunter.active && Math.hypot(hunter.px - tx, hunter.py - ty) < 3.6) {
    hunter.stunned = 3.5;
    floater(hunter.px, hunter.py - 0.8, "GLOOM STUNNED!", "#c9a7ff");
    state.score += 75;
  }
}

function usePick() {
  if (state.mode !== "playing") return;
  const { player, maze } = state;
  const nx = player.x + player.facing.dx;
  const ny = player.y + player.facing.dy;
  const cracked = crackedBetween(maze, player.x, player.y, nx, ny);
  if (!cracked || cracked.broken) {
    floater(player.px, player.py - 0.7, "No cracked wall ahead", "#b8ab90");
    return;
  }
  if (state.pickCount <= 0) {
    floater(player.px, player.py - 0.7, "No picks left!", "#ff5470");
    sound.bump();
    return;
  }
  state.pickCount--;
  cracked.broken = true;
  const here = maze.cells[cellIndex(maze, player.x, player.y)];
  const there = maze.cells[cellIndex(maze, nx, ny)];
  here.walls[player.facing.wall] = false;
  there.walls[player.facing.opposite] = false;
  sound.pick();
  state.shake = Math.max(state.shake, 0.35);
  burst((player.px + nx + 0.5) / 2, (player.py + ny + 0.5) / 2, "#cfd8ff", 26);
  floater(player.px, player.py - 0.8, "SHORTCUT CUT!", "#cfd8ff");
  state.score += 40;
}

// --- Simulation ----------------------------------------------------------
function tryStep(dir) {
  const { player, maze } = state;
  player.facing = dir;
  if (!canStep(maze, player.x, player.y, dir)) {
    sound.bump();
    const nx = player.x + dir.dx;
    const ny = player.y + dir.dy;
    const cracked = crackedBetween(maze, player.x, player.y, nx, ny);
    if (cracked && !cracked.broken) {
      floater(player.px, player.py - 0.7, "Cracked! Press E to pick", "#ffb340");
    }
    return false;
  }
  player.target = { x: player.x + dir.dx, y: player.y + dir.dy };
  player.moving = true;
  return true;
}

function updatePlayer(dt) {
  const { player } = state;
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  const speed = dashing() && state.oil > 2 ? 6.9 : 4.25;
  if (dashing() && player.moving) state.oil = Math.max(0, state.oil - dt * 3.2);

  if (!player.target) {
    const dir = desiredDir();
    if (dir) tryStep(dir);
    bufferedDir = null;
  }
  if (!player.target) {
    player.moving = false;
    return;
  }
  const tx = player.target.x + 0.5;
  const ty = player.target.y + 0.5;
  const dx = tx - player.px;
  const dy = ty - player.py;
  const dist = Math.hypot(dx, dy);
  const step = speed * dt;
  if (step >= dist) {
    player.px = tx;
    player.py = ty;
    player.x = player.target.x;
    player.y = player.target.y;
    player.target = null;
    state.steps++;
    sound.step();
    state.trail.push({ x: player.px, y: player.py });
    if (state.trail.length > 42) state.trail.shift();
    onEnterCell();
    // Chain straight into the next held direction for fluid corners.
    const dir = desiredDir();
    if (dir && state.mode === "playing") tryStep(dir);
    bufferedDir = null;
  } else {
    player.px += (dx / dist) * step;
    player.py += (dy / dist) * step;
    player.moving = true;
  }
}

function onEnterCell() {
  const { player } = state;
  for (const shard of state.shards) {
    if (!shard.taken && shard.x === player.x && shard.y === player.y) {
      shard.taken = true;
      state.score += 150;
      sound.shard();
      burst(player.px, player.py, "#ffb340", 24);
      const left = state.shards.length - shardsCollected();
      if (left > 0) {
        floater(player.px, player.py - 0.8, `◆ +150 · ${left} to go`, "#ffb340");
        showBanner(`◆ Shard claimed — ${left} more to unlock the EXIT`, 2.4);
      } else {
        state.exit.open = true;
        sound.portalOpen();
        showBanner("✦ EXIT PORTAL OPEN — run for the teal light!", 3.6);
        floater(player.px, player.py - 0.8, "PORTAL OPEN!", "#3ee6c4");
      }
    }
  }
  for (const pickup of state.pickups) {
    if (pickup.taken || pickup.x !== player.x || pickup.y !== player.y) continue;
    pickup.taken = true;
    if (pickup.kind === "oil") {
      state.oil = Math.min(100, state.oil + 48);
      floater(player.px, player.py - 0.8, "🪔 Oil +48", "#ff8a3d");
      sound.oil();
    } else if (pickup.kind === "flare") {
      state.flareCount++;
      floater(player.px, player.py - 0.8, "✦ Flare +1", "#ffe3ae");
      sound.shard();
    } else if (pickup.kind === "pick") {
      state.pickCount++;
      floater(player.px, player.py - 0.8, "⛏ Pick +1", "#cfd8ff");
      sound.pick();
    } else if (pickup.kind === "heart") {
      state.hearts = Math.min(5, state.hearts + 1);
      floater(player.px, player.py - 0.8, "♥ Heart +1", "#ff5470");
      sound.oil();
    }
    state.score += 25;
  }
  if (player.x === state.exit.x && player.y === state.exit.y) {
    if (state.exit.open) {
      levelCleared();
    } else {
      const left = state.shards.length - shardsCollected();
      showBanner(`🔒 Locked — ${left} ◆ shard${left === 1 ? "" : "s"} still hidden`, 2.4);
      sound.bump();
    }
  }
}

function updateHunter(dt) {
  const { hunter, player, maze } = state;
  if (!hunter.active) {
    hunter.grace -= dt;
    if (hunter.grace <= 0) {
      const spawn = farthestCell(maze, player.x, player.y);
      hunter.px = spawn.x + 0.5;
      hunter.py = spawn.y + 0.5;
      hunter.active = true;
      hunter.path = [];
      showBanner("👁 The Gloom has your scent…", 2.6);
      sound.gloomNear();
    }
    return;
  }
  if (hunter.stunned > 0) {
    hunter.stunned -= dt;
    return;
  }
  hunter.repath -= dt;
  const hx = Math.floor(hunter.px);
  const hy = Math.floor(hunter.py);
  if (hunter.path.length === 0 || hunter.repath <= 0) {
    hunter.path = findPath(maze, hx, hy, player.x, player.y);
    hunter.repath = 0.85;
  }
  const next = hunter.path[0];
  if (next) {
    const tx = next.x + 0.5;
    const ty = next.y + 0.5;
    const dx = tx - hunter.px;
    const dy = ty - hunter.py;
    const dist = Math.hypot(dx, dy);
    const speed = state.config.hunterSpeed * (state.oil <= 1 ? 1.18 : 1);
    const step = speed * dt;
    if (step >= dist) {
      hunter.px = tx;
      hunter.py = ty;
      hunter.path.shift();
    } else {
      hunter.px += (dx / dist) * step;
      hunter.py += (dy / dist) * step;
    }
  }
  const gap = Math.hypot(hunter.px - player.px, hunter.py - player.py);
  if (gap < 3.2 && !hunter.warned) {
    hunter.warned = true;
    sound.gloomNear();
  }
  if (gap > 5) hunter.warned = false;
  if (gap < 0.58 && player.invulnerable <= 0) catchPlayer();
}

function catchPlayer() {
  const { player, hunter, maze } = state;
  state.hearts--;
  state.shake = 1;
  sound.hurt();
  burst(player.px, player.py, "#ff5470", 30);
  if (state.hearts <= 0) {
    gameOver();
    return;
  }
  player.invulnerable = 2.6;
  floater(player.px, player.py - 0.9, `♥ -1 · ${state.hearts} left`, "#ff5470");
  showBanner("The Gloom strikes! It recoils — run!", 2.4);
  const spawn = farthestCell(maze, player.x, player.y);
  hunter.px = spawn.x + 0.5;
  hunter.py = spawn.y + 0.5;
  hunter.path = [];
  hunter.stunned = 1.6;
}

function updateGates(dt) {
  const before = Math.ceil(state.shiftIn);
  state.shiftIn -= dt;
  const after = Math.ceil(state.shiftIn);
  if (after !== before && after <= 3 && after > 0) sound.gateWarn();
  if (state.shiftIn > 0) return;
  state.shiftIn = state.shiftPeriod;
  for (const gate of state.maze.gates) gate.open = !gate.open;
  state.hunter.path = [];
  state.shake = Math.max(state.shake, 0.45);
  sound.gateShift();
  showBanner("⚙ The brass gates shift — shortcuts rewritten!", 2.4);
}

function updateFx(dt) {
  for (const particle of state.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 2.2 * dt;
    particle.life -= dt;
  }
  state.particles = state.particles.filter((particle) => particle.life > 0);
  for (const floaterItem of state.floaters) {
    floaterItem.y -= dt * 0.55;
    floaterItem.life -= dt;
  }
  state.floaters = state.floaters.filter((floaterItem) => floaterItem.life > 0);
  for (const flare of state.flares) flare.life -= dt;
  state.flares = state.flares.filter((flare) => flare.life > 0);
  state.shake = Math.max(0, state.shake - dt * 2.4);
}

function update(dt) {
  state.time += dt;
  if (state.bannerUntil && state.time > state.bannerUntil) {
    banner.classList.add("hidden");
    state.bannerUntil = 0;
  }
  updateFx(dt);
  if (state.mode !== "playing") return;
  state.levelTime += dt;
  state.runTime += dt;
  state.oil = Math.max(0, state.oil - dt * state.config.oilDrain);
  state.lanternRadius = 2.15 + 2.55 * (state.oil / 100);
  updatePlayer(dt);
  if (state.mode !== "playing") return;
  updateHunter(dt);
  updateGates(dt);
  revealAroundPlayer();
  updateHud();
}

// --- HUD -----------------------------------------------------------------
const hud = {};
for (const id of ["level", "time", "steps", "shards", "hearts", "oil", "flares", "picks", "score", "shift", "shift-bar", "objective"]) {
  hud[id] = document.getElementById(`hud-${id}`) || document.getElementById(id);
}

function formatTime(seconds) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function updateHud() {
  hud.level.textContent = state.level;
  hud.time.textContent = formatTime(state.levelTime);
  hud.steps.textContent = state.steps;
  hud.shards.textContent = `${shardsCollected()} / ${state.shards.length}`;
  hud.hearts.textContent = "♥".repeat(Math.max(0, state.hearts)) || "—";
  hud.hearts.style.color = state.hearts <= 1 ? "#ff5470" : "#ff8fa5";
  hud.oil.style.width = `${state.oil}%`;
  hud.oil.style.filter = state.oil < 22 ? "hue-rotate(-32deg) saturate(1.6)" : "";
  hud.flares.textContent = state.flareCount;
  hud.picks.textContent = state.pickCount;
  hud.score.textContent = state.score;
  hud.shift.textContent = `${Math.max(0, Math.ceil(state.shiftIn))}s`;
  hud["shift-bar"].style.width = `${(state.shiftIn / state.shiftPeriod) * 100}%`;
  const left = state.shards.length - shardsCollected();
  hud.objective.textContent = state.exit.open
    ? "✦ Portal open! Reach the teal EXIT before the Gloom reaches you."
    : `Collect ${left} more ◆ ember shard${left === 1 ? "" : "s"}, then reach the glowing exit portal.`;
  document.getElementById("best-line").textContent =
    `Best score ${Math.max(state.best.score, state.score)} · deepest level ${Math.max(state.best.level, state.level)}`;
}

// --- Screenshot staging ----------------------------------------------------
// ?shot=cover|start|deep|end&seed=N stages a real, playable state of the
// game (same code paths, fixed seed) so screenshots show actual gameplay.
function stageShot(kind) {
  if (kind === "start") {
    startLevel(1);
    showMenu();
    state.mode = "menu";
    return;
  }
  if (kind === "deep") {
    state.score = 1480;
    state.hearts = 2;
    state.flareCount = 1;
    startLevel(4);
    stageMidRun(0.55, 3);
    state.steps = 141;
    state.levelTime = 128;
    state.oil = 34;
    state.shiftIn = 2.4;
    showBanner("⚙ Gates shift in 2s — the Gloom is close!", 99);
    return;
  }
  if (kind === "end") {
    state.score = 960;
    startLevel(2);
    stageMidRun(0.96, 4);
    for (const shard of state.shards) shard.taken = true;
    state.exit.open = true;
    for (const cell of state.maze.cells) state.explored.add(cellIndex(state.maze, cell.x, cell.y));
    state.levelTime = 83;
    state.steps = 112;
    levelCleared();
    return;
  }
  // Cover: mid-run on level 2, map half filled, flare burning, Gloom near.
  state.score = 725;
  startLevel(2);
  stageMidRun(0.48, 2);
  state.flares.push({
    x: Math.min(state.maze.width - 0.5, state.player.px + 2.1),
    y: Math.max(0.5, state.player.py - 1.2),
    life: 9,
  });
  revealAroundPlayer();
  showBanner("◆ 2 shards claimed — 2 more unlock the EXIT", 99);
}

function stageMidRun(fraction, shardsTaken) {
  const { maze, player } = state;
  const route = findPath(maze, player.x, player.y, state.exit.x, state.exit.y);
  const stop = route[Math.floor(route.length * fraction)] || route[route.length - 1];
  // Walk the real route so the trail and explored map tell the story.
  state.trail = [];
  for (const cell of route) {
    state.trail.push({ x: cell.x + 0.5, y: cell.y + 0.5 });
    for (const spot of maze.cells) {
      if (Math.hypot(spot.x - cell.x, spot.y - cell.y) <= 2.3) {
        state.explored.add(cellIndex(maze, spot.x, spot.y));
      }
    }
    if (cell.x === stop.x && cell.y === stop.y) break;
  }
  if (state.trail.length > 42) state.trail = state.trail.slice(-42);
  player.x = stop.x;
  player.y = stop.y;
  player.px = stop.x + 0.5;
  player.py = stop.y + 0.5;
  player.facing = DIRS[1];
  state.aim = -0.5;
  state.shards.forEach((shard, i) => { shard.taken = i < shardsTaken; });
  state.steps = 87;
  state.levelTime = 84;
  state.oil = 68;
  state.lanternRadius = 2.15 + 2.55 * 0.68;
  // Put the Gloom a few corridors behind the player, on the same route.
  const behind = route[Math.max(0, Math.floor(route.length * fraction) - 5)] || route[0];
  state.hunter.active = true;
  state.hunter.px = behind.x + 0.5;
  state.hunter.py = behind.y + 0.5;
  revealAroundPlayer();
  state.mode = "playing";
  updateHud();
}

// --- Boot ------------------------------------------------------------------
if (shotMode) {
  stageShot(shotMode);
} else {
  startLevel(1);
  showMenu();
}
updateHud();

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!shotMode) update(dt);
  else {
    state.time += dt;
    updateFx(dt);
  }
  drawBoard(boardCtx, state);
  drawMinimap(minimapCtx, state);
  if (state.mode === "playing") updateHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
