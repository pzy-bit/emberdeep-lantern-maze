// Canvas rendering for Emberdeep: the lit maze board and the filling map.
// Brightness is the game's memory made visible — unexplored stone is a
// faint silhouette, explored corridors stay dim blue, and the lantern
// (plus flares and the mouse-aimed beam) paints warm light over both.

import { DIRS, cellIndex, gateBetween, crackedBetween } from "./maze.js";

export const BOARD_W = 880;
export const BOARD_H = 576;

export function boardGeometry(maze) {
  const cell = Math.floor(Math.min(BOARD_W / maze.width, BOARD_H / maze.height));
  return {
    cell,
    offsetX: Math.floor((BOARD_W - cell * maze.width) / 2),
    offsetY: Math.floor((BOARD_H - cell * maze.height) / 2),
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColor(dark, bright, t) {
  const r = Math.round(lerp(dark[0], bright[0], t));
  const g = Math.round(lerp(dark[1], bright[1], t));
  const b = Math.round(lerp(dark[2], bright[2], t));
  return `rgb(${r},${g},${b})`;
}

/** How brightly a cell is lit right now, 0 (silhouette) to 1 (lantern). */
export function cellBrightness(state, x, y) {
  const index = cellIndex(state.maze, x, y);
  let light = state.explored.has(index) ? 0.42 : 0.13;
  const dx = x + 0.5 - state.player.px;
  const dy = y + 0.5 - state.player.py;
  const dist = Math.hypot(dx, dy);
  const radius = state.lanternRadius;
  if (dist < radius) {
    light = Math.max(light, 1 - 0.55 * (dist / radius));
  }
  // The mouse aims a beam: cells inside the cone stay readable farther out.
  if (state.aim && dist > 0.6 && dist < radius + 2.6) {
    const angle = Math.atan2(dy, dx);
    let diff = Math.abs(angle - state.aim);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff < 0.42) light = Math.max(light, 0.92 - 0.1 * dist);
  }
  for (const flare of state.flares) {
    const flareDist = Math.hypot(x + 0.5 - flare.x, y + 0.5 - flare.y);
    if (flareDist < 4.2) light = Math.max(light, 1 - 0.16 * flareDist);
  }
  if (x === state.exit.x && y === state.exit.y) {
    light = Math.max(light, state.exit.open ? 0.95 : 0.78);
  }
  return Math.min(1, light);
}

function drawFloor(ctx, state, geo) {
  const { maze } = state;
  for (const cell of maze.cells) {
    const light = cellBrightness(state, cell.x, cell.y);
    const px = geo.offsetX + cell.x * geo.cell;
    const py = geo.offsetY + cell.y * geo.cell;
    const checker = (cell.x + cell.y) % 2 === 0;
    const base = checker ? [38, 34, 58] : [32, 29, 50];
    const lit = checker ? [122, 96, 74] : [108, 84, 66];
    ctx.fillStyle = mixColor(base, lit, light);
    ctx.fillRect(px, py, geo.cell, geo.cell);
    // Seeded stone detail: a crack, a crystal glint, or moss in a corner.
    if (light > 0.3 && cell.deco > 0.72) {
      ctx.strokeStyle = `rgba(0,0,0,${0.25 * light})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px + geo.cell * 0.2, py + geo.cell * (0.3 + cell.deco * 0.3));
      ctx.lineTo(px + geo.cell * 0.5, py + geo.cell * 0.55);
      ctx.lineTo(px + geo.cell * 0.78, py + geo.cell * (0.35 + cell.deco * 0.25));
      ctx.stroke();
    } else if (light > 0.45 && cell.deco < 0.1) {
      ctx.fillStyle = `rgba(62,230,196,${0.5 * light})`;
      const cx = px + geo.cell * (0.25 + cell.deco * 4);
      const cy = py + geo.cell * 0.78;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 6);
      ctx.lineTo(cx + 4, cy);
      ctx.lineTo(cx, cy + 5);
      ctx.lineTo(cx - 4, cy);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function wallSegment(ctx, geo, x, y, dir) {
  const px = geo.offsetX + x * geo.cell;
  const py = geo.offsetY + y * geo.cell;
  const c = geo.cell;
  ctx.beginPath();
  if (dir.wall === "n") { ctx.moveTo(px, py); ctx.lineTo(px + c, py); }
  if (dir.wall === "s") { ctx.moveTo(px, py + c); ctx.lineTo(px + c, py + c); }
  if (dir.wall === "w") { ctx.moveTo(px, py); ctx.lineTo(px, py + c); }
  if (dir.wall === "e") { ctx.moveTo(px + c, py); ctx.lineTo(px + c, py + c); }
  ctx.stroke();
}

function drawWalls(ctx, state, geo) {
  const { maze } = state;
  ctx.lineCap = "round";
  for (const cell of maze.cells) {
    for (const dir of DIRS) {
      if (!cell.walls[dir.wall]) continue;
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      const here = cellBrightness(state, cell.x, cell.y);
      const there = nx >= 0 && ny >= 0 && nx < maze.width && ny < maze.height
        ? cellBrightness(state, nx, ny)
        : 0.1;
      const light = Math.max(here, there);
      // Stone body, then a lit top edge so corridors read at a glance.
      ctx.strokeStyle = mixColor([24, 20, 40], [88, 72, 110], light);
      ctx.lineWidth = Math.max(5, geo.cell * 0.2);
      wallSegment(ctx, geo, cell.x, cell.y, dir);
      ctx.strokeStyle = mixColor([52, 44, 82], [196, 168, 220], light);
      ctx.lineWidth = Math.max(2, geo.cell * 0.07);
      wallSegment(ctx, geo, cell.x, cell.y, dir);
      const cracked = crackedBetween(maze, cell.x, cell.y, nx, ny);
      if (cracked && !cracked.broken && light > 0.35) drawCracks(ctx, geo, cell.x, cell.y, dir, light);
    }
  }
  drawGates(ctx, state, geo);
}

function drawCracks(ctx, geo, x, y, dir, light) {
  const px = geo.offsetX + x * geo.cell;
  const py = geo.offsetY + y * geo.cell;
  const c = geo.cell;
  ctx.strokeStyle = `rgba(255,179,64,${0.85 * light})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (dir.wall === "e" || dir.wall === "w") {
    const wx = dir.wall === "e" ? px + c : px;
    ctx.moveTo(wx, py + c * 0.18);
    ctx.lineTo(wx - 5, py + c * 0.42);
    ctx.lineTo(wx + 4, py + c * 0.62);
    ctx.lineTo(wx - 3, py + c * 0.84);
  } else {
    const wy = dir.wall === "s" ? py + c : py;
    ctx.moveTo(px + c * 0.18, wy);
    ctx.lineTo(px + c * 0.42, wy - 5);
    ctx.lineTo(px + c * 0.62, wy + 4);
    ctx.lineTo(px + c * 0.84, wy - 3);
  }
  ctx.stroke();
}

function drawGates(ctx, state, geo) {
  const warning = state.shiftIn <= 3 && state.mode === "playing";
  const blink = warning && Math.floor(state.time * 5) % 2 === 0;
  for (const gate of state.maze.gates) {
    const light = Math.max(
      cellBrightness(state, gate.ax, gate.ay),
      cellBrightness(state, gate.bx, gate.by),
    );
    const x1 = geo.offsetX + (gate.ax + 0.5) * geo.cell;
    const y1 = geo.offsetY + (gate.ay + 0.5) * geo.cell;
    const x2 = geo.offsetX + (gate.bx + 0.5) * geo.cell;
    const y2 = geo.offsetY + (gate.by + 0.5) * geo.cell;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const vertical = gate.ax !== gate.bx;
    const half = geo.cell * 0.5;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * light;
    if (gate.open) {
      // Open gate: brass posts at the edges, gap in the middle.
      ctx.fillStyle = blink ? "#ff5470" : "#c9973f";
      for (const side of [-1, 1]) {
        const gx = vertical ? midX : midX + side * half * 0.82;
        const gy = vertical ? midY + side * half * 0.82 : midY;
        ctx.beginPath();
        ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Closed gate: barred brass grille across the doorway.
      ctx.strokeStyle = blink ? "#ff5470" : "#e0aa4e";
      ctx.lineWidth = 3.4;
      for (let i = -2; i <= 2; i++) {
        const off = (i / 2) * half * 0.8;
        ctx.beginPath();
        if (vertical) { ctx.moveTo(midX, midY + off - 3); ctx.lineTo(midX, midY + off + 3); }
        else { ctx.moveTo(midX + off - 3, midY); ctx.lineTo(midX + off + 3, midY); }
        ctx.stroke();
      }
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      if (vertical) { ctx.moveTo(midX, midY - half); ctx.lineTo(midX, midY + half); }
      else { ctx.moveTo(midX - half, midY); ctx.lineTo(midX + half, midY); }
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawExitPortal(ctx, state, geo) {
  const { exit } = state;
  const cx = geo.offsetX + (exit.x + 0.5) * geo.cell;
  const cy = geo.offsetY + (exit.y + 0.5) * geo.cell;
  const r = geo.cell * 0.38;
  const pulse = 1 + Math.sin(state.time * 3.2) * 0.07;
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 2.6);
  const tint = exit.open ? "62,230,196" : "94,200,190";
  glow.addColorStop(0, `rgba(${tint},${exit.open ? 0.55 : 0.38})`);
  glow.addColorStop(1, `rgba(${tint},0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  for (let ring = 0; ring < 3; ring++) {
    ctx.strokeStyle = exit.open
      ? ["#3ee6c4", "#b8fff0", "#ffb340"][ring]
      : ["#3fae9c", "#7fd8c8", "#c9973f"][ring];
    ctx.lineWidth = 3.4 - ring * 0.7;
    ctx.beginPath();
    const start = state.time * (1.4 + ring * 0.7) * (ring % 2 ? -1 : 1);
    ctx.arc(cx, cy, r * pulse * (1 - ring * 0.24), start, start + Math.PI * 1.55);
    ctx.stroke();
  }
  ctx.font = `900 ${Math.max(11, geo.cell * 0.3)}px Trebuchet MS, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = exit.open ? "EXIT ✦" : "EXIT 🔒";
  const labelY = exit.y === 0 ? cy + r + 13 : cy + r + 11;
  const labelW = ctx.measureText(label).width + 14;
  ctx.fillStyle = "rgba(7,5,15,0.82)";
  ctx.beginPath();
  ctx.roundRect(cx - labelW / 2, labelY - 10, labelW, 20, 10);
  ctx.fill();
  ctx.strokeStyle = exit.open ? "#3ee6c4" : "#2a9d8c";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = exit.open ? "#eafff8" : "#b8fff0";
  ctx.fillText(label, cx, labelY + 0.5);
  if (exit.open) {
    // A light beam so the way out stays findable across the board.
    const beam = ctx.createLinearGradient(cx, cy - geo.cell * 3, cx, cy);
    beam.addColorStop(0, "rgba(62,230,196,0)");
    beam.addColorStop(1, "rgba(62,230,196,0.35)");
    ctx.fillStyle = beam;
    ctx.fillRect(cx - 5, cy - geo.cell * 3, 10, geo.cell * 3);
  }
  ctx.restore();
}

function drawPickups(ctx, state, geo) {
  for (const shard of state.shards) {
    if (shard.taken) continue;
    const light = cellBrightness(state, shard.x, shard.y);
    if (light < 0.2) continue;
    const cx = geo.offsetX + (shard.x + 0.5) * geo.cell;
    const cy = geo.offsetY + (shard.y + 0.5) * geo.cell + Math.sin(state.time * 3 + shard.x) * 3;
    const r = geo.cell * 0.24;
    ctx.save();
    ctx.globalAlpha = 0.4 + 0.6 * light;
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 2.4);
    glow.addColorStop(0, "rgba(255,179,64,0.65)");
    glow.addColorStop(1, "rgba(255,179,64,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffb340";
    ctx.strokeStyle = "#ffe3ae";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.68, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.68, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  for (const pickup of state.pickups) {
    if (pickup.taken) continue;
    const light = cellBrightness(state, pickup.x, pickup.y);
    if (light < 0.25) continue;
    const cx = geo.offsetX + (pickup.x + 0.5) * geo.cell;
    const cy = geo.offsetY + (pickup.y + 0.5) * geo.cell;
    ctx.save();
    ctx.globalAlpha = 0.45 + 0.55 * light;
    ctx.font = `${Math.max(15, geo.cell * 0.42)}px Trebuchet MS, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const icon = { oil: "🪔", flare: "✦", pick: "⛏", heart: "♥" }[pickup.kind] || "•";
    ctx.fillStyle = { oil: "#ff8a3d", flare: "#ffe3ae", pick: "#cfd8ff", heart: "#ff5470" }[pickup.kind];
    ctx.fillText(icon, cx, cy);
    ctx.restore();
  }
  for (const flare of state.flares) {
    const cx = geo.offsetX + flare.x * geo.cell;
    const cy = geo.offsetY + flare.y * geo.cell;
    const flicker = 0.85 + Math.random() * 0.3;
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, geo.cell * 2.2 * flicker);
    glow.addColorStop(0, "rgba(255,227,174,0.85)");
    glow.addColorStop(0.4, "rgba(255,140,47,0.4)");
    glow.addColorStop(1, "rgba(255,140,47,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, geo.cell * 2.2 * flicker, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff3d6";
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTrail(ctx, state, geo) {
  ctx.save();
  state.trail.forEach((spot, i) => {
    const alpha = (i / Math.max(1, state.trail.length)) * 0.5;
    ctx.fillStyle = `rgba(255,179,64,${alpha})`;
    ctx.beginPath();
    ctx.arc(
      geo.offsetX + spot.x * geo.cell,
      geo.offsetY + spot.y * geo.cell,
      3.2, 0, Math.PI * 2,
    );
    ctx.fill();
  });
  ctx.restore();
}

function drawPlayer(ctx, state, geo) {
  const { player } = state;
  const cx = geo.offsetX + player.px * geo.cell;
  const cy = geo.offsetY + player.py * geo.cell;
  const r = geo.cell * 0.34;
  const bob = player.moving ? Math.sin(state.time * 14) * 1.6 : Math.sin(state.time * 2.4) * 0.8;
  ctx.save();
  if (player.invulnerable > 0 && Math.floor(state.time * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  // Lantern halo.
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, geo.cell * state.lanternRadius * 0.72);
  halo.addColorStop(0, "rgba(255,190,90,0.34)");
  halo.addColorStop(1, "rgba(255,140,47,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, geo.cell * state.lanternRadius * 0.72, 0, Math.PI * 2);
  ctx.fill();
  // Cloak.
  ctx.fillStyle = "#2e7d6b";
  ctx.strokeStyle = "#173f37";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r + bob);
  ctx.quadraticCurveTo(cx + r * 0.95, cy + r * 0.25 + bob, cx + r * 0.8, cy + r + bob);
  ctx.quadraticCurveTo(cx, cy + r * 0.72 + bob, cx - r * 0.8, cy + r + bob);
  ctx.quadraticCurveTo(cx - r * 0.95, cy + r * 0.25 + bob, cx, cy - r + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hood and face.
  ctx.fillStyle = "#f2c99a";
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.32 + bob, r * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1f5c4f";
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.42 + bob, r * 0.56, Math.PI * 0.95, Math.PI * 2.05);
  ctx.fill();
  ctx.fillStyle = "#241a12";
  const lookX = player.facing.dx * 2.4;
  const lookY = player.facing.dy * 2;
  ctx.beginPath();
  ctx.arc(cx - r * 0.16 + lookX, cy - r * 0.3 + bob + lookY, 1.9, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.16 + lookX, cy - r * 0.3 + bob + lookY, 1.9, 0, Math.PI * 2);
  ctx.fill();
  // The lantern itself, swung toward the facing side.
  const lx = cx + (player.facing.dx || 0.7) * r * 0.95;
  const ly = cy + r * 0.28 + bob + player.facing.dy * r * 0.4;
  ctx.fillStyle = "#3a2c14";
  ctx.fillRect(lx - 5, ly - 7, 10, 14);
  ctx.fillStyle = "#ffd98a";
  ctx.fillRect(lx - 3.4, ly - 4.6, 6.8, 9);
  ctx.fillStyle = "#fff6dd";
  ctx.beginPath();
  ctx.arc(lx, ly, 2.6 + Math.sin(state.time * 9) * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHunter(ctx, state, geo) {
  const { hunter } = state;
  if (!hunter.active) return;
  const light = cellBrightness(state, Math.floor(hunter.px), Math.floor(hunter.py));
  const cx = geo.offsetX + hunter.px * geo.cell;
  const cy = geo.offsetY + hunter.py * geo.cell;
  const r = geo.cell * 0.4;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * Math.max(light, 0.35);
  const aura = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 2.5);
  aura.addColorStop(0, "rgba(120,70,230,0.5)");
  aura.addColorStop(1, "rgba(80,40,180,0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.5, 0, Math.PI * 2);
  ctx.fill();
  // Wraith body with a tattered hem.
  ctx.fillStyle = hunter.stunned > 0 ? "#4a3a6e" : "#241638";
  ctx.beginPath();
  ctx.moveTo(cx - r, cy + r * 0.9);
  ctx.quadraticCurveTo(cx - r * 1.05, cy - r * 0.7, cx, cy - r * 1.05);
  ctx.quadraticCurveTo(cx + r * 1.05, cy - r * 0.7, cx + r, cy + r * 0.9);
  for (let i = 0; i < 4; i++) {
    const x = cx + r - (i + 0.5) * (r / 2);
    ctx.lineTo(x, cy + r * (0.55 + 0.3 * Math.sin(state.time * 7 + i * 1.7)));
    ctx.lineTo(x - r / 4, cy + r * 0.92);
  }
  ctx.closePath();
  ctx.fill();
  // Eyes: violet slits, or dizzy spirals while flare-stunned.
  ctx.fillStyle = hunter.stunned > 0 ? "#ffe3ae" : "#c9a7ff";
  ctx.font = `900 ${Math.max(12, geo.cell * 0.34)}px Trebuchet MS, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (hunter.stunned > 0) {
    ctx.fillText("✦ ✦", cx, cy - r * 0.25);
  } else {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + side * r * 0.34, cy - r * 0.28, r * 0.13, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawParticlesAndFloaters(ctx, state, geo) {
  for (const particle of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(
      geo.offsetX + particle.x * geo.cell,
      geo.offsetY + particle.y * geo.cell,
      particle.size, 0, Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.font = "900 17px Trebuchet MS, sans-serif";
  ctx.textAlign = "center";
  for (const floater of state.floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, floater.life));
    ctx.fillStyle = floater.color;
    ctx.strokeStyle = "rgba(7,5,15,0.85)";
    ctx.lineWidth = 3.5;
    const x = geo.offsetX + floater.x * geo.cell;
    const y = geo.offsetY + floater.y * geo.cell;
    ctx.strokeText(floater.text, x, y);
    ctx.fillText(floater.text, x, y);
  }
  ctx.restore();
}

export function drawBoard(ctx, state) {
  const geo = boardGeometry(state.maze);
  ctx.save();
  ctx.fillStyle = "#07050f";
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * state.shake * 10, (Math.random() - 0.5) * state.shake * 10);
  }
  drawFloor(ctx, state, geo);
  drawTrail(ctx, state, geo);
  drawExitPortal(ctx, state, geo);
  drawPickups(ctx, state, geo);
  drawWalls(ctx, state, geo);
  drawHunter(ctx, state, geo);
  drawPlayer(ctx, state, geo);
  drawParticlesAndFloaters(ctx, state, geo);
  ctx.restore();
  // Vignette keeps the lantern feeling without hiding the maze.
  const vignette = ctx.createRadialGradient(
    BOARD_W / 2, BOARD_H / 2, BOARD_H * 0.42,
    BOARD_W / 2, BOARD_H / 2, BOARD_H * 0.95,
  );
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.42)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
}

/** The side map: explored corridors fill in, the rest stays dark. */
export function drawMinimap(ctx, state) {
  const { maze } = state;
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.fillStyle = "#07050f";
  ctx.fillRect(0, 0, w, h);
  const cell = Math.min(w / maze.width, h / maze.height);
  const ox = (w - cell * maze.width) / 2;
  const oy = (h - cell * maze.height) / 2;
  for (const spot of maze.cells) {
    const explored = state.explored.has(cellIndex(maze, spot.x, spot.y));
    ctx.fillStyle = explored ? "#3d3358" : "#141021";
    ctx.fillRect(ox + spot.x * cell, oy + spot.y * cell, cell, cell);
  }
  ctx.strokeStyle = "#a68fd0";
  ctx.lineWidth = Math.max(1.6, cell * 0.16);
  ctx.lineCap = "round";
  for (const spot of maze.cells) {
    if (!state.explored.has(cellIndex(maze, spot.x, spot.y))) continue;
    for (const dir of DIRS) {
      if (!spot.walls[dir.wall]) continue;
      const px = ox + spot.x * cell;
      const py = oy + spot.y * cell;
      ctx.beginPath();
      if (dir.wall === "n") { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (dir.wall === "s") { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
      if (dir.wall === "w") { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      if (dir.wall === "e") { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
      ctx.stroke();
    }
  }
  const dot = (x, y, color, radius) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const shard of state.shards) {
    if (!shard.taken && state.explored.has(cellIndex(maze, shard.x, shard.y))) {
      dot(shard.x, shard.y, "#ffb340", Math.max(3, cell * 0.22));
    }
  }
  // The exit is always marked on the map, ringed brighter once explored:
  // you know where out is, the maze decides how you get there.
  const exitSeen = state.explored.has(cellIndex(maze, state.exit.x, state.exit.y)) || state.exit.open;
  dot(state.exit.x, state.exit.y, exitSeen ? "#3ee6c4" : "#2a9d8c", Math.max(4, cell * 0.3));
  ctx.strokeStyle = exitSeen ? "#eafff8" : "rgba(62,230,196,0.65)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(ox + (state.exit.x + 0.5) * cell, oy + (state.exit.y + 0.5) * cell, Math.max(6.5, cell * 0.44), 0, Math.PI * 2);
  ctx.stroke();
  if (state.hunter.active) {
    const hx = Math.floor(state.hunter.px);
    const hy = Math.floor(state.hunter.py);
    if (state.explored.has(cellIndex(maze, hx, hy))) dot(hx, hy, "#b388ff", Math.max(3.4, cell * 0.26));
  }
  // Player marker with a white ring so it survives shrinking.
  const px = ox + state.player.px * cell;
  const py = oy + state.player.py * cell;
  ctx.fillStyle = "#ffd98a";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(4.2, cell * 0.3), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
