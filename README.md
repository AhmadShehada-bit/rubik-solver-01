# Rubik's Cube solver — two-phase, search counted in nodes

An entry for make.fun's bounty [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

`main.ts` solves every cube under `/input/<id>/cube.txt` (Kociemba facelet order, faces U R F D L B) and writes
`/output/<id>/solution.txt`: the moves that solve it in the half-turn metric, as `U`, `U2`, `U'`, …

## How it works

Everything is generated at startup from the cube's geometry — each facelet's integer coordinates and outward normal —
so the move tables are derived, not transcribed:

- the six face turns come from rotating the layer whose coordinate along the face's normal is +1 by −90° about that
  normal, then decoding the resulting facelets into corner/edge permutation and orientation;
- the phase-1 coordinates (corner twist, edge flip, UD-slice combination) and the phase-2 coordinates (corner
  permutation, UD-edge permutation, slice permutation) are ranked from that model;
- pruning tables are breadth-first distances to the subgroup for twist+slice, flip+slice, and for phase 2 the pairs
  corner+slice and UD-edge+slice.

The search is Kociemba's two phases with the budgets counted in **search nodes, never the clock**, so two runs write
the same bytes. Phase 1 is enumerated depth by depth; every leaf it reaches is answered by a phase-2 iterative
deepening, most promising leaf first, and a leaf is skipped as soon as its length cannot beat the answer in hand.

## Run it

```sh
node main.ts                       # reads /input, writes /output
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 or newer: the file is plain JavaScript, so it needs no build step.

## Score

On the kit's practice set: 10 of 10 answered, 634,497 points (mean 19–22 moves per cube) in about 16 s of the
60 s wall, with both executions byte-identical.

## License

MIT — see [LICENSE](LICENSE).
