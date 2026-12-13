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
  // Touch phones with a vibration motor (Android browsers; iOS Safari has no
  // Vibration API). Used for rumble only while no controller is connected.
  const phoneVibrate = typeof navigator.vibrate === "function" &&
    typeof matchMedia === "function" && matchMedia("(any-pointer: coarse)").matches;
  let core,
    editor = null,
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
    vibrationsAvailable = phoneVibrate,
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
  // Rumble matched to gameplay sounds (not enemy deaths), heaviest first: big thuds use
  // the strong (low) motor, light clicks and swishes the weak (high) one.
  const SOUND_RUMBLES = [
    { bit: 8, kind: "death", group: "death", duration: 280, strong: 0.75, weak: 0.55, priority: 2 },
    { bit: 16, kind: "complete", group: "complete", duration: 320, strong: 0.4, weak: 0.7, priority: 2 },
    { bit: 512, kind: "flush", group: "explosions", duration: 110, strong: 0.3, weak: 0.5, priority: 1 },
    { bit: 256, kind: "block", group: "explosions", duration: 80, strong: 0.55, weak: 0.65, priority: 1 },
    { bit: 64, kind: "teleport", group: "movement", duration: 120, strong: 0.15, weak: 0.5, priority: 1 },
    { bit: 1, kind: "switch", group: "movement", duration: 40, strong: 0.1, weak: 0.4, priority: 0 },
    { bit: 128, kind: "bounce", group: "movement", duration: 35, strong: 0.2, weak: 0.45, priority: 0, phone: false },
  ];
  // Menu groups of the effects above, each switched on or off on its own.
  const VIBRATION_GROUPS = ["death", "complete", "explosions", "movement"];
  const defaultVibrationGroups = () =>
    Object.fromEntries(VIBRATION_GROUPS.map((g) => [g, true]));
  // One strength for every effect, in percent of the defaults above; past
  // 100 it strengthens them until a motor runs at full power.
  const strengthLevel = (v) =>
    v !== null && v !== "" && Number.isFinite(Number(v))
      ? clamp(Math.round(Number(v) / 10) * 10, 10, 200)
      : 100;
  settings.vibrationStrength = strengthLevel(savedSettings.vibrationStrength);
  settings.vibrationGroups = Object.fromEntries(VIBRATION_GROUPS.map((g) => [
    g,
    savedSettings.vibrationGroups?.[g] !== false,
  ]));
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
  // Side panels (controls and debug share the same space; only one can be open).
  const controlsKey = "frozen-fruits-wasm-controls-panel-v1",
    controlsPanel = $("controls-panel"),
    controlsToggle = $("controls-toggle"),
    controlsTabs = [...document.querySelectorAll(".controls-tab")];
  let controlsTabChosen = false,
    debugOpen = false;
  function syncSidePanelLayout() {
    const open = !(controlsPanel?.hidden ?? true) || debugOpen;
    document.body.classList.toggle("side-panel-open", open);
    dirty = true;
  }
  function setControlsOpen(open, remember) {
    if (!controlsPanel) return;
    if (open && debugOpen) setDebugOpen(false);
    controlsPanel.hidden = !open;
    controlsToggle?.setAttribute("aria-expanded", String(open));
    if (remember) store(controlsKey, { open });
    syncSidePanelLayout();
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
  function setAudioHintHidden(hidden) {
    const el = $("audio-hint");
    if (!el) return;
    el.classList.toggle("is-hidden", hidden);
    el.setAttribute("aria-hidden", hidden ? "true" : "false");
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
          setAudioHintHidden(true);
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
            setAudioHintHidden(true);
            tryMusic();
            if (!bankAttempted && settings.music && mode !== "quit") {
              tryDefaultBank();
            }
          }
        }).catch(() => {});
      } else {
        setAudioHintHidden(true);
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
      setAudioHintHidden(false);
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
  const SUBMENU_ROWS = { sound: 6, vibration: 7 };
  const isSubmenu = (m) => m in SUBMENU_ROWS;
  function openSubmenu(m) {
    submenuParent = mode;
    setMode(m, 0);
  }
  function closeSubmenu() {
    setMode(submenuParent, SUBMENU_ROWS[mode]);
  }
  function isTitleMode(m = mode) {
    return ["main", "saves", "instructions", "quit"].includes(m) ||
      (isSubmenu(m) && submenuParent === "main");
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
    const tv = "(" + settings.textures + ")";
    row("textures", 19, 108, 5, 0, tv, 109 + (100 - tv.length * 10) / 2);
    row("sound options", 19, 128, 6);
    row("vibration options", 19, 148, 7);
    row("instructions", 19, 168, 8);
    row("quit game", 19, 188, 9);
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
  // Vibration options: master switch, one strength, a switch per group.
  const VIBRATION_RESET_ROW = 2 + VIBRATION_GROUPS.length;
  function vibrationMenu() {
    panel(0, 0, 7, 7);
    label("vibration options", 19, 14);
    label("-----------------", 19, 30);
    const onOff = (on) => on ? "(on)" : "(off)";
    const toggleRow = (str, y, index, value) =>
      row(str, 19, y, index, 0, value, 109 + (100 - value.length * 10) / 2);
    // "(none)" when neither a controller nor the phone can rumble; the bitmap font has no "/".
    toggleRow("all", 50, 0, vibrationsAvailable ? onOff(settings.vibrations) : "(none)");
    row("strength", 19, 70, 1, 0, "(" + settings.vibrationStrength + "%)", 0, 210, true);
    VIBRATION_GROUPS.forEach((g, i) =>
      toggleRow(g, 90 + 20 * i, i + 2, onOff(settings.vibrationGroups[g])));
    row("reset defaults", 19, 90 + 20 * VIBRATION_GROUPS.length, VIBRATION_RESET_ROW);
    row("back", 19, 110 + 20 * VIBRATION_GROUPS.length, VIBRATION_RESET_ROW + 1);
  }
  function vibrationMenuPause() {
    const f = Math.min(1, (logicalW - 24) / 231, (logicalH - 12) / 210),
      w = Math.round(231 * f),
      h = Math.round(210 * f),
      x = Math.round((logicalW - w) / 2),
      y = Math.round((logicalH - h) / 2);
    drawPanelUI(231, 210, x, y, w, h, vibrationMenu);
    mapHitRows(x, y, w / 231, h / 210);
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
    if (debugPrefs.hitboxes) drawHitboxes();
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
  // Debug overlay, in world coordinates. Yellow: the tiles the four primary
  // probes sample; cyan: the ball sprite; red: probe points and the box the
  // ball's centre must enter for an enemy to kill it.
  function outline(x, y, w, h, color) {
    glr.rect(x, y, w, 1, color);
    glr.rect(x, y + h - 1, w, 1, color);
    glr.rect(x, y, 1, h, color);
    glr.rect(x + w - 1, y, 1, h, color);
  }
  function drawHitboxes() {
    for (let i = 0; i < core.enemy_count(); i++) {
      if (core.enemy_tile(i) < 0) continue;
      outline(core.enemy_x(i) - 16.5, core.enemy_y(i) - 15, core.enemy_width(i), 30, "#ff4d4d");
    }
    if (core.get_status() !== 0) return;
    const bx = core.get_x(), by = core.get_y(),
      probes = [[bx - 8, by], [bx + 7, by + 1], [bx - 1, by + 8], [bx, by - 7]];
    for (const [px, py] of probes) {
      outline(Math.floor(px / 33) * 33, Math.floor(py / 30) * 30, 33, 30, "#ffe14d");
    }
    outline(bx - 10, by - 9, 20, 20, "#4de1ff");
    for (const [px, py] of probes) glr.rect(px - 1, py - 1, 3, 3, "#ff4d4d");
    glr.rect(bx - 1, by - 1, 3, 3, "#ffffff");
  }
  function canLeaveLevel() {
    return !!core && core.get_room() > 4;
  }
  function pauseMenu() {
    let dead = mode === "death",
      canLeave = canLeaveLevel(),
      rows = dead || !canLeave ? 6 : 7,
      x = Math.round((logicalW - 231) / 2),
      y = Math.round((logicalH - rows * 30) / 2);
    panel(x, y, 7, rows);
    let j = 0, xx = x + 20, yy = y + 16;
    if (!dead) row("continue game", xx, yy + 20 * j++, 0);
    row("restart level", xx, yy + 20 * j++, 1);
    if (canLeave) row("leave level", xx, yy + 20 * j++, 2);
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
    const tv = "(" + settings.textures + ")";
    row(
      "textures",
      xx,
      yy + 20 * j++,
      5,
      0,
      tv,
      xx + 90 + (100 - tv.length * 10) / 2,
    );
    row("sound options", xx, yy + 20 * j++, 6);
    row("vibration options", xx, yy + 20 * j++, 7);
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
  // Where the game is, in the Level menu's terms: "main", "hub1"-"hub4",
  // "1"-"35" or "custom".
  function levelValue() {
    const r = core.get_room();
    return !isTitleMode(mode)
      ? (r === 40 ? "custom" : r > 4 ? String(r - 4) : "hub" + r)
      : "main";
  }
  function syncPractice() {
    if (!core) return;
    const v = levelValue();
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
      } else if (mode === "vibration") {
        responsiveMainMenu(footer, vibrationMenu);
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
      } else if (mode === "vibration") {
        hitOffset = hitOffsetY = 0;
        vibrationMenuPause();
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
    if (ev & 8) playSound("explosionbig.wav");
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
    // One rumble per tick, from the heaviest sound that played in it.
    const hit = SOUND_RUMBLES.find((r) => ev & r.bit);
    if (hit) effectRumble(hit);
    if (core.get_saveflag()) save();
    if (core.get_death_ready() && mode === "game") setMode("death", 1);
    if ((ev & 1024) && mode === "game") returnToEditor("Room cleared!");
  }
  // Original 405f1d/40676d: displayed speed = 2*(55-delayMs).
  // Original 407e23: movement uses elapsedMs/delayMs. 15 ms is speed 80.
  // Keep fixed WASM ticks, and adjust elapsed simulation time, not physics.
  function speedFactor() {
    return 30 / (110 - settings.speed);
  }
  // Playtime: real time spent in a level (mode "game") while the page is
  // visible. Menus, pause and the death screen don't count. The all-time
  // total is stored every few seconds and when the page is hidden or closed.
  const playtimeKey = "frozen-fruits-wasm-playtime-v1";
  let sessionPlayMs = 0,
    totalPlayMs = Math.max(0, +read(playtimeKey, 0) || 0),
    playtimeLast = 0,
    playtimeStoredAt = 0,
    playtimeShown = "";
  function formatPlaytime(ms) {
    const s = Math.floor(ms / 1000),
      pad = (n) => String(n).padStart(2, "0");
    return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m ${pad(s % 60)}s`;
  }
  function storePlaytime() {
    store(playtimeKey, Math.round(totalPlayMs));
  }
  function trackPlaytime(t) {
    // Cap a single step so a stalled or throttled frame can't add minutes.
    const step = playtimeLast ? Math.min(1000, Math.max(0, t - playtimeLast)) : 0;
    playtimeLast = t;
    if (mode === "game" && !document.hidden) {
      sessionPlayMs += step;
      totalPlayMs += step;
      if (t - playtimeStoredAt >= 5000) {
        playtimeStoredAt = t;
        storePlaytime();
      }
    }
    const shown = formatPlaytime(sessionPlayMs) + "|" + formatPlaytime(totalPlayMs);
    if (shown !== playtimeShown) {
      playtimeShown = shown;
      $("playtime-session").textContent = formatPlaytime(sessionPlayMs);
      $("playtime-total").textContent = formatPlaytime(totalPlayMs);
    }
  }
  addEventListener("pagehide", storePlaytime);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) storePlaytime();
  });
  function frame(t) {
    countFrame(t);
    trackPlaytime(t);
    let dt = Math.max(0, Math.min(.1, (t - last) / 1000));
    last = t;
    titleAge += dt;
    if (!editor?.isOpen()) pollGamepad(dt);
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
        if (mode === "main" || mode === "saves" || isSubmenu(mode)) {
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
    syncDebug();
    syncRoute();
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
    queueRoute();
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
  // Play one effect of a group as it now feels; the strength row previews
  // a block break.
  const PREVIEW_KIND = {
    death: "death",
    complete: "complete",
    explosions: "block",
    movement: "teleport",
  };
  function previewVibration(group = "explosions") {
    effectRumble(SOUND_RUMBLES.find((e) => e.kind === PREVIEW_KIND[group]), 9);
  }
  function changeStrength(d) {
    const n = clamp(settings.vibrationStrength + d * 10, 10, 200);
    if (n === settings.vibrationStrength) return;
    settings.vibrationStrength = n;
    playSound("bleep10.wav");
    previewVibration();
    updateSettings();
    render();
  }
  function toggleVibrationGroup(g) {
    settings.vibrationGroups[g] = !settings.vibrationGroups[g];
    playSound("bleep10.wav");
    if (settings.vibrationGroups[g]) previewVibration(g);
    updateSettings();
    render();
  }
  function resetVibrations() {
    settings.vibrations = true;
    settings.vibrationStrength = 100;
    settings.vibrationGroups = defaultVibrationGroups();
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
      (i === 3 || i === 4 || i === 5)) ||
      (mode === "sound" && (i === 0 || i === 1)) ||
      (mode === "vibration" && i < VIBRATION_RESET_ROW);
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
      else if (i === 5) toggleTextures();
      else if (i === 6) openSubmenu("sound");
      else if (i === 7) openSubmenu("vibration");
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
      else if (i === 3) closeSubmenu();
      return;
    }
    if (mode === "vibration") {
      if (i === 0) toggleVibrations();
      else if (i === 1) changeStrength(1);
      else if (i < VIBRATION_RESET_ROW) toggleVibrationGroup(VIBRATION_GROUPS[i - 2]);
      else if (i === VIBRATION_RESET_ROW) resetVibrations();
      else closeSubmenu();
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
      } else if (i === 2 && canLeaveLevel()) {
        if (core.get_custom()) {
          returnToEditor();
          return;
        }
        core.leave_room();
        launch();
      } else if (i === 3) changeSpeed(1);
      else if (i === 4) changeScale(1);
      else if (i === 5) toggleTextures();
      else if (i === 6) openSubmenu("sound");
      else if (i === 7) openSubmenu("vibration");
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
        : mode === "vibration"
        ? VIBRATION_RESET_ROW + 1
        : 0;
    selection = low + (selection - low + d + hi - low + 1) % (hi - low + 1);
    if ((mode === "pause" || mode === "death") && selection === 2 && !canLeaveLevel()) {
      selection = d < 0 ? 1 : 3;
    }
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
  // Point the frontend (textures, progress, title) at game g without
  // touching the engine state.
  function useGameFrontend(g) {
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
    if ($("game-select").value !== String(g)) {
      $("game-select").value = String(g);
    }
  }
  function switchGame(nextGame) {
    const g = Number(nextGame) === 2 ? 2 : 1;
    if (!core || g === activeGame) return;
    save();
    useGameFrontend(g);
    new Uint8Array(core.memory.buffer, core.level_buffer(), 39 * 481).set(
      levelBanks[g],
    );
    new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(progress);
    core.new_game();
    setMode("main");
  }
  $("game-select").onchange = (e) => {
    routePush = true;
    unlockAudio();
    switchGame(e.target.value);
    tryMusic();
    syncDebug(true);
  };
  $("practice").onchange = (e) => {
    routePush = true;
    goToLevel(e.target.value);
  };
  // Go to a level named like a Level menu value (see levelValue).
  function goToLevel(v) {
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
        if (isTitleMode(mode)) {
          new Uint8Array(core.memory.buffer, core.save_buffer(), 35).set(
            progress,
          );
          persistProgress();
        }
        core.select_room(i);
        launch();
        tryMusic();
      } else syncPractice();
    }
  }
  for (let i = 1; i <= 35; i++) {
    let o = document.createElement("option");
    o.value = i;
    o.textContent = "Room " + i;
    $("practice").append(o);
  }
  // ---- Level editor ----
  // Custom rooms play from the engine's 40th level slot. Winning (event 1024)
  // or leaving the room returns to the editor; no stars are awarded.
  function playCustomRoom(g, data) {
    if (!core || data.length !== 481) return;
    if (g !== activeGame) switchGame(g);
    new Uint8Array(core.memory.buffer, core.level_buffer() + 39 * 481, 481)
      .set(data);
    editor.close();
    unlockAudio();
    core.play_custom();
    launch();
    tryMusic();
    syncDebug(true);
  }
  function returnToEditor(message) {
    heldKeys.clear();
    setMode("main");
    tryMusic();
    editor.open(message);
  }
  // The editor keeps its own rasterized vector sheets (the game only holds
  // the active game's, at the game's resolution), cached per game and scale.
  const editorVector = new Map();
  function editorImages(mode, scale, g) {
    if (mode === "vector" && vectorSources) {
      const s = clamp(Math.round(scale) || 1, 1, 4), key = g + ":" + s;
      if (!editorVector.has(key)) {
        const bgKey = "bg:" + s;
        if (!editorVector.has(bgKey)) editorVector.set(bgKey, rasterizeBg(s));
        const bgc = editorVector.get(bgKey);
        editorVector.set(key, {
          atlas: assets.rasterize(vectorSources.atlases[g], s),
          scale: s,
          bg: bgc,
          bgScale: bgc._scale,
        });
      }
      return editorVector.get(key);
    }
    const pack = mode === "hd" && textureSets.hd ? textureSets.hd : textureSets.original,
      s = pack.scale || 1;
    return { atlas: pack.atlases[g], scale: s, bg: pack.bg, bgScale: s };
  }
  function createEditor() {
    const ed = window.FrozenEditor.create({
      game: () => activeGame,
      bank: (g) => levelBanks[g],
      textureModes: () => [...textureModes],
      defaultTextures: () => settings.textures,
      images: editorImages,
      play: playCustomRoom,
      sound: (n) => playSound(n),
      onToggle: (open) => {
        $("editor-toggle").setAttribute("aria-expanded", String(open));
        if (open) {
          heldKeys.clear();
          keys = 0;
          if (mode === "game") setMode("pause");
        } else cvs.focus({ preventScroll: true });
        queueRoute();
      },
    });
    $("editor-toggle").onclick = () => {
      unlockAudio();
      if (debugOpen) setDebugOpen(false);
      ed.isOpen() ? ed.close() : ed.open();
    };
    return ed;
  }
  // ---- Routing ----
  // The URL hash names the screen, so a reload, a bookmark or a shared link
  // lands in the same place, and Back/Forward move between screens:
  //   #/ff1, #/ff2                 main menu of either game
  //   #/ff1/hub/2, #/ff2/room/12   a hub or a room
  //   #/ff1/custom                 a custom room being played
  //   #/editor, #/editor/<id>      the level editor, optionally a saved room
  // Hash routes work under a GitHub Pages subpath and in the single-file
  // build opened from disk. Screens the player reaches by playing (entering
  // a tube, winning a room) replace the current entry; choosing a game or
  // level from the menus, or opening or leaving the editor, adds one.
  let routeReady = false,
    routePush = false,
    routeReplace = false,
    routeQueued = false,
    routeShown = "";
  const ROUTE_GAME = /^#\/ff([12])(?:\/(?:(hub)\/([1-4])|room\/([1-9]\d?)|(custom)))?\/?$/,
    ROUTE_EDITOR = /^#\/editor(?:\/([^/]+))?\/?$/;
  function parseRoute(hash) {
    let m = ROUTE_EDITOR.exec(hash);
    if (m) {
      let id = null;
      try {
        id = m[1] ? decodeURIComponent(m[1]) : null;
      } catch {}
      return { editor: true, id };
    }
    m = ROUTE_GAME.exec(hash);
    if (!m || (m[4] && +m[4] > 35)) return null;
    return {
      editor: false,
      game: +m[1],
      level: m[2] ? "hub" + m[3] : m[4] ? m[4] : m[5] ? "custom" : "main",
    };
  }
  function currentRoute() {
    if (editor.isOpen()) {
      const id = editor.roomId();
      return "#/editor" + (id ? "/" + encodeURIComponent(id) : "");
    }
    const v = levelValue(), g = "#/ff" + activeGame;
    return v === "main" ? g
      : v === "custom" ? g + "/custom"
      : v.startsWith("hub") ? g + "/hub/" + v.slice(3)
      : g + "/room/" + v;
  }
  // The editor and the custom room it plays count as one screen for history.
  const routeArea = (r) => /^#\/(editor|ff\d\/custom)/.test(r) ? "editor" : "game";
  function routeTitle(r) {
    const game = activeGame === 2 ? "Frozen Fruits 2" : "Frozen Fruits",
      p = parseRoute(r);
    let page = "";
    if (p?.editor) page = "Level editor";
    else if (p?.level === "custom") page = "Custom room";
    else if (p?.level.startsWith("hub")) page = "Hub " + p.level.slice(3);
    else if (p && p.level !== "main") page = "Room " + p.level;
    return page ? page + " - " + game : game + " - Native WebAssembly";
  }
  // Sync once the current handler finishes, so steps in between (Play in
  // the editor closes it before the room starts) never reach the history.
  function queueRoute() {
    if (routeQueued) return;
    routeQueued = true;
    queueMicrotask(() => {
      routeQueued = false;
      syncRoute();
    });
  }
  // Also called every frame: write the current screen to the URL.
  function syncRoute() {
    if (!routeReady) return;
    const r = currentRoute();
    if (r === routeShown && location.hash === r) {
      routePush = routeReplace = false;
      return;
    }
    const push = !routeReplace &&
      (routePush || (routeShown && routeArea(r) !== routeArea(routeShown)));
    routePush = routeReplace = false;
    routeShown = r;
    document.title = routeTitle(r);
    if (location.hash === r) return;
    if (push) location.hash = r;
    else location.replace(r);
  }
  function applyRoute(hash) {
    const p = parseRoute(hash);
    if (!p) return;
    if (p.editor) {
      if (!editor.isOpen()) {
        if (debugOpen) setDebugOpen(false);
        editor.open();
      }
      if (p.id) editor.edit(p.id);
      return;
    }
    if (editor.isOpen()) editor.close();
    if (p.game !== activeGame) switchGame(p.game);
    // A custom room cannot be rebuilt from the URL; the editor still holds
    // its draft, so go there instead.
    if (p.level === "custom") {
      if (levelValue() !== "custom") editor.open();
    } else if (p.level !== levelValue()) goToLevel(p.level);
    syncDebug(true);
  }
  function startRouting() {
    applyRoute(location.hash);
    routeReady = true;
    syncRoute();
    addEventListener("hashchange", () => {
      // Our own writes match the screen already; anything else is the user
      // editing the URL or going Back/Forward.
      if (location.hash === currentRoute()) return;
      applyRoute(location.hash);
      // Whatever screen that reached is now this history entry.
      routeReplace = true;
      syncRoute();
    });
  }
  // ---- Debug menu ----
  const debugKey = "frozen-fruits-wasm-ram-state-v1",
    debugPrefsKey = "frozen-fruits-wasm-debug-prefs-v1",
    STATE_SLOTS = 4,
    STATE_MAGIC = "FFRS",
    STATE_VERSION = 2,
    debugPlayModes = new Set(["game", "pause", "death"]);
  // Debug options remembered across reloads. Ball state (frozen, bomb,
  // colour...) is not an option and lives only in the game or a RAM state.
  const debugDefaults = {
    noclip: false,
    invincible: false,
    freezeEnemies: false,
    teleport: false,
    hitboxes: false,
    slot: 1,
  };
  let debugSyncAt = 0,
    debugPrefs = { ...debugDefaults, ...read(debugPrefsKey, {}) },
    fpsFrames = 0,
    fpsAt = 0,
    fps = 0;
  debugPrefs.slot = clamp(Math.round(+debugPrefs.slot) || 1, 1, STATE_SLOTS);
  function storeDebugPrefs() {
    if (core) {
      debugPrefs.noclip = !!core.get_noclip();
      debugPrefs.invincible = !!core.get_invincible();
      debugPrefs.freezeEnemies = !!core.get_freeze_enemies();
    }
    store(debugPrefsKey, debugPrefs);
  }
  function applyDebugPrefs() {
    core.set_noclip(debugPrefs.noclip ? 1 : 0);
    core.set_invincible(debugPrefs.invincible ? 1 : 0);
    core.set_freeze_enemies(debugPrefs.freezeEnemies ? 1 : 0);
    $("debug-teleport").checked = debugPrefs.teleport;
    $("debug-hitboxes").checked = debugPrefs.hitboxes;
    $("state-slot").value = String(debugPrefs.slot);
    showLastSave();
    dirty = true;
  }
  function countFrame(t) {
    fpsFrames++;
    if (t - fpsAt >= 1000) {
      fps = Math.round(fpsFrames * 1000 / (t - fpsAt));
      fpsFrames = 0;
      fpsAt = t;
    }
  }
  function setDebugOpen(open) {
    if (open && controlsPanel && !controlsPanel.hidden) {
      setControlsOpen(false, false);
    }
    debugOpen = open;
    $("debug-panel").hidden = !open;
    $("debug-toggle").setAttribute("aria-expanded", String(open));
    syncSidePanelLayout();
    if (open) syncDebug(true);
  }
  $("debug-toggle").onclick = () => {
    setDebugOpen(!debugOpen);
    cvs.focus({ preventScroll: true });
  };
  $("debug-close").onclick = () => {
    setDebugOpen(false);
    cvs.focus({ preventScroll: true });
  };
  // Hand keyboard focus back to the game after a debug control is used, so
  // arrows/space steer the ball again without an extra click.
  function debugDone() {
    dirty = true;
    syncDebug(true);
    cvs.focus({ preventScroll: true });
  }
  function syncDebug(force = false) {
    if (!core || !debugOpen) return;
    const now = performance.now();
    if (!force && now - debugSyncAt < 100) return;
    debugSyncAt = now;
    const inPlay = debugPlayModes.has(mode),
      active = document.activeElement;
    for (const id of ["debug-x", "debug-y", "debug-vx", "debug-vy", "debug-colour", "debug-frozen", "debug-bomb", "debug-waiting"]) {
      $(id).disabled = !inPlay;
    }
    $("debug-suicide").disabled = $("debug-win").disabled =
      mode !== "game" || !core.in_level();
    $("debug-waiting").checked = inPlay && !!core.get_waiting();
    const setVal = (id, v) => {
      if (active !== $(id) && $(id).value !== v) $(id).value = v;
    };
    setVal("debug-x", String(Math.round(core.get_x())));
    setVal("debug-y", String(Math.round(core.get_y())));
    setVal("debug-vx", String(Math.round(core.get_vx())));
    setVal("debug-vy", String(Math.round(core.get_vy())));
    setVal("debug-colour", String(core.get_colour()));
    $("debug-noclip").checked = !!core.get_noclip();
    $("debug-invincible").checked = !!core.get_invincible();
    $("debug-freeze-enemies").checked = !!core.get_freeze_enemies();
    $("debug-frozen").checked = !!core.get_ice();
    $("debug-bomb").checked = !!core.get_bomb();
    syncDebugInfo(inPlay);
    syncStars();
  }
  function syncDebugInfo(inPlay) {
    $("info-fps").textContent = String(fps);
    if (!inPlay) {
      for (const id of ["info-tile", "info-fruits", "info-enemies"]) {
        $(id).textContent = "-";
      }
      return;
    }
    const tx = Math.floor(core.get_x() / 33), ty = Math.floor(core.get_y() / 30);
    $("info-tile").textContent = `${core.get_map(ty * 24 + tx)} at (${tx}, ${ty})`;
    $("info-fruits").textContent = String(core.get_fruits());
    let alive = 0;
    const total = core.enemy_count();
    for (let i = 0; i < total; i++) if (core.enemy_tile(i) >= 0) alive++;
    $("info-enemies").textContent = `${alive} alive / ${total}`;
  }

  // Star editor. Writes both the engine and the real progress of the current
  // game, so the main menu and later campaign saves agree with it.
  const starBoxes = [];
  for (let i = 0; i < 35; i++) {
    const label = document.createElement("label"),
      box = document.createElement("input"),
      num = document.createElement("span");
    label.className = "debug-star";
    label.title = "Room " + (i + 1);
    box.type = "checkbox";
    box.setAttribute("aria-label", "Room " + (i + 1) + " solved");
    box.onchange = () => setStars([[i, box.checked]]);
    num.textContent = String(i + 1);
    label.append(box, num);
    $("debug-stars").append(label);
    starBoxes.push(box);
  }
  function solvedView() {
    return new Uint8Array(core.memory.buffer, core.save_buffer(), 35);
  }
  function syncStars() {
    const solved = solvedView();
    let n = 0;
    for (let i = 0; i < 35; i++) {
      starBoxes[i].checked = !!solved[i];
      n += !!solved[i];
    }
    $("stars-count").textContent = `(${n}/35)`;
  }
  function setStars(changes) {
    if (!core) return;
    for (const [i, on] of changes) {
      core.set_solved(i, on ? 1 : 0);
      progress[i] = on ? 1 : 0;
    }
    persistProgress();
    debugDone();
  }
  $("stars-all").onclick = () => setStars(starBoxes.map((_, i) => [i, true]));
  $("stars-none").onclick = () => setStars(starBoxes.map((_, i) => [i, false]));
  function commitDebugPosition() {
    if (!core || !debugPlayModes.has(mode)) return;
    const nx = Number($("debug-x").value), ny = Number($("debug-y").value);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    core.set_position(nx, ny);
    resetCamera = true;
    debugDone();
  }
  function commitDebugVelocity() {
    if (!core || !debugPlayModes.has(mode)) return;
    const nvx = Number($("debug-vx").value), nvy = Number($("debug-vy").value);
    if (!Number.isFinite(nvx) || !Number.isFinite(nvy)) return;
    core.set_velocity(nvx, nvy);
    debugDone();
  }
  $("debug-x").onchange = $("debug-y").onchange = commitDebugPosition;
  $("debug-vx").onchange = $("debug-vy").onchange = commitDebugVelocity;
  for (const [id, commit] of [
    ["debug-x", commitDebugPosition],
    ["debug-y", commitDebugPosition],
    ["debug-vx", commitDebugVelocity],
    ["debug-vy", commitDebugVelocity],
  ]) {
    $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") commit();
      else if (e.key === "Escape") debugDone();
    });
  }
  $("debug-colour").onchange = (e) => {
    if (core) core.set_colour(+e.target.value);
    debugDone();
  };
  $("debug-noclip").onchange = (e) => {
    if (core) core.set_noclip(e.target.checked ? 1 : 0);
    storeDebugPrefs();
    debugDone();
  };
  $("debug-invincible").onchange = (e) => {
    if (core) core.set_invincible(e.target.checked ? 1 : 0);
    storeDebugPrefs();
    debugDone();
  };
  $("debug-freeze-enemies").onchange = (e) => {
    if (core) core.set_freeze_enemies(e.target.checked ? 1 : 0);
    storeDebugPrefs();
    debugDone();
  };
  $("debug-teleport").onchange = (e) => {
    debugPrefs.teleport = e.target.checked;
    storeDebugPrefs();
    debugDone();
  };
  $("debug-hitboxes").onchange = (e) => {
    debugPrefs.hitboxes = e.target.checked;
    storeDebugPrefs();
    debugDone();
  };
  $("debug-reset").onclick = () => {
    debugPrefs = { ...debugDefaults };
    if (core) applyDebugPrefs();
    storeDebugPrefs();
    debugDone();
  };
  $("debug-win").onclick = () => {
    if (core && mode === "game") core.win_level();
    debugDone();
  };
  $("debug-frozen").onchange = (e) => {
    if (core) core.set_ice(e.target.checked ? 1 : 0);
    debugDone();
  };
  $("debug-bomb").onchange = (e) => {
    if (core) core.set_bomb(e.target.checked ? 1 : 0);
    debugDone();
  };
  $("debug-waiting").onchange = (e) => {
    if (core && debugPlayModes.has(mode)) {
      core.set_waiting(e.target.checked ? 1 : 0);
      keys = keyboardMask();
    }
    debugDone();
  };
  $("debug-suicide").onclick = () => {
    if (core && mode === "game") core.suicide();
    debugDone();
  };

  // RAM save states: the engine's static data region (map, ball, enemies,
  // particles, timers, RNG, cheats, stars...) plus the little frontend state
  // needed to show it. Separate from the game saves. Two parts of that region
  // are left out because they can be rebuilt: the 39-room level bank (constant
  // per game, reloaded from the game files) and the per-frame render buffer.
  // File layout: "FFRS", u8 version, u32le JSON length, JSON, region bytes;
  // gzip-compressed when the browser supports CompressionStream.
  async function streamBytes(data, Stream, format) {
    const s = new Blob([data]).stream().pipeThrough(new Stream(format));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  function stateRegion() {
    return { start: core.__global_base.value, end: core.__data_end.value };
  }
  function blankRebuildable(region, base) {
    const lv = core.level_buffer() - base, rb = core.render_buffer() - base;
    region.fill(0, lv, lv + 39 * 481);
    region.fill(0, rb, rb + 1600 * 32);
  }
  async function encodeRamState() {
    const { start, end } = stateRegion(),
      mem = new Uint8Array(core.memory.buffer).slice(start, end);
    blankRebuildable(mem, start);
    const meta = {
        game: activeGame,
        mode: debugPlayModes.has(mode) ? mode : "main",
        savedAt: new Date().toISOString(),
        start,
        end,
      },
      json = new TextEncoder().encode(JSON.stringify(meta)),
      out = new Uint8Array(9 + json.length + mem.length);
    out.set(new TextEncoder().encode(STATE_MAGIC), 0);
    out[4] = STATE_VERSION;
    new DataView(out.buffer).setUint32(5, json.length, true);
    out.set(json, 9);
    out.set(mem, 9 + json.length);
    const data = typeof CompressionStream === "function"
      ? await streamBytes(out, CompressionStream, "gzip")
      : out;
    return { data, meta };
  }
  async function decodeRamState(input) {
    let b = new Uint8Array(input);
    if (b[0] === 0x1f && b[1] === 0x8b) {
      if (typeof DecompressionStream !== "function") {
        throw new Error("this browser cannot read compressed states");
      }
      b = await streamBytes(b, DecompressionStream, "gzip");
    }
    if (b.length < 9 || new TextDecoder().decode(b.subarray(0, 4)) !== STATE_MAGIC) {
      throw new Error("not a Frozen Fruits state file");
    }
    if (b[4] !== STATE_VERSION) throw new Error("unsupported state version");
    const len = new DataView(b.buffer, b.byteOffset).getUint32(5, true),
      meta = JSON.parse(new TextDecoder().decode(b.subarray(9, 9 + len))),
      mem = b.subarray(9 + len),
      { start, end } = stateRegion();
    if (meta.start !== start || meta.end !== end || mem.length !== end - start) {
      throw new Error("state is from an incompatible engine build");
    }
    return { meta, mem };
  }
  function applyRamState({ meta, mem }) {
    const g = Number(meta.game) === 2 ? 2 : 1;
    if (g !== activeGame) {
      save();
      useGameFrontend(g);
    }
    new Uint8Array(core.memory.buffer).set(mem, meta.start);
    new Uint8Array(core.memory.buffer, core.level_buffer(), 39 * 481).set(
      levelBanks[g],
    );
    core.get_events(); // drop sound/camera events captured in the snapshot
    resetCamera = true;
    unlockAudio();
    if (debugPlayModes.has(meta.mode)) {
      updateCamera(0);
      setMode(meta.mode, meta.mode === "death" ? 1 : 0);
    } else setMode("main");
    tryMusic();
    storeDebugPrefs();
    syncDebug(true);
  }
  function bytesToBase64(b) {
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }
  function base64ToBytes(s) {
    const bin = atob(s), b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function stateStatus(text, error = false) {
    $("state-status").textContent = text;
    $("state-status").classList.toggle("error", error);
  }
  function formatSavedAt(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "unknown" : d.toLocaleString(undefined, {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  }
  const slotKey = (n) => `${debugKey}-slot${n}`;
  // The first version had a single slot; it becomes slot 1.
  try {
    const legacy = localStorage.getItem(debugKey);
    if (legacy && !localStorage.getItem(slotKey(1))) {
      localStorage.setItem(slotKey(1), legacy);
    }
    if (legacy) localStorage.removeItem(debugKey);
  } catch {}
  function readStoredState(n = debugPrefs.slot) {
    try {
      const raw = localStorage.getItem(slotKey(n));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  const gameTag = (g) => (g === 2 ? "FF2" : "FF1");
  function showLastSave() {
    const sel = $("state-slot");
    sel.textContent = "";
    for (let n = 1; n <= STATE_SLOTS; n++) {
      const st = readStoredState(n), o = document.createElement("option");
      o.value = String(n);
      o.textContent = st
        ? `Slot ${n}: ${formatSavedAt(st.savedAt)} (${gameTag(st.game)})`
        : `Slot ${n}: empty`;
      sel.append(o);
    }
    sel.value = String(debugPrefs.slot);
    const stored = readStoredState();
    $("state-load").disabled = $("state-delete").disabled = !stored;
    stateStatus(
      stored
        ? `Last save: ${formatSavedAt(stored.savedAt)} (${gameTag(stored.game)})`
        : "Last save: never",
    );
  }
  showLastSave();
  $("state-slot").onchange = (e) => {
    disarmDelete();
    debugPrefs.slot = clamp(+e.target.value || 1, 1, STATE_SLOTS);
    storeDebugPrefs();
    showLastSave();
    debugDone();
  };
  $("state-save").onclick = async () => {
    if (!core) return;
    try {
      const { data, meta } = await encodeRamState();
      localStorage.setItem(
        slotKey(debugPrefs.slot),
        JSON.stringify({ savedAt: meta.savedAt, game: meta.game, data: bytesToBase64(data) }),
      );
      showLastSave();
    } catch (e) {
      stateStatus("Save failed: " + e.message, true);
    }
    debugDone();
  };
  // Two-step delete: the first click arms the button for a few seconds and
  // asks for confirmation in place, the second click deletes.
  let deleteArmed = 0;
  function disarmDelete() {
    clearTimeout(deleteArmed);
    deleteArmed = 0;
    $("state-delete").textContent = "Delete";
  }
  $("state-delete").onclick = () => {
    if (!readStoredState()) return;
    if (!deleteArmed) {
      $("state-delete").textContent = "Sure?";
      deleteArmed = setTimeout(disarmDelete, 3000);
      return;
    }
    disarmDelete();
    try {
      localStorage.removeItem(slotKey(debugPrefs.slot));
    } catch {}
    showLastSave();
    stateStatus(`Slot ${debugPrefs.slot} deleted`);
    debugDone();
  };
  $("state-load").onclick = async () => {
    const stored = readStoredState();
    if (!core || !stored) return;
    try {
      applyRamState(await decodeRamState(base64ToBytes(stored.data)));
      showLastSave();
    } catch (e) {
      stateStatus("Load failed: " + e.message, true);
    }
    debugDone();
  };
  $("state-export").onclick = async () => {
    if (!core) return;
    try {
      const { data, meta } = await encodeRamState(),
        stamp = meta.savedAt.replace(/[:.]/g, "-").replace(/-\d+Z$/, ""),
        a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
      a.download = `frozen-fruits${meta.game === 2 ? "-2" : ""}-${stamp}.ffstate`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      stateStatus("Export failed: " + e.message, true);
    }
    debugDone();
  };
  $("state-import").onclick = () => {
    $("state-file").value = "";
    $("state-file").click();
  };
  $("state-file").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !core) return;
    try {
      applyRamState(await decodeRamState(await file.arrayBuffer()));
      stateStatus(`Imported ${file.name}`);
    } catch (e2) {
      stateStatus("Import failed: " + e2.message, true);
    }
    debugDone();
  };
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
  function effectRumble(r, priority = r.priority) {
    if (!settings.vibrationGroups[r.group]) return;
    const k = settings.vibrationStrength / 100;
    rumble(r.duration, Math.min(1, r.strong * k), Math.min(1, r.weak * k),
      priority, r.kind, r.phone);
  }
  function rumble(duration, strong, weak, priority = 1, kind = "block", phone = true) {
    if (!settings.vibrations || !isFocused()) return;
    const now = performance.now();
    if (now < rumbleUntil && priority < rumblePriority) return;
    const pads = connectedGamepads();
    const active = pads.find((gp) => gp.index === activePadIndex);
    const act = padActuator(active) ||
      pads.map(padActuator).find((a) => a) || null;
    // With a controller connected, only the controller rumbles; the phone
    // stays still even when that controller has no motor.
    if (!act && (pads.length || !phoneVibrate || !phone)) return;
    rumbleUntil = now + duration;
    rumblePriority = priority;
    rumbleHistory.push({ kind, duration, strong, weak });
    if (rumbleHistory.length > 50) rumbleHistory.shift();
    try {
      if (!act) {
        // Phone motor is on/off only, so a lighter rumble buzzes for less
        // time; too short to feel is skipped. Wall bounces never reach the
        // phone: a full-power buzz on every bounce is too much. Browsers drop
        // the call until the page has had a tap, which play needs anyway.
        const ms = Math.round(duration * Math.sqrt(Math.max(strong, weak)));
        if (ms >= 15) navigator.vibrate(ms);
      } else if (supportsDualRumble(act)) {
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
      else if (selection === 5) toggleTextures(d);
    } else if (mode === "sound") {
      if (selection === 0) changeMusic(d);
      else if (selection === 1) changeSound(d);
    } else if (mode === "vibration") {
      if (selection === 0) toggleVibrations();
      else if (selection === 1) changeStrength(d);
      else if (selection < VIBRATION_RESET_ROW) {
        toggleVibrationGroup(VIBRATION_GROUPS[selection - 2]);
      }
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
    const available = phoneVibrate || pads.some(padActuator);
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
          else if (isSubmenu(mode)) closeSubmenu();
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
      !core || editor?.isOpen() || e.target instanceof HTMLSelectElement ||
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
      } else if (isBackCode(code) && isSubmenu(mode)) {
        e.preventDefault();
        closeSubmenu();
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
    if (debugPrefs.teleport && debugPlayModes.has(mode) && e.button === 0) {
      e.preventDefault();
      const p = canvasPoint(e);
      core.set_position(p.x - worldMargin + cameraX, p.y - worldMarginY + cameraY);
      dirty = true;
      syncDebug(true);
      cvs.focus({ preventScroll: true });
      return;
    }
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
    updateSettings();
    persistProgress();
    resizeViewport();
    $("loading").hidden = true;
    cvs.focus();
    if (!assets.config.siteBank) $("sound-bank").hidden = false;
    applyDebugPrefs();
    editor = createEditor();
    startRouting();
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
      get vibrationStrength() {
        return settings.vibrationStrength;
      },
      get vibrationGroups() {
        return { ...settings.vibrationGroups };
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
