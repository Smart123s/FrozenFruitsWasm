import fs from "node:fs";
import assert from "node:assert/strict";
const root = new URL("../", import.meta.url),
  data = fs.readFileSync(new URL("dist/site/assets/levels/levels.bin", root)),
  wasm = await WebAssembly.compile(
    fs.readFileSync(new URL("dist/site/assets/game.wasm", root)),
  );
assert.equal(
  WebAssembly.Module.imports(wasm).length,
  0,
  "Engine must be freestanding",
);
const c = (await WebAssembly.instantiate(wasm, {})).exports,
  buf = new Uint8Array(c.memory.buffer, c.level_buffer(), data.length);
buf.set(data);
const order = [
  1,
  2,
  3,
  4,
  14,
  15,
  16,
  17,
  18,
  11,
  12,
  13,
  5,
  6,
  7,
  8,
  9,
  10,
  ...Array.from({ length: 21 }, (_, i) => i + 19),
];
function start() {
  if (c.get_waiting()) {
    c.tick(0, 0);
    c.tick(4, 0);
    c.tick(0, 0);
    assert.equal(c.get_waiting(), 0);
  }
}
c.new_game();
assert.equal(c.get_room(), 1);
assert.equal(c.get_stars(), 0);
// Exact original release-press-release state machine: held thrust, steering,
// and time alone cannot launch the stationary ball.
let sx = c.get_x(), sy = c.get_y();
assert.equal(c.get_waiting(), 3);
for (let i = 0; i < 240; i++) c.tick(6, 1 / 120);
assert.equal(c.get_waiting(), 3);
assert.equal(c.get_x(), sx);
assert.equal(c.get_y(), sy);
c.tick(0, 1 / 120);
assert.equal(c.get_waiting(), 2);
for (let i = 0; i < 240; i++) c.tick(2, 1 / 120);
assert.equal(c.get_waiting(), 2);
assert.equal(c.get_x(), sx);
assert.equal(c.get_y(), sy);
c.tick(4, 1 / 120);
assert.equal(c.get_waiting(), 1);
for (let i = 0; i < 240; i++) c.tick(4, 1 / 120);
assert.equal(c.get_y(), sy);
c.tick(0, 1 / 120);
assert.equal(c.get_waiting(), 0);
c.tick(0, 1 / 120);
assert.ok(c.get_y() > sy);
for (let r = 1; r <= 35; r++) {
  c.practice_room(r);
  start();
  assert.equal(c.get_room(), r + 4);
  let off = (order[r + 3] - 1) * 481;
  assert.equal(
    c.get_fruits(),
    data.subarray(off, off + 480).filter((v) => v >= 21 && v <= 27).length,
  );
  for (let i = 0; i < 600; i++) {
    c.tick(i % 180 < 60 ? 2 : i % 180 < 120 ? 1 : 4, 1 / 120);
    assert.ok(Number.isFinite(c.get_x()) && Number.isFinite(c.get_y()));
    assert.ok(
      c.get_x() >= 0 && c.get_x() <= 792 && c.get_y() >= 0 && c.get_y() <= 600,
    );
  }
}
c.practice_room(35);
assert.equal(c.get_fruits(), 21, "the original starts its final room with 21 fruits");
assert.equal(c.enemy_count(), 4, "the original starts its final room with four sparks");
buf.set(fs.readFileSync(new URL("dist/site/assets/levels/levels2.bin", root)));
c.practice_room(8);
assert.equal(c.get_x(), 43);
assert.equal(c.get_y(), 9, "Frozen Fruits 2 room 8 starts at the first empty tile");
const off = (14 - 1) * 481,
  tick = (n, k = 0) => {
    for (let i = 0; i < n; i++) c.tick(k, 1 / 120);
  };
