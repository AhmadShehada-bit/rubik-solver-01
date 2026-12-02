// A Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver" bounty.
// Reads /input/<id>/cube.txt (Kociemba facelet order, faces U R F D L B) and writes
// /output/<id>/solution.txt: the moves that solve it, in the half-turn metric.
//
// Everything here is generated at startup from the cube's geometry (each facelet's integer
// coordinates and outward normal) and from a two-phase search whose decisions are made by a
// count of search nodes, never by a clock, so two runs write the same bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const FACES = 'URFDLB';
const NORMALS = [
  [0, 1, 0], // U
  [1, 0, 0], // R
  [0, 0, 1], // F
  [0, -1, 0], // D
  [-1, 0, 0], // L
  [0, 0, -1], // B
];

/* ------------------------------------------------------------------ geometry */

// Each facelet: its integer corner/edge coordinates and the face it lies on.
const FACE_COORD = [];
const FACE_NORMAL = [];
for (let fi = 0; fi < 6; fi++) {
  for (let i = 0; i < 9; i++) {
    const c = i % 3;
    const r = (i - c) / 3;
    let x, y, z;
    if (fi === 0) { x = -1 + c; y = 1; z = -1 + r; }
    else if (fi === 3) { x = -1 + c; y = -1; z = 1 - r; }
    else if (fi === 2) { x = -1 + c; y = 1 - r; z = 1; }
    else if (fi === 5) { x = 1 - c; y = 1 - r; z = -1; }
    else if (fi === 1) { x = 1; y = 1 - r; z = 1 - c; }
    else { x = -1; y = 1 - r; z = -1 + c; }
    FACE_COORD.push([x, y, z]);
    FACE_NORMAL.push(fi);
  }
}

const key3 = (x, y, z, nx, ny, nz) => (((x + 1) * 3 + (y + 1)) * 3 + (z + 1)) * 12 + (nx + 1) * 3 + (ny + 1) * 2 + (nz > 0 ? 1 : 0);
const faceletAt = new Map();
for (let i = 0; i < 54; i++) {
  const p = FACE_COORD[i];
  const n = NORMALS[FACE_NORMAL[i]];
  faceletAt.set(key3(p[0], p[1], p[2], n[0], n[1], n[2]), i);
}

// Rotate a vector -90 degrees about the outward normal of a face: clockwise, seen from outside.
function rotate(v, axis) {
  const ax = axis[0], ay = axis[1], az = axis[2];
  const cx = ay * v[2] - az * v[1];
  const cy = az * v[0] - ax * v[2];
  const cz = ax * v[1] - ay * v[0];
  const dot = ax * v[0] + ay * v[1] + az * v[2];
  return [-cx + ax * dot, -cy + ay * dot, -cz + az * dot];
}

// perm[face][destinationFacelet] = sourceFacelet. Only the turned layer moves: a facelet whose
// coordinate along the turn's axis is not +1 in the face's own direction stays where it is.
const PERM = [];
for (let fi = 0; fi < 6; fi++) {
  const axis = NORMALS[fi];
  const ax = axis[0] !== 0 ? 0 : axis[1] !== 0 ? 1 : 2;
  const sign = axis[ax];
  const p = new Int32Array(54);
  for (let i = 0; i < 54; i++) p[i] = i;
  for (let i = 0; i < 54; i++) {
    if (FACE_COORD[i][ax] * sign !== 1) continue;
    const pos = rotate(FACE_COORD[i], axis);
    const nrm = rotate(NORMALS[FACE_NORMAL[i]], axis);
    p[faceletAt.get(key3(pos[0], pos[1], pos[2], nrm[0], nrm[1], nrm[2]))] = i;
  }
  PERM.push(p);
}

/* ---------------------------------------------------------------------- cubies */

const CORNER_POS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const CORNER_NAME = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];

