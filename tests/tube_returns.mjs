import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = new URL("../", import.meta.url),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "frozen-tubes-")),
  out = path.join(tmp, "test.wasm");
try {
  execFileSync(process.env.CLANG || "clang", [
    "--target=wasm32",
    "-O3",
    "-nostdlib",
    "-fno-builtin",
    "-Wl,--no-entry",
    "-Wl,--export-all",
    "-Wl,--initial-memory=262144",
    "-Wl,--max-memory=262144",
    "-o",
    out,
    "tests/tube_harness.c",
  ], { cwd: root });
  const c = (await WebAssembly.instantiate(fs.readFileSync(out), {})).instance
      .exports,
    data = fs.readFileSync(new URL(".cache/assets/levels/levels.bin", root)),
    buf = new Uint8Array(c.memory.buffer, c.level_buffer(), data.length),
    solved = new Uint8Array(c.memory.buffer, c.save_buffer(), 35);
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
  const xs = [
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
    ],
    ys = [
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
  const tick = (n, k = 0) => {
    for (let i = 0; i < n; i++) c.tick(k, 1 / 120);
  };
  const start = () => {
    tick(1);
    tick(1, 4);
    tick(1);
    assert.equal(c.get_waiting(), 0);
  };
  for (let n = 0; n < 35; n++) {
    const h = n < 12 ? 1 : n < 22 ? 2 : 3,
      tx = xs[n] - 1,
      ty = ys[n] - 1,
      off = (order[n + 4] - 1) * 481,
      floorTile = data[(h - 1) * 481 + (ty + 1) * 24 + tx];
    buf.set(data);
    solved.fill(0);
    assert.equal(data[(h - 1) * 481 + ty * 24 + tx], 101);
    buf.fill(34, off, off + 480);
    buf[off + 250] = 35;
    buf[off + 274] = 21;
    c.test_hub(n);
    assert.equal(c.get_room(), h);
    c.get_events();
    c.test_tube(n);
    c.tick(0, 0);
    assert.equal(c.get_room(), h, "the tube starts its entry animation in the hub");
    assert.equal(c.get_ball_tile(), 111, "start at the first tube animation frame");
    tick(20);
    assert.equal(c.get_room(), h, "the tube does not load the room instantly");
    assert.ok(c.get_ball_tile() > 111 && c.get_ball_tile() <= 116);
    for (let i = 0; i < 20 && c.get_room() === h; i++) tick(1);
    assert.equal(
      c.get_events() & 64,
      0,
      "selector tube must not emit the teleport sound",
    );
    assert.equal(c.get_room(), n + 5);
    assert.equal(c.get_waiting(), 3);
    start();
    tick(30);
    assert.equal(c.get_status(), 2);
    assert.equal(c.get_stars(), 1);
    assert.equal(c.get_saveflag(), 1);
    tick(300, 4);
    assert.equal(c.get_room(), h);
    assert.equal(c.get_map(ty * 24 + tx), 102);
    assert.equal(c.get_map((ty + 1) * 24 + tx), floorTile);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
    assert.equal(c.get_waiting(), 3);
    tick(240, 6);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
    assert.equal(c.get_waiting(), 3);
    start();
    tick(1);
    assert.ok(c.get_y() > (ty + 1) * 30 + 9);
    // Leave-level flow returns below the same tube without awarding a star.
    solved.fill(0);
    c.test_hub(n);
    c.test_tube(n);
    for (let i = 0; i < 40 && c.get_room() === h; i++) tick(1);
    assert.equal(c.get_room(), n + 5);
    c.leave_room();
    assert.equal(c.get_room(), h);
    assert.equal(c.get_map((ty + 1) * 24 + tx), floorTile);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
    assert.equal(c.get_stars(), 0);
    assert.ok(c.get_waiting());
    // Direct room entry (URL router / Level menu) returns to the same hub
    // and tube position on both completion and leave_room.
    solved.fill(0);
    c.select_room(n + 1);
    assert.equal(c.get_room(), n + 5);
    assert.equal(c.get_practice(), 0);
    start();
    tick(30);
    assert.equal(c.get_status(), 2);
    assert.equal(c.get_stars(), 1);
    assert.equal(c.get_saveflag(), 1);
    tick(300, 4);
    assert.equal(c.get_room(), h);
    assert.equal(c.get_map(ty * 24 + tx), 102);
    assert.equal(c.get_map((ty + 1) * 24 + tx), floorTile);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
    assert.equal(c.get_waiting(), 3);
    solved.fill(0);
    c.select_room(n + 1);
    assert.equal(c.get_room(), n + 5);
    c.leave_room();
    assert.equal(c.get_room(), h);
    assert.equal(c.get_map((ty + 1) * 24 + tx), floorTile);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
    assert.equal(c.get_stars(), 0);
    assert.ok(c.get_waiting());
    // Practice room also returns below the same tube without awarding a star.
    solved.fill(0);
    c.practice_room(n + 1);
    assert.equal(c.get_room(), n + 5);
    start();
    tick(30);
    assert.equal(c.get_status(), 2);
    assert.equal(c.get_stars(), 0);
    tick(300, 4);
    assert.equal(c.get_room(), h);
    assert.equal(c.get_map(ty * 24 + tx), 101);
    assert.equal(c.get_map((ty + 1) * 24 + tx), floorTile);
    assert.equal(c.get_x(), tx * 33 + 10);
    assert.equal(c.get_y(), (ty + 1) * 30 + 9);
  }
  console.log(
    "PASS: all 35 original tube coordinates in all three hubs; completion and leave-level return, stars, held-thrust lockout, and release-press-release restart. Puzzle completion uses one-fruit fixtures.",
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
