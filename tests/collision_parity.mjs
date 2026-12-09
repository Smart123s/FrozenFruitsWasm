import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = new URL("../", import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "frozen-collisions-"));
const out = path.join(tmp, "test.wasm");
try {
  execFileSync(process.env.CLANG || "clang", [
    "--target=wasm32", "-O3", "-nostdlib", "-fno-builtin",
    "-Wl,--no-entry", "-Wl,--export-all",
    "-Wl,--initial-memory=262144", "-Wl,--max-memory=262144",
    "-o", out, "tests/collision_harness.c",
  ], { cwd: root });
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(out));
  const c = instance.exports;
  const levels = new Uint8Array(c.memory.buffer, c.level_buffer(), 39 * 481);
  const off = 13 * 481;
  function fixture(tiles) {
    levels.fill(34, off, off + 480);
    levels[off + 3 * 24 + 3] = 22;
    for (const [x, y, tile] of tiles) levels[off + y * 24 + x] = tile;
    c.practice_room(1);
    c.get_events();
  }

  const portals = [[10, 10, 46], [18, 5, 51], [19, 5, 47], [17, 9, 52]];
  fixture(portals);
  c.test_ball(325, 315, 100, -1, 0, 0);
  c.tick(0, 0);
  assert.equal(c.get_x(), 325, "grazing a portal does not enter it");
  assert.equal(c.get_events() & 64, 0);

  for (const [ice, bomb] of [[1, 0], [0, 1]]) {
    fixture(portals);
    c.test_ball(345, 315, 100, -1, ice, bomb);
    c.tick(0, 0);
    assert.deepEqual([c.get_x(), c.get_y()], [611, 164]);
    assert.equal(c.get_vx(), 100);
    assert.ok(c.get_vy() < 0);
    assert.equal(c.get_ice(), ice);
    assert.equal(c.get_bomb(), bomb);
    assert.ok(c.get_events() & 64);
  }

  fixture(portals);
  c.test_ball(345, 315, 200, 1, 0, 0);
  c.tick(0, 0);
  c.get_events();
  for (let i = 0; i < 12 && c.get_y() < 200; i++) c.tick(0, 1 / 120);
  assert.deepEqual([c.get_x(), c.get_y()], [578, 284], "nearby portals can be chained");
  assert.ok(c.get_events() & 64);

  fixture([[11, 10, 57], [10, 11, 7]]);
  c.test_ball(357, 323, 100, 1, 0, 0);
  c.tick(4, 0);
  assert.equal(c.get_ice(), 1, "the floor contact cannot override the ice contact");
  assert.ok(c.get_vx() < 0 && c.get_vy() < 0, "both solid surfaces bounce the ball");
  assert.ok(Math.abs(c.get_vy() + 2000 / 15) < .01, "ice retains thrust speed");

  fixture([[6, 7, 81]]);
  c.test_ball(230, 225, 0, 1, 0, 0);
  c.tick(0, 0);
  assert.ok(c.get_vy() < 0, "an up pad redirects the ball up");
  fixture([[6, 7, 81], [7, 7, 82]]);
  c.test_ball(230, 225, 0, -1, 0, 0);
  c.tick(0, 0);
  assert.ok(c.get_vy() > 0, "the down pad takes precedence when both are touched");

  fixture([[10, 10, 35], [11, 10, 15], [10, 11, 29]]);
  c.test_ball(357, 323, 100, 1, 0, 0);
  c.tick(0, 0);
  assert.equal(c.get_colour(), 1, "the floor switch changes the colour first");
  assert.equal(c.get_status(), 0, "the new colour survives the side skull");
  assert.equal(c.get_map(10 * 24 + 11), 15, "the skull remains intact");

  levels.fill(34, 0, 480);
  c.select_hub(1);
  c.test_ball(205, 465, -100, 1, 0, 0);
  c.tick(0, 0);
  assert.equal(c.get_room(), 1);
  assert.equal(c.get_ball_tile(), 36, "a side impact does not start tube entry");
  assert.ok(c.get_vx() > 0, "the ball bounces away from the tube");

  for (const [tiles, ball, pan, pitch] of [
    [[[9, 10, 7]], [335, 315, -100, 1], -1, 2800],
    [[[11, 10, 7]], [357, 315, 100, 1], 1, 2800],
    [[[10, 11, 86]], [345, 323, 0, 1], 0, 14400],
  ]) {
    fixture(tiles);
    c.test_ball(...ball, 0, 0);
    c.tick(0, 0);
    assert.ok(c.get_events() & 128);
    assert.equal(c.get_bounce_pan(), pan);
    assert.equal(c.get_bounce_pitch_offset(), pitch);
  }

  console.log("PASS: original ball collision behavior");
} finally {
  fs.rmSync(out, { force: true });
  fs.rmdirSync(tmp);
}
