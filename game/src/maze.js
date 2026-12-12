// Maze generation and pathfinding for Emberdeep.
// A maze is a grid of cells; each cell knows which of its four walls stand.
// Brass gates and cracked walls are extra edges layered on top of a maze
// that is always solvable without them, so a shift can never seal the exit.

export const DIRS = [
  { name: "north", dx: 0, dy: -1, wall: "n", opposite: "s" },
  { name: "east", dx: 1, dy: 0, wall: "e", opposite: "w" },
  { name: "south", dx: 0, dy: 1, wall: "s", opposite: "n" },
  { name: "west", dx: -1, dy: 0, wall: "w", opposite: "e" },
];

/** Deterministic RNG so a seed always builds the same maze. */
export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  return function next() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

export function cellIndex(maze, x, y) {
  return y * maze.width + x;
}

export function inside(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.width && y < maze.height;
}

function blankCell(x, y) {
  return { x, y, walls: { n: true, e: true, s: true, w: true }, deco: 0, visited: false };
}

/**
 * Recursive-backtracker maze with a few loops carved back in.
 * Loop edges become brass gates (they open and close) or stay open,
 * which keeps every route solvable while shortcuts come and go.
 */
export function generateMaze(width, height, seed, gateCount) {
  const rng = makeRng(seed);
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) cells.push(blankCell(x, y));
  }
  const maze = { width, height, cells, gates: [], cracked: [] };
  const at = (x, y) => cells[cellIndex(maze, x, y)];

  const stack = [at(0, 0)];
  at(0, 0).visited = true;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const options = DIRS.filter((dir) => {
      const nx = current.x + dir.dx;
      const ny = current.y + dir.dy;
      return inside(maze, nx, ny) && !at(nx, ny).visited;
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const dir = options[Math.floor(rng() * options.length)];
    const next = at(current.x + dir.dx, current.y + dir.dy);
    current.walls[dir.wall] = false;
    next.walls[dir.opposite] = false;
    next.visited = true;
    stack.push(next);
  }

  // Candidate loop edges: standing internal walls away from the border.
  const candidates = [];
  for (const cell of cells) {
    for (const dir of [DIRS[1], DIRS[2]]) {
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      if (!inside(maze, nx, ny) || !cell.walls[dir.wall]) continue;
      if (cell.x === 0 || cell.y === 0 || nx === width - 1 || ny === height - 1) continue;
      candidates.push({ x: cell.x, y: cell.y, dir });
    }
  }
  shuffle(candidates, rng);

  // Brass gates: shortcuts that toggle. The wall itself is removed and
  // the gate record decides whether the edge is passable right now.
  for (let i = 0; i < Math.min(gateCount, candidates.length); i++) {
    const edge = candidates[i];
    const a = at(edge.x, edge.y);
    const b = at(edge.x + edge.dir.dx, edge.y + edge.dir.dy);
    a.walls[edge.dir.wall] = false;
    b.walls[edge.dir.opposite] = false;
    maze.gates.push({
      ax: a.x, ay: a.y, bx: b.x, by: b.y,
      open: i % 2 === 0,
      phase: i % 2,
    });
  }

  // Cracked walls: standing walls a pick can break for a new shortcut.
  const crackedWanted = 4;
  for (let i = gateCount; i < candidates.length && maze.cracked.length < crackedWanted; i++) {
    const edge = candidates[i];
    maze.cracked.push({
      ax: edge.x, ay: edge.y,
      bx: edge.x + edge.dir.dx, by: edge.y + edge.dir.dy,
      broken: false,
    });
  }

  for (const cell of cells) cell.deco = rng();
  return maze;
}

export function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** The gate on the edge between two neighbouring cells, if any. */
export function gateBetween(maze, x, y, nx, ny) {
  return maze.gates.find(
    (gate) =>
      (gate.ax === x && gate.ay === y && gate.bx === nx && gate.by === ny) ||
      (gate.bx === x && gate.by === y && gate.ax === nx && gate.ay === ny),
  );
}

export function crackedBetween(maze, x, y, nx, ny) {
  return maze.cracked.find(
    (wall) =>
      (wall.ax === x && wall.ay === y && wall.bx === nx && wall.by === ny) ||
      (wall.bx === x && wall.by === y && wall.ax === nx && wall.ay === ny),
  );
}

/** Can a walker step from (x, y) one cell in `dir` right now? */
export function canStep(maze, x, y, dir) {
  const nx = x + dir.dx;
  const ny = y + dir.dy;
  if (!inside(maze, nx, ny)) return false;
  const cell = maze.cells[cellIndex(maze, x, y)];
  if (cell.walls[dir.wall]) return false;
  const gate = gateBetween(maze, x, y, nx, ny);
  if (gate && !gate.open) return false;
  return true;
}

export function neighbours(maze, x, y) {
  return DIRS.filter((dir) => canStep(maze, x, y, dir)).map((dir) => ({
    x: x + dir.dx,
    y: y + dir.dy,
    dir,
  }));
}

/** Breadth-first distances from a cell, honouring closed gates. */
export function distanceMap(maze, startX, startY) {
  const dist = new Array(maze.width * maze.height).fill(Infinity);
  dist[cellIndex(maze, startX, startY)] = 0;
  const queue = [{ x: startX, y: startY }];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const here = dist[cellIndex(maze, current.x, current.y)];
    for (const next of neighbours(maze, current.x, current.y)) {
      const index = cellIndex(maze, next.x, next.y);
      if (dist[index] === Infinity) {
        dist[index] = here + 1;
        queue.push(next);
      }
    }
  }
  return dist;
}

/** Shortest path as a list of cells, start excluded, goal included. */
export function findPath(maze, startX, startY, goalX, goalY) {
  const dist = distanceMap(maze, goalX, goalY);
  if (dist[cellIndex(maze, startX, startY)] === Infinity) return [];
  const path = [];
  let x = startX;
  let y = startY;
  while (x !== goalX || y !== goalY) {
    const here = dist[cellIndex(maze, x, y)];
    const step = neighbours(maze, x, y).find(
      (next) => dist[cellIndex(maze, next.x, next.y)] === here - 1,
    );
    if (!step) return [];
    x = step.x;
    y = step.y;
    path.push({ x, y });
  }
  return path;
}

/** The reachable cell farthest (by walking) from a start cell. */
export function farthestCell(maze, startX, startY, avoid = []) {
  const dist = distanceMap(maze, startX, startY);
  let best = { x: startX, y: startY, dist: 0 };
  for (const cell of maze.cells) {
    const d = dist[cellIndex(maze, cell.x, cell.y)];
    if (d === Infinity || d <= best.dist) continue;
    if (avoid.some((spot) => spot.x === cell.x && spot.y === cell.y)) continue;
    best = { x: cell.x, y: cell.y, dist: d };
  }
  return best;
}

/** Dead ends (one open side), best hiding places for shards and oil. */
export function deadEnds(maze) {
  return maze.cells.filter((cell) => neighbours(maze, cell.x, cell.y).length === 1);
}