const EDGE_POS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const EDGE_NAME = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Stickers of each position, in a fixed slot order: the U/D face first for corners (then the two
// side faces clockwise about it), and for edges the U/D sticker first on U/D edges, the F/B
// sticker first on the middle-layer ones.
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function faceletsOf(pos) {
  const out = [];
  for (let i = 0; i < 54; i++) {
    const p = FACE_COORD[i];
    if (p[0] === pos[0] && p[1] === pos[1] && p[2] === pos[2]) out.push(i);
  }
  return out;
}

const CORNER_SLOTS = []; // [3 facelet indices] per position, slot order as above
const CORNER_COLORS = []; // per cubie: colour letter of each of its 3 slots
for (let k = 0; k < 8; k++) {
  const fl = faceletsOf(CORNER_POS[k]);
  let s0 = -1, s1 = -1, s2 = -1;
  for (const f of fl) if (Math.abs(NORMALS[FACE_NORMAL[f]][1]) === 1) s0 = f;
  const rest = fl.filter((f) => f !== s0);
  const n0 = NORMALS[FACE_NORMAL[s0]];
  const a = NORMALS[FACE_NORMAL[rest[0]]];
  const b = NORMALS[FACE_NORMAL[rest[1]]];
  if (dot(cross(a, b), n0) > 0) { s1 = rest[0]; s2 = rest[1]; } else { s1 = rest[1]; s2 = rest[0]; }
  CORNER_SLOTS.push([s0, s1, s2]);
  CORNER_COLORS.push([FACES[FACE_NORMAL[s0]], FACES[FACE_NORMAL[s1]], FACES[FACE_NORMAL[s2]]]);
}

const EDGE_SLOTS = [];
const EDGE_COLORS = [];
for (let k = 0; k < 12; k++) {
  const fl = faceletsOf(EDGE_POS[k]);
  const refAxis = EDGE_POS[k][1] === 0 ? 2 : 1; // middle edges keyed on F/B, UD edges on U/D
  let s0 = fl[0], s1 = fl[1];
  if (Math.abs(NORMALS[FACE_NORMAL[s0]][refAxis]) !== 1) { s0 = fl[1]; s1 = fl[0]; }
  EDGE_SLOTS.push([s0, s1]);
  EDGE_COLORS.push([FACES[FACE_NORMAL[s0]], FACES[FACE_NORMAL[s1]]]);
}

const CORNER_ID = new Map();
CORNER_COLORS.forEach((c, k) => CORNER_ID.set(c.join(''), k));
const EDGE_ID = new Map();
EDGE_COLORS.forEach((c, k) => EDGE_ID.set(c.slice().sort().join(''), k));

const colorAt = (solved, facelet) => FACES[FACE_NORMAL[solved ? facelet : facelet]];

// Decode a state given 54 colour letters (index = facelet).
function decode(colors) {
  const cp = new Uint8Array(8), co = new Uint8Array(8);
  for (let p = 0; p < 8; p++) {
    const s = CORNER_SLOTS[p];
    const c = [colors[s[0]], colors[s[1]], colors[s[2]]];
    let o = 0;
    for (let j = 0; j < 3; j++) if (c[j] === 'U' || c[j] === 'D') o = j;
    const k = CORNER_ID.get(c[o] + c[(o + 1) % 3] + c[(o + 2) % 3]);
    cp[p] = k;
    co[p] = o;
  }
  const ep = new Uint8Array(12), eo = new Uint8Array(12);
  for (let p = 0; p < 12; p++) {
    const s = EDGE_SLOTS[p];
    const c = [colors[s[0]], colors[s[1]]];
    const k = EDGE_ID.get(c.slice().sort().join(''));
    ep[p] = k;
    eo[p] = c[0] === EDGE_COLORS[k][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

const SOLVED_COLORS = [];
for (let i = 0; i < 54; i++) SOLVED_COLORS.push(FACES[FACE_NORMAL[i]]);

// The 6 face turns as cubie moves, read off the facelet permutation applied to a solved cube.
const BASIC = [];
for (let fi = 0; fi < 6; fi++) {
  const colors = new Array(54);
  for (let i = 0; i < 54; i++) colors[i] = SOLVED_COLORS[PERM[fi][i]];
  BASIC.push(decode(colors));
}

function apply(cube, mv) {
  const { cp, co, ep, eo } = cube;
  const ncp = new Uint8Array(8), nco = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    ncp[i] = cp[mv.cp[i]];
    const v = co[mv.cp[i]] + mv.co[i];
    nco[i] = v >= 3 ? v - 3 : v;
  }
  const nep = new Uint8Array(12), neo = new Uint8Array(12);
  for (let i = 0; i < 12; i++) {
    nep[i] = ep[mv.ep[i]];
    neo[i] = eo[mv.ep[i]] ^ mv.eo[i];
  }
  return { cp: ncp, co: nco, ep: nep, eo: neo };
}

// 18 moves: face * 3 + power (0 quarter, 1 half, 2 three quarters), and their inverses.
const MOVES = [];
const MOVE_NAME = [];
for (let fi = 0; fi < 6; fi++) {
  for (let p = 0; p < 3; p++) {
    MOVES.push(null);
    MOVE_NAME.push(p === 0 ? FACES[fi] : p === 1 ? FACES[fi] + '2' : FACES[fi] + "'");
  }
}
for (let fi = 0; fi < 6; fi++) {
  const one = BASIC[fi];
  let cur = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  for (let p = 0; p < 3; p++) {
    cur = apply(cur, one);
    MOVES[fi * 3 + p] = { cp: cur.cp.slice(), co: cur.co.slice(), ep: cur.ep.slice(), eo: cur.eo.slice() };
  }
}

/* --------------------------------------------------------------- coordinates */

const fact = [1, 1, 2, 6, 24, 120, 720, 5040];
function rankPerm(arr, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) smaller++;
    idx += smaller * fact[n - 1 - i];
  }
  return idx;
}
function unrankPerm(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = fact[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = avail[d];
    avail.splice(d, 1);
  }
  return out;
}

const SLICE_EDGES = [8, 9, 10, 11]; // FR FL BL BR
const SLICE_COMBOS = []; // 495 four-position subsets
const SLICE_INDEX = new Map();
for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) for (let d = c + 1; d < 12; d++) {
  SLICE_INDEX.set((1 << a) | (1 << b) | (1 << c) | (1 << d), SLICE_COMBOS.length);
  SLICE_COMBOS.push([a, b, c, d]);
}

