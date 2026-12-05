/* Optional local-bank test: compare the production worker's PCM to the native
   pinned SlopGS CLI, using the same parameters and all original MIDI tracks.
   Temporary PCM files are deleted. No reference recordings are distributed. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("../", import.meta.url));
const bank = process.argv[2];
if (!bank) {
  throw Error("Usage: node tests/slopgs_parity.mjs /path/to/gm.dls [--all]");
}
const site = path.join(root, "dist/site"),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slopgs-parity-"));
const src = path.join(root, "slopgs");
const configContext = { window: {} };
vm.runInNewContext(
  fs.readFileSync(path.join(site, "js/config.js"), "utf8"),
  configContext,
);
const config = configContext.window.FROZEN_CONFIG;
const bytes = (p) => {
  const b = fs.readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
let response;
const self = {
  postMessage: (m) => {
    response = m;
  },
};
vm.runInNewContext(
  fs.readFileSync(path.join(site, "js/slopgs-worker.js"), "utf8"),
  { self, WebAssembly, Int16Array, Uint8Array, Math, Error, String },
);
async function call(type, data = {}) {
  response = null;
  await self.onmessage({ data: { id: 1, type, ...data } });
  assert.ok(response);
  if (response.error) throw Error(response.error);
  return response.result;
}
try {
  const engine = path.join(src, "src/engine"),
    cli = path.join(tmp, "msgs-render");
  execFileSync(process.env.CC || "cc", [
    "-std=c11",
    "-O2",
    "-Wall",
    "-Wextra",
    "-DRESAMPLE_FACTOR=1",
    `-DSERVICE_BLOCK_FRAMES=${config.serviceBlockFrames}`,
    "-I" + path.join(src, "src"),
    "-o",
    cli,
    path.join(src, "src/cli.c"),
    ...fs.readdirSync(engine).filter((n) => n.endsWith(".c")).map((n) =>
      path.join(engine, n)
    ),
    "-lm",
  ]);
  const wasm = bytes(path.join(site, "assets/msgs.wasm"));
  assert.deepEqual(
    WebAssembly.Module.imports(await WebAssembly.compile(wasm)),
    [],
  );
  const init = await call("init", {
    wasm,
    bank: bytes(bank),
    capacity: config.maxMidiBytes,
  });
  assert.equal(init.rate, 22050);
  const tracks = process.argv.includes("--all")
    ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]
    : [2];
  let peakMemory = init.memory;
  for (const track of tracks) {
    const mid = path.join(
      site,
      config.paths[`track${String(track).padStart(2, "0")}.mid`],
    );
    const wav = path.join(tmp, "ref.wav");
    const cliResult = execFileSync(cli, [
      "--jitter=0",
      bank,
      mid,
      "0",
      "10000000",
      wav,
    ], { encoding: "utf8" }).trim();
    await call("load", { midi: bytes(mid) });
    const reference = fs.readFileSync(wav).subarray(44);
    const hash = createHash("sha256");
    let n = 0, changed = 0, maxDelta = 0, peak = 0, done = false;
    while (!done) {
      const b = await call("render");
      assert.equal(b.pcm.byteLength, b.frames * 4);
      const actual = Buffer.from(b.pcm);
      hash.update(actual);
      for (let i = 0; i < actual.length; i += 2) {
        const a = actual.readInt16LE(i),
          r = n + i + 2 <= reference.length ? reference.readInt16LE(n + i) : 0,
          d = Math.abs(a - r);
        if (d) changed++;
        maxDelta = Math.max(maxDelta, d);
        peak = Math.max(peak, Math.abs(a));
      }
      n += actual.length;
      done = b.finished;
      assert.ok(n <= 40000000);
    }
    assert.equal(n, reference.length);
    assert.ok(peak > 0);
    const digest = hash.digest("hex"),
      expected = createHash("sha256").update(reference).digest("hex");
    console.log(
      JSON.stringify({
        track,
        frames: n / 4,
        peak,
        changedSamples: changed,
        maxDelta,
        identical: digest === expected,
        sha256: digest,
        cli: cliResult,
      }),
    );
    assert.equal(
      digest,
      expected,
      `Track ${track}: PCM differs from native CLI`,
    );
  }
  console.log(
    "PASS: production worker PCM matches native CLI, exact stereo 16-bit samples, 22050 Hz, 512/1024 service block, zero jitter.",
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
