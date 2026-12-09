/* Stream native SlopGS PCM from a dedicated Worker to the Web Audio clock.
   The worker renders only short, bounded chunks; no full-song audio files.
   The sample rate and interleaving are the upstream CLI's exact format. */
window.FrozenMusic = (() => {
  "use strict";
  const assets = window.FrozenAssets, rate = 22050, lead = .8;
  class RPC {
    constructor(worker) {
      this.worker = worker;
      this.serial = 0;
      this.pending = new Map();
      worker.onmessage = ({ data: m }) => {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        m.error ? p.reject(Error(m.error)) : p.resolve(m.result);
      };
      worker.onerror = (e) =>
        this.dispose(Error(e.message || "SlopGS worker failed"));
    }
    call(type, data = {}, transfer = []) {
      return new Promise((resolve, reject) => {
        if (this.closed) return reject(Error("Synth worker closed"));
        const id = ++this.serial;
        this.pending.set(id, { resolve, reject });
        try {
          this.worker.postMessage({ id, type, ...data }, transfer);
        } catch (e) {
          this.pending.delete(id);
          reject(e);
        }
      });
    }
    dispose(error = Error("Synth worker closed")) {
      if (this.closed) return;
      this.closed = true;
      this.worker.terminate();
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
    }
  }
  class Player {
    constructor(context, report) {
      this.context = context;
      this.report = report;
      this.track = 2;
      this.enabled = false;
      this.running = false;
      this.rpc = null;
      this.sources = new Set();
      this.epoch = 0;
      this.bankEpoch = 0;
      this.nextTime = 0;
      this.wake = null;
      this.volume = 1;
      this.gain = context.createGain();
      this.gain.gain.value = 1;
      this.gain.connect(context.destination);
      this.stats = {
        renderedFrames: 0,
        scheduledFrames: 0,
        peak: 0,
        underruns: 0,
        completed: 0,
      };
    }
    get paused() {
      return !this.running || this.context.state !== "running";
    }
    get ready() {
      return !!this.rpc && !this.rpc.closed;
    }
    async loadBank(bank) {
      const epoch = ++this.bankEpoch;
      if (
        bank.byteLength < 12 || bank.byteLength > 64 * 1024 * 1024 ||
        String.fromCharCode(...new Uint8Array(bank, 0, 4)) !== "RIFF" ||
        String.fromCharCode(...new Uint8Array(bank, 8, 4)) !== "DLS "
      ) throw Error("Expected a RIFF DLS sound bank");
      const [wasm, worker] = await Promise.all([
        assets.get("msgs.wasm"),
        assets.worker(),
      ]);
      const rpc = new RPC(worker);
      try {
        const data = wasm.slice().buffer;
        await rpc.call("init", {
          wasm: data,
          bank,
          capacity: assets.config.maxMidiBytes,
        }, [data, bank]);
        if (epoch !== this.bankEpoch) {
          rpc.dispose();
          return false;
        }
        this.stop();
        this.rpc?.dispose();
        this.rpc = rpc;
        this.start();
        return true;
      } catch (e) {
        rpc.dispose();
        throw e;
      }
    }
    setVolume(v) {
      this.volume = Math.max(
        0,
        Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 1),
      );
      this.gain.gain.setValueAtTime(this.volume, this.context.currentTime);
      if (this.volume <= 0) this.setEnabled(false);
    }
    setEnabled(v) {
      this.enabled = !!v;
      if (v) this.start();
      else this.stop();
    }
    skip() {
      this.track = this.track === 11 ? 1 : this.track + 1;
      if (this.running) {
        this.stop();
        this.start();
      }
      return this.track;
    }
    stop() {
      this.epoch++;
      this.running = false;
      this.wake?.();
      this.wake = null;
      for (const s of this.sources) {
        try {
          s.stop();
        } catch {}
        s.disconnect();
      }
      this.sources.clear();
      this.nextTime = 0;
    }
    start() {
      if (
        this.running || !this.enabled || !this.ready ||
        this.context.state !== "running"
      ) return;
      const epoch = ++this.epoch;
      this.running = true;
      this.nextTime = this.context.currentTime + .12;
      this.run(epoch, this.rpc).catch((e) => {
        if (epoch === this.epoch) {
          this.stop();
          this.report("MIDI playback failed: " + e.message);
        }
      });
    }
    async run(epoch, rpc) {
      const valid = () => epoch === this.epoch && this.running;
      let loaded = false, track = this.track;
      while (valid()) {
        if (!loaded) {
          const midi = (await assets.get(
            "track" + String(track).padStart(2, "0") + ".mid",
          )).slice().buffer;
          if (!valid()) return;
          await rpc.call("load", { midi }, [midi]);
          if (!valid()) return;
          loaded = true;
          this.track = track;
        }
        if (this.context.state !== "running") {
          await new Promise((resolve) => {
            const done = () => {
              this.context.removeEventListener("statechange", onState);
              if (this.wake === done) this.wake = null;
              resolve();
            };
            const onState = () => {
              if (this.context.state === "running" || !valid()) done();
            };
            this.wake = done;
            this.context.addEventListener("statechange", onState);
            if (this.context.state === "running" || !valid()) done();
          });
          continue;
        }
        // Do not advance the synth far ahead of playback. Sleeping in a worker
        // is unnecessary: the browser's audio clock is the only timing source.
        if (this.nextTime - this.context.currentTime >= lead) {
          await new Promise((resolve) => setTimeout(resolve, 35));
          continue;
        }
        const block = await rpc.call("render");
        if (!valid()) return;
        const { frames, finished } = block;
        if (frames) {
          const pcm = new Int16Array(block.pcm),
            buffer = this.context.createBuffer(2, frames, rate);
          const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
          for (let i = 0; i < frames; i++) {
            l[i] = pcm[2 * i] / 32768;
            r[i] = pcm[2 * i + 1] / 32768;
            this.stats.peak = Math.max(
              this.stats.peak,
              Math.abs(l[i]),
              Math.abs(r[i]),
            );
          }
          const node = this.context.createBufferSource();
          node.buffer = buffer;
          node.connect(this.gain);
          if (this.nextTime < this.context.currentTime + .015) {
            if (this.stats.scheduledFrames) this.stats.underruns++;
            this.nextTime = this.context.currentTime + .06;
          }
          node.start(this.nextTime);
          this.nextTime += frames / rate;
          this.sources.add(node);
          node.onended = () => {
            this.sources.delete(node);
            node.disconnect();
          };
          this.stats.renderedFrames += frames;
          this.stats.scheduledFrames += frames;
        }
        if (finished) {
          this.stats.completed++;
          track = track === 11 ? 1 : track + 1;
          loaded = false;
        }
      }
    }
    dispose() {
      this.bankEpoch++;
      this.stop();
      this.rpc?.dispose();
      this.rpc = null;
      this.gain.disconnect();
    }
  }
  return Player;
})();