function fixture(tiles, border = 7) {
  buf.set(data);
  buf.fill(34, off, off + 480);
  for (let i = 0; i < 480; i++) {
    if (i < 24 || i >= 456 || i % 24 === 0 || i % 24 === 23) {
      buf[off + i] = border;
    }
  }
  for (const [x, y, t] of tiles) buf[off + y * 24 + x] = t;
  c.practice_room(1);
  start();
  c.get_events();
}
fixture([[10, 10, 35], [10, 11, 21]]);
tick(30);
assert.equal(c.get_fruits(), 0);
assert.equal(c.get_status(), 2);
assert.equal(c.get_stars(), 0, "practice does not award campaign stars");
{
  const ev = c.get_events();
  assert.ok(
    ev & 256,
    "fruit destruction emits original block-destruction sound event",
  );
  assert.ok(ev & 16, "last fruit emits one completion event");
  tick(10);
  assert.equal(c.get_events() & 16, 0, "completion sound must not repeat");
}
fixture([[10, 10, 35], [10, 11, 22]]);
tick(30);
assert.equal(c.get_fruits(), 1);
assert.equal(c.get_status(), 0);
fixture([[10, 10, 35], [10, 11, 29], [12, 11, 21]]);
tick(30);
assert.equal(c.get_colour(), 1);
fixture([[10, 10, 35], [10, 11, 56], [10, 9, 22]]);
tick(30);
assert.equal(c.get_bomb(), 1);
assert.ok(c.get_vy() < 0, "bomb bounces up");
assert.equal(c.get_map(11 * 24 + 10), 34);
tick(100);
assert.equal(c.get_fruits(), 0);
fixture([[10, 10, 35], [10, 11, 46], [18, 5, 51], [3, 3, 22]]);
for (let i = 0; i < 60 && c.get_x() < 550; i++) tick(1);
assert.ok(c.get_x() > 550, "teleport reaches its matching exit");
assert.ok(c.get_events() & 64, "paired teleporter emits woosh");
fixture([[10, 10, 35], [10, 11, 14], [3, 3, 22]]);
tick(30);
assert.equal(c.get_status(), 1);
assert.equal(c.get_ball_tile(), -1);
let pieces = Array.from({ length: 160 }, (_, i) => i).filter((i) =>
  c.particle_tile(i) >= 0
);
assert.equal(c.get_map(11 * 24 + 10), 34, "lethal skull shatters");
assert.equal(pieces.length, 13);
assert.equal(
  pieces.filter((i) => c.particle_w(i) === 5 && c.particle_h(i) === 5).length,
  9,
);
tick(150);
assert.equal(c.get_death_ready(), 1);
assert.equal(c.get_room(), 5);
c.restart();
assert.equal(c.get_status(), 0);
fixture([[10, 10, 35], [10, 11, 21], [3, 3, 22]]);
tick(30);
pieces = Array.from({ length: 160 }, (_, i) => i).filter((i) =>
  c.particle_tile(i) >= 0
);
assert.equal(pieces.length, 4);
assert.ok(
  pieces.every((i) => c.particle_w(i) === 16 && c.particle_h(i) === 15),
);
assert.deepEqual(pieces.map((i) => [c.particle_sx(i), c.particle_sy(i)]), [
  [0, 0],
  [17, 0],
  [0, 15],
  [17, 15],
]);
fixture([[10, 10, 35], [10, 11, 56], [3, 3, 22]]);
tick(30);
assert.equal(c.get_bomb(), 1);
const palette = new Set();
for (let i = 0; i < 60; i++) {
  tick(1);
  palette.add(c.get_ball_tile());
}
assert.ok(palette.size > 3 && [...palette].every((t) => t >= 35 && t <= 40));
fixture([[10, 10, 35], [10, 11, 56], [10, 9, 59], [3, 3, 22]]);
tick(100);
assert.equal(c.get_map(9 * 24 + 10), 59, "bomb cannot destroy water");
fixture([[10, 10, 35], [12, 10, 74], [14, 10, 59], [12, 11, 7], [3, 3, 22]]);
tick(100);
assert.equal(c.get_map(10 * 24 + 14), 34, "spark destroys water");
assert.ok(c.get_events() & 512, "water destruction emits flush sound event");
// Ice retains the vertical velocity at impact and ignores new steering/thrust.
for (let k of [0, 4]) {
  fixture([[10, 10, 35], [10, 11, 57], [3, 3, 22]]);
  for (let i = 0; i < 60 && !c.get_ice(); i++) tick(1, k);
  assert.equal(c.get_ball_tile(), 41);
  assert.ok(c.get_vy() < 0);
  let v = c.get_vy(), vx = c.get_vx();
  assert.ok(Math.abs(v + (k ? 2 : 1) * 1000 / 15) < .01);
  tick(10, k ? 2 : 6);
  assert.equal(c.get_ice(), 1);
  assert.equal(c.get_vy(), v);
  assert.equal(c.get_vx(), vx);
}
fixture([[10, 10, 35], [10, 11, 57], [10, 9, 7], [3, 3, 22]]);
tick(60);
assert.equal(c.get_ice(), 0, "normal wall thaws ball");
assert.equal(c.get_ball_tile(), 35);
// The original map with an ice floor and an open ceiling relies on the
// outer boundary to restore steering and normal vertical speed.
buf.set(data);
c.practice_room(22);
start();
for (let i = 0; i < 600 && !c.get_ice(); i++) tick(1, 4);
assert.equal(c.get_ice(), 1, "the ice floor freezes the ball");
assert.ok(c.get_vy() < 0);
c.get_events();
for (let i = 0; i < 600 && c.get_vy() < 0; i++) tick(1);
assert.equal(c.get_y(), 8);
assert.equal(c.get_ice(), 0, "the open ceiling thaws the ball");
assert.ok(Math.abs(c.get_vy() - 1000 / 15) < .01);
assert.ok(c.get_events() & 128, "the open ceiling plays the bounce sound");