const twistOf = (co) => { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; };
const flipOf = (eo) => { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; };
const sliceOf = (ep) => { let m = 0; for (let i = 0; i < 12; i++) if (ep[i] >= 8) m |= 1 << i; return SLICE_INDEX.get(m); };
const unTwist = (t) => { const co = new Uint8Array(8); let s = 0; for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; } co[7] = (3 - (s % 3)) % 3; return co; };
const unFlip = (f) => { const eo = new Uint8Array(12); for (let i = 0; i < 11; i++) { eo[i] = f & 1; f >>= 1; } let s = 0; for (let i = 0; i < 11; i++) s ^= eo[i]; eo[11] = s; return eo; };
const sliceEp = (combo) => {
  const ep = new Uint8Array(12);
  const pos = SLICE_COMBOS[combo];
  for (let i = 0; i < 4; i++) ep[pos[i]] = SLICE_EDGES[i];
  let next = 0;
  for (let i = 0; i < 12; i++) if (ep[i] === 0 && pos.indexOf(i) < 0) { ep[i] = next++; }
  return ep;
};

/* ------------------------------------------------------------- phase-1 tables */

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;

const SOLVED = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };

function buildMoveTable(build, n, size) {
  const tbl = new Uint16Array(size * 18);
  for (let i = 0; i < size; i++) {
    const st = build(i);
    for (let m = 0; m < 18; m++) {
      tbl[i * 18 + m] = n(apply(st, MOVES[m]));
    }
  }
  return tbl;
}

const twistMove = buildMoveTable((i) => ({ ...SOLVED, co: unTwist(i) }), (c) => twistOf(c.co), N_TWIST);
const flipMove = buildMoveTable((i) => ({ ...SOLVED, eo: unFlip(i) }), (c) => flipOf(c.eo), N_FLIP);
const sliceMove = buildMoveTable((i) => ({ ...SOLVED, ep: sliceEp(i) }), (c) => sliceOf(c.ep), N_SLICE);

function bfs(sizeA, sizeB, moveA, moveB, start) {
  const prune = new Uint8Array(sizeA * sizeB).fill(255);
  const queue = new Int32Array(sizeA * sizeB);
  let head = 0, tail = 0;
  prune[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const node = queue[head++];
    const a = (node / sizeB) | 0;
    const b = node - a * sizeB;
    const d = prune[node] + 1;
    for (let m = 0; m < 18; m++) {
      const na = moveA[a * 18 + m];
      const nb = moveB[b * 18 + m];
      const next = na * sizeB + nb;
      if (prune[next] === 255) {
        prune[next] = d;
        queue[tail++] = next;
      }
    }
  }
  return prune;
}

