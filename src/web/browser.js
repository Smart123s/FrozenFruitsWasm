/* Native WASM simulation; Canvas2D, browser audio, storage and input adapter. */
(async () => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    cvs = $("game"),
    stage = $("stage"),
    screen = cvs.getContext("2d", { alpha: false }),
    scene = document.createElement("canvas"),
    sc = scene.getContext("2d", { alpha: false });
  let ctx = screen;
  const menuCredits = document.createElement("canvas"),
    menuFooter = document.createElement("canvas"),
    menuLogo = document.createElement("canvas"),
    menuBg = document.createElement("canvas"),
    bgCtx = menuBg.getContext("2d", { alpha: false }),
    frameLayer = document.createElement("canvas"),
    uiLayer = document.createElement("canvas"),
    sharpLayer = document.createElement("canvas"),
    v14Layer = document.createElement("canvas");
  let menuArtReady = false;
  cvs.width = 640;
  cvs.height = 480;
  scene.width = 792;
  scene.height = 600;
  ctx.imageSmoothingEnabled = false;
  sc.imageSmoothingEnabled = false;
  bgCtx.imageSmoothingEnabled = false;
  const assets = window.FrozenAssets, bytes = assets.bytes, img = assets.image;
  const clamp = (v, l, h) => Math.max(l, Math.min(h, v)),
    range = (v, a, b) => v >= a && v <= b;
  let logicalW = 640,
    logicalH = 480,
    displayBaseW = 640,
    stageW = 640,
    stageH = 480,
    viewW = 640,
    viewH = 480,
    worldMargin = 0,
    worldMarginY = 0,
    hitOffset = 0,
    hitOffsetY = 0;
  const heldThrust = new Set(), touchPointers = new Map();
  let core,
    atlas,
    bg,
    skull,
    activeGame = 1,
    atlases = {},
    textureSets = {},
    vectorSources = null,
    vectorScale = 0,
    vectorTargetScale = 0,
    vectorTimer = 0,
    vectorJob = 0,
    texScale = 1,
    sceneScale = 1,
    levelBanks = {},
    mode = "main",
    selection = 0,
    keys = 0,
    touch = 0,
    last = performance.now(),
    accum = 0,
    mapCache = [],
    lastBg = -1,
    lastRoom = -1,
    cameraX = 0,
    cameraY = 0,
    resetCamera = true,
    cameraBaseX = 0,
    cameraBaseY = 0,
    baseViewW = 640,
    baseViewH = 480,
    cameraResize = false,
    hitRows = [],
    titleAge = 0,
    settings = {
      speed: 80,
      scale: 100,
      music: 100,
      sound: 100,
      textures: "original",
    };
  let bgCols = 0,
    bgRows = 0,
    bgBaseTile = 137,
    bgWaveTile = 123,
    bgWaveX = 0,
    bgWaveY = 0,
    bgWaveWait = 3.5,
    bgWaveAccum = 0,
    bgGrid = null;
  let logoX = 100,
    logoVX = 1,
    logoY = 60,
    logoVY = -1,
    logoDir = 1,
    logoAccum = 0;
  const saveKeys = {
      1: "frozen-fruits-wasm-progress-v4",
      2: "frozen-fruits-2-wasm-progress-v1",
    },
    settingKey = "frozen-fruits-wasm-settings-v2";
  let storageOK = true;
  const store = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      storageOK = false;
      return false;
    }
  };
  const read = (k, d) => {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  };
  const normalized = (a) =>
    Array.from({ length: 35 }, (_, i) => a?.[i] ? 1 : 0);
  const tally = (a) => a.reduce((n, v) => n + v, 0);
  const legacy = read("frozen-fruits-wasm-slots-v2", []),
    legacyActive = read("frozen-fruits-wasm-active-slot-v3", -1);
  const best = (a) =>
    a.map(normalized).sort((a, b) => tally(b) - tally(a))[0] ||
    normalized(null);
  function loadGameProgress(g) {
    if (g === 2) return normalized(read(saveKeys[2], null));
    let p = normalized(
      read(
        saveKeys[1],
        legacy?.[legacyActive] || best(Array.isArray(legacy) ? legacy : []) ||
          read("frozen-fruits-wasm-save-v1", null),
      ),
    );
    if (read(saveKeys[1], null) === null && !tally(p)) {
      p = normalized(read("frozen-fruits-wasm-save-v1", p));
    }
    return p;
  }
  let progressByGame = { 1: loadGameProgress(1), 2: loadGameProgress(2) };
  const volumeLevel = (v) =>
    typeof v === "boolean"
      ? (v ? 100 : 0)
      : v !== null && v !== "" && Number.isFinite(Number(v))
      ? clamp(Math.round(Number(v) / 10) * 10, 0, 100)
      : 100;
  const savedSettings = read(settingKey, {});
  settings = { ...settings, ...savedSettings };
  settings.game = Number(savedSettings.game ?? $("game-select").value) === 2
    ? 2
    : 1;
  activeGame = settings.game;
  let progress = progressByGame[activeGame];
  if ($("game-select").value !== String(activeGame)) {
    $("game-select").value = String(activeGame);
  }
  settings.speed = clamp(
    Number.isFinite(Number(settings.speed))
      ? Math.round(Number(settings.speed) / 2) * 2
      : 80,
    0,
    100,
  );
  settings.scale = clamp(
    Math.round((Number(settings.scale) || 100) / 10) * 10,
    50,
    200,
  );
  settings.music = volumeLevel(settings.music);
  settings.sound = volumeLevel(settings.sound);
  const hasHD = assets.has("tilemap_hd.png");
  const textureModes = hasHD ? ["original", "vector", "hd"] : ["original", "vector"];
  settings.textures = textureModes.includes(settings.textures)
    ? settings.textures
    : "original";
  delete settings.stretch;
  function persistProgress() {
    progressByGame[activeGame] = progress;
    store(saveKeys[activeGame], progress);
  }
  function save() {
    if (!core || core.get_practice()) return;
    progress = [...new Uint8Array(core.memory.buffer, core.save_buffer(), 35)];
    persistProgress();
  }
  // Keep the original file format, using only the first of its five records.
  function encodeSave() {
    return Uint8Array.from(
      { length: 175 },
      (_, i) => i < 35 && progress[i] ? 0 : 1,
    );
  }
  function decodeSave(b) {
    if (![35, 175].includes(b.length) || b.some((v) => v !== 0 && v !== 1)) {
      throw Error(
        "Expected the original 175-byte savegame.dat or a 35-byte record (0/1 completion flags).",
      );
    }
    return best(
      Array.from(
        { length: b.length / 35 },
        (_, i) => Array.from(b.subarray(i * 35, i * 35 + 35), (v) => 1 - v),
      ),
    );
  }
  function exportSave() {
    const a = document.createElement("a"),
      u = URL.createObjectURL(
        new Blob([encodeSave()], { type: "application/octet-stream" }),
      );
    a.href = u;
    a.download = "savegame.dat";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
  }
  async function importSave(file) {
    if (!file) return;
    try {
      const next = decodeSave(new Uint8Array(await file.arrayBuffer()));
      if (
        tally(progress) &&
        !confirm("Replace current progress with this savegame.dat?")
      ) return;
      progress = next;
      new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(progress);
      persistProgress();
      selection = 0;
      render();
    } catch (e) {
      console.warn("Load failed:", e.message);
    }
  }
  $("save-import").onchange = (e) => {
    let f = e.target.files[0];
    e.target.value = "";
    importSave(f);
  };
  // WAV effects are the original embedded PCM data. Decode once, play independent voices.
  let soundCtx,
    fx = {},
    lastSound = {},
    soundHistory = [],
    music = null,
    musicUnlocked = false,
    bankAttempted = false,
    bankLoading = false,
    bankRequest = 0,
    windowFocused = typeof document.hasFocus !== "function" ||
      document.hasFocus();
  const isFocused = () => windowFocused && !document.hidden;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let iosAudio = null;
  function silentWavUri() {
    const samples = 4000,
      len = 44 + samples,
      b = new Uint8Array(len),
      d = new DataView(b.buffer);
    const str = (o, s) => {
      for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i);
    };
    str(0, "RIFF");
    d.setUint32(4, len - 8, true);
    str(8, "WAVEfmt ");
    d.setUint32(16, 16, true);
    d.setUint16(20, 1, true);
    d.setUint16(22, 1, true);
    d.setUint32(24, 8000, true);
    d.setUint32(28, 8000, true);
    d.setUint16(32, 1, true);
    d.setUint16(34, 8, true);
    str(36, "data");
    d.setUint32(40, samples, true);
    b.fill(128, 44);
    let s = "";
    for (let i = 0; i < len; i++) s += String.fromCharCode(b[i]);
    return "data:audio/wav;base64," + btoa(s);
  }
  function primeIOSAudio() {
    if (
      !isIOS || !isFocused() || mode === "quit" ||
      (!settings.music && !settings.sound)
    ) return;
    if (!iosAudio) {
      iosAudio = document.createElement("audio");
      iosAudio.setAttribute("playsinline", "");
      iosAudio.playsInline = true;
      iosAudio.loop = true;
      iosAudio.preload = "auto";
      iosAudio.src = silentWavUri();
    }
    if (iosAudio.paused) iosAudio.play().catch(() => {});
  }
  function syncIOSAudio() {
    if (!iosAudio) return;
    if (
      !isFocused() || mode === "quit" || (!settings.music && !settings.sound)
    ) {
      if (!iosAudio.paused) iosAudio.pause();
    }
  }
  function syncAudioFocus() {
    if (!isFocused()) {
      if (soundCtx && soundCtx.state === "running") {
        soundCtx.suspend().catch(() => {});
      }
      syncIOSAudio();
      return;
    }
    if (musicUnlocked && soundCtx) {
      if (soundCtx.state !== "running") {
        soundCtx.resume().catch(() => {});
      } else {
        tryMusic();
      }
      primeIOSAudio();
    }
  }
  function ensureAudioSession() {
    try {
      if (navigator.audioSession && navigator.audioSession.type !== "playback") {
        navigator.audioSession.type = "playback";
      }
    } catch {}
  }
  function audioContext() {
    ensureAudioSession();
    if (!soundCtx) {
      soundCtx = new (window.AudioContext || window.webkitAudioContext)();
      soundCtx.addEventListener("statechange", () => {
        if (soundCtx.state === "running") {
          if (!isFocused()) {
            soundCtx.suspend().catch(() => {});
            return;
          }
          musicUnlocked = true;
          tryMusic();
          if (!bankAttempted && settings.music && mode !== "quit") {
            tryDefaultBank();
          }
        }
      });
    }
    return soundCtx;
  }
  function pcmWav(name) {
    let b = bytes(name), d = new DataView(b.buffer), f = 0, p = 0, n = 0;
    for (let i = 12; i + 8 <= b.length;) {
      let id = String.fromCharCode(...b.subarray(i, i + 4)),
        len = d.getUint32(i + 4, true);
      if (id === "fmt ") f = i + 8;
      if (id === "data") {
        p = i + 8;
        n = Math.min(len, b.length - p);
        break;
      }
      i += 8 + len + (len & 1);
    }
    if (!f || !p || d.getUint16(f, true) !== 1) {
      throw Error("Invalid original PCM WAV " + name);
    }
    let ch = d.getUint16(f + 2, true),
      rate = d.getUint32(f + 4, true),
      bits = d.getUint16(f + 14, true),
      stride = ch * bits / 8,
      len = Math.floor(n / stride),
      buf = audioContext().createBuffer(ch, len, rate);
    for (let c = 0; c < ch; c++) {
      let a = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        let q = p + i * stride + c * bits / 8;
        a[i] = bits === 8 ? (b[q] - 128) / 128 : d.getInt16(q, true) / 32768;
      }
    }
    return buf;
  }
  // Original DirectSound plays effects at 0 dB (401220), except BOUNCESOUND at -10 dB (404dcc) and COLORSWITCH at -15 dB (404f5e).
  function playSound(n, vol = 1) {
    if (!settings.sound || !musicUnlocked || !isFocused() || !assets.has(n)) {
      return;
    }
    let t = performance.now();
    if (t - (lastSound[n] ?? -1000) < (n === "bouncesound.wav" ? 55 : 20)) {
      return;
    }
    lastSound[n] = t;
    try {
      let ac = audioContext(),
        b = fx[n] || (fx[n] = pcmWav(n)),
        s = ac.createBufferSource(),
        g = ac.createGain();
      s.buffer = b;
      g.gain.value = vol * (settings.sound / 100);
      s.connect(g);
      g.connect(ac.destination);
      s.onended = () => {
        s.disconnect();
        g.disconnect();
      };
      s.start();
      soundHistory.push(n);
      if (soundHistory.length > 100) soundHistory.shift();
    } catch (e) {
      console.warn("Sound effect:", e.message);
    }
  }
  function player() {
    if (!music) {
      music = new FrozenMusic(audioContext(), (m) => console.warn(m));
      music.setVolume(settings.music / 100);
    }
    return music;
  }
  function stopMIDI() {
    music?.setEnabled(false);
  }
  function tryMusic() {
    if (!settings.music || mode === "quit" || !isFocused()) return;
    const p = player();
    p.setVolume(settings.music / 100);
    p.setEnabled(true);
  }
  function unlockAudio() {
    if (!document.hidden) windowFocused = true;
    musicUnlocked = true;
    if (!isFocused()) return;
    primeIOSAudio();
    try {
      let ac = audioContext();
      if (ac.state !== "running") {
        try {
          const s = ac.createBufferSource();
          s.buffer = ac.createBuffer(1, 1, 22050);
          s.connect(ac.destination);
          s.onended = () => s.disconnect();
          s.start(0);
        } catch {}
        ac.resume().then(() => {
          if (ac.state === "running") {
            tryMusic();
            if (!bankAttempted && settings.music && mode !== "quit") {
              tryDefaultBank();
            }
          }
        }).catch(() => {});
      } else {
        if (
          settings.music && mode !== "quit" &&
          (!music || !music.enabled || music.paused)
        ) {
          tryMusic();
        }
        if (!bankAttempted && settings.music && mode !== "quit") {
          tryDefaultBank();
        }
      }
    } catch {}
  }
  function updateSettings() {
    store(settingKey, settings);
  }
  async function activateBank(buffer, name, request, fromAssets = false) {
    if (request !== bankRequest) return;
    let p = player();
    const ok = await p.loadBank(buffer);
    if (!ok || request !== bankRequest) {
      if (fromAssets && request === bankRequest) $("sound-bank").hidden = false;
      return;
    }
    $("sound-bank").hidden = fromAssets;
    $("sound-bank").textContent = "Load Windows soundfont (active)";
    tryMusic();
  }
  async function tryDefaultBank() {
    if (bankAttempted) return;
    bankAttempted = true;
    if (!assets.config.siteBank) {
      $("sound-bank").hidden = false;
      return;
    }
    const request = ++bankRequest;
    bankLoading = true;
    try {
      let b = await fetch(assets.path("gm.dls"));
      if (!b.ok) throw Error("HTTP " + b.status);
      await activateBank(await b.arrayBuffer(), "gm.dls", request, true);
    } catch (e) {
      if (request === bankRequest) $("sound-bank").hidden = false;
    } finally {
      if (request === bankRequest) bankLoading = false;
    }
  }
  async function loadBank(file) {
    if (!file) return;
    const request = ++bankRequest;
    bankAttempted = true;
    bankLoading = true;
    try {
      await audioContext().resume();
      await activateBank(await file.arrayBuffer(), file.name, request);
    } catch (e) {
      if (request === bankRequest) {
        console.warn("Sound bank could not be loaded:", e.message);
      }
    } finally {
      if (request === bankRequest) bankLoading = false;
    }
  }
  $("sound-bank").onclick = () => {
    unlockAudio();
    $("bank-import").click();
  };
  $("bank-import").onchange = (e) => {
    let f = e.target.files[0];
    e.target.value = "";
    loadBank(f);
  };
  addEventListener("pagehide", () => {
    music?.dispose();
    music = null;
    bankAttempted = false;
  });
  addEventListener("pageshow", (e) => {
    if (e.persisted) {
      musicUnlocked = false;
      bankAttempted = false;
    }
  });
  function tile(c, t, x, y, source = atlas) {
    if (t < 0 || t >= 196) return;
    c.drawImage(
      source,
      (t % 14 * 33) * texScale,
      (Math.floor(t / 14) * 30) * texScale,
      33 * texScale,
      30 * texScale,
      Math.round(x),
      Math.round(y),
      33,
      30,
    );
  }
  function crop(c, source, t, sx, sy, w, h, x, y) {
    c.drawImage(
      source,
      (t % 14 * 33 + sx) * texScale,
      (Math.floor(t / 14) * 30 + sy) * texScale,
      w * texScale,
      h * texScale,
      Math.round(x),
      Math.round(y),
      w,
      h,
    );
  }
  function backdrop(c, n, x, y) {
    const bs = bg._scale || texScale;
    c.drawImage(
      bg,
      ((n % 4) * 99 + (x % 3) * 33) * bs,
      (Math.floor(n / 4) * 90 + (y % 3) * 30) * bs,
      33 * bs,
      30 * bs,
      x * 33,
      y * 30,
      33,
      30,
    );
  }
  function paintTile(i, t, b) {
    let x = i % 24, y = Math.floor(i / 24);
    if (range(t, 85, 100)) {
      backdrop(sc, t - 85, x, y);
      return;
    }
    if (t === 34 || range(t, 46, 50)) {
      backdrop(sc, b, x, y);
      return;
    }
    if (lastRoom <= 3 && range(t, 101, 103)) {
      tile(sc, 83, x * 33, y * 30);
    } else {
      backdrop(sc, b, x, y);
    }
    tile(sc, t, x * 33, y * 30);
  }
  // Bitmap font from the original atlas (402320, 402520). The original M/W
  // extensions overlap the next glyph by five pixels; backgrounds use B/C/D.
  const glyphs = "abcdefghijklmnopqrstuvwxyz0123456789-.,%()MWBCDST";
  function glyph(ch, x, y, source = atlas) {
    let i = glyphs.indexOf(ch);
    if (i < 0) return;
    ctx.drawImage(
      source,
      ((i < 46 ? i : i - 46) * 10) * texScale,
      (i < 46 ? 420 : 434) * texScale,
      10 * texScale,
      14 * texScale,
      Math.round(x),
      Math.round(y),
      10,
      14,
    );
  }
  function label(str, x, y, style = 0) {
    let bar = ["", "B", "C", "D"][style] || "";
    if (bar) glyph(bar, x - 10, y, atlas);
    for (let ch of str) {
      if (bar) glyph(bar, x, y, atlas);
      glyph(ch, x, y);
      x += 10;
      if (ch === "m" || ch === "w") {
        if (bar) glyph(bar, x, y, atlas);
        glyph(ch.toUpperCase(), x, y);
        x += 5;
      }
    }
    if (bar) glyph(bar, x, y, atlas);
    return x;
  }
  // These are the exact alternating RGB colors from original tile 122 and
  // font tiles B/C/D. They are textures, not UI content: repeat at 1 backing
  // pixel per stripe (the default display resolution) regardless of Scale.
  const stripeColors = [["#001031", "#000810"], ["#31217b", "#21185a"], [
    "#395a18",
    "#394a21",
  ], ["#943100", "#842900"]];
  const stripePatterns = new Map();
  function stripePattern(style) {
    if (!stripePatterns.has(style)) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 2;
      const g = c.getContext("2d");
      stripeColors[style].forEach((color, i) => {
        g.fillStyle = color;
        g.fillRect(0, i, 1, 1);
      });
      stripePatterns.set(style, screen.createPattern(c, "repeat"));
    }
    return stripePatterns.get(style);
  }
  function pixelRect(x, y, w, h, draw) {
    const m = screen.getTransform(),
      l = Math.round(x * m.a + m.e),
      t = Math.round(y * m.d + m.f),
      r = Math.round((x + w) * m.a + m.e),
      b = Math.round((y + h) * m.d + m.f);
    if (r <= l || b <= t) return;
    screen.save();
    screen.setTransform(1, 0, 0, 1, l, t);
    try {
      draw(r - l, b - t);
    } finally {
      screen.restore();
    }
  }
  function striped(x, y, w, h, style = 0, border = false) {
    pixelRect(x, y, w, h, (pw, ph) => {
      screen.fillStyle = stripePattern(style);
      screen.fillRect(0, 0, pw, ph);
      if (border) {
        screen.fillStyle = "#2131a5";
        screen.fillRect(0, 0, pw, 1);
        screen.fillRect(0, 0, 1, ph);
        screen.fillStyle = "#7b8cde";
        screen.fillRect(pw - 1, 0, 1, ph);
        screen.fillRect(0, ph - 1, pw, 1);
      }
    });
  }
  function panel(x, y, cols, rows) {
    striped(x, y, cols * 33, rows * 30, 0, true);
  }
  function plusGlyph(x, y) {
    glyph("-", x, y);
    ctx.fillStyle = "#ef7300";
    ctx.fillRect(Math.round(x) + 4, Math.round(y) + 3, 2, 6);
  }
  function row(str, x, y, index, style = 0, value = "", valueX = 0) {
    const adjust = range(index, 3, 6),
      selected = selection === index,
      st = selected ? 1 : style;
    // A single strip fills the entire row, including the gap before its value.
    const width = 210;
    if (st) striped(x - 10, y, width, 14, st);
    label(str, x, y);
    const r = {
      index,
      x: x - 10 + hitOffset,
      y: y + hitOffsetY,
      w: width,
      h: 19,
    };
    if (adjust) {
      const minus = x + 99, plus = x + 181;
      glyph("-", minus, y);
      label(value, x + 114 + (60 - value.length * 10) / 2, y);
      plusGlyph(plus, y);
      r.minusX = minus + hitOffset;
      r.plusX = plus + hitOffset;
      r.split = x + 112 + hitOffset;
    } else if (value) label(value, valueX, y);
    hitRows.push(r);
  }
  // Preserve all hit-test subregions when a panel is reflowed at high zoom.
  function mapHitRows(x, y, sx, sy) {
    hitRows = hitRows.map((r) => {
      const out = {
        ...r,
        x: x + r.x * sx,
        y: y + r.y * sy,
        w: r.w * sx,
        h: r.h * sy,
      };
      for (const k of ["minusX", "plusX", "split"]) {
        if (k in r) out[k] = x + r[k] * sx;
      }
      return out;
    });
  }
  // Composite the atlas at native integer coordinates before any resizing.
  // This avoids seams between tiles caused by individually scaled drawImage calls.
  function layer(c, w, h, draw) {
    const s = texScale > 1
      ? Math.max(1, Math.min(texScale, Math.floor(4096 / Math.max(1, w, h))))
      : 1;
    const rw = w * s, rh = h * s;
    c._scale = s;
    if (c.width !== rw || c.height !== rh) {
      c.width = rw;
      c.height = rh;
    }
    const old = ctx;
    ctx = c.getContext("2d");
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.imageSmoothingEnabled = s > 1;
    if (s > 1) ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, w, h);
    try {
      draw();
    } finally {
      ctx = old;
    }
  }
  // Sharp-bilinear presentation: integer-upscale native pixel art first so
  // fractional display/scale ratios keep uniform stroke widths and crisp edges.
  function presentSharp(src, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
    const s = src._scale || texScale;
    sx *= s;
    sy *= s;
    sw *= s;
    sh *= s;
    if (s > 1) {
      screen.save();
      screen.setTransform(1, 0, 0, 1, 0, 0);
      screen.imageSmoothingEnabled = true;
      screen.imageSmoothingQuality = "high";
      screen.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
      screen.restore();
      return;
    }
    const k = clamp(Math.ceil(Math.max(dw / sw, dh / sh)), 1, 6);
    screen.save();
    screen.setTransform(1, 0, 0, 1, 0, 0);
    if (k === 1 && Math.abs(dw - sw) < .01 && Math.abs(dh - sh) < .01) {
      screen.imageSmoothingEnabled = false;
      screen.drawImage(
        src,
        sx,
        sy,
        sw,
        sh,
        Math.round(dx),
        Math.round(dy),
        Math.round(dw),
        Math.round(dh),
      );
      screen.restore();
      return;
    }
    let tex = src, tx = sx, ty = sy, tw = sw, th = sh;
    if (k > 1) {
      const kw = sw * k, kh = sh * k;
      if (sharpLayer.width !== kw || sharpLayer.height !== kh) {
        sharpLayer.width = kw;
        sharpLayer.height = kh;
      }
      const hc = sharpLayer.getContext("2d");
      hc.setTransform(1, 0, 0, 1, 0, 0);
      hc.imageSmoothingEnabled = false;
      hc.clearRect(0, 0, kw, kh);
      hc.drawImage(src, sx, sy, sw, sh, 0, 0, kw, kh);
      tex = sharpLayer;
      tx = 0;
      ty = 0;
      tw = kw;
      th = kh;
    }
    screen.imageSmoothingEnabled = true;
    screen.imageSmoothingQuality = "high";
    screen.drawImage(tex, tx, ty, tw, th, dx, dy, dw, dh);
    screen.restore();
  }
  function drawPanelUI(w, h, dx, dy, dw, dh, draw) {
    screen.save();
    screen.setTransform(dw / w, 0, 0, dh / h, dx, dy);
    try {
      layer(uiLayer, w, h, draw);
    } finally {
      screen.restore();
    }
    presentSharp(uiLayer, 0, 0, w, h, dx, dy, dw, dh);
  }
  function prepareMenuArt() {
    if (menuArtReady) return;
    layer(menuFooter, 660, 60, () => {
      for (let x = 0; x < 20; x++) {
        tile(ctx, 154 + x, x * 33, 0);
        tile(ctx, 174 + x, x * 33, 30);
      }
    });
    layer(menuLogo, 296, 53, () => {
      ctx.drawImage(
        atlas,
        0,
        270 * texScale,
        296 * texScale,
        53 * texScale,
        0,
        0,
        296,
        53,
      );
    });
    layer(v14Layer, 40, 14, () => {
      label(activeGame === 2 ? "v2.0" : "v1.4", 0, 0);
    });
    menuArtReady = true;
  }
  // Original 402dd0 and 408024-408142: start on tile 137, pause 3.5s, then sweep
  // one diagonal per frame (60 Hz) cycling tiles 123..125, 135..137.
  function paintMenuBg() {
    for (let y = 0; y < bgRows; y++) {
      for (let x = 0; x < bgCols; x++) {
        tile(bgCtx, bgGrid[y * bgCols + x], x * 33, y * 30);
      }
    }
  }
  function ensureMenuBg(cols, rows) {
    const s = texScale > 1
      ? Math.max(
        1,
        Math.min(texScale, Math.floor(4096 / Math.max(1, cols * 33, rows * 30))),
      )
      : 1;
    if (
      bgCols === cols && bgRows === rows && bgGrid &&
      menuBg.width === cols * 33 * s &&
      menuBg.height === rows * 30 * s
    ) return;
    bgCols = cols;
    bgRows = rows;
    menuBg._scale = s;
    menuBg.width = cols * 33 * s;
    menuBg.height = rows * 30 * s;
    bgCtx.setTransform(s, 0, 0, s, 0, 0);
    bgCtx.imageSmoothingEnabled = s > 1;
    if (!bgGrid || bgGrid.length !== cols * rows) {
      bgGrid = new Uint16Array(cols * rows).fill(bgBaseTile);
    }
    bgWaveX = clamp(bgWaveX, 0, cols - 1);
    bgWaveY = clamp(bgWaveY, 0, rows - 1);
    paintMenuBg();
  }
  function resetMenuBg() {
    bgBaseTile = 137;
    bgWaveTile = 123;
    bgWaveX = 0;
    bgWaveY = 0;
    bgWaveWait = 3.5;
    bgWaveAccum = 0;
    if (bgGrid) {
      bgGrid.fill(137);
      paintMenuBg();
    }
  }
  function updateMenuBg(dt) {
    if (!atlas || !bgGrid) return;
    if (bgWaveWait > 0) {
      if (mode === "quit") return;
      bgWaveWait -= dt;
      if (bgWaveWait > 0) return;
      bgWaveAccum = -bgWaveWait;
      bgWaveWait = 0;
      bgWaveX = 0;
      bgWaveY = 0;
    } else bgWaveAccum += dt;
    while (bgWaveAccum >= 1 / 60 && bgWaveWait <= 0) {
      bgWaveAccum -= 1 / 60;
      for (let x = bgWaveX, y = bgWaveY; x >= 0 && y < bgRows; x--, y++) {
        const i = y * bgCols + x;
        if (bgGrid[i] !== bgWaveTile) {
          bgGrid[i] = bgWaveTile;
          tile(bgCtx, bgWaveTile, x * 33, y * 30);
        }
      }
      if (bgWaveY === 0) {
        if (++bgWaveX >= bgCols) {
          bgWaveY = 1;
          bgWaveX = bgCols - 1;
        }
      } else bgWaveY++;
      if (bgWaveY >= bgRows) {
        bgWaveX = 0;
        bgWaveY = 0;
        bgWaveWait = 3.5;
        bgBaseTile = bgWaveTile;
        bgWaveTile = bgWaveTile === 125
          ? 135
          : bgWaveTile >= 137
          ? 123
          : bgWaveTile + 1;
      }
    }
  }
  // Original 4021d0: logo moves horizontally at 2*dt (dt = elapsedMs/15) between
  // 15 and 320, and vertically with exponential bounce between 10 and 65.
  function updateLogo(dt) {
    logoAccum += dt;
    const step = 1000 / 15 / 60;
    while (logoAccum >= 1 / 60) {
      logoAccum -= 1 / 60;
      logoX += 2 * step * logoVX;
      logoVY = (logoY - 7) * (logoDir ? -0.05 : 0.05);
      if (logoX < 15) logoVX = 1;
      if (logoX >= 320) logoVX = -1;
      logoY += 2 * step * logoVY;
      if (logoY < 10) {
        logoVY = 1;
        logoDir = 0;
      }
      if (logoY >= 65 && logoVY > 0) {
        logoVY = -logoVY;
        logoDir = 1;
      }
    }
  }
  function mainBackground(sx, sy) {
    prepareMenuArt();
    const h = Math.min(60, Math.floor(logicalH * .17)),
      fy = Math.round((logicalH - h) * sy),
      bgH = Math.max(1, logicalH - h);
    ensureMenuBg(
      Math.max(1, Math.ceil(logicalW / 33)),
      Math.max(1, Math.ceil(bgH / 30)),
    );
    presentSharp(menuBg, 0, 0, logicalW, bgH, 0, 0, cvs.width, fy);
    presentSharp(menuFooter, 0, 0, 640, 60, 0, fy, cvs.width, cvs.height - fy);
    return h;
  }
  function mainMenu() {
    panel(0, 0, 7, 7);
    row("start game", 19, 8, 0, 0, "(" + tally(progress) + ")", 136);
    row("save game", 19, 28, 1);
    row("load game", 19, 48, 2);
    row("gamespeed", 19, 68, 3, 0, "(" + settings.speed + ")", 124);
    row("scale", 19, 88, 4, 0, "(" + settings.scale + "%)", 124);
    row("music", 19, 108, 5, 0, "(" + settings.music + "%)", 124);
    row("sound", 19, 128, 6, 0, "(" + settings.sound + "%)", 124);
    const tv = "(" + settings.textures + ")";
    row("textures", 19, 148, 7, 0, tv, 109 + (100 - tv.length * 10) / 2);
    row("instructions", 19, 168, 8);
    row("quit game", 19, 188, 9);
  }
  // Scale every element, but reflow the composition rather than cropping a
  // scaled 640x480 screenshot. Fit only when the available area is too small.
  // The native 640x480 arrangement is unchanged at 100 percent.
  function responsiveMainMenu(footer, sx, sy) {
    const header = Math.min(110, Math.floor(logicalH * .23)),
      bottom = logicalH - footer - 24;
    const fit = Math.min(
      1,
      (logicalW - 24) / 429,
      Math.max(1, bottom - header) / 210,
    );
    const pw = Math.round(231 * fit),
      ph = Math.round(210 * fit),
      cw = Math.round(165 * fit),
      ch = Math.round(150 * fit),
      gap = Math.round(33 * fit),
      group = pw + cw + gap;
    const x = Math.round(
        clamp((logicalW - group) / 2 + 26.5 * fit, 12, logicalW - group - 12),
      ),
      y = Math.round(clamp(logicalH * 225 / 480 - ph / 2, header, bottom - ph));
    hitOffset = hitOffsetY = 0;
    drawPanelUI(231, 210, x * sx, y * sy, pw * sx, ph * sy, mainMenu);
    mapHitRows(x, y, pw / 231, ph / 210);
    layer(menuCredits, 165, 150, () => {
      ctx.drawImage(
        skull,
        0,
        0,
        165 * texScale,
        150 * texScale,
        0,
        0,
        165,
        150,
      );
      const offset = 150 - ((30 + titleAge * (1000 / 15) * .5) % 450);
      for (
        const [str, tx, ty] of [
          ["blueskied.com", 394, 130],
          ["productions", 414, 147],
          ["presents", 430, 170],
          [activeGame === 2 ? "frozen fruits 2" : "frozen fruits", 398, 210],
          ["written by", 415, 250],
          ["karl hofer", 420, 270],
          [activeGame === 2 ? "in 2001-2007" : "in 2000-2007", 415, 290],
          ["visit", 408, 365],
          ["website", 408, 381],
          ["for more", 408, 397],
          ["free games", 408, 413],
        ]
      ) {
        let sy = Math.round(ty + offset);
        if (sy > 153 && sy < 288) label(str, tx - 396, sy - 150);
      }
    });
    presentSharp(
      menuCredits,
      0,
      0,
      165,
      150,
      (x + pw + gap) * sx,
      (y + Math.round((ph - ch) / 2)) * sy,
      cw * sx,
      ch * sy,
    );
    const lf = Math.min(1, (logicalW - 30) / 296, header / 110),
      lw = Math.round(296 * lf),
      lh = Math.round(53 * lf),
      phase = (logoX - 15) / 305;
    const lx = Math.round(15 + Math.max(0, logicalW - lw - 39) * phase),
      ly = Math.round(logoY * lf);
    presentSharp(menuLogo, 0, 0, 296, 53, lx * sx, ly * sy, lw * sx, lh * sy);
    presentSharp(
      v14Layer,
      0,
      0,
      40,
      14,
      10 * sx,
      (logicalH - footer - 20) * sy,
      40 * sx,
      14 * sy,
    );
  }

  function instructions() {
    const lines = [
      "game instructions",
      "-----------------",
      "",
      "smash all fruits",
      "",
      "dont touch skulls, if you have the same color",
      "",
      "",
      "        never hit a wooden skull",
      "use color switches to change your color",
      "",
      "",
      "take a bomb to destroy all kind of blocks",
      "",
      "                  game control",
      "                  ------------",
      "             left - cursor left, 4 on numpad",
      "            right - cursor right,6 on numpad",
      "       thrust - space,shift    reset progress - del",
      "                 back to menu - esc,return,p",
    ];
    lines.forEach((s, i) => label(s, 10, 20 + i * 20));
    for (let i = 0; i < 6; i++) {
      tile(ctx, 21 + i, 175 + 40 * i, 70);
      tile(ctx, 15 + i, 50 + 40 * i, 136);
      tile(ctx, 28 + i, 200 + 40 * i, 216);
    }
    tile(ctx, 14, 340, 162);
    tile(ctx, 56, 436, 260);
    hitRows.push({
      index: 0,
      x: hitOffset,
      y: 380 + hitOffsetY,
      w: 640,
      h: 40,
    });
  }
  function hud() {
    const n = String(core.get_stars());
    for (let i = 0; i < n.length + 3; i++) {
      glyph("B", 8 + i * 10, 10, atlas);
      glyph("B", 8 + i * 10, 12, atlas);
    }
    ctx.drawImage(
      atlas,
      10 * texScale,
      434 * texScale,
      20 * texScale,
      14 * texScale,
      10,
      10,
      20,
      14,
    );
    label(n, 32, 13);
  }
  // Original 401280 and 407eda-408005: select a map quadrant by the
  // absolute ball position, not by its position relative to the camera. The
  // original 2-pixel render step is normalized to 60 Hz here. Map coordinates
  // include the port's outer tile border and the ball's center (10,9).
  function quadrant(x, y) {
    return {
      right: Math.trunc(x - 86) > 310,
      bottom: Math.trunc(y - 79) > 225,
    };
  }
  function approach(v, t, d) {
    return v < t ? Math.min(v + d, t) : Math.max(v - d, t);
  }
  // Zoom is not an original feature. Crop the original camera's view, retaining
  // a stable crop until the ball approaches the edge. Start scrolling earlier
  // than v8, but keep a 144-pixel dead zone for a four-tile bounce corridor.
  function zoomAxis(pos, ball, span, max, reset, base, baseSpan) {
    if (span >= baseSpan) return clamp(base - (span - baseSpan) / 2, 0, max);
    const margin = Math.max(0, Math.min(span * .32, (span - 144) / 2));
    if (reset) pos = clamp(ball - span / 2, 0, max);
    return clamp(clamp(pos, ball - span + margin, ball - margin), 0, max);
  }
  function updateCamera(dt) {
    const x = core.get_x(),
      y = core.get_y(),
      q = quadrant(x, y),
      tx = q.right ? 792 - baseViewW : 0,
      ty = q.bottom ? 600 - baseViewH : 0;
    if (resetCamera) {
      cameraBaseX = tx;
      cameraBaseY = ty;
    } else if (mode === "game" && core.get_status() !== 1) {
      cameraBaseX = approach(cameraBaseX, tx, dt * 120);
      cameraBaseY = approach(cameraBaseY, ty, dt * 120);
    }
    if (
      resetCamera || cameraResize || mode === "game" && core.get_status() !== 1
    ) {
      cameraX = zoomAxis(
        cameraX,
        x,
        viewW,
        792 - viewW,
        resetCamera || cameraResize,
        cameraBaseX,
        baseViewW,
      );
      cameraY = zoomAxis(
        cameraY,
        y,
        viewH,
        600 - viewH,
        resetCamera || cameraResize,
        cameraBaseY,
        baseViewH,
      );
    }
    resetCamera = false;
    cameraResize = false;
  }
  function renderGame() {
    let room = core.get_room(), b = core.get_background();
    if (room !== lastRoom || b !== lastBg) {
      mapCache = [];
      lastRoom = room;
      lastBg = b;
    }
    for (let i = 0; i < 480; i++) {
      let t = core.get_map(i);
      if (t !== mapCache[i]) {
        paintTile(i, t, b);
        mapCache[i] = t;
      }
    }
    const cx = Math.round(cameraX), cy = Math.round(cameraY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, viewW, viewH);
    ctx.clip();
    ctx.drawImage(
      scene,
      cx * sceneScale,
      cy * sceneScale,
      viewW * sceneScale,
      viewH * sceneScale,
      0,
      0,
      viewW,
      viewH,
    );
    ctx.save();
    ctx.translate(-cx, -cy);
    for (let i = 0; i < 480; i++) {
      let off = core.portal_offset(i);
      if (off >= 0) {
        crop(
          ctx,
          atlas,
          mapCache[i],
          0,
          off,
          33,
          30,
          (i % 24) * 33,
          Math.floor(i / 24) * 30,
        );
      }
    }
    for (let i = 0; i < core.enemy_count(); i++) {
      let t = core.enemy_tile(i);
      if (t >= 0) {
        crop(
          ctx,
          atlas,
          t,
          0,
          0,
          core.enemy_width(i),
          30,
          core.enemy_x(i) - 16.5,
          core.enemy_y(i) - 15,
        );
      }
    }
    for (let i = 0; i < 160; i++) {
      let t = core.particle_tile(i);
      if (t >= 0) {
        crop(
          ctx,
          atlas,
          t,
          core.particle_sx(i),
          core.particle_sy(i),
          core.particle_w(i),
          core.particle_h(i),
          core.particle_x(i),
          core.particle_y(i),
        );
      }
    }
    const bt = core.get_ball_tile();
    if (bt >= 0) {
      crop(ctx, atlas, bt, 0, 0, 20, 20, core.get_x() - 10, core.get_y() - 9);
    }
    if (core.get_status() === 2) {
      let t = clamp(130 - core.get_delay() * (1000 / 15), 0, 130);
      for (let i = 0; i < 8; i++) {
        let a = i * .8 + t * .04;
        tile(
          ctx,
          87 + Math.floor(t * .2) % 8,
          core.get_win_x() - 20 - Math.sin(a) * t,
          core.get_win_y() - 18 + Math.cos(a) * t,
          atlas,
        );
      }
    }
    ctx.restore();
    if (room <= 3) hud();
    // Original atlas rectangle (407120). Keep the prompt in the viewport even
    // when the ball is near the edge; it scales with the world and HUD.
    if (mode === "game" && core.get_waiting()) {
      let bob = 3 - 12 * Math.abs((titleAge * (1000 / 15) * .5 / 12) % 1 - .5);
      let px = clamp(Math.round(core.get_x() - cx - 73), 0, viewW - 162),
        py = clamp(Math.round(core.get_y() - cy - 39 + bob), 0, viewH - 28);
      ctx.drawImage(
        atlas,
        165 * texScale,
        240 * texScale,
        162 * texScale,
        28 * texScale,
        px,
        py,
        162,
        28,
      );
    }
    ctx.restore();
  }
  function pauseMenu() {
    let dead = mode === "death",
      rows = dead ? 6 : 7,
      x = Math.round((logicalW - 231) / 2),
      y = Math.round((logicalH - rows * 30) / 2);
    panel(x, y, 7, rows);
    let j = 0, xx = x + 20, yy = y + 16;
    if (!dead) row("continue game", xx, yy + 20 * j++, 0);
    row("restart level", xx, yy + 20 * j++, 1);
    row("leave level", xx, yy + 20 * j++, 2);
    row(
      "gamespeed",
      xx,
      yy + 20 * j++,
      3,
      0,
      "(" + settings.speed + ")",
      xx + 105,
    );
    row(
      "scale",
      xx,
      yy + 20 * j++,
      4,
      0,
      "(" + settings.scale + "%)",
      xx + 105,
    );
    row(
      "music",
      xx,
      yy + 20 * j++,
      5,
      0,
      "(" + settings.music + "%)",
      xx + 105,
    );
    row(
      "sound",
      xx,
      yy + 20 * j++,
      6,
      0,
      "(" + settings.sound + "%)",
      xx + 105,
    );
    const tv = "(" + settings.textures + ")";
    row(
      "textures",
      xx,
      yy + 20 * j++,
      7,
      0,
      tv,
      xx + 90 + (100 - tv.length * 10) / 2,
    );
    row("back to main menu", xx, yy + 20 * j++, 8);
  }
  function fullscreenEl() {
    return document.fullscreenElement || document.webkitFullscreenElement ||
      (stage.classList.contains("ios-fullscreen") ? stage : null);
  }
  function resizeViewport() {
    const fs = fullscreenEl() === stage,
      rect = stage.getBoundingClientRect();
    const baseW = fs
        ? Math.max(640, Math.round(480 * rect.width / Math.max(1, rect.height)))
        : 640,
      z = settings.scale / 100;
    const oldW = logicalW, oldH = logicalH, oldBase = baseViewW;
    displayBaseW = baseW;
    baseViewW = Math.min(792, baseW);
    baseViewH = 480;
    logicalW = Math.round(baseW / z);
    logicalH = Math.round(480 / z);
    viewW = Math.min(792, logicalW);
    viewH = Math.min(600, logicalH);
    worldMargin = Math.floor((logicalW - viewW) / 2);
    worldMarginY = Math.floor((logicalH - viewH) / 2);
    if (oldW !== logicalW || oldH !== logicalH) cameraResize = true;
    if (oldBase !== baseViewW) {
      cameraBaseX = oldBase < 792
        ? cameraBaseX * (792 - baseViewW) / (792 - oldBase)
        : (core && quadrant(core.get_x(), core.get_y()).right
          ? 792 - baseViewW
          : 0);
    }
    // Uniform scaling: fit the logical viewport to the screen, never stretch it.
    if (fs) {
      const f = Math.min(rect.width / logicalW, rect.height / logicalH);
      stageW = logicalW * f;
      stageH = logicalH * f;
      cvs.style.width = stageW + "px";
      cvs.style.height = stageH + "px";
      cvs.style.maxWidth = "100%";
    } else {
      stageW = rect.width || 640;
      stageH = rect.height || 480;
      cvs.style.width = "";
      cvs.style.height = "";
      cvs.style.maxWidth = "";
    }
    if (core && (resetCamera || cameraResize)) updateCamera(0);
  }
  function syncPractice() {
    if (!core) return;
    const r = core.get_room();
    const v = ["game", "pause", "death"].includes(mode)
      ? (r > 4 ? String(r - 4) : "hub" + r)
      : "main";
    if ($("practice").value !== v) $("practice").value = v;
  }
  function render() {
    if (!core) return;
    syncPractice();
    hitRows = [];
    const dpr = window.devicePixelRatio || 1,
      bw = Math.max(1, Math.round(stageW * dpr)),
      bh = Math.max(1, Math.round(stageH * dpr));
    if (cvs.width !== bw || cvs.height !== bh) {
      cvs.width = bw;
      cvs.height = bh;
    }
    if (settings.textures === "vector") {
      if (!textureSets.vector) ensureVectorReady();
      else if (vectorScale !== desiredVectorScale()) scheduleVectorRefresh();
    }
    const sx = bw / logicalW, sy = bh / logicalH;
    screen.setTransform(1, 0, 0, 1, 0, 0);
    screen.imageSmoothingEnabled = false;
    screen.fillStyle = "#000";
    screen.fillRect(0, 0, bw, bh);
    if (["main", "instructions", "quit"].includes(mode)) {
      const footer = mainBackground(sx, sy);
      if (mode === "instructions") {
        const f = Math.min(1, logicalW / 640, (logicalH - footer) / 420);
        hitOffset = Math.floor((logicalW - 640 * f) / 2);
        hitOffsetY = Math.floor((logicalH - footer - 420 * f) / 2);
        layer(uiLayer, 640, 420, instructions);
        presentSharp(
          uiLayer,
          0,
          0,
          640,
          420,
          hitOffset * sx,
          hitOffsetY * sy,
          640 * f * sx,
          420 * f * sy,
        );
        hitRows = [{ index: 0, x: 0, y: 0, w: logicalW, h: logicalH }];
      } else if (mode === "main") {
        responsiveMainMenu(footer, sx, sy);
      } else {
        const f = Math.min(
            1,
            (logicalW - 24) / 297,
            (logicalH - footer - 24) / 120,
          ),
          w = Math.round(297 * f),
          h = Math.round(120 * f),
          x = Math.round((logicalW - w) / 2),
          y = Math.round((logicalH - footer - h) / 2);
        hitOffset = hitOffsetY = 0;
        drawPanelUI(297, 120, x * sx, y * sy, w * sx, h * sy, () => {
          panel(0, 0, 9, 4);
          label("game closed", 55, 30);
          row("start game", 55, 70, 0);
        });
        mapHitRows(x, y, w / 297, h / 120);
      }
    } else {
      hitOffset = worldMargin;
      hitOffsetY = worldMarginY;
      layer(frameLayer, logicalW, logicalH, () => {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, logicalW, logicalH);
        ctx.save();
        ctx.translate(worldMargin, worldMarginY);
        renderGame();
        ctx.restore();
      });
      presentSharp(frameLayer, 0, 0, logicalW, logicalH, 0, 0, bw, bh);
      if (mode === "pause" || mode === "death") {
        hitOffset = hitOffsetY = 0;
        drawPanelUI(logicalW, logicalH, 0, 0, bw, bh, pauseMenu);
      }
    }
    cvs.dataset.mode = mode;
    stage.dataset.mode = mode;
    cvs.setAttribute(
      "aria-label",
      (activeGame === 2 ? "Frozen Fruits 2 " : "Frozen Fruits ") + mode +
        (mode === "game"
          ? "; room " + core.get_room() + ", stars " + core.get_stars() +
            (core.get_waiting() ? "; push Space or Shift to start" : "")
          : ""),
    );
  }
  // Original 403011-403037: rand()%100, 0..42 COOLFRAU, 43..85 COOLMANN, 86..99 TSCHIRP.
  function completionSound() {
    const n = Math.floor(Math.random() * 100);
    return n <= 42 ? "coolfrau.wav" : n <= 85 ? "coolmann.wav" : "tschirp.wav";
  }
  function consume() {
    let ev = core.get_events();
    if (ev & 1) playSound("colorswitch.wav", 10 ** (-15 / 20));
    if (ev & 256) playSound("explosionflyer.wav");
    if (ev & 512) playSound("flushsound.wav");
    if (ev & 4) playSound("explosionfeind.wav");
    if (ev & 8) playSound("explosionbig.wav");
    if (ev & 16) playSound(completionSound());
    if (ev & 64) playSound("woosh.wav");
    if (ev & 128) playSound("bouncesound.wav", 10 ** (-10 / 20));
    if (ev & 32) {
      mapCache = [];
      resetCamera = true;
    }
    if (core.get_saveflag()) save();
    if (core.get_death_ready() && mode === "game") setMode("death", 1);
  }
  // Original 405f1d/40676d: displayed speed = 2*(55-delayMs).
  // Original 407e23: movement uses elapsedMs/delayMs. 15 ms is speed 80.
  // Keep fixed WASM ticks, and adjust elapsed simulation time, not physics.
  function speedFactor() {
    return 30 / (110 - settings.speed);
  }
  function frame(t) {
    let dt = Math.max(0, Math.min(.1, (t - last) / 1000));
    last = t;
    titleAge += dt;
    if (mode === "game") {
      accum += dt * speedFactor();
      while (accum >= 1 / 120 && mode === "game") {
        core.tick(keys | touch, 1 / 120);
        consume();
        accum -= 1 / 120;
      }
    } else {
      accum = 0;
      if (["main", "instructions", "quit"].includes(mode)) {
        updateMenuBg(dt);
        if (mode === "main") updateLogo(dt);
      }
    }
    updateCamera(dt);
    render();
    requestAnimationFrame(frame);
  }
  function clearTouches() {
    touchPointers.clear();
    touch = 0;
  }
  function setMode(m, s = 0) {
    if (
      !["main", "instructions", "quit"].includes(mode) &&
      ["main", "instructions", "quit"].includes(m)
    ) resetMenuBg();
    mode = m;
    selection = s;
    keys = m === "game" && heldThrust.size ? 4 : 0;
    clearTouches();
    cvs.focus({ preventScroll: true });
    render();
  }
  function launch() {
    mapCache = [];
    resetCamera = true;
    updateCamera(0);
    setMode("game");
  }
  function begin() {
    new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(progress);
    core.new_game();
    persistProgress();
    launch();
  }
  function pause() {
    if (mode === "game" && core.get_status() === 0) setMode("pause");
    else if (mode === "pause") setMode("game");
  }
  function changeSpeed(d) {
    const n = clamp(settings.speed + d * 2, 0, 100);
    if (n !== settings.speed) playSound("bleep10.wav");
    settings.speed = n;
    updateSettings();
    render();
  }
  function changeScale(d) {
    const n = clamp(settings.scale + d * 10, 50, 200);
    if (n !== settings.scale) playSound("bleep10.wav");
    settings.scale = n;
    updateSettings();
    resizeViewport();
    updateCamera(0);
    if (settings.textures === "vector") scheduleVectorRefresh(false, true);
    render();
  }
  function changeMusic(d) {
    const n = clamp(settings.music + d * 10, 0, 100);
    if (n !== settings.music) playSound("bleep10.wav");
    settings.music = n;
    if (n > 0) {
      player().setVolume(n / 100);
      tryMusic();
      unlockAudio();
    } else {
      music?.setVolume(0);
      stopMIDI();
    }
    updateSettings();
    render();
  }
  function changeSound(d) {
    const n = clamp(settings.sound + d * 10, 0, 100);
    const changed = n !== settings.sound;
    settings.sound = n;
    if (changed) playSound("bleep10.wav");
    updateSettings();
    render();
  }
  function desiredVectorScale() {
    const dpr = window.devicePixelRatio || 1,
      bw = Math.max(1, Math.round(stageW * dpr)),
      bh = Math.max(1, Math.round(stageH * dpr));
    return clamp(Math.ceil(Math.max(bw / logicalW, bh / logicalH)), 1, 8);
  }
  function rasterizeBg(s) {
    const bs = Math.min(s, 4);
    const c = assets.rasterize(vectorSources.bg, bs);
    c._scale = bs;
    return c;
  }
  function cancelVectorRefresh() {
    if (vectorTimer) {
      clearTimeout(vectorTimer);
      vectorTimer = 0;
    }
    vectorJob++;
    vectorTargetScale = 0;
  }
  function ensureVectorReady() {
    if (!vectorSources || textureSets.vector) return;
    const desired = desiredVectorScale();
    const initS = Math.min(desired, 2);
    const g = activeGame;
    const other = g === 1 ? 2 : 1;
    vectorScale = initS;
    textureSets.vector = {
      atlases: {
        [g]: assets.rasterize(vectorSources.atlases[g], initS),
        [other]: null,
      },
      bg: rasterizeBg(initS),
      skull: assets.rasterize(vectorSources.skull, initS),
      scale: initS,
    };
    scheduleVectorRefresh(true, true);
  }
  function scheduleVectorRefresh(soon = false, resetDebounce = false) {
    if (!vectorSources || settings.textures !== "vector") return;
    const s = desiredVectorScale();
    const fullReady = textureSets.vector && vectorScale === s &&
      textureSets.vector.atlases[1] && textureSets.vector.atlases[2];
    if (fullReady) return;
    if (!resetDebounce && vectorTargetScale === s && (vectorTimer || vectorJob)) {
      return;
    }
    cancelVectorRefresh();
    vectorTargetScale = s;
    const job = vectorJob;
    vectorTimer = setTimeout(() => {
      vectorTimer = 0;
      if (job !== vectorJob || settings.textures !== "vector") return;
      const g = activeGame;
      const other = g === 1 ? 2 : 1;
      const prev = textureSets.vector;
      if (prev && vectorScale === s && prev.atlases[g] && !prev.atlases[other]) {
        prev.atlases[other] = assets.rasterize(vectorSources.atlases[other], s);
        vectorTargetScale = 0;
        return;
      }
      let aActive = null, newSkull = null, newBg = null;
      const nextTick = (fn) => setTimeout(fn, 0);
      nextTick(() => {
        if (job !== vectorJob || settings.textures !== "vector") return;
        aActive = assets.rasterize(vectorSources.atlases[g], s);
        nextTick(() => {
          if (job !== vectorJob || settings.textures !== "vector") return;
          newSkull = assets.rasterize(vectorSources.skull, s);
          nextTick(() => {
            if (job !== vectorJob || settings.textures !== "vector") return;
            newBg = rasterizeBg(s);
            vectorScale = s;
            textureSets.vector = {
              atlases: {
                [g]: aActive,
                [other]: null,
              },
              bg: newBg,
              skull: newSkull,
              scale: s,
            };
            applyTextures();
            render();
            nextTick(() => {
              if (job !== vectorJob || settings.textures !== "vector") return;
              if (textureSets.vector && textureSets.vector.scale === s) {
                textureSets.vector.atlases[other] = assets.rasterize(
                  vectorSources.atlases[other],
                  s,
                );
                if (activeGame === other) {
                  atlas = textureSets.vector.atlases[other];
                  render();
                }
              }
              vectorTargetScale = 0;
            });
          });
        });
      });
    }, soon ? 60 : 250);
  }
  function applyTextures() {
    if (settings.textures === "vector") {
      if (!textureSets.vector) ensureVectorReady();
      else if (vectorScale !== desiredVectorScale()) scheduleVectorRefresh();
    } else {
      cancelVectorRefresh();
    }
    const pack = textureSets[settings.textures] || textureSets.original;
    if (!pack) return;
    texScale = pack.scale || 1;
    sceneScale = texScale > 1 ? Math.min(texScale, 5) : 1;
    atlases = pack.atlases;
    if (
      !atlases[activeGame] && settings.textures === "vector" && vectorSources
    ) {
      atlases[activeGame] = assets.rasterize(
        vectorSources.atlases[activeGame],
        texScale,
      );
    }
    atlas = atlases[activeGame];
    bg = pack.bg;
    skull = pack.skull;
    const sw = 792 * sceneScale, sh = 600 * sceneScale;
    if (scene.width !== sw || scene.height !== sh) {
      scene.width = sw;
      scene.height = sh;
    }
    sc.setTransform(sceneScale, 0, 0, sceneScale, 0, 0);
    sc.imageSmoothingEnabled = sceneScale > 1;
    if (sceneScale > 1) sc.imageSmoothingQuality = "high";
    menuArtReady = false;
    mapCache = [];
    if (bgGrid) {
      const bs = texScale > 1
        ? Math.max(
          1,
          Math.min(
            texScale,
            Math.floor(4096 / Math.max(1, bgCols * 33, bgRows * 30)),
          ),
        )
        : 1;
      menuBg._scale = bs;
      menuBg.width = bgCols * 33 * bs;
      menuBg.height = bgRows * 30 * bs;
      bgCtx.setTransform(bs, 0, 0, bs, 0, 0);
      bgCtx.imageSmoothingEnabled = bs > 1;
      paintMenuBg();
    }
  }
  function toggleTextures(d = 1) {
    const idx = textureModes.indexOf(settings.textures);
    const next = textureModes[
      (idx + (d < 0 ? -1 : 1) + textureModes.length) % textureModes.length
    ];
    if (next === settings.textures) return;
    settings.textures = next;
    playSound("bleep10.wav");
    applyTextures();
    updateSettings();
    render();
  }
  // Original menu sound handlers 40644b/406512, 406ff3/407014: BLEEP10 action, BLEEP1 navigation.
  function activate(i = selection) {
    unlockAudio();
    if (!(range(i, 3, 7) && ["main", "pause", "death"].includes(mode))) {
      playSound("bleep10.wav");
    }
    if (mode === "main") {
      if (i === 0) begin();
      else if (i === 1) exportSave();
      else if (i === 2) $("save-import").click();
      else if (i === 3) changeSpeed(1);
      else if (i === 4) changeScale(1);
      else if (i === 5) changeMusic(1);
      else if (i === 6) changeSound(1);
      else if (i === 7) toggleTextures();
      else if (i === 8) setMode("instructions");
      else if (i === 9) {
        setMode("quit");
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else if (document.webkitFullscreenElement) {
          document.webkitExitFullscreen?.();
        } else if (stage.classList.contains("ios-fullscreen")) {
          stage.classList.remove("ios-fullscreen");
          onFullscreenChange();
        }
        stopMIDI();
        syncIOSAudio();
        window.close();
      }
      return;
    }
    if (mode === "instructions" || mode === "quit") {
      setMode("main");
      tryMusic();
      return;
    }
    if (mode === "pause" || mode === "death") {
      if (i === 0 && mode === "pause") {
        setMode("game");
      } else if (i === 1) {
        core.restart();
        launch();
      } else if (i === 2) {
        core.leave_room();
        launch();
      } else if (i === 3) changeSpeed(1);
      else if (i === 4) changeScale(1);
      else if (i === 5) changeMusic(1);
      else if (i === 6) changeSound(1);
      else if (i === 7) toggleTextures();
      else if (i === 8) {
        save();
        setMode("main");
      }
    }
  }
  function moveSelection(d) {
    const low = mode === "death" ? 1 : 0,
      hi = mode === "main" ? 9 : mode === "pause" || mode === "death" ? 8 : 0;
    selection = low + (selection - low + d + hi - low + 1) % (hi - low + 1);
    playSound("bleep1.wav");
  }
  async function fullscreen() {
    cvs.focus({ preventScroll: true });
    if (isIOS) {
      stage.classList.toggle("ios-fullscreen");
      onFullscreenChange();
      return;
    }
    try {
      if (fullscreenEl()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      } else if (stage.requestFullscreen) {
        await stage.requestFullscreen();
      } else if (stage.webkitRequestFullscreen) {
        if (typeof Element !== "undefined" && Element.ALLOW_KEYBOARD_INPUT) {
          await stage.webkitRequestFullscreen(Element.ALLOW_KEYBOARD_INPUT);
        } else {
          await stage.webkitRequestFullscreen();
        }
      } else {
        throw Error("This browser does not support element fullscreen.");
      }
    } catch (e) {
      console.warn("Fullscreen unavailable:", e.message);
    }
    cvs.focus({ preventScroll: true });
  }
  $("fullscreen").onclick = () => {
    unlockAudio();
    fullscreen();
  };
  function onFullscreenChange() {
    $("fullscreen").textContent = fullscreenEl()
      ? "Exit fullscreen"
      : "Fullscreen";
    resizeViewport();
    cvs.focus({ preventScroll: true });
    render();
  }
  document.addEventListener("fullscreenchange", onFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onFullscreenChange);
  addEventListener("resize", () => {
    resizeViewport();
    render();
  });
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (core) {
        resizeViewport();
        render();
      }
    }).observe(stage);
  }
  function switchGame(nextGame) {
    const g = Number(nextGame) === 2 ? 2 : 1;
    if (!core || g === activeGame) return;
    save();
    activeGame = g;
    settings.game = g;
    updateSettings();
    if (!atlases[g] && settings.textures === "vector" && vectorSources) {
      atlases[g] = assets.rasterize(vectorSources.atlases[g], texScale);
    }
    atlas = atlases[g];
    progress = progressByGame[g];
    menuArtReady = false;
    mapCache = [];
    resetCamera = true;
    resetMenuBg();
    new Uint8Array(core.memory.buffer, core.level_buffer(), 39 * 481).set(
      levelBanks[g],
    );
    new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(progress);
    core.new_game();
    document.title = (g === 2 ? "Frozen Fruits 2" : "Frozen Fruits") +
      " - Native WebAssembly";
    if ($("game-select").value !== String(g)) {
      $("game-select").value = String(g);
    }
    setMode("main");
  }
  $("game-select").onchange = (e) => {
    unlockAudio();
    switchGame(e.target.value);
    tryMusic();
  };
  $("practice").onchange = (e) => {
    const v = e.target.value;
    if (!core) {
      syncPractice();
      return;
    }
    unlockAudio();
    if (v === "main") {
      save();
      setMode("main");
      tryMusic();
    } else if (/^hub([1-4])$/.test(v)) {
      const h = +RegExp.$1;
      if (["main", "instructions", "quit"].includes(mode)) {
        new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(
          progress,
        );
        persistProgress();
      }
      core.select_hub(h);
      launch();
      tryMusic();
    } else {
      let i = +v;
      if (i) {
        core.practice_room(i);
        launch();
        tryMusic();
      } else syncPractice();
    }
  };
  for (let i = 1; i <= 35; i++) {
    let o = document.createElement("option");
    o.value = i;
    o.textContent = "Room " + i;
    $("practice").append(o);
  }
  // A quick tap can occur between fixed simulation ticks. Forward thrust
  // edges with zero elapsed time so the original start handshake is reliable.
  function syncStartInput() {
    if (core && mode === "game" && core.get_waiting()) {
      core.tick(keys | touch, 0);
    }
  }
  const kmap = {
    ArrowLeft: 1,
    ArrowRight: 2,
    Numpad4: 1,
    Numpad6: 2,
    KeyA: 1,
    KeyD: 2,
    Space: 4,
    ShiftLeft: 4,
    ShiftRight: 4,
  };
  const keyFallback = {
    " ": "Space",
    Shift: "ShiftLeft",
    Enter: "Enter",
    Escape: "Escape",
    Esc: "Escape",
    ArrowLeft: "ArrowLeft",
    ArrowRight: "ArrowRight",
    ArrowUp: "ArrowUp",
    ArrowDown: "ArrowDown",
    Delete: "Delete",
    Backspace: "Backspace",
    p: "KeyP",
    f: "KeyF",
    o: "KeyO",
    a: "KeyA",
    d: "KeyD",
  };
  function eventCode(e) {
    if (e.code && e.code !== "Unidentified") return e.code;
    if (!e.key) return "";
    return keyFallback[e.key] || keyFallback[e.key.toLowerCase()] || "";
  }
  addEventListener("keydown", (e) => {
    if (
      !core || e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLInputElement
    ) return;
    const code = eventCode(e), keyLower = e.key?.toLowerCase();
    if (["Space", "ShiftLeft", "ShiftRight"].includes(code)) {
      heldThrust.add(code);
    }
    unlockAudio();
    if ((code === "KeyF" || keyLower === "f") && !e.repeat) {
      e.preventDefault();
      fullscreen();
      return;
    }
    if ((code === "KeyO" || keyLower === "o") && !e.repeat) {
      e.preventDefault();
      toggleTextures(1);
      return;
    }
    if (
      (code === "KeyP" || keyLower === "p") &&
      (mode === "game" || mode === "pause")
    ) {
      e.preventDefault();
      if (!e.repeat) pause();
      return;
    }
    if (mode === "game") {
      if (code in kmap) {
        e.preventDefault();
        keys |= kmap[code];
        if (kmap[code] === 4 && !e.repeat) syncStartInput();
      } else if ((code === "Escape" || code === "Enter") && !e.repeat) {
        e.preventDefault();
        pause();
      }
      return;
    }
    if (code === "ArrowUp" || code === "Numpad8") {
      e.preventDefault();
      moveSelection(-1);
    } else if (code === "ArrowDown" || code === "Numpad2") {
      e.preventDefault();
      moveSelection(1);
    } else if (code === "ArrowLeft" || code === "ArrowRight") {
      e.preventDefault();
      if (["main", "pause", "death"].includes(mode)) {
        let d = code === "ArrowRight" ? 1 : -1;
        if (selection === 3) changeSpeed(d);
        else if (selection === 4) changeScale(d);
        else if (selection === 5) changeMusic(d);
        else if (selection === 6) changeSound(d);
        else if (selection === 7) toggleTextures(d);
      }
    } else if ((code === "Space" || code === "Enter") && !e.repeat) {
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      activate();
    } else if (code === "Escape" && !e.repeat) {
      if (mode === "pause") setMode("game");
      else if (mode === "instructions" || mode === "quit") setMode("main");
    } else if (
      (code === "Delete" || code === "Backspace") && mode === "main" &&
      selection === 0
    ) {
      e.preventDefault();
      if (
        confirm("Reset current progress? Export a save game first if needed.")
      ) {
        progress = normalized(null);
        new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(
          progress,
        );
        persistProgress();
        render();
      }
    }
  });
  addEventListener("keyup", (e) => {
    const code = eventCode(e);
    heldThrust.delete(code);
    if (code in kmap) {
      if (kmap[code] === 4 && heldThrust.size) keys |= 4;
      else keys &= ~kmap[code];
      if (kmap[code] === 4) syncStartInput();
    }
  });
  addEventListener("blur", () => {
    windowFocused = false;
    heldThrust.clear();
    keys = 0;
    clearTouches();
    syncStartInput();
    syncAudioFocus();
  });
  addEventListener("focus", () => {
    windowFocused = true;
    syncAudioFocus();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (mode === "game" && core?.get_status() === 0) pause();
    } else if (
      typeof document.hasFocus !== "function" || document.hasFocus()
    ) {
      windowFocused = true;
    }
    syncAudioFocus();
  });
  for (const name of [
    "pointerdown",
    "pointerup",
    "touchstart",
    "touchend",
    "click",
    "keydown",
  ]) {
    document.addEventListener(name, unlockAudio, {
      capture: true,
      passive: true,
    });
  }
  function canvasPoint(e) {
    const r = cvs.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * logicalW / r.width,
      y: (e.clientY - r.top) * logicalH / r.height,
    };
  }
  function canvasHit(p) {
    return hitRows.find((h) =>
      p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h
    );
  }
  const isTouch = (e) => e.pointerType === "touch" || e.pointerType === "pen";
  // Outer strips (up to 22% of width, capped at 165 CSS px) run full-height for
  // steering. In the middle, the top 15% pauses; everything else thrusts/starts.
  function touchZone(e) {
    const r = cvs.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top,
      edge = Math.min(r.width * .22, 165);
    if (x < edge) return 1;
    if (x >= r.width - edge) return 2;
    return y < r.height * .15 ? 8 : 4;
  }
  function updateTouchMask() {
    let next = 0;
    for (const bit of touchPointers.values()) next |= bit;
    if (next !== touch) {
      touch = next;
      syncStartInput();
    }
  }
  function endTouch(e) {
    if (touchPointers.delete(e.pointerId)) updateTouchMask();
  }
  function menuTap(h, p, touchInput) {
    selection = h.index;
    if ("split" in h) {
      // The entire left/right part of a setting row is tappable, not just its
      // tiny +/- glyphs. Mouse clicks on the label keep their previous behavior.
      const d = touchInput
        ? (p.x < h.split ? -1 : 1)
        : (p.x >= h.minusX - 3 && p.x < h.split ? -1 : 1);
      if (h.index === 3) changeSpeed(d);
      else if (h.index === 4) changeScale(d);
      else if (h.index === 5) changeMusic(d);
      else if (h.index === 6) changeSound(d);
    } else activate(h.index);
  }
  cvs.addEventListener("pointermove", (e) => {
    if (mode === "game") {
      if (touchPointers.has(e.pointerId)) {
        e.preventDefault();
        const zone = touchZone(e);
        touchPointers.set(e.pointerId, zone === 8 ? 0 : zone);
        updateTouchMask();
      }
      return;
    }
    if (isTouch(e)) return;
    const p = canvasPoint(e), h = canvasHit(p);
    if (h && selection !== h.index) selection = h.index;
    cvs.style.cursor = h ? "pointer" : "default";
  });
  cvs.addEventListener("pointerdown", (e) => {
    if (!core) return;
    const finger = isTouch(e);
    if (mode === "game") {
      if (finger) {
        e.preventDefault();
        const zone = touchZone(e);
        if (zone === 8) {
          pause();
          return;
        }
        try {
          cvs.setPointerCapture(e.pointerId);
        } catch {}
        touchPointers.set(e.pointerId, zone);
        updateTouchMask();
      }
    } else {
      const p = canvasPoint(e), h = canvasHit(p);
      if (h) {
        e.preventDefault();
        menuTap(h, p, finger);
      }
    }
    cvs.focus({ preventScroll: true });
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    cvs.addEventListener(name, endTouch);
  }
  // Pause on visibility loss even if a touch is held; never leave stuck inputs.
  addEventListener("pagehide", clearTouches);
  try {
    let [w, a, a2, b, k, va, va2, vb, vk, hdPack] = await Promise.all([
      assets.get("game.wasm").then((b) => WebAssembly.instantiate(b, {})),
      img("tilemap.png"),
      img("tilemap2.png"),
      img("background.png"),
      img("skull.png"),
      img("tilemap.svg"),
      img("tilemap2.svg"),
      img("background.svg"),
      img("skull.svg"),
      hasHD
        ? Promise.all([
          img("tilemap_hd.png"),
          img("tilemap2_hd.png"),
          img("background_hd.png"),
          img("skull_hd.png"),
        ])
        : Promise.resolve(null),
      assets.get("levels.bin"),
      assets.get("levels2.bin"),
      Promise.all(assets.config.effects.map((n) => assets.get(n))),
    ]);
    core = w.instance.exports;
    const selectedGame = Number($("game-select").value) === 2 ? 2 : 1;
    if (selectedGame !== activeGame) {
      activeGame = selectedGame;
      settings.game = activeGame;
      progress = progressByGame[activeGame];
    }
    vectorSources = { atlases: { 1: va, 2: va2 }, bg: vb, skull: vk };
    textureSets = {
      original: { atlases: { 1: a, 2: a2 }, bg: b, skull: k, scale: 1 },
    };
    if (hdPack) {
      textureSets.hd = {
        atlases: { 1: hdPack[0], 2: hdPack[1] },
        bg: hdPack[2],
        skull: hdPack[3],
        scale: 2,
      };
    }
    levelBanks = { 1: bytes("levels.bin"), 2: bytes("levels2.bin") };
    applyTextures();
    new Uint8Array(core.memory.buffer, core.level_buffer(), 39 * 481).set(
      levelBanks[activeGame],
    );
    new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(progress);
    core.new_game();
    if (activeGame === 2) {
      document.title = "Frozen Fruits 2 - Native WebAssembly";
    }
    updateSettings();
    persistProgress();
    resizeViewport();
    $("loading").hidden = true;
    cvs.focus();
    if (!assets.config.siteBank) $("sound-bank").hidden = false;
    window.__frozenCore = core;
    window.__frozenUI = {
      get game() {
        return activeGame;
      },
      switchGame,
      get mode() {
        return mode;
      },
      get selection() {
        return selection;
      },
      get touchMask() {
        return touch;
      },
      get speed() {
        return settings.speed;
      },
      get speedFactor() {
        return speedFactor();
      },
      get music() {
        return settings.music;
      },
      get sound() {
        return settings.sound;
      },
      get textures() {
        return settings.textures;
      },
      get texScale() {
        return texScale;
      },
      get track() {
        return music?.track ?? 2;
      },
      get audio() {
        return music;
      },
      get progress() {
        return [...progress];
      },
      get backend() {
        return music?.ready ? "slopgs" : "none";
      },
      get audioStats() {
        return music?.stats ?? null;
      },
      get bankLoading() {
        return bankLoading;
      },
      get soundHistory() {
        return soundHistory;
      },
      get viewport() {
        return {
          logicalW,
          logicalH,
          viewW,
          viewH,
          worldMargin,
          worldMarginY,
          scale: settings.scale,
        };
      },
      get camera() {
        return {
          x: cameraX,
          y: cameraY,
          baseX: cameraBaseX,
          baseY: cameraBaseY,
        };
      },
      get hitRows() {
        return hitRows.map((r) => ({ ...r }));
      },
      get storageOK() {
        return storageOK;
      },
    };
    window.__frozenReady = true;
    render();
    requestAnimationFrame(frame);
  } catch (e) {
    $("loading").textContent = "Unable to load native WASM: " + e.message;
    console.error(e);
  }
})();