for (const [key, spawnCol, edgeCol, direction] of [
  [1, 1, 0, -1],
  [2, 22, 23, 1],
]) {
  const edge = key === 1 ? 8 : 24 * 33 - 8;
  fixture([
    [spawnCol, 10, 35],
    [spawnCol, 11, 57],
    [edgeCol, 11, 57],
    [3, 3, 22],
  ], 34);
  for (let i = 0; i < 60 && !c.get_ice(); i++) tick(1, key | 4);
  assert.equal(c.get_ice(), 1, "the ball freezes while moving toward an open side");
  assert.ok(c.get_vx() * direction > 0);
  for (let i = 0; i < 60 && c.get_x() !== edge; i++) tick(1);
  assert.equal(c.get_x(), edge);
  assert.equal(c.get_ice(), 0, "an open side thaws the ball");
  assert.ok(c.get_vx() * direction < 0, "the ball bounces away from the side");
}

fixture([[10, 18, 35], [10, 17, 57], [3, 3, 22]], 34);
for (let i = 0; i < 180 && !c.get_ice(); i++) tick(1, 4);
assert.equal(c.get_ice(), 1, "the ice above the ball freezes it on ascent");
assert.ok(c.get_vy() > 0);
for (let i = 0; i < 180 && c.get_vy() > 0; i++) tick(1);
assert.equal(c.get_y(), 20 * 30 - 8);
assert.equal(c.get_ice(), 0, "the open floor thaws the ball");
// Guardians preserve hose and fall onto (not through) a floor, then walk.
fixture([[3, 3, 35], [8, 5, 58], [8, 8, 22], [7, 7, 7], [9, 8, 7], [10, 8, 7], [
  11,
  8,
  7,
], [3, 5, 22]]);
let gx = c.enemy_x(0);
assert.equal(c.get_map(5 * 24 + 8), 58);
tick(100);
assert.equal(c.get_map(8 * 24 + 8), 22, "guardian never smashes the floor");
assert.ok(c.enemy_x(0) > gx + 10, "guardian patrols laterally");
assert.ok(c.enemy_tile(0) >= 65 && c.enemy_tile(0) <= 71);
// Enemy dimensions and hose markers in every real room; actual room 11 and 19 patrols.
buf.set(data);
for (let r = 1; r <= 35; r++) {
  c.practice_room(r);
  start();
  let off = (order[r + 3] - 1) * 481,
    orig = data.subarray(off, off + 480),
    markers = [...orig].filter((v) =>
      v === 42 || v === 44 || v === 58 || v >= 73 && v <= 77
    );
  assert.equal(c.enemy_count(), markers.length);
  markers.forEach((v, i) =>
    assert.equal(c.enemy_width(i), v === 42 || v === 44 ? 44 : 33)
  );
  for (let i = 0; i < 480; i++) {
    if (orig[i] === 58) assert.equal(c.get_map(i), 58);
  }
}
for (let r of [11, 19]) {
  c.practice_room(r);
  start();
  let guards = Array.from({ length: c.enemy_count() }, (_, i) => i).filter(
      (i) => c.enemy_tile(i) >= 65 && c.enemy_tile(i) <= 71,
    ),
    xs = guards.map((i) => c.enemy_x(i));
  assert.equal(guards.length, 2);
  let moved = false;
  for (let i = 0; i < 650; i++) {
    tick(1);
    moved ||= guards.some((g, j) => Math.abs(c.enemy_x(g) - xs[j]) > 5);
  }
  assert.ok(moved, "room " + r + " guardians patrol");
}
// Room 19 uses the sides of the fruit piles to route guardians to four gates.
// Walking off intact steps must preserve the fruit needed to set up those turns.
c.practice_room(19);
start();
tick(650);
assert.equal(c.get_fruits(), 72, "room 19 guardians leave intact stairs alone");
const room19 = (order[19 + 3] - 1) * 481;
for (const [column, lastRow, gateX, gateY] of [
  [4, 13, 2, 13],
  [4, 16, 2, 16],
  [18, 14, 20, 14],
  [18, 16, 20, 16],
]) {
  buf.set(data);
  // Model the player clearing the outer column to the height of this gate.
  for (let row = 12; row <= lastRow; row++)
    buf[room19 + row * 24 + column] = 34;
  c.practice_room(19);
  start();
  const gate = gateY * 24 + gateX;
  assert.equal(c.get_map(gate), 20);
  tick(650);
  assert.equal(c.get_map(gate), 34, `room 19 guardian opens gate at ${gateX},${gateY}`);
  assert.equal(c.get_status(), 0);
}
// The rightmost 11 pixels of the 44-pixel original zeppelin are lethal too.
fixture([[9, 5, 35], [8, 5, 42], [3, 3, 22]]);
assert.equal(c.enemy_width(0), 44);
tick(1);
assert.equal(c.get_status(), 1, "full zeppelin hitbox");
fixture([[10, 10, 35], [10, 11, 16], [3, 3, 22]]);
tick(30);
assert.equal(c.get_status(), 0);
assert.equal(c.get_map(11 * 24 + 10), 16, "mismatched skull is not lethal");
// All five sparks of the actual second room start to the right, and their
// movement changes on tile-boundaries, rather than turning every frame.
buf.set(data);
c.practice_room(2);
start();
let origins = Array.from({ length: 5 }, (_, i) => [c.enemy_x(i), c.enemy_y(i)]);
tick(30);
for (let i = 0; i < 5; i++) {
  assert.ok(c.enemy_x(i) > origins[i][0] + 14);
  assert.equal(c.enemy_y(i), origins[i][1]);
  assert.equal(c.enemy_dir(i), 1);
}
// Test the campaign using the real hub and a single-fruit test room placed at its first tube.
buf.set(data);
const id = 1; // first tube is in upper hub; use accessible lower tube 9 instead
const lower = 9, base = (order[lower + 3] - 1) * 481;
buf.fill(34, base, base + 480);
for (let i = 0; i < 480; i++) {
  if (i < 24 || i >= 456 || i % 24 === 0 || i % 24 === 23) buf[base + i] = 7;
}
buf[base + 10 * 24 + 10] = 35;
buf[base + 11 * 24 + 10] = 21;
c.new_game();
start();
let entered = false;
for (let i = 0; i < 500; i++) {
  c.tick(i < 130 ? 1 : 0, 1 / 120);
  if (c.get_room() > 4) {
    entered = true;
    break;
  }
}
assert.ok(entered, "real hub tube entered");
// Regardless of which adjacent tube was reached, simulate that room with one fruit, using its original room mapping.
let r = c.get_room(), rbase = (order[r - 1] - 1) * 481;
buf.fill(34, rbase, rbase + 480);
for (let i = 0; i < 480; i++) {
  if (i < 24 || i >= 456 || i % 24 === 0 || i % 24 === 23) buf[rbase + i] = 7;
}
buf[rbase + 10 * 24 + 10] = 35;
buf[rbase + 11 * 24 + 10] = 21;
c.restart();
start();
tick(30);
assert.equal(c.get_stars(), 1);
assert.equal(c.get_saveflag(), 1);
tick(260);
assert.ok(c.get_room() <= 3);
assert.equal(c.get_stars(), 1);
const tubeX = [
  12,
  13,
  15,
  16,
  18,
  6,
  7,
  8,
  3,
  4,
  5,
  6,
  4,
  5,
  14,
  15,
  17,
  18,
  19,
  20,
  21,
  22,
  3,
  4,
  5,
  6,
  7,
  8,
  14,
  15,
  16,
  17,
  19,
  20,
  21,
];
const tubeY = [
  3,
  3,
  3,
  3,
  3,
  8,
  8,
  8,
  16,
  16,
  16,
  16,
  4,
  4,
  5,
  5,
  6,
  5,
  4,
  3,
  2,
  1,
  2,
  2,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  3,
  3,
  3,
];
const n = r - 5, hx = tubeX[n] - 1, hy = tubeY[n];
assert.equal(c.get_room(), n < 12 ? 1 : n < 22 ? 2 : 3);
assert.equal(c.get_x(), hx * 33 + 10);
assert.equal(c.get_y(), hy * 30 + 9);
assert.equal(c.get_map((hy - 1) * 24 + hx), 102);
assert.ok(c.get_waiting());
tick(600, 2);
assert.equal(c.get_x(), hx * 33 + 10);
assert.equal(c.get_y(), hy * 30 + 9);
start();
tick(1);
assert.ok(c.get_y() > hy * 30 + 9);
// Returning through Leave Level uses the same saved tube and waiting state.
// Practice starts are frozen too, including the enemy animation and patrols.
buf.set(data);
c.practice_room(1);
let ex = c.enemy_x(0), ey = c.enemy_y(0), et = c.enemy_tile(0);
tick(300);
assert.equal(c.enemy_x(0), ex);
assert.equal(c.enemy_y(0), ey);
assert.equal(c.enemy_tile(0), et);
// Portal animation offsets: 46..50 cycle 0..29 at UNIT px/s; non-portals return -1.
{
  fixture([[10, 10, 35], [5, 5, 46], [18, 5, 51], [3, 3, 22]]);
  const pidx = 5 * 24 + 5;
  const eidx = 5 * 24 + 18;
  const p0 = c.portal_offset(pidx);
  assert.ok(p0 >= 0 && p0 < 30, "entry portal has valid initial phase");
  assert.equal(c.portal_offset(eidx), -1, "exit portal is static");
  assert.equal(c.portal_offset(0), -1, "non-portal tile returns -1");
  const seen = new Set([p0]);
  for (let i = 0; i < 45; i++) {
    c.tick(0, 1 / 60);
    seen.add(c.portal_offset(pidx));
  }
  assert.ok(seen.size >= 25, "portal offset advances and cycles through 0..29");
}
// Vertical movement with vx == 0 must still check side probes so the ball
// cannot clip halfway through blocks when misaligned horizontally.
{
  // Moving down with right side overlapping block at (11, 10) [X: 363..396).
  fixture([[10, 7, 35], [11, 10, 7], [3, 3, 22]]);
  while (c.get_x() < 352) tick(1, 2);
  while (c.get_vx() !== 0) tick(1, 0);
  assert.ok(c.get_x() >= 357 && c.get_x() < 363, "center left of block");
  assert.ok(c.get_y() < 290, "still above block");
  let bouncedLeft = false;
  for (let i = 0; i < 200; i++) {
    tick(1, 0);
    if (c.get_vx() < 0) {
      bouncedLeft = true;
      break;
    }
  }
  assert.ok(bouncedLeft, "vertical descent grazing block left edge bounces left");

  // Moving down with left side overlapping block at (9, 10) [X: 297..330).
  fixture([[10, 7, 35], [9, 10, 7], [3, 3, 22]]);
  while (c.get_x() > 339) tick(1, 1);
  while (c.get_vx() !== 0) tick(1, 0);
  assert.ok(c.get_x() > 330 && c.get_x() <= 337, "center right of block");
  assert.ok(c.get_y() < 290, "still above block");
  let bouncedRight = false;
  for (let i = 0; i < 200; i++) {
    tick(1, 0);
    if (c.get_vx() > 0) {
      bouncedRight = true;
      break;
    }
  }
  assert.ok(bouncedRight, "vertical descent grazing block right edge bounces right");

  // Moving up with right side overlapping block at (11, 8) [X: 363..396).
  fixture([[10, 11, 35], [10, 12, 7], [11, 12, 7], [11, 8, 7], [3, 3, 22]]);
  while (c.get_vy() > 0) tick(1, 0);
  while (c.get_x() < 352) tick(1, 2);
  while (c.get_vx() !== 0) tick(1, 0);
  assert.ok(c.get_x() >= 357 && c.get_x() < 363, "center left of upper block");
  assert.ok(c.get_y() > 280 && c.get_vy() < 0, "moving up below upper block");
  let bouncedUpLeft = false;
  for (let i = 0; i < 200; i++) {
    tick(1, 0);
    if (c.get_vx() < 0) {
      bouncedUpLeft = true;
      break;
    }
  }
  assert.ok(bouncedUpLeft, "vertical ascent grazing block left edge bounces left");
}
buf.set(data);
for (let h = 1; h <= 4; h++) {
  c.select_hub(h);
  assert.equal(c.get_room(), h);
  assert.equal(c.get_practice(), 0);
}
c.select_hub(0);
assert.equal(c.get_room(), 4);
c.select_hub(5);
assert.equal(c.get_room(), 4);
for (const [hub, y] of [[2, 519], [3, 369], [4, 519]]) {
  c.select_hub(hub);
  start();
  for (let i = 0; i < 60 && c.get_room() === hub; i++) tick(1, 1);
  assert.equal(c.get_room(), hub - 1, "leftward hub crossing");
  assert.equal(c.get_x(), 769, "arrive at the rightmost tile");
  assert.equal(c.get_y(), y);
  assert.equal(c.get_waiting(), 0, "play continues across the hub boundary");
}
// Enemies keep moving during death (until death menu is ready) and during win.
{
  // Death: ball hits spike at (10, 11), zeppelin at (5, 5) keeps moving while dying,
  // then stops once get_death_ready() is true.
  fixture([[10, 10, 35], [10, 11, 20], [5, 5, 42], [3, 3, 22]]);
  while (c.get_status() === 0) tick(1);
  assert.equal(c.get_status(), 1);
  let ex0 = c.enemy_x(0);
  tick(20);
  assert.ok(!c.get_death_ready());
  let ex1 = c.enemy_x(0);
  assert.ok(ex1 !== ex0, "enemy moves while dying");
  while (!c.get_death_ready()) tick(1);
  let ex2 = c.enemy_x(0);
  tick(20);
  assert.equal(c.enemy_x(0), ex2, "enemy stops once death menu is ready");

  // Win: ball collects only fruit at (10, 11), zeppelin at (5, 5) keeps moving while winning.
  fixture([[10, 10, 35], [10, 11, 21], [5, 5, 42]]);
  while (c.get_status() === 0) tick(1);
  assert.equal(c.get_status(), 2);
  let wx0 = c.enemy_x(0);
  tick(20);
  assert.equal(c.get_status(), 2);
  assert.ok(c.enemy_x(0) !== wx0, "enemy moves while winning");
}
console.log(
  "PASS: no WASM imports; 35 original maps; matching fruit, mismatched fruit, switch, bomb bounce, teleport, portal animation, skull destruction, ice speed/steering lock and map-edge thawing, water, spark directions, 44px zeppelin hitbox, guardian patrols/hoses, real hub tube, campaign star, save flag, vertical side-probe collision, and enemy motion during death/win.",
);