// The slice coordinate is an index into SLICE_COMBOS, and index 0 is the combination (0,1,2,3).
// The subgroup wants the four slice edges on positions 8..11, which is a different combination.
const SLICE_SOLVED = SLICE_INDEX.get((1 << 8) | (1 << 9) | (1 << 10) | (1 << 11));

const twistSlice = bfs(N_TWIST, N_SLICE, twistMove, sliceMove, 0 * N_SLICE + SLICE_SOLVED);
const flipSlice = bfs(N_FLIP, N_SLICE, flipMove, sliceMove, 0 * N_SLICE + SLICE_SOLVED);

/* ------------------------------------------------------------- phase-2 tables */

// Phase-2 moves: U, U2, U', D, D2, D', R2, F2, L2, B2.
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const N_CP = 40320, N_EP = 40320, N_SP = 24;

function buildPermTable(mvOf, n, size) {
  const tbl = new Uint16Array(size * P2.length);
  const arr = new Uint8Array(n);
  for (let i = 0; i < size; i++) {
    unrankPerm(i, n, arr);
    for (let k = 0; k < P2.length; k++) {
      const perm = mvOf(P2[k]);
      const out = new Uint8Array(n);
      for (let p = 0; p < n; p++) out[p] = arr[perm[p]];
      tbl[i * P2.length + k] = rankPerm(out, n);
    }
  }
  return tbl;
}

const cpMove = buildPermTable((m) => MOVES[m].cp, 8, N_CP);
const epMove = buildPermTable((m) => MOVES[m].ep, 8, N_EP);
const spMove = buildPermTable((m) => Array.from(MOVES[m].ep.slice(8, 12), (v) => v - 8), 4, N_SP);

// Phase 2 needs two-coordinate pruning to be tractable: cp alone and ep alone leave the slice
// edges unconstrained, so a depth-13 search fans out over millions of nodes and eats the budget.
function bfsPair(sizeA, sizeB, moveA, moveB, width, rootA) {
  const prune = new Uint8Array(sizeA * sizeB).fill(255);
  const queue = new Int32Array(sizeA * sizeB);
  let head = 0, tail = 0;
  const start = rootA * sizeB;
  prune[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const node = queue[head++];
    const a = (node / sizeB) | 0;
    const b = node - a * sizeB;
    const d = prune[node] + 1;
    for (let k = 0; k < width; k++) {
      const next = moveA[a * width + k] * sizeB + moveB[b * width + k];
      if (prune[next] === 255) { prune[next] = d; queue[tail++] = next; }
    }
  }
  return prune;
}
const cpSpPrune = bfsPair(N_CP, N_SP, cpMove, spMove, P2.length, 0);
const epSpPrune = bfsPair(N_EP, N_SP, epMove, spMove, P2.length, 0);

/* -------------------------------------------------------------------- search */

// Faces opposite each other, for the duplicate-ordering prune.
const OPPOSITE = [3, 4, 5, 0, 1, 2];
const faceOf = (m) => (m / 3) | 0;

let budget = 0;
let nodes = 0;

function phase2(cpIdx, epIdx, spIdx, depth, path, out) {
  const h = Math.max(cpSpPrune[cpIdx * N_SP + spIdx], epSpPrune[epIdx * N_SP + spIdx]);
  if (h > depth) return false;
  if (depth === 0) {
    if (cpIdx === 0 && epIdx === 0 && spIdx === 0) { out.push(...path); return true; }
    return false;
  }
  let prevFace = path.length ? faceOf(path[path.length - 1]) : -1;
  let prevPrevFace = path.length > 1 ? faceOf(path[path.length - 2]) : -1;
  for (let k = 0; k < P2.length; k++) {
    const m = P2[k];
    const f = faceOf(m);
    if (f === prevFace) continue;
    if (f === OPPOSITE[prevFace] && f < prevFace) continue;
    if (prevPrevFace === f && prevFace === OPPOSITE[f]) continue;
    if (++nodes > budget) return false;
    const ncp = cpMove[cpIdx * P2.length + k];
    const nep = epMove[epIdx * P2.length + k];
    const nsp = spMove[spIdx * P2.length + k];
    path.push(m);
    if (phase2(ncp, nep, nsp, depth - 1, path, out)) return true;
    path.pop();
  }
  return false;
}

