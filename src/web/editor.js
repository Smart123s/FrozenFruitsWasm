/* Level editor for custom rooms. A room is the engine's 481-byte format:
   24x20 tile ids, row-major, then one background byte (0-15). The frontend
   plays a room through the engine's custom slot (level_buffer + 39 * 481). */
window.FrozenEditor = (() => {
  "use strict";
  const W = 24, H = 20, N = W * H, TW = 33, TH = 30, SIZE = N + 1;
  const EMPTY = 34, WALL = 7;
  const libraryKey = "frozen-fruits-wasm-custom-maps-v1",
    draftKey = "frozen-fruits-wasm-editor-draft-v1",
    prefsKey = "frozen-fruits-wasm-editor-prefs-v1";
  const COLOURS = ["yellow", "green", "cyan", "red", "pink", "blue"];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // Tile meanings, from the engine's load/contact/pass rules.
  const NAMES = { 34: "Empty", 13: "Breakable block (bomb ball breaks it)" };
  for (const t of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) NAMES[t] = "Wall";
  NAMES[14] = "Skull (deadly in any colour)";
  COLOURS.forEach((c, i) => {
    NAMES[15 + i] = `${cap(c)} skull (deadly to a ${c} ball)`;
    NAMES[21 + i] = `${cap(c)} fruit (a ${c} ball smashes it)`;
    NAMES[28 + i] = `${cap(c)} switch (turns the ball ${c})`;
    NAMES[35 + i] = `Ball start (${c})`;
  });
  Object.assign(NAMES, {
    27: "Fruit (any colour smashes it)",
    42: "Flyer (starts moving right)",
    44: "Flyer (starts moving left)",
    56: "Bomb pickup",
    57: "Ice (freezes the ball)",
    58: "Guardian",
    59: "Water (puts out sparks)",
    73: "Spark (picks its own direction)",
    74: "Spark (starts right)",
    75: "Spark (starts down)",
    76: "Spark (starts left)",
    77: "Spark (starts up)",
    81: "Gravity pad: up",
    82: "Gravity pad: down",
    83: "Passable floor",
    84: "Passable tile",
  });
  for (let k = 0; k < 5; k++) {
    NAMES[46 + k] = `Portal ${k + 1} entrance`;
    NAMES[51 + k] = `Portal ${k + 1} exit`;
  }
  for (let b = 0; b < 16; b++) NAMES[85 + b] = `Background ${b + 1} wall (solid)`;
  const tileName = (t) => NAMES[t] || `Tile ${t}`;
  const PASS = new Set([34, 83, 84, 58, 81, 82, ...range(46, 55)]);
  const isBallStart = (t) => t >= 35 && t <= 40;
  const isPortalExit = (t) => t >= 51 && t <= 55;
  const isUniqueTile = (t) => isBallStart(t) || isPortalExit(t);
  const isWideTile = (t) => t === 42 || t === 44;
  const tileWidth = (t) => (isWideTile(t) ? 44 : TW);

  const GROUPS = [
    ["Basics", [EMPTY, WALL, 0, 1, 9, 12, 8, 10, 11, 2, 3, 4, 5, 6, 13]],
    ["Ball start", range(35, 40)],
    ["Fruits", range(21, 27)],
    ["Colour switches", range(28, 33)],
    ["Skulls", range(14, 20)],
    ["Items", [56, 57, 59, 81, 82]],
    ["Enemies", [42, 44, 58, 73, 74, 75, 76, 77]],
    ["Portals", [46, 51, 47, 52, 48, 53, 49, 54, 50, 55]],
    ["Background walls", range(85, 100)],
  ];
  const GROUPED = new Set(GROUPS.flatMap((g) => g[1]));
  // Bank position of rooms 1-39, as the engine's order[] table stores them.
  const ORDER = [1, 2, 3, 4, 14, 15, 16, 17, 18, 11, 12, 13, 5, 6, 7, 8, 9, 10, 19,
    20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39];

  function create(host) {
    const $ = (id) => document.getElementById(id);
    const root = $("editor"), cvs = $("editor-canvas"), g = cvs.getContext("2d");
    let canvasScale = 0;
    const read = (k, d) => {
      try {
        return JSON.parse(localStorage.getItem(k)) ?? d;
      } catch {
        return d;
      }
    };
    const store = (k, v) => {
      try {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch {
        return false;
      }
    };
    let prefs = { tool: "draw", tile: WALL, grid: true, ...read(prefsKey, {}) };
    const modes = host.textureModes();
    if (!modes.includes(prefs.textures)) prefs.textures = host.defaultTextures();
    let doc = null, // { id, name, game, data: Uint8Array(481) }
      open = false,
      undo = [],
      redo = [],
      stroke = null,
      hover = -1,
      savedSnapshot = "";

    // ---- Room data ----
    function blankRoom() {
      const d = new Uint8Array(SIZE).fill(EMPTY);
      for (let i = 0; i < N; i++) {
        const x = i % W, y = (i / W) | 0;
        if (!x || !y || x === W - 1 || y === H - 1) d[i] = WALL;
      }
      d[(H - 3) * W + 2] = 36;
      d[N] = 0;
      return d;
    }
    const b64 = (b) => btoa(String.fromCharCode(...b));
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const snapshot = () => doc.name + "|" + doc.game + "|" + b64(doc.data);
    function newDoc(game = host.game()) {
      return { id: null, name: "Untitled room", game, data: blankRoom() };
    }
    function setDoc(d, markSaved = true) {
      doc = d;
      undo = [];
      redo = [];
      if (markSaved) savedSnapshot = snapshot();
      syncAll();
    }
    function library() {
      const l = read(libraryKey, []);
      return Array.isArray(l) ? l.filter((m) => m && typeof m.data === "string") : [];
    }
    function saveDraft() {
      store(draftKey, {
        id: doc.id,
        name: doc.name,
        game: doc.game,
        data: b64(doc.data),
        saved: savedSnapshot,
      });
    }
    function restoreDraft() {
      const d = read(draftKey, null);
      if (d && typeof d.data === "string") {
        try {
          const data = unb64(d.data);
          if (data.length === SIZE) {
            doc = { id: d.id || null, name: String(d.name || "Untitled room"), game: d.game === 2 ? 2 : 1, data };
            savedSnapshot = d.saved || "";
            return;
          }
        } catch {}
      }
      doc = newDoc();
      savedSnapshot = snapshot();
    }

    // ---- Rendering ----
    // Textures: "original" draws the bitmap sheets pixel for pixel; "vector"
    // (and "hd") draw sheets rasterized at `scale`, into canvases whose
    // backing store is `scale` times their logical size.
    const smooth = () => prefs.textures !== "original";
    function images(scale = 1) {
      return host.images(prefs.textures, scale, doc.game);
    }
    // Size a canvas for w x h logical pixels at resolution k, and scale its
    // context so all drawing stays in logical (tile) coordinates.
    function sizeCanvas(c, w, h, k) {
      if (c.width !== w * k || c.height !== h * k) {
        c.width = w * k;
        c.height = h * k;
      }
      const ctx = c.getContext("2d");
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.imageSmoothingEnabled = smooth();
      ctx.imageSmoothingQuality = "high";
      return ctx;
    }
    function smallScale() {
      return smooth() ? Math.min(4, Math.max(2, Math.ceil(window.devicePixelRatio || 1))) : 1;
    }
    function mainScale() {
      if (!smooth()) return 1;
      const w = cvs.getBoundingClientRect().width || W * TW;
      return Math.min(4, Math.max(1, Math.ceil(w * (window.devicePixelRatio || 1) / (W * TW))));
    }
    const blit = (ctx, img, s, sx, sy, sw, sh, dx, dy, dw, dh) =>
      ctx.drawImage(img, sx * s, sy * s, sw * s, sh * s, dx, dy, dw, dh);
    function drawTile(ctx, im, t, x, y, i) {
      const tx = i % W, ty = (i / W) | 0;
      const bn = t >= 85 && t <= 100 ? t - 85 : doc.data[N] & 15;
      blit(ctx, im.bg, im.bgScale, (bn % 4) * 99 + (tx % 3) * TW, ((bn / 4) | 0) * 90 + (ty % 3) * TH, TW, TH, x, y, TW, TH);
      if (t === EMPTY || (t >= 85 && t <= 100)) return;
      const atlasTile = (s, w = TW) =>
        blit(ctx, im.atlas, im.scale, (s % 14) * TW, ((s / 14) | 0) * TH, w, TH, x, y, w, TH);
      if (t === 42 || t === 44) atlasTile(t, 44);
      else if (t === 58) {
        atlasTile(58);
        atlasTile(65);
      } else if (t >= 73 && t <= 77) atlasTile(73);
      else if (t >= 35 && t <= 40) {
        blit(ctx, im.atlas, im.scale, (t % 14) * TW, ((t / 14) | 0) * TH, 20, 20, x + 6, y + 5, 20, 20);
      } else atlasTile(t);
    }
    function arrow(ctx, x, y, dir) {
      // dir 0 right, 1 down, 2 left, 3 up
      ctx.save();
      ctx.translate(x + TW / 2, y + TH / 2);
      ctx.rotate(dir * Math.PI / 2);
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(5, -6);
      ctx.lineTo(5, 6);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    function portalLabel(ctx, x, y, t) {
      const k = t >= 51 ? t - 50 : t - 45;
      ctx.font = "bold 11px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#000";
      ctx.fillStyle = t >= 51 ? "#ffd65c" : "#9ff";
      const s = (t >= 51 ? "out " : "in ") + k;
      ctx.strokeText(s, x + TW / 2, y + TH - 6);
      ctx.fillText(s, x + TW / 2, y + TH - 6);
    }
    function drawRoom(ctx, data, overlays = true, scale = 1) {
      const im = images(scale);
      for (let i = 0; i < N; i++) drawTile(ctx, im, data[i], (i % W) * TW, ((i / W) | 0) * TH, i);
      // Wide flyers overlap their right neighbour: draw them again on top.
      for (let i = 0; i < N; i++) {
        const t = data[i];
        if (t === 42 || t === 44) {
          blit(ctx, im.atlas, im.scale, (t % 14) * TW, ((t / 14) | 0) * TH, 44, TH, (i % W) * TW, ((i / W) | 0) * TH, 44, TH);
        }
      }
      if (!overlays) return;
      for (let i = 0; i < N; i++) {
        const t = data[i], x = (i % W) * TW, y = ((i / W) | 0) * TH;
        if (t >= 74 && t <= 77) arrow(ctx, x, y, t - 74);
        else if (t >= 46 && t <= 55) portalLabel(ctx, x, y, t);
      }
    }
    function preview() {
      if (!stroke || stroke.tool !== "rect") return null;
      const d = doc.data.slice();
      if (isUniqueTile(stroke.tile)) {
        clearDuplicates(d, stroke.end, stroke.tile);
        d[stroke.end] = stroke.tile;
      } else {
        for (const i of rectCells(stroke.start, stroke.end)) d[i] = stroke.tile;
      }
      return d;
    }
    function render() {
      if (!doc || !open) return;
      const data = preview() || doc.data;
      canvasScale = mainScale();
      sizeCanvas(cvs, W * TW, H * TH, canvasScale);
      g.clearRect(0, 0, W * TW, H * TH);
      drawRoom(g, data, true, canvasScale);
      if (prefs.grid) {
        g.fillStyle = "rgba(255,255,255,.13)";
        for (let x = 1; x < W; x++) g.fillRect(x * TW, 0, 1, H * TH);
        for (let y = 1; y < H; y++) g.fillRect(0, y * TH, W * TW, 1);
      }
      if (hover >= 0) {
        const cells = stroke?.tool === "rect" ? [] : [hover];
        g.strokeStyle = "#a8cf82";
        g.lineWidth = 2;
        for (const i of cells) g.strokeRect((i % W) * TW + 1, ((i / W) | 0) * TH + 1, TW - 2, TH - 2);
      }
    }
    function thumbnail(data, game, scale = 1) {
      const c = document.createElement("canvas");
      const ctx = sizeCanvas(c, W * TW, H * TH, scale);
      const saved = doc;
      doc = { ...doc, data, game };
      drawRoom(ctx, data, false);
      doc = saved;
      return c;
    }

    // ---- Palette ----
    function swatch(t) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = isWideTile(t) ? "ed-tile ed-tile-wide" : "ed-tile";
      b.dataset.tile = t;
      b.title = `${tileName(t)} (#${t})`;
      b.setAttribute("aria-label", b.title);
      const c = document.createElement("canvas");
      b.append(c);
      b.onclick = () => selectTile(t);
      return b;
    }
    function buildPalette() {
      const pal = $("editor-palette");
      pal.textContent = "";
      const bank = host.bank(doc.game), extra = new Set();
      for (let r = 0; r < 39; r++) {
        if (ORDER.indexOf(r + 1) < 4) continue; // skip the hubs
        for (let i = 0; i < N; i++) {
          const t = bank[r * SIZE + i];
          if (!GROUPED.has(t) && t < 196) extra.add(t);
        }
      }
      const groups = [...GROUPS];
      if (extra.size) groups.push(["More from this game", [...extra].sort((a, b) => a - b)]);
      for (const [name, tiles] of groups) {
        const h = document.createElement("h3");
        h.className = "ed-group";
        h.textContent = name;
        const grid = document.createElement("div");
        grid.className = "ed-tiles";
        for (const t of tiles) grid.append(swatch(t));
        pal.append(h, grid);
      }
      const all = document.createElement("details");
      all.className = "ed-all";
      const sum = document.createElement("summary");
      sum.textContent = "All atlas tiles";
      const grid = document.createElement("div");
      grid.className = "ed-tiles";
      all.append(sum, grid);
      all.ontoggle = () => {
        if (!all.open || grid.childElementCount) return;
        for (let t = 0; t < 196; t++) grid.append(swatch(t));
        paintSwatches(grid);
        markSelected();
      };
      pal.append(all);
      paintSwatches(pal);
      markSelected();
    }
    function paintSwatch(c, im, t, k) {
      const w = tileWidth(t), ctx = sizeCanvas(c, w, TH, k);
      ctx.clearRect(0, 0, w, TH);
      if (isWideTile(t)) {
        const bn = doc.data[N] & 15;
        blit(ctx, im.bg, im.bgScale, (bn % 4) * 99, ((bn / 4) | 0) * 90, w, TH, 0, 0, w, TH);
        blit(ctx, im.atlas, im.scale, (t % 14) * TW, ((t / 14) | 0) * TH, w, TH, 0, 0, w, TH);
      } else {
        drawTile(ctx, im, t, 0, 0, 0);
        if (t >= 74 && t <= 77) arrow(ctx, 0, 0, t - 74);
        if (t >= 46 && t <= 55) portalLabel(ctx, 0, 0, t);
      }
    }
    function paintSwatches(scope) {
      const k = smallScale(), im = images(k);
      for (const c of scope.querySelectorAll(".ed-tile canvas")) {
        paintSwatch(c, im, +c.parentElement.dataset.tile, k);
      }
    }
    function markSelected() {
      for (const b of root.querySelectorAll(".ed-tile")) {
        const on = +b.dataset.tile === prefs.tile;
        b.classList.toggle("selected", on);
        b.setAttribute("aria-pressed", String(on));
      }
      const k = smallScale(), cur = $("editor-current-tile");
      cur.classList.toggle("ed-tile-wide", isWideTile(prefs.tile));
      paintSwatch(cur, images(k), prefs.tile, k);
      $("editor-current-name").textContent = `${tileName(prefs.tile)} (#${prefs.tile})`;
    }
    function selectTile(t) {
      prefs.tile = t;
      if (prefs.tool === "pick") setTool("draw");
      store(prefsKey, prefs);
      markSelected();
    }
    function setTool(t) {
      prefs.tool = t;
      store(prefsKey, prefs);
      for (const b of root.querySelectorAll("[data-tool]")) {
        b.setAttribute("aria-pressed", String(b.dataset.tool === t));
      }
      cvs.dataset.tool = t;
    }

    // ---- Editing ----
    function rectCells(a, b) {
      const x0 = Math.min(a % W, b % W), x1 = Math.max(a % W, b % W),
        y0 = Math.min((a / W) | 0, (b / W) | 0), y1 = Math.max((a / W) | 0, (b / W) | 0), out = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * W + x);
      return out;
    }
    function pushUndo() {
      undo.push(doc.data.slice());
      if (undo.length > 200) undo.shift();
      redo = [];
    }
    function changed() {
      saveDraft();
      syncStatus();
      render();
    }
    function setCell(i, t) {
      if (doc.data[i] === t) return false;
      doc.data[i] = t;
      return true;
    }
    function fill(i, t) {
      if (isUniqueTile(t)) {
        placeTile(i, t);
        return;
      }
      const from = doc.data[i];
      if (from === t) return;
      const q = [i], seen = new Uint8Array(N);
      seen[i] = 1;
      while (q.length) {
        const c = q.pop();
        doc.data[c] = t;
        const x = c % W, y = (c / W) | 0;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const n = ny * W + nx;
          if (nx >= 0 && nx < W && ny >= 0 && ny < H && !seen[n] && doc.data[n] === from) {
            seen[n] = 1;
            q.push(n);
          }
        }
      }
    }
    // Only one ball start per room (the engine keeps the last one it reads) and
    // one portal destination per colour (the engine uses the first one it finds).
    function clearDuplicates(data, i, t) {
      let cleared = false;
      if (isBallStart(t)) {
        for (let k = 0; k < N; k++) {
          if (k !== i && isBallStart(data[k])) {
            data[k] = EMPTY;
            cleared = true;
          }
        }
      } else if (isPortalExit(t)) {
        for (let k = 0; k < N; k++) {
          if (k !== i && data[k] === t) {
            data[k] = EMPTY;
            cleared = true;
          }
        }
      }
      return cleared;
    }
    function placeTile(i, t) {
      const cleared = clearDuplicates(doc.data, i, t);
      return setCell(i, t) || cleared;
    }
    function cellAt(e) {
      const r = cvs.getBoundingClientRect(),
        x = Math.floor((e.clientX - r.left) / r.width * W),
        y = Math.floor((e.clientY - r.top) / r.height * H);
      return x >= 0 && x < W && y >= 0 && y < H ? y * W + x : -1;
    }
    function pick(i) {
      selectTile(doc.data[i]);
      host.sound?.("bleep1.wav");
    }
    cvs.addEventListener("contextmenu", (e) => e.preventDefault());
    cvs.addEventListener("pointerdown", (e) => {
      const i = cellAt(e);
      if (i < 0 || stroke) return;
      e.preventDefault();
      try {
        cvs.setPointerCapture(e.pointerId);
      } catch {}
      let tool = prefs.tool, tile = prefs.tile;
      if (e.button === 1 || (e.button === 0 && e.altKey)) tool = "pick";
      else if (e.button === 2) tile = EMPTY;
      else if (e.button !== 0) return;
      if (tool === "pick") {
        pick(i);
        return;
      }
      pushUndo();
      if (tool === "fill") {
        fill(i, tile);
        if (undo.length && undo[undo.length - 1].every((v, k) => v === doc.data[k])) undo.pop();
        changed();
        return;
      }
      stroke = { tool, tile, start: i, end: i, id: e.pointerId };
      if (tool === "draw") placeTile(i, tile);
      changed();
    });
    cvs.addEventListener("pointermove", (e) => {
      const i = cellAt(e);
      if (i !== hover) {
        hover = i;
        syncHover();
      }
      if (stroke && i >= 0 && stroke.id === e.pointerId) {
        if (stroke.tool === "draw") {
          if (placeTile(i, stroke.tile)) changed();
        } else if (stroke.end !== i) {
          stroke.end = i;
          render();
        }
      }
      render();
    });
    cvs.addEventListener("pointerleave", () => {
      hover = -1;
      syncHover();
      render();
    });
    function endStroke(e) {
      if (!stroke || stroke.id !== e.pointerId) return;
      if (stroke.tool === "rect") {
        if (isUniqueTile(stroke.tile)) placeTile(stroke.end, stroke.tile);
        else for (const i of rectCells(stroke.start, stroke.end)) placeTile(i, stroke.tile);
      }
      // Drop an undo step that changed nothing.
      if (undo.length && undo[undo.length - 1].every((v, k) => v === doc.data[k])) undo.pop();
      stroke = null;
      changed();
    }
    cvs.addEventListener("pointerup", endStroke);
    cvs.addEventListener("pointercancel", endStroke);
    function doUndo(from, to) {
      if (!from.length) return;
      to.push(doc.data.slice());
      doc.data = from.pop();
      $("editor-bg").value = String(doc.data[N] & 15);
      changed();
    }

    // ---- Checks ----
    function problems() {
      const d = doc.data, out = [], count = (a, b) => {
        let n = 0;
        for (let i = 0; i < N; i++) n += d[i] >= a && d[i] <= b;
        return n;
      };
      const fruits = count(21, 27), starts = count(35, 40);
      if (!fruits) out.push(["error", "No fruits: the room can never be won."]);
      if (!starts) out.push(["warn", "No ball start: the ball appears in the first empty tile."]);

      // Reachability and bomb-budget check (matches game.c load/pass/teleport/smash rules).
      if (fruits) {
        let spawn = -1, firstEmpty = -1, startColour = 1;
        let hasGuardian = false, hasSpark = false;
        const portalExit = [-1, -1, -1, -1, -1];
        const hasPortalEntry = [false, false, false, false, false];
        for (let i = 0; i < N; i++) {
          const t = d[i];
          if (t === EMPTY && firstEmpty < 0) firstEmpty = i;
          if (isBallStart(t)) {
            spawn = i;
            startColour = t - 35;
          }
          if (t >= 46 && t <= 50) hasPortalEntry[t - 46] = true;
          if (isPortalExit(t) && portalExit[t - 51] < 0) portalExit[t - 51] = i;
          if (t === 58) hasGuardian = true;
          if (t >= 73 && t <= 77) hasSpark = true;
        }
        if (spawn < 0) spawn = firstEmpty >= 0 ? firstEmpty : W + 1;
        const ortho = (i) => {
          const nbs = [], x = i % W, y = (i / W) | 0;
          if (x > 0) nbs.push(i - 1);
          if (x < W - 1) nbs.push(i + 1);
          if (y > 0) nbs.push(i - W);
          if (y < H - 1) nbs.push(i + W);
          return nbs;
        };
        const isPass = (t) =>
          PASS.has(t) || isBallStart(t) || isWideTile(t) || (t >= 73 && t <= 77);
        const isFruit = (t) => t >= 21 && t <= 27;
        const zeroCost = (t) =>
          isPass(t) || isFruit(t) || t === 56 || (hasSpark && t === 59) ||
          (hasGuardian && t >= 13 && t <= 27);
        const bombCost = (t) => t === 13 || (t >= 28 && t <= 33);

        // 0-1 BFS from spawn: cost 0 for passable/fruits/bombs, cost 1 to break through 13 or a switch.
        const dist = new Int16Array(N).fill(-1);
        if (zeroCost(d[spawn])) {
          const dq = [spawn];
          dist[spawn] = 0;
          let head = 0;
          while (head < dq.length) {
            const u = dq[head++];
            const nbs = ortho(u), tu = d[u];
            if (tu >= 46 && tu <= 50 && portalExit[tu - 46] >= 0) nbs.push(portalExit[tu - 46]);
            for (const v of nbs) {
              const tv = d[v];
              const cost = zeroCost(tv) ? 0 : bombCost(tv) ? 1 : -1;
              if (cost < 0) continue;
              const nd = dist[u] + cost;
              if (dist[v] < 0 || nd < dist[v]) {
                dist[v] = nd;
                if (cost === 0) dq.splice(head, 0, v);
                else dq.push(v);
              }
            }
          }
        }

        let unreachableFruits = 0, maxFruitDist = 0;
        const bombDists = [];
        for (let i = 0; i < N; i++) {
          const t = d[i];
          if (t === 56 && dist[i] >= 0) bombDists.push(dist[i]);
          if (isFruit(t)) {
            if (dist[i] < 0) unreachableFruits++;
            else if (dist[i] > maxFruitDist) maxFruitDist = dist[i];
          }
        }
        bombDists.sort((a, b) => a - b);
        let accessibleBombs = 0;
        for (const bd of bombDists) if (bd <= accessibleBombs) accessibleBombs++;

        const reachableColours = new Set([startColour]);
        for (let i = 0; i < N; i++) {
          const t = d[i];
          if (t >= 28 && t <= 33 && ortho(i).some((nb) => dist[nb] >= 0 && (hasGuardian || dist[nb] <= accessibleBombs))) {
            reachableColours.add(t - 28);
          }
        }

        if (unreachableFruits) {
          out.push([
            "error",
            `${unreachableFruits} fruit${unreachableFruits === 1 ? " is" : "s are"} unreachable (blocked by unbreakable tiles).`,
          ]);
        }

        let unmatchedFruits = 0;
        let reportedMissingColour = false;
        for (let c = 0; c < 6; c++) {
          let n = 0;
          for (let i = 0; i < N; i++) if (d[i] === 21 + c && dist[i] >= 0) n++;
          if (n && !reachableColours.has(c)) {
            unmatchedFruits += n;
            if (!hasGuardian && !accessibleBombs) {
              out.push(["error", `${cap(COLOURS[c])} fruit, but no reachable ${COLOURS[c]} switch or bomb.`]);
              reportedMissingColour = true;
            }
          }
        }

        // Count pairwise-disjoint bomb-sealed fruit pockets as a lower bound on barrier bombs.
        let disjointPockets = 0;
        if (!hasGuardian && maxFruitDist > 0) {
          const seen = new Uint8Array(N);
          const usedBarriers = new Set();
          for (let i = 0; i < N; i++) {
            if (!isFruit(d[i]) || dist[i] <= 0 || seen[i]) continue;
            const q = [i], barriers = [];
            let hasActivePortalExit = false;
            seen[i] = 1;
            while (q.length) {
              const u = q.pop(), tu = d[u];
              if (isPortalExit(tu) && hasPortalEntry[tu - 51]) hasActivePortalExit = true;
              for (const v of ortho(u)) {
                const tv = d[v];
                if (zeroCost(tv)) {
                  if (!seen[v]) {
                    seen[v] = 1;
                    q.push(v);
                  }
                } else if (bombCost(tv)) {
                  barriers.push(v);
                }
              }
            }
            if (!hasActivePortalExit && barriers.length && barriers.every((b) => !usedBarriers.has(b))) {
              disjointPockets++;
              for (const b of barriers) usedBarriers.add(b);
            }
          }
        }

        const minBarrierBombs = Math.max(maxFruitDist, disjointPockets);
        const minBombsNeeded = minBarrierBombs + unmatchedFruits;
        if (!hasGuardian && minBombsNeeded > accessibleBombs && !(reportedMissingColour && minBarrierBombs === 0)) {
          out.push([
            "error",
            `Not enough bombs to break all fruits: need at least ${minBombsNeeded}, only ${accessibleBombs} reachable.`,
          ]);
        }
      }
      for (let k = 0; k < 5; k++) {
        const exits = count(51 + k, 51 + k);
        if (count(46 + k, 46 + k) && !exits) {
          out.push(["warn", `Portal ${k + 1} has an entrance but no exit.`]);
        } else if (exits > 1) {
          out.push(["warn", `Portal ${k + 1} has multiple exits: only the first is used.`]);
        }
      }
      for (let i = 0; i < N; i++) {
        const t = d[i];
        if ((t === 42 || t === 44) && i % W === W - 1) {
          out.push(["warn", "A flyer on the right edge sticks out of the room."]);
          break;
        }
      }
      if (!out.length) out.push(["ok", `Ready to play: ${fruits} fruit${fruits === 1 ? "" : "s"}.`]);
      return out;
    }

    // ---- UI sync ----
    function syncHover() {
      const el = $("editor-hover");
      if (hover < 0) {
        el.textContent = "";
        return;
      }
      const t = doc.data[hover];
      el.textContent = `x ${hover % W}, y ${(hover / W) | 0}: ${tileName(t)} (#${t})${PASS.has(t) ? "" : " \u00b7 solid"}`;
    }
    function syncStatus() {
      const list = $("editor-checks");
      list.textContent = "";
      for (const [kind, text] of problems()) {
        const li = document.createElement("li");
        li.className = "ed-check-" + kind;
        li.textContent = text;
        list.append(li);
      }
      const unsaved = snapshot() !== savedSnapshot;
      $("editor-save").textContent = doc.id ? (unsaved ? "Save*" : "Saved") : "Save to library";
      $("editor-undo").disabled = !undo.length;
      $("editor-redo").disabled = !redo.length;
    }
    function syncAll() {
      $("editor-name").value = doc.name;
      $("editor-game").value = String(doc.game);
      $("editor-bg").value = String(doc.data[N] & 15);
      buildBgOptions();
      buildPalette();
      syncLibrary();
      syncStatus();
      setTool(prefs.tool);
      $("editor-grid").checked = !!prefs.grid;
      $("editor-textures").value = prefs.textures;
      root.dataset.textures = prefs.textures;
      render();
    }
    function buildBgOptions() {
      const sel = $("editor-bg");
      if (sel.childElementCount) return;
      for (let b = 0; b < 16; b++) {
        const o = document.createElement("option");
        o.value = String(b);
        o.textContent = "Background " + (b + 1);
        sel.append(o);
      }
      sel.value = String(doc.data[N] & 15);
    }
    // ---- Template picker ----
    let selectedTemplate = null;
    const templatesModal = () => $("editor-templates");
    const templatesOpen = () => !templatesModal().hidden;
    function templateData(v) {
      if (v === "blank") return blankRoom();
      if (v === "clear") {
        const d = new Uint8Array(SIZE).fill(EMPTY);
        d[N] = doc.data[N];
        return d;
      }
      const bank = host.bank(doc.game), r = ORDER[+v + 3] - 1;
      return bank.slice(r * SIZE, r * SIZE + SIZE);
    }
    function isFreshBlank() {
      const b = blankRoom();
      return b.every((v, i) => v === doc.data[i]);
    }
    function syncTemplateSelection() {
      const fresh = isFreshBlank();
      const apply = $("editor-templates-apply");
      apply.disabled = !selectedTemplate;
      apply.textContent = fresh ? "Use template" : "Replace room";
      $("editor-templates-note").textContent = selectedTemplate
        ? fresh
          ? `Selected: ${selectedTemplate.label}.`
          : `Selected: ${selectedTemplate.label}. Replaces the current room (Ctrl+Z to undo).`
        : fresh
          ? "Choose a template to start from."
          : "Select a template to replace the current room (Ctrl+Z to undo).";
      for (const b of $("editor-templates-grid").querySelectorAll(".ed-tpl")) {
        const on = selectedTemplate?.id === b.dataset.template;
        b.classList.toggle("selected", on);
        b.setAttribute("aria-pressed", String(on));
      }
    }
    function openTemplates() {
      selectedTemplate = null;
      const gameName = doc.game === 2 ? "Frozen Fruits 2" : "Frozen Fruits";
      $("editor-templates-title").textContent = `Start from a template (${gameName})`;
      const body = $("editor-templates-grid");
      body.textContent = "";
      const addSection = (title, items) => {
        const h = document.createElement("h4");
        h.className = "ed-group";
        h.textContent = title;
        const grid = document.createElement("div");
        grid.className = "ed-tpl-grid";
        for (const [id, label] of items) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "ed-tpl";
          b.dataset.template = id;
          b.setAttribute("aria-pressed", "false");
          const thumb = thumbnail(templateData(id), doc.game, 1 / 3);
          thumb.className = "ed-tpl-thumb";
          const name = document.createElement("span");
          name.textContent = label;
          b.append(thumb, name);
          b.onclick = () => {
            selectedTemplate = { id, label };
            syncTemplateSelection();
          };
          grid.append(b);
        }
        body.append(h, grid);
      };
      addSection("Blank", [
        ["blank", "Empty room with walls"],
        ["clear", "Completely empty"],
      ]);
      addSection(
        "Copy of an existing room",
        Array.from({ length: 35 }, (_, i) => [String(i + 1), `Room ${i + 1}`]),
      );
      syncTemplateSelection();
      templatesModal().hidden = false;
      $("editor-templates-close").focus({ preventScroll: true });
    }
    function closeTemplates(restoreFocus = true) {
      if (!templatesOpen()) return;
      templatesModal().hidden = true;
      selectedTemplate = null;
      if (restoreFocus) $("editor-template-btn").focus({ preventScroll: true });
    }
    function applyTemplate() {
      if (!selectedTemplate) return;
      const { id, label } = selectedTemplate;
      pushUndo();
      doc.data = templateData(id);
      if (id !== "blank" && id !== "clear" && doc.name === "Untitled room") {
        doc.name = `Room ${id} remix`;
        $("editor-name").value = doc.name;
      }
      $("editor-bg").value = String(doc.data[N] & 15);
      paintSwatches($("editor-palette"));
      markSelected();
      closeTemplates(false);
      changed();
      flash(`Loaded ${label}. Press Ctrl+Z to undo.`);
      cvs.focus({ preventScroll: true });
    }
    function syncLibrary() {
      const ul = $("editor-library");
      ul.textContent = "";
      const maps = library();
      $("editor-library-empty").hidden = maps.length > 0;
      for (const m of maps) {
        let data;
        try {
          data = unb64(m.data);
        } catch {
          continue;
        }
        if (data.length !== SIZE) continue;
        const li = document.createElement("li");
        li.className = "ed-map" + (m.id === doc.id ? " current" : "");
        const thumb = thumbnail(data, m.game === 2 ? 2 : 1);
        thumb.className = "ed-thumb";
        const meta = document.createElement("div");
        meta.className = "ed-map-meta";
        const name = document.createElement("strong");
        name.textContent = m.name || "Untitled room";
        const sub = document.createElement("span");
        sub.textContent = (m.game === 2 ? "Frozen Fruits 2" : "Frozen Fruits") +
          (m.updated ? " \u00b7 " + new Date(m.updated).toLocaleDateString() : "");
        meta.append(name, sub);
        const btns = document.createElement("div");
        btns.className = "ed-map-buttons";
        const mk = (label, fn, cls = "") => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = label;
          if (cls) b.className = cls;
          b.onclick = fn;
          btns.append(b);
          return b;
        };
        mk("Play", () => host.play(m.game === 2 ? 2 : 1, data), "ed-primary");
        mk("Edit", () => {
          if (!confirmDiscard()) return;
          setDoc({ id: m.id, name: m.name || "Untitled room", game: m.game === 2 ? 2 : 1, data: data.slice() });
          saveDraft();
        });
        let armed = false;
        const del = mk("Delete", () => {
          if (!armed) {
            armed = true;
            del.textContent = "Confirm";
            setTimeout(() => {
              armed = false;
              del.textContent = "Delete";
            }, 2500);
            return;
          }
          store(libraryKey, library().filter((x) => x.id !== m.id));
          if (doc.id === m.id) {
            doc.id = null;
            saveDraft();
          }
          syncLibrary();
          syncStatus();
        }, "ed-danger");
        li.append(thumb, meta, btns);
        ul.append(li);
      }
    }
    function confirmDiscard() {
      return snapshot() === savedSnapshot ||
        window.confirm("Discard unsaved changes to \u201c" + doc.name + "\u201d?");
    }
    function flash(text, error = false) {
      const el = $("editor-flash");
      el.textContent = text;
      el.classList.toggle("error", error);
      clearTimeout(flash.t);
      flash.t = setTimeout(() => (el.textContent = ""), 4000);
    }

    // ---- Library, import, export ----
    function saveToLibrary() {
      const maps = library(), now = Date.now();
      if (!doc.id) doc.id = "m" + now.toString(36) + Math.random().toString(36).slice(2, 6);
      const entry = { id: doc.id, name: doc.name, game: doc.game, data: b64(doc.data), updated: now };
      const at = maps.findIndex((m) => m.id === doc.id);
      if (at >= 0) maps[at] = entry;
      else maps.unshift(entry);
      if (!store(libraryKey, maps)) {
        flash("Could not save: browser storage is unavailable or full.", true);
        return;
      }
      savedSnapshot = snapshot();
      saveDraft();
      syncLibrary();
      syncStatus();
      flash("Saved \u201c" + doc.name + "\u201d.");
    }
    function slug(s) {
      return (s || "room").trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").slice(0, 40) || "room";
    }
    function exportRoom() {
      const rows = [];
      for (let y = 0; y < H; y++) rows.push(Array.from(doc.data.subarray(y * W, y * W + W)));
      const json = JSON.stringify({
        format: "frozen-fruits-room",
        version: 1,
        name: doc.name,
        game: doc.game,
        background: doc.data[N] & 15,
        tiles: rows,
      }).replace(/\],\[/g, "],\n    [").replace('"tiles":[[', '"tiles":[\n    [');
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json + "\n"], { type: "application/json" }));
      a.download = slug(doc.name) + ".ffroom.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    function parseRoom(buf, fileName) {
      const bytes = new Uint8Array(buf);
      if (bytes.length === SIZE) {
        return { name: fileName.replace(/\.[^.]*$/, ""), game: doc.game, data: bytes.slice() };
      }
      const j = JSON.parse(new TextDecoder().decode(bytes));
      if (j?.format !== "frozen-fruits-room" || !Array.isArray(j.tiles) || j.tiles.length !== H) {
        throw new Error("not a Frozen Fruits room file");
      }
      const data = new Uint8Array(SIZE);
      j.tiles.forEach((row, y) => {
        if (!Array.isArray(row) || row.length !== W) throw new Error("row " + y + " is not 24 tiles wide");
        row.forEach((t, x) => {
          if (!Number.isInteger(t) || t < 0 || t > 255) throw new Error(`bad tile at ${x},${y}`);
          data[y * W + x] = t;
        });
      });
      data[N] = (j.background | 0) & 15;
      return { name: String(j.name || "Imported room").slice(0, 60), game: j.game === 2 ? 2 : 1, data };
    }
    $("editor-import-file").onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      if (!confirmDiscard()) return;
      try {
        const r = parseRoom(await f.arrayBuffer(), f.name);
        setDoc({ id: null, ...r }, false);
        savedSnapshot = "";
        saveDraft();
        syncStatus();
        flash("Imported \u201c" + r.name + "\u201d. Save it to keep it in the library.");
      } catch (err) {
        flash("Import failed: " + err.message, true);
      }
    };

    // ---- Controls ----
    for (const b of root.querySelectorAll("[data-tool]")) b.onclick = () => setTool(b.dataset.tool);
    $("editor-undo").onclick = () => doUndo(undo, redo);
    $("editor-redo").onclick = () => doUndo(redo, undo);
    $("editor-grid").onchange = (e) => {
      prefs.grid = e.target.checked;
      store(prefsKey, prefs);
      render();
    };
    const texSel = $("editor-textures");
    for (const m of modes) {
      const o = document.createElement("option");
      o.value = m;
      o.textContent = { original: "Original textures", vector: "Vector textures", hd: "HD textures" }[m] || m;
      texSel.append(o);
    }
    function setTextures(m) {
      if (!modes.includes(m)) return;
      prefs.textures = m;
      texSel.value = m;
      root.dataset.textures = m;
      store(prefsKey, prefs);
      paintSwatches($("editor-palette"));
      markSelected();
      syncLibrary();
      render();
    }
    texSel.onchange = (e) => setTextures(e.target.value);
    // Re-render at a sharper resolution when the canvas is resized.
    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        if (open && smooth() && mainScale() !== canvasScale) render();
      }).observe(cvs);
    }
    $("editor-name").oninput = (e) => {
      doc.name = e.target.value.slice(0, 60) || "Untitled room";
      saveDraft();
      syncStatus();
    };
    $("editor-game").onchange = (e) => {
      doc.game = +e.target.value === 2 ? 2 : 1;
      saveDraft();
      buildPalette();
      syncStatus();
      render();
    };
    $("editor-bg").onchange = (e) => {
      pushUndo();
      doc.data[N] = +e.target.value & 15;
      paintSwatches($("editor-palette"));
      markSelected();
      changed();
    };
    $("editor-template-btn").onclick = openTemplates;
    $("editor-templates-close").onclick = () => closeTemplates();
    $("editor-templates-cancel").onclick = () => closeTemplates();
    $("editor-templates-apply").onclick = applyTemplate;
    templatesModal().addEventListener("click", (e) => {
      if (e.target === templatesModal()) closeTemplates();
    });
    $("editor-new").onclick = () => {
      if (!confirmDiscard()) return;
      setDoc(newDoc(doc.game));
      saveDraft();
    };
    $("editor-save").onclick = saveToLibrary;
    $("editor-export").onclick = exportRoom;
    $("editor-import").onclick = () => $("editor-import-file").click();
    $("editor-play").onclick = () => {
      const err = problems().find(([k]) => k === "error");
      if (err && !window.confirm(err[1] + " Play anyway?")) return;
      host.play(doc.game, doc.data.slice());
    };
    $("editor-close").onclick = () => close();
    root.addEventListener("keydown", (e) => {
      if (templatesOpen()) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeTemplates();
        }
        return;
      }
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        e.preventDefault();
        if (stroke) {
          stroke = null;
          if (undo.length) doc.data = undo.pop();
          render();
        } else close();
        return;
      }
      if (typing) return;
      if (mod && k === "z") {
        e.preventDefault();
        e.shiftKey ? doUndo(redo, undo) : doUndo(undo, redo);
      } else if (mod && k === "y") {
        e.preventDefault();
        doUndo(redo, undo);
      } else if (mod && k === "s") {
        e.preventDefault();
        saveToLibrary();
      } else if (mod) return;
      else if (k === "b" || k === "d") setTool("draw");
      else if (k === "r") setTool("rect");
      else if (k === "f") setTool("fill");
      else if (k === "i") setTool("pick");
      else if (k === "g") {
        prefs.grid = !prefs.grid;
        $("editor-grid").checked = prefs.grid;
        store(prefsKey, prefs);
        render();
      } else if (k === "t") {
        setTextures(modes[(modes.indexOf(prefs.textures) + 1) % modes.length]);
      } else if (k === "e") selectTile(EMPTY);
      else if (k === "p" || e.key === "Enter") $("editor-play").click();
      else return;
      e.preventDefault();
    });

    // ---- Open / close ----
    function show(message) {
      if (!doc) restoreDraft();
      open = true;
      root.hidden = false;
      document.body.classList.add("editor-open");
      host.onToggle?.(true);
      syncAll();
      if (message) flash(message);
      cvs.focus({ preventScroll: true });
    }
    function close() {
      if (!open) return;
      closeTemplates(false);
      open = false;
      root.hidden = true;
      document.body.classList.remove("editor-open");
      host.onToggle?.(false);
    }
    // Load a saved room by its library id (for #/editor/<id> links). Returns
    // false when there is no such room or unsaved changes are kept.
    function editSaved(id) {
      if (!doc) restoreDraft();
      if (doc.id === id) return true;
      const m = library().find((x) => x.id === id);
      let data;
      try {
        data = m && unb64(m.data);
      } catch {
        data = null;
      }
      if (!data || data.length !== SIZE) {
        if (open) flash("That room is not in this browser’s library.", true);
        return false;
      }
      if (!confirmDiscard()) return false;
      setDoc({ id: m.id, name: m.name || "Untitled room", game: m.game === 2 ? 2 : 1, data: data.slice() });
      saveDraft();
      return true;
    }
    return {
      open: show,
      close,
      isOpen: () => open,
      roomId: () => doc?.id ?? null,
      edit: editSaved,
      refresh: () => {
        if (open) {
          paintSwatches($("editor-palette"));
          markSelected();
          syncLibrary();
          render();
        }
      },
    };
  }
  return { create };
})();
