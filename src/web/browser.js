/* Native WASM simulation; batched WebGL, browser audio, storage and input adapter. */
(async () => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    cvs = $("game"),
    stage = $("stage");
  let dirty = true,
    lastAria = "",
    lastModeAttr = "",
    cursorHidden = false,
    hideCursorOnFullscreen = false,
    lastMouse = null;
  const glr = window.FrozenRenderer
    ? window.FrozenRenderer.create(cvs, () => {
      dirty = true;
      render();
    })
    : null;
  if (!glr) {
    $("loading").textContent = "WebGL is required to run Frozen Fruits.";
    return;
  }
  cvs.width = 640;
  cvs.height = 480;
  let renderBufView = null;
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
  const heldKeys = new Set(), touchPointers = new Map();
  let core,
    atlas,
    bg,
    skull,
    namescreen = null,
    activeGame = 1,
    atlases = {},
    textureSets = {},
    vectorSources = null,
    vectorScale = 0,
    vectorTargetScale = 0,
    vectorTimer = 0,
    vectorJob = 0,
    texScale = 1,
    levelBanks = {},
    mode = "main",
    submenuParent = "main",
    selection = 0,
    keys = 0,
    touch = 0,
    pad = 0,
    padSteer = 0,
    padThrustHeld = false,
    activePadIndex = -1,
    gamepadConnected = false,
    vibrationsAvailable = false,
    rumbleUntil = 0,
    rumblePriority = 0,
    rumbleHistory = [],
    last = performance.now(),
    accum = 0,
    renderAlpha = 1,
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
      vibrations: true,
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
  settings.vibrations = savedSettings.vibrations === undefined
    ? true
    : Boolean(savedSettings.vibrations);
  delete settings.stretch;
  const WASM_SAVE_MAGIC = [0x46, 0x46, 0x57, 0x31]; // "FFW1" in Slot 5
  function persistProgress(g = activeGame) {
    if (g === activeGame) progressByGame[g] = progress;
    store(saveKeys[g], progressByGame[g]);
  }
  function applyGameProgress(g, next) {
    const clean = normalized(next);
    progressByGame[g] = clean;
    store(saveKeys[g], clean);
    if (g === activeGame) {
      progress = clean;
      if (core) {
        new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(
          progress,
        );
      }
    }
  }
  function resetProgress() {
    const title = activeGame === 2 ? "Frozen Fruits 2" : "Frozen Fruits";
    if (
      !confirm(
        "Reset current progress for " + title +
          "? Export a save game first if needed.",
      )
    ) return;
    applyGameProgress(activeGame, null);
    render();
  }
  function save() {
    if (!core || core.get_practice()) return;
    progress = [...new Uint8Array(core.memory.buffer, core.save_buffer(), 35)];
    persistProgress();
  }
  // Keep the 175-byte original file format: Slot 1 = FF1, Slot 2 = FF2,
  // and "FFW1" magic in Slot 5 (clamped to empty by the original game).
  function encodeSave() {
    progressByGame[activeGame] = progress;
    const out = new Uint8Array(175).fill(1);
    for (let i = 0; i < 35; i++) {
      out[i] = progressByGame[1][i] ? 0 : 1;
      out[35 + i] = progressByGame[2][i] ? 0 : 1;
    }
    for (let i = 0; i < WASM_SAVE_MAGIC.length; i++) {
      out[140 + i] = WASM_SAVE_MAGIC[i];
    }
    return out;
  }
  function decodeSave(b) {
    if (
      b.length === 175 &&
      WASM_SAVE_MAGIC.every((m, i) => b[140 + i] === m)
    ) {
      if (b.subarray(0, 70).some((v) => v !== 0 && v !== 1)) {
        throw Error("Corrupted Frozen Fruits WASM savegame.dat.");
      }
      return {
        kind: "wasm",
        games: {
          1: Array.from(b.subarray(0, 35), (v) => 1 - v),
          2: Array.from(b.subarray(35, 70), (v) => 1 - v),
        },
      };
    }
    if (![35, 175].includes(b.length) || b.some((v) => v !== 0 && v !== 1)) {
      throw Error(
        "Expected the original 175-byte savegame.dat or a 35-byte record (0/1 completion flags).",
      );
    }
    const slots = Array.from(
      { length: b.length / 35 },
      (_, i) => Array.from(b.subarray(i * 35, i * 35 + 35), (v) => 1 - v),
    );
    return { kind: "og", slots };
  }
  function mergeSlots(slots) {
    return Array.from({ length: 35 }, (_, i) => slots.some((s) => s[i]) ? 1 : 0);
  }
  const STAR_POINTS =
    "14,1.9 17.3,10.0 26.0,10.6 19.3,16.2 21.4,24.7 14,20.1 6.6,24.7 8.7,16.2 2.0,10.6 10.7,10.0";
  let saveModalOpen = false,
    saveModalSlots = [],
    saveModalGame = 1,
    saveModalFocus = 1,
    saveModalSlotButtons = [];
  function assetUrl(name) {
    if (assets.config.embedded && name in assets.config.embedded) {
      return "data:image/png;base64," + assets.config.embedded[name];
    }
    return assets.has(name) ? assets.path(name) : "";
  }
  function buildStarsGrid(slot) {
    const grid = document.createElement("div");
    grid.className = "save-stars-grid";
    const ns = "http://www.w3.org/2000/svg";
    for (let i = 0; i < 35; i++) {
      const done = Boolean(slot[i]);
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 28 28");
      svg.setAttribute("class", "save-star " + (done ? "done" : "todo"));
      svg.setAttribute("aria-hidden", "true");
      const poly = document.createElementNS(ns, "polygon");
      poly.setAttribute("points", STAR_POINTS);
      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", "14");
      txt.setAttribute("y", "15.4");
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("dominant-baseline", "central");
      txt.setAttribute("font-size", i >= 9 ? "8.8" : "9.6");
      txt.setAttribute("font-family", "system-ui, sans-serif");
      txt.textContent = String(i + 1);
      svg.appendChild(poly);
      svg.appendChild(txt);
      grid.appendChild(svg);
    }
    return grid;
  }
  function saveModalFocusEl() {
    if (saveModalFocus === 0) {
      return saveModalGame === 2 ? $("save-game-2") : $("save-game-1");
    }
    if (saveModalFocus >= 1 && saveModalFocus <= saveModalSlotButtons.length) {
      return saveModalSlotButtons[saveModalFocus - 1];
    }
    if (saveModalFocus === saveModalSlotButtons.length + 1) {
      return $("save-merge-btn");
    }
    return $("save-cancel-btn");
  }
  function syncSaveModalFocus() {
    const modal = $("save-modal");
    for (const el of modal.querySelectorAll(".is-focused")) {
      el.classList.remove("is-focused");
    }
    const target = saveModalFocusEl();
    if (target) {
      target.classList.add("is-focused");
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    }
  }
  function setSaveModalGame(g, playBleep = true) {
    const next = g === 2 ? 2 : 1;
    const changed = next !== saveModalGame;
    saveModalGame = next;
    for (const num of [1, 2]) {
      const btn = $("save-game-" + num);
      const on = saveModalGame === num;
      btn.classList.toggle("selected", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    }
    const existing = tally(progressByGame[saveModalGame]);
    const warn = $("save-modal-warn");
    if (existing > 0) {
      const title = saveModalGame === 2 ? "Frozen Fruits 2" : "Frozen Fruits";
      warn.textContent =
        `Importing will replace ${existing}/35 existing levels in ${title}.`;
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }
    if (changed && playBleep) playSound("bleep1.wav");
  }
  function moveSaveModalFocus(delta) {
    const total = saveModalSlotButtons.length + 3;
    saveModalFocus = (saveModalFocus + delta + total) % total;
    playSound("bleep1.wav");
    syncSaveModalFocus();
  }
  function closeSaveModal(playBleep = true) {
    if (!saveModalOpen) return;
    saveModalOpen = false;
    saveModalSlots = [];
    saveModalSlotButtons = [];
    $("save-modal").hidden = true;
    if (playBleep) playSound("bleep1.wav");
    cvs.focus({ preventScroll: true });
  }
  function commitSaveModal(nextProgress) {
    playSound("bleep10.wav");
    applyGameProgress(saveModalGame, nextProgress);
    closeSaveModal(false);
    setMode("main", 0);
  }
  function activateSaveModalFocus() {
    if (saveModalFocus === 0) {
      setSaveModalGame(saveModalGame, false);
      playSound("bleep10.wav");
      saveModalFocus = 1;
      syncSaveModalFocus();
      return;
    }
    const el = saveModalFocusEl();
    if (el) el.click();
  }
  function openSaveModal(slots) {
    saveModalSlots = slots;
    saveModalSlotButtons = [];
    const icon1 = assetUrl("favicon.png"), icon2 = assetUrl("favicon2.png");
    if (icon1) $("save-game-icon-1").src = icon1;
    if (icon2) $("save-game-icon-2").src = icon2;
    $("save-game-status-1").textContent =
      `Current: ${tally(progressByGame[1])}/35`;
    $("save-game-status-2").textContent =
      `Current: ${tally(progressByGame[2])}/35`;
    const list = $("save-slots-list");
    list.textContent = "";
    let bestIdx = 0, bestCount = -1;
    slots.forEach((slot, idx) => {
      const count = tally(slot);
      if (count > bestCount) {
        bestCount = count;
        bestIdx = idx;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "save-slot-btn" + (count === 0 ? " empty" : "");
      btn.dataset.slot = String(idx);
      const head = document.createElement("div");
      head.className = "save-slot-head";
      const name = document.createElement("span");
      name.className = "save-slot-name";
      name.textContent = `Slot ${idx + 1}`;
      const badge = document.createElement("span");
      badge.className = "save-slot-count" + (count > 0 ? " has-stars" : "");
      badge.textContent = `${count} / 35`;
      head.appendChild(name);
      head.appendChild(badge);
      btn.appendChild(head);
      btn.appendChild(buildStarsGrid(slot));
      btn.addEventListener("click", () => commitSaveModal(slot));
      list.appendChild(btn);
      saveModalSlotButtons.push(btn);
    });
    const merged = mergeSlots(slots);
    const mergedCount = tally(merged);
    const mergeBtn = document.createElement("button");
    mergeBtn.type = "button";
    mergeBtn.id = "save-merge-btn";
    mergeBtn.className = "save-merge-btn";
    const mHead = document.createElement("div");
    mHead.className = "save-slot-head";
    const mName = document.createElement("span");
    mName.className = "save-slot-name";
    mName.textContent = "Merge All Slots";
    const mBadge = document.createElement("span");
    mBadge.className = "save-slot-count has-stars";
    mBadge.textContent = `${mergedCount} / 35`;
    mHead.appendChild(mName);
    mHead.appendChild(mBadge);
    mergeBtn.appendChild(mHead);
    mergeBtn.appendChild(buildStarsGrid(merged));
    mergeBtn.onclick = () => commitSaveModal(merged);
    list.appendChild(mergeBtn);
    saveModalOpen = true;
    setSaveModalGame(activeGame, false);
    saveModalFocus = bestIdx + 1;
    $("save-modal").hidden = false;
    syncSaveModalFocus();
  }
  $("save-game-1").onclick = () => {
    saveModalFocus = 0;
    setSaveModalGame(1, true);
    syncSaveModalFocus();
  };
  $("save-game-2").onclick = () => {
    saveModalFocus = 0;
    setSaveModalGame(2, true);
    syncSaveModalFocus();
  };
  $("save-cancel-btn").onclick = () => closeSaveModal(true);
  $("save-modal-close").onclick = () => closeSaveModal(true);
  $("save-modal").addEventListener("click", (e) => {
    if (e.target === $("save-modal")) closeSaveModal(true);
  });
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
      const decoded = decodeSave(new Uint8Array(await file.arrayBuffer()));
      if (decoded.kind === "wasm") {
        if (
          (tally(progressByGame[1]) || tally(progressByGame[2])) &&
          !confirm(
            "Replace current progress for Frozen Fruits 1 and 2 with this savegame.dat?",
          )
        ) return;
        applyGameProgress(1, decoded.games[1]);
        applyGameProgress(2, decoded.games[2]);
        setMode("main", 0);
        return;
      }
      const nonEmpty = decoded.slots.filter((s) => tally(s) > 0);
      if (nonEmpty.length > 1) {
        openSaveModal(decoded.slots);
        return;
      }
      const next = nonEmpty[0] || normalized(null);
      if (
        tally(progress) &&
        !confirm("Replace current progress with this savegame.dat?")
      ) return;
      applyGameProgress(activeGame, next);
      setMode("main", 0);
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
  const isStandalone = navigator.standalone === true ||
    (typeof matchMedia === "function" &&
      matchMedia("(display-mode: standalone)").matches);
  const isTV =
    /web0s|webos|smarttv|tizen|netcast|viera|bravia|hbbtv|googletv|appletv|aft[a-z]/i
      .test(navigator.userAgent) ||
    typeof window.webOSSystem !== "undefined" ||
    typeof window.PalmSystem !== "undefined";
  // Controls side panel: collapsible, remembers its state, and picks the tab
  // for the detected input device until the player chooses one themselves.
  const controlsKey = "frozen-fruits-wasm-controls-panel-v1",
    controlsPanel = $("controls-panel"),
    controlsToggle = $("controls-toggle"),
    controlsTabs = [...document.querySelectorAll(".controls-tab")];
  let controlsTabChosen = false;
  function setControlsOpen(open, remember) {
    if (!controlsPanel) return;
    controlsPanel.hidden = !open;
    document.body.classList.toggle("controls-open", open);
    controlsToggle?.setAttribute("aria-expanded", String(open));
    if (remember) store(controlsKey, { open });
    dirty = true;
  }
  function selectControlsTab(scheme) {
    for (const tab of controlsTabs) {
      const on = tab.dataset.scheme === scheme;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      const pane = $(tab.getAttribute("aria-controls"));
      if (pane) pane.hidden = !on;
    }
  }
  const coarseOnly = typeof matchMedia === "function" &&
    matchMedia("(any-pointer: coarse)").matches &&
    !matchMedia("(any-pointer: fine)").matches;
  selectControlsTab(isTV ? "tv" : coarseOnly ? "touch" : "keyboard");
  for (const tab of controlsTabs) {
    tab.addEventListener("click", () => {
      controlsTabChosen = true;
      selectControlsTab(tab.dataset.scheme);
      cvs?.focus({ preventScroll: true });
    });
  }
  controlsToggle?.addEventListener("click", () => {
    setControlsOpen(controlsPanel?.hidden ?? false, true);
    cvs?.focus({ preventScroll: true });
  });
  $("controls-close")?.addEventListener("click", () => {
    setControlsOpen(false, true);
    cvs?.focus({ preventScroll: true });
  });
  setControlsOpen(read(controlsKey, null)?.open ?? innerWidth >= 900, false);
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
  function playSound(n, vol = 1, pitchOffset = 0, pan = 0) {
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
        g = ac.createGain(),
        panner = pan && typeof ac.createStereoPanner === "function"
          ? ac.createStereoPanner()
          : null;
      s.buffer = b;
      if (pitchOffset) s.playbackRate.value = 1 + pitchOffset / b.sampleRate;
      g.gain.value = vol * (settings.sound / 100);
      s.connect(g);
      if (panner) {
        panner.pan.value = pan;
        g.connect(panner);
        panner.connect(ac.destination);
      } else {
        g.connect(ac.destination);
      }
      s.onended = () => {
        s.disconnect();
        g.disconnect();
        panner?.disconnect();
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
  function tile(t, x, y) {
    if (t < 0 || t >= 196) return;
    glr.quad(
      "atlas",
      Math.round(x),
      Math.round(y),
      33,
      30,
      (t % 14) * 33,
      Math.floor(t / 14) * 30,
      33,
      30,
    );
  }
  // Bitmap font from the original atlas (402320, 402520). The original M/W
  // extensions overlap the next glyph by five pixels; backgrounds use B/C/D.
  const glyphs = "abcdefghijklmnopqrstuvwxyz0123456789-.,%()MWBCDST";
  function glyph(ch, x, y) {
    let i = glyphs.indexOf(ch);
    if (i < 0) return;
    glr.quad(
      "atlas",
      Math.round(x),
      Math.round(y),
      10,
      14,
      (i < 46 ? i : i - 46) * 10,
      i < 46 ? 420 : 434,
      10,
      14,
    );
  }
  function label(str, x, y, style = 0, advance = 10) {
    let bar = ["", "B", "C", "D"][style] || "";
    if (bar) glyph(bar, x - 10, y);
    for (let ch of str) {
      if (bar) glyph(bar, x, y);
      glyph(ch, x, y);
      x += advance;
      if (ch === "m" || ch === "w") {
        if (bar) glyph(bar, x, y);
        glyph(ch.toUpperCase(), x, y);
        x += 5;
      }
    }
    if (bar) glyph(bar, x, y);
    return x;
  }
  // These are the exact alternating RGB colors from original tile 122 and
  // font tiles B/C/D. They are textures, not UI content: repeat at 1 backing
  // pixel per stripe (the default display resolution) regardless of Scale.
  const stripeColors = [["#001031", "#000810"], ["#31217b", "#21185a"], [
    "#395a18",
    "#394a21",
  ], ["#943100", "#842900"]];
  function striped(x, y, w, h, style = 0, border = false) {
    const pair = stripeColors[style];
    glr.stripedRect(x, y, w, h, pair[0], pair[1], border);
  }
  function panel(x, y, cols, rows) {
    striped(x, y, cols * 33, rows * 30, 0, true);
  }
  function plusGlyph(x, y) {
    glyph("-", x, y);
    glr.rect(Math.round(x) + 4, Math.round(y) + 3, 2, 6, "#ef7300");
  }
  function row(
    str,
    x,
    y,
    index,
    style = 0,
    value = "",
    valueX = 0,
    width = 210,
    adjust = false,
  ) {
    const selected = selection === index,
      st = selected ? 1 : style;
    // A single strip fills the entire row, including the gap before its value.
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
      const right = x - 10 + width,
        minus = right - 101,
        plus = right - 19;
      glyph("-", minus, y);
      label(value, minus + 15 + (60 - value.length * 10) / 2, y);
      plusGlyph(plus, y);
      r.minusX = minus + hitOffset;
      r.plusX = plus + hitOffset;
      r.split = minus + 13 + hitOffset;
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
  function drawPanelUI(w, h, x, y, dw, dh, draw) {
    glr.presentFbo();
    glr.setView(x, y, dw / w, dh / h);
    try {
      draw();
    } finally {
      glr.setView(0, 0, 1, 1);
    }
  }
  // Original 402dd0 and 408024-408142: start on tile 137, pause 3.5s, then sweep
  // one diagonal per frame (60 Hz) cycling tiles 123..125, 135..137.
  function ensureMenuBg(cols, rows) {
    if (bgCols === cols && bgRows === rows && bgGrid) return;
    bgCols = cols;
    bgRows = rows;
    if (!bgGrid || bgGrid.length !== cols * rows) {
      bgGrid = new Uint16Array(cols * rows).fill(bgBaseTile);
    }
    bgWaveX = clamp(bgWaveX, 0, cols - 1);
    bgWaveY = clamp(bgWaveY, 0, rows - 1);
  }
  function resetMenuBg() {
    bgBaseTile = 137;
    bgWaveTile = 123;
    bgWaveX = 0;
    bgWaveY = 0;
    bgWaveWait = 3.5;
    bgWaveAccum = 0;
    if (bgGrid) bgGrid.fill(137);
    dirty = true;
  }
  function updateMenuBg(dt) {
    if (!atlas || !bgGrid) return false;
    if (bgWaveWait > 0) {
      if (mode === "quit") return false;
      bgWaveWait -= dt;
      if (bgWaveWait > 0) return false;
      bgWaveAccum = -bgWaveWait;
      bgWaveWait = 0;
      bgWaveX = 0;
      bgWaveY = 0;
    } else bgWaveAccum += dt;
    let changed = false;
    while (bgWaveAccum >= 1 / 60 && bgWaveWait <= 0) {
      bgWaveAccum -= 1 / 60;
      for (let x = bgWaveX, y = bgWaveY; x >= 0 && y < bgRows; x--, y++) {
        const i = y * bgCols + x;
        if (bgGrid[i] !== bgWaveTile) {
          bgGrid[i] = bgWaveTile;
          changed = true;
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
    return changed;
  }
  // Original 4021d0: logo moves horizontally at 2*dt (dt = elapsedMs/15) between
  // 15 and 320, and vertically with exponential bounce between 10 and 65.
  function updateLogo(dt) {
    logoAccum += dt;
    const step = 1000 / 15 / 60;
    let changed = false;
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
      changed = true;
    }
    return changed;
  }
  function mainBackground() {
    const h = Math.min(60, Math.floor(logicalH * .17)),
      bgH = Math.max(1, logicalH - h);
    ensureMenuBg(
      Math.max(1, Math.ceil(logicalW / 33)),
      Math.max(1, Math.ceil((bgH + 1) / 30)),
    );
    glr.setView(0, 0, 1, 1);
    glr.setClip(0, 0, logicalW, logicalH);
    for (let y = 0; y < bgRows; y++) {
      for (let x = 0; x < bgCols; x++) {
        tile(bgGrid[y * bgCols + x], x * 33, y * 30);
      }
    }
    glr.clearClip();
    glr.presentFbo();
    glr.setClip(0, bgH, logicalW, h);
    glr.setView(0, bgH, logicalW / 640, h / 60);
    for (let x = 0; x < 20; x++) {
      tile(154 + x, x * 33, 0);
      tile(174 + x, x * 33, 30);
    }
    glr.setView(0, 0, 1, 1);
    glr.clearClip();
    return h;
  }
  function isTitleMode(m = mode) {
    return ["main", "saves", "instructions", "quit"].includes(m) ||
      (m === "sound" && submenuParent === "main");
  }
  function mainMenu() {
    panel(0, 0, 7, 7);
    row("start game", 19, 8, 0, 0, "(" + tally(progress) + ")", 136);
    row(
      activeGame === 2 ? "switch to fruits 1" : "switch to fruits 2",
      19,
      28,
      1,
    );
    row("manage saves", 19, 48, 2);
    row("gamespeed", 19, 68, 3, 0, "(" + settings.speed + ")", 0, 210, true);
    row("scale", 19, 88, 4, 0, "(" + settings.scale + "%)", 0, 210, true);
    row("sound options", 19, 108, 5);
    const tv = "(" + settings.textures + ")";
    row("textures", 19, 128, 6, 0, tv, 109 + (100 - tv.length * 10) / 2);
    vibrationRow(19, 148);
    row("instructions", 19, 168, 8);
    row("quit game", 19, 188, 9);
  }
  function vibrationRow(x, y) {
    if (vibrationsAvailable) {
      const value = settings.vibrations ? "(on)" : "(off)";
      row("vibrations", x, y, 7, 0, value, x + 90 + (100 - value.length * 10) / 2);
    } else {
      row("vibrations", x, y, 7);
      // Eleven glyphs fit in the remaining 100 pixels with a nine-pixel advance.
      label("unavailable", x + 100, y, 0, 9);
    }
  }
  function savesMenu() {
    panel(0, 0, 7, 7);
    label("manage saves", 19, 14);
    label("------------", 19, 30);
    row("import save", 19, 58, 0);
    row("export save", 19, 78, 1);
    row("reset progress", 19, 98, 2);
    row("back", 19, 138, 3);
  }
  function soundMenuMain() {
    panel(0, 0, 7, 7);
    label("sound options", 19, 14);
    label("-------------", 19, 30);
    row("music", 19, 58, 0, 0, "(" + settings.music + "%)", 0, 210, true);
    row("sound", 19, 78, 1, 0, "(" + settings.sound + "%)", 0, 210, true);
    row("skip music", 19, 98, 2);
    row("back", 19, 138, 3);
  }
  function soundMenuPause() {
    const x = Math.round((logicalW - 231) / 2),
      y = Math.round((logicalH - 180) / 2),
      xx = x + 20;
    panel(x, y, 7, 6);
    label("sound options", xx, y + 14);
    label("-------------", xx, y + 30);
    row("music", xx, y + 54, 0, 0, "(" + settings.music + "%)", 0, 210, true);
    row("sound", xx, y + 74, 1, 0, "(" + settings.sound + "%)", 0, 210, true);
    row("skip music", xx, y + 94, 2);
    row("back", xx, y + 134, 3);
  }
  // Scale every element, but reflow the composition rather than cropping a
  // scaled 640x480 screenshot. Fit only when the available area is too small.
  // The native 640x480 arrangement is unchanged at 100 percent.
  function responsiveMainMenu(footer, drawPanel = mainMenu) {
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
    drawPanelUI(231, 210, x, y, pw, ph, drawPanel);
    mapHitRows(x, y, pw / 231, ph / 210);
    const cx0 = x + pw + gap, cy0 = y + Math.round((ph - ch) / 2);
    const offset = 150 - ((30 + titleAge * (1000 / 15) * .5) % 450);
    const creditLines = [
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
    ];
    glr.setView(cx0, cy0, cw / 165, ch / 150);
    glr.setClip(0, 0, 165, 150);
    glr.quad("skull", 0, 0, 165, 150, 0, 0, 165, 150);
    for (const [str, tx, ty] of creditLines) {
      let cy = Math.round(ty + offset);
      if (cy > 153 && cy < 288) label(str, tx - 396, cy - 150);
    }
    glr.clearClip();
    glr.setView(0, 0, 1, 1);
    const lf = Math.min(1, (logicalW - 30) / 296, header / 110),
      lw = Math.round(296 * lf),
      lh = Math.round(53 * lf),
      phase = (logoX - 15) / 305;
    const lx = Math.round(15 + Math.max(0, logicalW - lw - 39) * phase),
      ly = Math.round(logoY * lf);
    glr.quad("atlas", lx, ly, lw, lh, 0, 270, 296, 53);
    label(activeGame === 2 ? "v2.0" : "v1.4", 10, logicalH - footer - 20);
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
      tile(21 + i, 175 + 40 * i, 70);
      tile(15 + i, 50 + 40 * i, 136);
      tile(28 + i, 200 + 40 * i, 216);
    }
    tile(14, 340, 162);
    tile(56, 436, 260);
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
      glyph("B", 8 + i * 10, 10);
      glyph("B", 8 + i * 10, 12);
    }
    glr.quad("atlas", 10, 10, 20, 14, 10, 434, 20, 14);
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
  function updateCamera(dt, alpha = 1) {
    const x = core.get_render_x(alpha),
      y = core.get_render_y(alpha),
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
    let room = core.get_room();
    const snap = settings.textures === "original" ? 1 : 0;
    const cx = snap ? Math.round(cameraX) : cameraX,
      cy = snap ? Math.round(cameraY) : cameraY;
    core.build_render_list(renderAlpha, snap);
    const bgN = core.render_bg_count();
    const atN = core.render_atlas_count();
    glr.setView(worldMargin, worldMarginY, 1, 1);
    glr.setClip(0, 0, viewW, viewH);
    glr.setView(worldMargin - cx, worldMarginY - cy, 1, 1);
    glr.drawWasmQuads("bg", renderBufView, bgN);
    glr.drawWasmQuads("atlas", renderBufView.subarray(bgN * 8), atN);
    if (core.get_status() === 2) {
      let t = clamp(130 - core.get_delay() * (1000 / 15), 0, 130);
      for (let i = 0; i < 8; i++) {
        let a = i * .8 + t * .04;
        tile(
          87 + Math.floor(t * .2) % 8,
          core.get_win_x() - 20 - Math.sin(a) * t,
          core.get_win_y() - 18 + Math.cos(a) * t,
        );
      }
    }
    glr.setView(worldMargin, worldMarginY, 1, 1);
    if (room <= 4) hud();
    if (activeGame === 2 && namescreen && room >= 5 && room <= 39) {
      const creator = FF2_CREATORS[room - 5];
      if (creator !== undefined) {
        glr.quad(
          "namescreen",
          viewW - 300,
          viewH - 20,
          290,
          17,
          0,
          creator * 17,
          290,
          17,
        );
      }
    }
    if (mode === "game" && core.get_waiting()) {
      let bob = 3 -
        12 * Math.abs((titleAge * (1000 / 15) * .5 / 12) % 1 - .5);
      let px = clamp(Math.round(core.get_x() - cx - 73), 0, viewW - 162),
        py = clamp(Math.round(core.get_y() - cy - 39 + bob), 0, viewH - 28);
      glr.quad("atlas", px, py, 162, 28, 165, 240, 162, 28);
    }
    glr.clearClip();
    glr.setView(0, 0, 1, 1);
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
      0,
      210,
      true,
    );
    row(
      "scale",
      xx,
      yy + 20 * j++,
      4,
      0,
      "(" + settings.scale + "%)",
      0,
      210,
      true,
    );
    row("sound options", xx, yy + 20 * j++, 5);
    const tv = "(" + settings.textures + ")";
    row(
      "textures",
      xx,
      yy + 20 * j++,
      6,
      0,
      tv,
      xx + 90 + (100 - tv.length * 10) / 2,
    );
    vibrationRow(xx, yy + 20 * j++);
    row("back to main menu", xx, yy + 20 * j++, 8);
  }
  function nativeFullscreenEl() {
    return document.fullscreenElement || document.webkitFullscreenElement ||
      null;
  }
  function fullscreenEl() {
    return nativeFullscreenEl() ||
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
    const v = !isTitleMode(mode)
      ? (r > 4 ? String(r - 4) : "hub" + r)
      : "main";
    if ($("practice").value !== v) $("practice").value = v;
  }
  function render() {
    if (!core) return;
    dirty = false;
    syncPractice();
    hitRows = [];
    const dpr = window.devicePixelRatio || 1,
      bw = Math.max(1, Math.round(stageW * dpr)),
      bh = Math.max(1, Math.round(stageH * dpr));
    if (settings.textures === "vector") {
      if (!textureSets.vector) ensureVectorReady();
      else if (vectorScale < desiredVectorScale()) scheduleVectorRefresh();
    }
    if (!glr.beginFrame(bw, bh, logicalW, logicalH, settings.textures === "original")) {
      return;
    }
    if (isTitleMode(mode)) {
      const footer = mainBackground();
      if (mode === "instructions") {
        const f = Math.min(1, logicalW / 640, (logicalH - footer) / 420);
        hitOffset = Math.floor((logicalW - 640 * f) / 2);
        hitOffsetY = Math.floor((logicalH - footer - 420 * f) / 2);
        drawPanelUI(
          640,
          420,
          hitOffset,
          hitOffsetY,
          640 * f,
          420 * f,
          instructions,
        );
        hitRows = [{ index: 0, x: 0, y: 0, w: logicalW, h: logicalH }];
      } else if (mode === "main") {
        responsiveMainMenu(footer, mainMenu);
      } else if (mode === "saves") {
        responsiveMainMenu(footer, savesMenu);
      } else if (mode === "sound") {
        responsiveMainMenu(footer, soundMenuMain);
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
        drawPanelUI(297, 120, x, y, w, h, () => {
          panel(0, 0, 9, 4);
          label("game closed", 55, 30);
          row("start game", 55, 70, 0);
        });
        mapHitRows(x, y, w / 297, h / 120);
      }
    } else {
      hitOffset = worldMargin;
      hitOffsetY = worldMarginY;
      renderGame();
      if (mode === "pause" || mode === "death") {
        hitOffset = hitOffsetY = 0;
        drawPanelUI(logicalW, logicalH, 0, 0, logicalW, logicalH, pauseMenu);
      } else if (mode === "sound") {
        hitOffset = hitOffsetY = 0;
        drawPanelUI(
          logicalW,
          logicalH,
          0,
          0,
          logicalW,
          logicalH,
          soundMenuPause,
        );
      }
    }
    glr.endFrame();
    if (lastModeAttr !== mode) {
      lastModeAttr = mode;
      cvs.dataset.mode = mode;
      stage.dataset.mode = mode;
    }
    const aria = (activeGame === 2 ? "Frozen Fruits 2 " : "Frozen Fruits ") +
      mode +
      (mode === "game"
        ? "; room " + core.get_room() + ", stars " + core.get_stars() +
          (core.get_waiting() ? "; push Space or Shift to start" : "")
        : "");
    if (aria !== lastAria) {
      lastAria = aria;
      cvs.setAttribute("aria-label", aria);
    }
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
    if (ev & 8) {
      playSound("explosionbig.wav");
      rumble(280, 0.75, 0.55, 2, "death");
    } else if (ev & (256 | 512)) {
      rumble(65, 0.35, 0.45, 1, "block");
    }
    if (ev & 16) playSound(completionSound());
    if (ev & 64) playSound("woosh.wav");
    if (ev & 128) {
      playSound(
        "bouncesound.wav",
        10 ** (-10 / 20),
        core.get_bounce_pitch_offset(),
        core.get_bounce_pan(),
      );
    }
    if (ev & 32) {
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
    pollGamepad(dt);
    if (mode === "game") {
      accum += dt * speedFactor();
      while (accum >= 1 / 120 && mode === "game") {
        core.tick(keys | touch | pad, 1 / 120);
        consume();
        accum -= 1 / 120;
      }
      renderAlpha = clamp(accum * 120, 0, 1);
      updateCamera(dt, renderAlpha);
      dirty = true;
    } else {
      accum = 0;
      renderAlpha = 1;
      if (isTitleMode(mode)) {
        if (updateMenuBg(dt)) dirty = true;
        if (mode === "main" || mode === "saves" || mode === "sound") {
          updateLogo(dt);
          dirty = true;
        }
      }
      if (resetCamera || cameraResize) {
        updateCamera(dt);
        dirty = true;
      }
    }
    if (dirty) render();
    requestAnimationFrame(frame);
  }
  function clearTouches() {
    touchPointers.clear();
    touch = 0;
  }
  function setMode(m, s = 0) {
    if (!isTitleMode(mode) && isTitleMode(m)) resetMenuBg();
    mode = m;
    selection = s;
    keys = m === "game" ? keyboardMask() : 0;
    pad = m === "game" && padThrustHeld ? 4 : 0;
    if (m !== "game") setPadSteer(0);
    clearTouches();
    cvs.focus({ preventScroll: true });
    render();
  }
  function launch() {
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
  function skipMusic() {
    player().skip();
    if (settings.music > 0) {
      tryMusic();
      unlockAudio();
    }
    dirty = true;
  }
  function desiredVectorScale() {
    const dpr = window.devicePixelRatio || 1,
      bw = Math.max(1, Math.round(stageW * dpr)),
      bh = Math.max(1, Math.round(stageH * dpr)),
      maxS = clamp(Math.floor(glr.maxTextureSize / 463), 1, 8),
      needed = Math.ceil(Math.max(bw / logicalW, bh / logicalH));
    for (const tier of [1, 2, 4, 6, 8]) {
      if (tier >= needed) return Math.min(tier, maxS);
    }
    return maxS;
  }
  function rasterizeBg(s) {
    const bs = Math.min(s, clamp(Math.floor(glr.maxTextureSize / 396), 1, 8));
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
      namescreen: vectorSources.namescreen
        ? assets.rasterize(vectorSources.namescreen, initS)
        : null,
      scale: initS,
    };
    if (desired > initS) scheduleVectorRefresh(true, true);
  }
  function scheduleVectorRefresh(soon = false, resetDebounce = false) {
    if (!vectorSources || settings.textures !== "vector") return;
    const s = desiredVectorScale();
    if (textureSets.vector && vectorScale >= s && textureSets.vector.atlases[activeGame]) {
      return;
    }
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
            const newNameScreen = vectorSources.namescreen
              ? assets.rasterize(vectorSources.namescreen, s)
              : null;
            vectorScale = s;
            textureSets.vector = {
              atlases: {
                [g]: aActive,
                [other]: null,
              },
              bg: newBg,
              skull: newSkull,
              namescreen: newNameScreen,
              scale: s,
            };
            vectorTargetScale = 0;
            applyTextures();
            render();
          });
        });
      });
    }, soon ? 40 : 180);
  }
  // Original Frozen Fruits 2 level-to-creator index table (0x415288, rooms 5..39).
  const FF2_CREATORS = [
    8, 5, 0, 0, 12, 2, 5, 14, 8, 15, 4, 6, 0, 11, 5, 1, 3, 13, 5, 6, 2, 12, 0,
    6, 8, 2, 10, 4, 6, 9, 4, 15, 7, 6, 15,
  ];
  function keyNameScreen(image) {
    if (!image) return null;
    const w = image.naturalWidth || image.width || 290,
      h = image.naturalHeight || image.height || 272;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.drawImage(image, 0, 0, w, h);
    const id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 196 && d[i + 1] === 215 && d[i + 2] === 255) d[i + 3] = 0;
    }
    g.putImageData(id, 0, 0);
    return c;
  }
  function syncGPUTextures() {
    if (!glr || !atlas || !bg || !skull) return;
    const linear = settings.textures !== "original";
    glr.uploadTexture("atlas", atlas, 463, 449, linear);
    glr.uploadTexture("bg", bg, 396, 360, linear);
    glr.uploadTexture("skull", skull, 165, 150, linear);
    if (namescreen) {
      glr.uploadTexture(
        "namescreen",
        namescreen,
        290,
        272,
        settings.textures === "vector" && !!vectorSources?.namescreen,
      );
    }
  }
  function applyTextures() {
    if (settings.textures === "vector") {
      if (!textureSets.vector) ensureVectorReady();
      else if (vectorScale < desiredVectorScale()) scheduleVectorRefresh();
    } else {
      cancelVectorRefresh();
    }
    const pack = textureSets[settings.textures] || textureSets.original;
    if (!pack) return;
    texScale = pack.scale || 1;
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
    namescreen = pack.namescreen || textureSets.original?.namescreen || null;
    syncGPUTextures();
    dirty = true;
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
  function toggleVibrations() {
    if (!vibrationsAvailable) return;
    settings.vibrations = !settings.vibrations;
    playSound("bleep10.wav");
    updateSettings();
    render();
  }
  // Original menu sound handlers 40644b/406512, 406ff3/407014: BLEEP10 action, BLEEP1 navigation.
  function activate(i = selection) {
    unlockAudio();
    const selfBleep = (["main", "pause", "death"].includes(mode) &&
      (i === 3 || i === 4 || i === 6 || i === 7)) ||
      (mode === "sound" && (i === 0 || i === 1));
    if (!selfBleep) {
      playSound("bleep10.wav");
    }
    if (mode === "main") {
      if (i === 0) begin();
      else if (i === 1) {
        switchGame(activeGame === 2 ? 1 : 2);
        tryMusic();
      } else if (i === 2) setMode("saves", 0);
      else if (i === 3) changeSpeed(1);
      else if (i === 4) changeScale(1);
      else if (i === 5) {
        submenuParent = "main";
        setMode("sound", 0);
      } else if (i === 6) toggleTextures();
      else if (i === 7) toggleVibrations();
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
    if (mode === "saves") {
      if (i === 0) $("save-import").click();
      else if (i === 1) exportSave();
      else if (i === 2) resetProgress();
      else if (i === 3) setMode("main", 2);
      return;
    }
    if (mode === "sound") {
      if (i === 0) changeMusic(1);
      else if (i === 1) changeSound(1);
      else if (i === 2) skipMusic();
      else if (i === 3) setMode(submenuParent, 5);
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
      else if (i === 5) {
        submenuParent = mode;
        setMode("sound", 0);
      } else if (i === 6) toggleTextures();
      else if (i === 7) toggleVibrations();
      else if (i === 8) {
        save();
        setMode("main");
      }
    }
  }
  function moveSelection(d) {
    const low = mode === "death" ? 1 : 0,
      hi = mode === "main"
        ? 9
        : mode === "pause" || mode === "death"
        ? 8
        : mode === "saves"
        ? 3
        : mode === "sound"
        ? 3
        : 0;
    selection = low + (selection - low + d + hi - low + 1) % (hi - low + 1);
    playSound("bleep1.wav");
    dirty = true;
  }
  async function fullscreen() {
    const enterFallback = () => {
      if (!nativeFullscreenEl() && !stage.classList.contains("ios-fullscreen")) {
        stage.classList.add("ios-fullscreen");
        onFullscreenChange();
      }
    };
    const native = nativeFullscreenEl();
    if (native) {
      stage.classList.remove("ios-fullscreen");
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      } catch (e) {
        console.warn("Exit fullscreen failed:", e.message);
      }
      cvs.focus({ preventScroll: true });
      return;
    }
    if (stage.classList.contains("ios-fullscreen")) {
      stage.classList.remove("ios-fullscreen");
      onFullscreenChange();
      return;
    }
    if (isIOS && isStandalone) {
      enterFallback();
      return;
    }
    try {
      const canStd = typeof stage.requestFullscreen === "function" &&
        document.fullscreenEnabled !== false;
      const canWebkit = typeof stage.webkitRequestFullscreen === "function" &&
        document.webkitFullscreenEnabled !== false;
      if (canStd) {
        await stage.requestFullscreen();
        if (!nativeFullscreenEl()) enterFallback();
      } else if (canWebkit) {
        const res = stage.webkitRequestFullscreen();
        if (res && typeof res.then === "function") {
          await res;
          if (!nativeFullscreenEl()) enterFallback();
        } else {
          setTimeout(enterFallback, 200);
        }
      } else {
        enterFallback();
      }
    } catch (e) {
      console.warn("Fullscreen unavailable:", e.message);
      enterFallback();
    }
    cvs.focus({ preventScroll: true });
  }
  $("fullscreen").onclick = () => {
    unlockAudio();
    hideCursorOnFullscreen = false;
    fullscreen();
  };
  function setCursorHidden(hidden) {
    const next = Boolean(hidden && fullscreenEl());
    if (next === cursorHidden) return;
    cursorHidden = next;
    stage.classList.toggle("cursor-hidden", cursorHidden);
  }
  function hideFullscreenCursor() {
    if (fullscreenEl()) setCursorHidden(true);
  }
  function onFullscreenChange() {
    if (nativeFullscreenEl()) stage.classList.remove("ios-fullscreen");
    const fs = Boolean(fullscreenEl());
    $("fullscreen").textContent = fs ? "Exit fullscreen" : "Fullscreen";
    if (fs) {
      if (hideCursorOnFullscreen) setCursorHidden(true);
    } else {
      setCursorHidden(false);
    }
    hideCursorOnFullscreen = false;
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
  let dprMedia = null;
  function watchDPR() {
    if (dprMedia) dprMedia.onchange = null;
    if (typeof matchMedia !== "function") return;
    dprMedia = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMedia.onchange = () => {
      watchDPR();
      if (core) {
        resizeViewport();
        render();
      }
    };
  }
  watchDPR();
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
    syncGPUTextures();
    progress = progressByGame[g];
    dirty = true;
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
      if (isTitleMode(mode)) {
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
      core.tick(keys | touch | pad, 0);
    }
  }
  const PAD_DEADZONE = 0.35;
  const PAD_STICK_DEADZONE = 0.15;
  const PAD_REPEAT_DELAY = 0.35;
  const PAD_REPEAT_RATE = 0.11;
  const padPrev = {
    a: false,
    b: false,
    x: false,
    y: false,
    lb: false,
    rb: false,
    lt: false,
    rt: false,
    view: false,
    menu: false,
    up: false,
    down: false,
    left: false,
    right: false,
  };
  const padRepeat = {
    up: 0,
    down: 0,
    left: 0,
    right: 0,
    lb: 0,
    rb: 0,
    lt: 0,
    rt: 0,
  };
  function connectedGamepads() {
    if (typeof navigator.getGamepads !== "function") return [];
    try {
      const list = navigator.getGamepads();
      if (!list) return [];
      const out = [];
      for (let i = 0; i < list.length; i++) {
        const gp = list[i];
        if (gp && gp.connected) out.push(gp);
      }
      return out;
    } catch {
      return [];
    }
  }
  function gpBtn(gp, idx, thresh = 0.5) {
    const b = gp.buttons?.[idx];
    return !!(b && (b.pressed || b.value >= thresh));
  }
  function supportsDualRumble(actuator) {
    return typeof actuator?.playEffect === "function" &&
      actuator.effects?.includes("dual-rumble") !== false;
  }
  function padActuator(gp) {
    return [gp?.vibrationActuator, gp?.hapticActuators?.[0]].find((actuator) =>
      supportsDualRumble(actuator) || typeof actuator?.pulse === "function"
    );
  }
  function rumble(duration, strong, weak, priority = 1, kind = "block") {
    if (!settings.vibrations || !isFocused()) return;
    const now = performance.now();
    if (now < rumbleUntil && priority < rumblePriority) return;
    const pads = connectedGamepads();
    if (!pads.length) return;
    const active = pads.find((gp) => gp.index === activePadIndex);
    const act = padActuator(active) ||
      pads.map(padActuator).find((a) => a) || null;
    if (!act) return;
    rumbleUntil = now + duration;
    rumblePriority = priority;
    rumbleHistory.push({ kind, duration, strong, weak });
    if (rumbleHistory.length > 50) rumbleHistory.shift();
    try {
      if (supportsDualRumble(act)) {
        const p = act.playEffect("dual-rumble", {
          startDelay: 0,
          duration,
          strongMagnitude: strong,
          weakMagnitude: weak,
        });
        if (p && typeof p.catch === "function") p.catch(() => {});
      } else if (typeof act.pulse === "function") {
        const p = act.pulse(Math.max(strong, weak), duration);
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    } catch {}
  }
  function setPadMask(next) {
    if (next !== pad) {
      pad = next;
      syncStartInput();
    }
  }
  function stickAxis(v, dz = PAD_STICK_DEADZONE) {
    const a = Math.abs(v);
    if (a <= dz) return 0;
    return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
  }
  function setPadSteer(next) {
    if (next !== padSteer) {
      padSteer = next;
      core?.set_analog_steer?.(padSteer);
    }
  }
  function syncGamepadHint(connected) {
    if (connected === gamepadConnected) return;
    gamepadConnected = connected;
    $("ctab-pad")?.classList.toggle("live", connected);
    const note = $("controls-pad-note");
    if (note) note.hidden = connected;
    if (connected && !controlsTabChosen) selectControlsTab("pad");
  }
  function adjustMenuSetting(d) {
    if (["main", "pause", "death"].includes(mode)) {
      if (selection === 3) changeSpeed(d);
      else if (selection === 4) changeScale(d);
      else if (selection === 6) toggleTextures(d);
      else if (selection === 7) toggleVibrations();
    } else if (mode === "sound") {
      if (selection === 0) changeMusic(d);
      else if (selection === 1) changeSound(d);
    }
  }
  function stepPadRepeat(name, active, dt) {
    if (!active) {
      padRepeat[name] = 0;
      return false;
    }
    if (!padPrev[name]) {
      padRepeat[name] = PAD_REPEAT_DELAY;
      return true;
    }
    padRepeat[name] -= dt;
    if (padRepeat[name] <= 0) {
      padRepeat[name] = PAD_REPEAT_RATE;
      return true;
    }
    return false;
  }
  function pollGamepad(dt) {
    if (!core) return;
    const pads = connectedGamepads();
    syncGamepadHint(pads.length > 0);
    const available = pads.some(padActuator);
    if (available !== vibrationsAvailable) {
      vibrationsAvailable = available;
      dirty = true;
    }
    if (!pads.length || !isFocused()) {
      padThrustHeld = false;
      setPadMask(0);
      setPadSteer(0);
      for (const k in padRepeat) padRepeat[k] = 0;
      if (!pads.length) {
        activePadIndex = -1;
        for (const k in padPrev) padPrev[k] = false;
      }
      return;
    }
    let a = false,
      b = false,
      x = false,
      y = false,
      lb = false,
      rb = false,
      lt = false,
      rt = false,
      view = false,
      menu = false,
      up = false,
      down = false,
      left = false,
      right = false,
      dleft = false,
      dright = false,
      steer = 0;
    for (const gp of pads) {
      const ax0 = gp.axes?.[0] ?? 0,
        ax1 = gp.axes?.[1] ?? 0;
      const gsteer = stickAxis(ax0);
      const ga = gpBtn(gp, 0),
        gb = gpBtn(gp, 1),
        gx = gpBtn(gp, 2),
        gy = gpBtn(gp, 3),
        glb = gpBtn(gp, 4),
        grb = gpBtn(gp, 5),
        glt = gpBtn(gp, 6, 0.25),
        grt = gpBtn(gp, 7, 0.25),
        gview = gpBtn(gp, 8),
        gmenu = gpBtn(gp, 9),
        gup = gpBtn(gp, 12) || ax1 < -PAD_DEADZONE,
        gdown = gpBtn(gp, 13) || ax1 > PAD_DEADZONE,
        gdleft = gpBtn(gp, 14),
        gdright = gpBtn(gp, 15),
        gleft = gdleft || ax0 < -PAD_DEADZONE,
        gright = gdright || ax0 > PAD_DEADZONE;
      if (
        ga || gb || gx || gy || glb || grb || glt || grt || gview || gmenu ||
        gup || gdown || gleft || gright || gsteer !== 0
      ) {
        activePadIndex = gp.index;
      }
      a ||= ga;
      b ||= gb;
      x ||= gx;
      y ||= gy;
      lb ||= glb;
      rb ||= grb;
      lt ||= glt;
      rt ||= grt;
      view ||= gview;
      menu ||= gmenu;
      up ||= gup;
      down ||= gdown;
      left ||= gleft;
      right ||= gright;
      dleft ||= gdleft;
      dright ||= gdright;
      if (Math.abs(gsteer) > Math.abs(steer)) steer = gsteer;
    }
    padThrustHeld = a;
    const edge = (k, cur) => cur && !padPrev[k];
    const aEdge = edge("a", a),
      bEdge = edge("b", b),
      xEdge = edge("x", x),
      yEdge = edge("y", y),
      lbEdge = edge("lb", lb),
      rbEdge = edge("rb", rb),
      ltEdge = edge("lt", lt),
      rtEdge = edge("rt", rt),
      viewEdge = edge("view", view),
      menuEdge = edge("menu", menu);
    if (
      aEdge || bEdge || xEdge || yEdge || lbEdge || rbEdge || ltEdge ||
      rtEdge || viewEdge || menuEdge || edge("up", up) || edge("down", down) ||
      edge("left", left) || edge("right", right)
    ) {
      unlockAudio();
      hideFullscreenCursor();
    }
    if (viewEdge) {
      if (!fullscreenEl()) hideCursorOnFullscreen = true;
      fullscreen();
    }
    if (saveModalOpen) {
      setPadMask(0);
      setPadSteer(0);
      padRepeat.lb = padRepeat.rb = padRepeat.lt = padRepeat.rt = 0;
      if (stepPadRepeat("up", up, dt)) moveSaveModalFocus(-1);
      if (stepPadRepeat("down", down, dt)) moveSaveModalFocus(1);
      if (stepPadRepeat("left", left, dt) && saveModalFocus === 0) {
        setSaveModalGame(1, true);
        syncSaveModalFocus();
      }
      if (stepPadRepeat("right", right, dt) && saveModalFocus === 0) {
        setSaveModalGame(2, true);
        syncSaveModalFocus();
      }
      if (aEdge) activateSaveModalFocus();
      else if (bEdge || menuEdge) closeSaveModal(true);
    } else {
      if (xEdge || yEdge) toggleTextures(1);
      if (stepPadRepeat("lb", lb, dt)) changeSpeed(-1);
      if (stepPadRepeat("rb", rb, dt)) changeSpeed(1);
      if (stepPadRepeat("lt", lt, dt)) changeScale(-1);
      if (stepPadRepeat("rt", rt, dt)) changeScale(1);
      if (mode === "game") {
        if (menuEdge) {
          setPadMask(0);
          setPadSteer(0);
          pause();
        } else {
          setPadMask((dleft ? 1 : 0) | (dright ? 2 : 0) | (padThrustHeld ? 4 : 0));
          setPadSteer(steer);
        }
        padRepeat.up = padRepeat.down = padRepeat.left = padRepeat.right = 0;
      } else {
        setPadMask(0);
        setPadSteer(0);
        if (stepPadRepeat("up", up, dt)) moveSelection(-1);
        if (stepPadRepeat("down", down, dt)) moveSelection(1);
        if (stepPadRepeat("left", left, dt)) adjustMenuSetting(-1);
        if (stepPadRepeat("right", right, dt)) adjustMenuSetting(1);
        if (aEdge) activate();
        else if (bEdge || menuEdge) {
          if (mode === "pause") setMode("game");
          else if (mode === "saves") setMode("main", 2);
          else if (mode === "sound") setMode(submenuParent, 5);
          else if (mode === "instructions" || mode === "quit") {
            setMode("main");
            tryMusic();
          }
        }
      }
    }
    padPrev.a = a;
    padPrev.b = b;
    padPrev.x = x;
    padPrev.y = y;
    padPrev.lb = lb;
    padPrev.rb = rb;
    padPrev.lt = lt;
    padPrev.rt = rt;
    padPrev.view = view;
    padPrev.menu = menu;
    padPrev.up = up;
    padPrev.down = down;
    padPrev.left = left;
    padPrev.right = right;
  }
  addEventListener("gamepadconnected", (e) => {
    if (e.gamepad) activePadIndex = e.gamepad.index;
    syncGamepadHint(true);
  });
  addEventListener("gamepaddisconnected", () => {
    const pads = connectedGamepads();
    syncGamepadHint(pads.length > 0);
    if (!pads.length) {
      activePadIndex = -1;
      setPadMask(0);
      setPadSteer(0);
    }
  });
  const kmap = {
    ArrowLeft: 1,
    ArrowRight: 2,
    ArrowUp: 4,
    Numpad4: 1,
    Numpad6: 2,
    KeyA: 1,
    KeyD: 2,
    KeyW: 4,
    Space: 4,
    ShiftLeft: 4,
    ShiftRight: 4,
  };
  const keyFallback = {
    " ": "Space",
    Shift: "ShiftLeft",
    Enter: "Enter",
    Select: "Enter",
    Escape: "Escape",
    Esc: "Escape",
    GoBack: "GoBack",
    BrowserBack: "GoBack",
    XF86Back: "GoBack",
    Pause: "Pause",
    MediaPause: "Pause",
    MediaPlayPause: "MediaPlayPause",
    MediaPlay: "MediaPlay",
    MediaStop: "MediaStop",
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
    w: "KeyW",
  };
  const keyCodeFallback = {
    8: "Backspace",
    13: "Enter",
    16: "ShiftLeft",
    19: "Pause",
    27: "Escape",
    32: "Space",
    37: "ArrowLeft",
    38: "ArrowUp",
    39: "ArrowRight",
    40: "ArrowDown",
    46: "Delete",
    403: "ColorF0Red",
    404: "ColorF1Green",
    405: "ColorF2Yellow",
    406: "ColorF3Blue",
    413: "MediaStop",
    415: "MediaPlay",
    461: "GoBack",
    10009: "GoBack",
  };
  function eventCode(e) {
    if (e.code && e.code !== "Unidentified") return e.code;
    if (e.key && e.key !== "Unidentified") {
      const mapped = keyFallback[e.key] || keyFallback[e.key.toLowerCase()];
      if (mapped) return mapped;
    }
    return keyCodeFallback[e.keyCode || e.which] || "";
  }
  const isBackCode = (code) =>
    code === "Escape" || code === "GoBack" || code === "BrowserBack";
  const isPauseCode = (code) =>
    isBackCode(code) || code === "Pause" || code === "MediaPause" ||
    code === "MediaPlayPause" || code === "MediaStop" ||
    code === "ColorF0Red";
  function gameBit(code) {
    if (code in kmap) return kmap[code];
    if (isTV && (code === "Enter" || code === "MediaPlay")) return 4;
    return 0;
  }
  function keyboardMask() {
    let mask = 0;
    for (const code of heldKeys) mask |= gameBit(code);
    return mask;
  }
  addEventListener("keydown", (e) => {
    if (
      !core || e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLInputElement
    ) return;
    const code = eventCode(e), keyLower = e.key?.toLowerCase();
    const bit = gameBit(code);
    if (bit) heldKeys.add(code);
    unlockAudio();
    hideFullscreenCursor();
    if (saveModalOpen) {
      if (code === "ArrowUp" || code === "Numpad8") {
        e.preventDefault();
        moveSaveModalFocus(-1);
      } else if (code === "ArrowDown" || code === "Numpad2") {
        e.preventDefault();
        moveSaveModalFocus(1);
      } else if (
        (code === "ArrowLeft" || code === "ArrowRight") &&
        saveModalFocus === 0
      ) {
        e.preventDefault();
        setSaveModalGame(code === "ArrowRight" ? 2 : 1, true);
        syncSaveModalFocus();
      } else if ((code === "Enter" || code === "Space") && !e.repeat) {
        e.preventDefault();
        activateSaveModalFocus();
      } else if ((isBackCode(code) || code === "Backspace") && !e.repeat) {
        e.preventDefault();
        closeSaveModal(true);
      }
      return;
    }
    if ((code === "KeyF" || keyLower === "f") && !e.repeat) {
      e.preventDefault();
      if (!fullscreenEl()) hideCursorOnFullscreen = true;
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
      if (bit) {
        e.preventDefault();
        keys |= bit;
        if (bit === 4 && !e.repeat) syncStartInput();
      } else if (
        (isPauseCode(code) || (!isTV && code === "Enter")) && !e.repeat
      ) {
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
      adjustMenuSetting(code === "ArrowRight" ? 1 : -1);
    } else if ((code === "Space" || code === "Enter") && !e.repeat) {
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      activate();
    } else if (
      (isBackCode(code) || code === "Pause" || code === "MediaPause" ||
        code === "MediaPlayPause") &&
      !e.repeat
    ) {
      if (mode === "pause") {
        e.preventDefault();
        setMode("game");
      } else if (isBackCode(code) && mode === "saves") {
        e.preventDefault();
        setMode("main", 2);
      } else if (isBackCode(code) && mode === "sound") {
        e.preventDefault();
        setMode(submenuParent, 5);
      } else if (
        isBackCode(code) && (mode === "instructions" || mode === "quit")
      ) {
        e.preventDefault();
        setMode("main");
      }
    } else if (
      (code === "Delete" || code === "Backspace") && mode === "main" &&
      selection === 0
    ) {
      e.preventDefault();
      resetProgress();
    }
  });
  addEventListener("keyup", (e) => {
    const code = eventCode(e);
    const bit = gameBit(code);
    heldKeys.delete(code);
    if (bit) {
      keys = mode === "game" ? keyboardMask() : 0;
      if (bit === 4) syncStartInput();
    }
  });
  addEventListener("blur", () => {
    windowFocused = false;
    heldKeys.clear();
    keys = 0;
    pad = 0;
    setPadSteer(0);
    clearTouches();
    setCursorHidden(false);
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
  const isGamePointer = (e) => isTouch(e) || (isTV && e.button === 0);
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
      adjustMenuSetting(d);
    } else activate(h.index);
  }
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType && e.pointerType !== "mouse") return;
    // Browsers send synthetic mousemoves after layout changes (such as entering
    // fullscreen or hiding the cursor), where clientX/Y shift with the viewport
    // but the pointer has not moved on screen. Only real motion shows it again.
    const prev = lastMouse;
    lastMouse = { cx: e.clientX, cy: e.clientY, sx: e.screenX, sy: e.screenY };
    const moved = Boolean(e.movementX || e.movementY) || (prev !== null &&
      (e.clientX !== prev.cx || e.clientY !== prev.cy) &&
      (e.screenX !== prev.sx || e.screenY !== prev.sy));
    if (moved && cursorHidden) setCursorHidden(false);
  }, { capture: true, passive: true });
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
    if (isTouch(e) || cursorHidden) return;
    const p = canvasPoint(e), h = canvasHit(p);
    if (h && selection !== h.index) {
      selection = h.index;
      dirty = true;
    }
    cvs.style.cursor = h ? "pointer" : "default";
  });
  cvs.addEventListener("pointerdown", (e) => {
    if (!core) return;
    const finger = isTouch(e);
    if (mode === "game") {
      if (isGamePointer(e)) {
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
    if (!finger) cvs.focus({ preventScroll: true });
  });
  for (const name of ["touchstart", "touchmove"]) {
    stage.addEventListener(name, (e) => {
      if (saveModalOpen) return;
      e.preventDefault();
    }, { passive: false });
  }
  for (const name of ["contextmenu", "selectstart"]) {
    stage.addEventListener(name, (e) => {
      if (saveModalOpen) return;
      e.preventDefault();
    });
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    cvs.addEventListener(name, endTouch);
  }
  // Pause on visibility loss even if a touch is held; never leave stuck inputs.
  addEventListener("pagehide", clearTouches);
  try {
    let [w, a, a2, b, k, ns2, va, va2, vns2, vb, vk, hdPack] = await Promise.all([
      assets.get("game.wasm").then((b) => WebAssembly.instantiate(b, {})),
      img("tilemap.png"),
      img("tilemap2.png"),
      img("background.png"),
      img("skull.png"),
      assets.has("namescreen2.png")
        ? img("namescreen2.png")
        : Promise.resolve(null),
      img("tilemap.svg"),
      img("tilemap2.svg"),
      assets.has("namescreen2.svg")
        ? img("namescreen2.svg")
        : Promise.resolve(null),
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
    const origNameScreen = keyNameScreen(ns2);
    core = w.instance.exports;
    renderBufView = new Float32Array(
      core.memory.buffer,
      core.render_buffer(),
      1600 * 8,
    );
    const selectedGame = Number($("game-select").value) === 2 ? 2 : 1;
    if (selectedGame !== activeGame) {
      activeGame = selectedGame;
      settings.game = activeGame;
      progress = progressByGame[activeGame];
    }
    vectorSources = {
      atlases: { 1: va, 2: va2 },
      bg: vb,
      skull: vk,
      namescreen: vns2,
    };
    textureSets = {
      original: {
        atlases: { 1: a, 2: a2 },
        bg: b,
        skull: k,
        namescreen: origNameScreen,
        scale: 1,
      },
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
      get padMask() {
        return pad;
      },
      get padSteer() {
        return padSteer;
      },
      get gamepadConnected() {
        return gamepadConnected;
      },
      get cursorHidden() {
        return cursorHidden;
      },
      get rumbleHistory() {
        return rumbleHistory;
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
      get vibrations() {
        return settings.vibrations;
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
      get progressByGame() {
        return { 1: [...progressByGame[1]], 2: [...progressByGame[2]] };
      },
      get saveModalOpen() {
        return saveModalOpen;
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
      get renderer() {
        return glr.kind;
      },
      readPixels(x, y, w, h) {
        render();
        return glr.readPixels(x, y, w, h);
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