// Phase 1: reach the subgroup (twist solved, flip solved, UD-slice edges on the UD-slice).
// It walks the three coordinates only — three table reads per node and no cube rebuild — and hands
// each solution of exactly `depth` moves to `visit`, which rebuilds the cube once per leaf.
function phase1(tw0, fl0, sl0, depth, path, visit) {
  const rec = (tw, fl, sl, d) => {
    if (Math.max(twistSlice[tw * N_SLICE + sl], flipSlice[fl * N_SLICE + sl]) > d) return;
    if (d === 0) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) visit(path);
      return;
    }
    const prevFace = path.length ? faceOf(path[path.length - 1]) : -1;
    const prevPrevFace = path.length > 1 ? faceOf(path[path.length - 2]) : -1;
    for (let m = 0; m < 18; m++) {
      const f = faceOf(m);
      if (f === prevFace) continue;
      if (f === OPPOSITE[prevFace] && f < prevFace) continue;
      if (prevPrevFace === f && prevFace === OPPOSITE[f]) continue;
      if (++nodes > budget) return;
      path.push(m);
      rec(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], d - 1);
      path.pop();
    }
  };
  rec(tw0, fl0, sl0, depth);
}

// The cube that `path` produces from `cube`.
function cubeFromPath(cube, path) {
  let c = cube;
  for (let i = 0; i < path.length; i++) c = apply(c, MOVES[path[i]]);
  return c;
}

// The phase-2 entry coordinates of a cube whose phase-1 subgroup is reached.
function phase2Coords(cube) {
  const cpIdx = rankPerm(cube.cp, 8);
  const epIdx = rankPerm(cube.ep.slice(0, 8), 8);
  const spIdx = rankPerm([cube.ep[8] - 8, cube.ep[9] - 8, cube.ep[10] - 8, cube.ep[11] - 8], 4);
  return [cpIdx, epIdx, spIdx];
}

// The shortest solution the budget reaches: the total length is tried from the phase-1 lower bound
// upward, and for each total every split d1 / rest is tried in turn. The first hit wins, so the
// answer is deterministic for a given budget.
const MAX_D1 = 12;
const MAX_TOTAL = 26;

function search(cube, nodeBudget) {
  nodes = 0;
  budget = nodeBudget;

  const tw = twistOf(cube.co), fl = flipOf(cube.eo), sl = sliceOf(cube.ep);
  let best = null;

  // Phase 1 is enumerated one depth at a time, and each depth's leaves are answered at once, most
  // promising first (smallest phase-2 lower bound). A depth already answered lets every later leaf
  // be skipped as soon as its lower bound cannot beat the answer in hand.
  for (let d1 = 0; d1 <= MAX_D1 && nodes <= budget; d1++) {
    const fresh = [];
    phase1(tw, fl, sl, d1, [], (p) => {
      if (nodes > budget) return;
      const [a, b, s] = phase2Coords(cubeFromPath(cube, p));
      const h = Math.max(cpSpPrune[a * N_SP + s], epSpPrune[b * N_SP + s]);
      fresh.push({ d1, a, b, s, h, path: p.slice() });
    });
    fresh.sort((x, y) => x.h - y.h || x.a - y.a || x.b - y.b || x.s - y.s);

    for (let i = 0; i < fresh.length; i++) {
      const l = fresh[i];
      if (nodes > budget) break;
      if (best && l.d1 + l.h >= best.length) continue;
      const cap = best ? best.length - 1 - l.d1 : MAX_TOTAL - l.d1;
      for (let rest = l.h; rest <= cap; rest++) {
        const buf = [];
        if (phase2(l.a, l.b, l.s, rest, [], buf)) { best = l.path.concat(buf); break; }
        if (nodes > budget) break;
      }
    }
  }
  return best;
}

/* ---------------------------------------------------------------------- main */

const BUDGET_PER_CUBE = 4_000_000;
const NL = String.fromCharCode(10);

for (const id of readdirSync(INPUT).sort()) {
  const raw = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const cube = decode(raw.split(''));
  const moves = search(cube, BUDGET_PER_CUBE);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  const text = moves ? moves.map((m) => MOVE_NAME[m]).join(' ') + NL : NL;
  writeFileSync(join(OUTPUT, id, 'solution.txt'), text);
}
