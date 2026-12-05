/* Frozen Fruits adapter for the unmodified SlopGS public ABI v2.
   No synthesis or MIDI parsing is performed in JavaScript. */
"use strict";
const CHUNK = 4096, MAX_FRAMES = 10000000;
let exp, engine, midiPtr, midiCapacity, outPtr, framesDone = 0, loaded = false;
function allocate(n) {
  const p = exp.msgs_alloc(n) >>> 0;
  if (!p || p + n > exp.memory.buffer.byteLength) {
    throw Error("SlopGS memory allocation failed");
  }
  return p;
}
function copy(p, b) {
  new Uint8Array(exp.memory.buffer, p, b.byteLength).set(new Uint8Array(b));
}
function check(r, what) {
  if (r !== 0) throw Error(what + " failed (" + r + ")");
}
async function request(m) {
  switch (m.type) {
    case "init": {
      ({ instance: { exports: exp } } = await WebAssembly.instantiate(
        m.wasm,
        {},
      ));
      if (exp.msgs_abi_version() !== 2 || exp.msgs_sample_rate() !== 22050) {
        throw Error("Unexpected SlopGS ABI or sample rate");
      }
      midiCapacity = m.capacity;
      const bankPtr = allocate(m.bank.byteLength);
      copy(bankPtr, m.bank);
      const size = exp.msgs_size(midiCapacity) >>> 0;
      engine = exp.msgs_create(allocate(size), size) >>> 0;
      if (!engine) throw Error("SlopGS engine creation failed");
      check(
        exp.msgs_init(engine, bankPtr, m.bank.byteLength),
        "DLS initialization",
      );
      midiPtr = allocate(midiCapacity);
      outPtr = allocate(CHUNK * 4);
      return {
        rate: exp.msgs_sample_rate(),
        memory: exp.memory.buffer.byteLength,
      };
    }
    case "load": {
      if (!engine || m.midi.byteLength > midiCapacity) {
        throw Error("Invalid MIDI buffer size");
      }
      loaded = false;
      copy(midiPtr, m.midi);
      check(
        exp.msgs_load_smf(engine, midiPtr, m.midi.byteLength),
        "SMF loading",
      );
      exp.msgs_set_loop(engine, 0); // upstream zero jitter; play exactly once
      framesDone = 0;
      loaded = true;
      return {};
    }
    case "render": {
      if (!loaded) throw Error("No MIDI loaded");
      const frames = exp.msgs_render(
        engine,
        outPtr,
        Math.min(CHUNK, MAX_FRAMES - framesDone),
      ) >>> 0;
      framesDone += frames;
      const finished = !!exp.msgs_is_finished(engine) ||
        framesDone >= MAX_FRAMES || !frames;
      const pcm =
        new Int16Array(exp.memory.buffer, outPtr, frames * 2).slice().buffer;
      return { pcm, frames, finished, framesDone };
    }
    default:
      throw Error("Unknown synth request");
  }
}
self.onmessage = async ({ data: m }) => {
  try {
    const result = await request(m);
    self.postMessage({ id: m.id, result }, result.pcm ? [result.pcm] : []);
  } catch (e) {
    self.postMessage({ id: m.id, error: String(e.message || e) });
  }
};
