import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const W = 24, H = 20, N = W * H, TW = 33, TH = 30, EMPTY = 34;
const draftKey = "frozen-fruits-wasm-editor-draft-v1";

function makeCtx() {
  return {
    setTransform() {},
    clearRect() {},
    drawImage() {},
    fillRect() {},
    strokeRect() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke() {},
    fill() {},
    strokeText() {},
    fillText() {},
  };
}

class FakeElement {
  constructor(tag, id = "") {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.width = 0;
    this.height = 0;
    this.className = "";
    this.classes = new Set();
    this.classList = {
      add: (c) => this.classes.add(c),
      remove: (c) => this.classes.delete(c),
      toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)),
      contains: (c) => this.classes.has(c),
    };
    this._text = "";
  }
  get textContent() {
    if (this.children.length) return this.children.map((c) => c.textContent).join("");
    return this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  get childElementCount() {
    return this.children.length;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeElement) {
        n.parentElement = this;
        this.children.push(n);
      }
    }
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, ev = {}) {
    const e = { preventDefault() {}, target: this, ...ev };
    for (const fn of this.listeners.get(type) || []) fn(e);
  }
  querySelectorAll(sel) {
    const out = [];
    const match = (el) => {
      if (sel === "[data-tool]") return "tool" in el.dataset;
      if (sel === ".ed-tile") return el.className.split(/\s+/).includes("ed-tile");
      if (sel === ".ed-tile canvas") {
        return el.tagName === "CANVAS" && el.parentElement?.className.split(/\s+/).includes("ed-tile");
      }
      return false;
    };
    const walk = (el) => {
      for (const c of el.children) {
        if (match(c)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  getContext() {
    return makeCtx();
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: W * TW, height: H * TH };
  }
  setPointerCapture() {}
  focus() {}
  click() {
    this.onclick?.();
  }
}

function createHarness(initialStorage = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const byId = new Map();
  const make = (tag, id) => {
    const el = new FakeElement(tag, id);
    if (id) byId.set(id, el);
    return el;
  };

  const root = make("section", "editor");
  const ids = [
    ["canvas", "editor-canvas"],
    ["canvas", "editor-current-tile"],
    ["span", "editor-current-name"],
    ["div", "editor-palette"],
    ["span", "editor-hover"],
    ["ul", "editor-checks"],
    ["button", "editor-save"],
    ["button", "editor-undo"],
    ["button", "editor-redo"],
    ["input", "editor-name"],
    ["select", "editor-game"],
    ["select", "editor-bg"],
    ["input", "editor-grid"],
    ["select", "editor-textures"],
    ["select", "editor-template"],
    ["ul", "editor-library"],
    ["p", "editor-library-empty"],
    ["p", "editor-flash"],
    ["input", "editor-import-file"],
    ["button", "editor-new"],
    ["button", "editor-export"],
    ["button", "editor-import"],
    ["button", "editor-play"],
    ["button", "editor-close"],
  ];
  for (const [tag, id] of ids) root.append(make(tag, id));
  const toolButtons = {};
  for (const tool of ["draw", "rect", "fill", "pick"]) {
    const b = make("button");
    b.dataset.tool = tool;
    toolButtons[tool] = b;
    root.append(b);
  }

  const body = new FakeElement("body");
  const doc = {
    body,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
  };
  const win = {
    document: doc,
    devicePixelRatio: 1,
    confirm: () => true,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
  };
  const sandbox = {
    window: win,
    document: doc,
    localStorage: win.localStorage,
    HTMLInputElement: class {},
    HTMLSelectElement: class {},
    Uint8Array,
    Set,
    Array,
    Object,
    String,
    Number,
    Math,
    JSON,
    Date,
    Error,
    TextDecoder,
    URL,
    Blob,
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    setTimeout,
    clearTimeout,
  };
  const code = fs.readFileSync(new URL("../src/web/editor.js", import.meta.url), "utf8");
  vm.runInNewContext(code, sandbox, { filename: "src/web/editor.js" });

  const bank = new Uint8Array(39 * (N + 1)).fill(EMPTY);
  const editor = win.FrozenEditor.create({
    game: () => 1,
    bank: () => bank,
    textureModes: () => ["original"],
    defaultTextures: () => "original",
    images: () => ({ bg: {}, bgScale: 1, atlas: {}, scale: 1 }),
    play() {},
  });
  editor.open();

  const cvs = byId.get("editor-canvas");
  const selectTile = (t) => {
    const btn = root.querySelectorAll(".ed-tile").find((b) => +b.dataset.tile === t);
    assert.ok(btn, `palette tile ${t} exists`);
    btn.click();
  };
  const selectTool = (tool) => toolButtons[tool].click();
  const pt = (x, y, extra = {}) => ({
    clientX: x * TW + 5,
    clientY: y * TH + 5,
    button: 0,
    pointerId: 1,
    ...extra,
  });
  const clickCell = (x, y) => {
    cvs.dispatch("pointerdown", pt(x, y));
    cvs.dispatch("pointerup", pt(x, y));
  };
  const dragCells = (cells) => {
    cvs.dispatch("pointerdown", pt(cells[0][0], cells[0][1]));
    for (let i = 1; i < cells.length; i++) {
      cvs.dispatch("pointermove", pt(cells[i][0], cells[i][1]));
    }
    const last = cells[cells.length - 1];
    cvs.dispatch("pointerup", pt(last[0], last[1]));
  };
  const room = () => {
    const saved = JSON.parse(storage.get(draftKey));
    return Uint8Array.from(Buffer.from(saved.data, "base64"));
  };
  const countTile = (t) => {
    const d = room();
    let n = 0;
    for (let i = 0; i < N; i++) if (d[i] === t) n++;
    return n;
  };
  const checks = () => byId.get("editor-checks").children.map((li) => li.textContent);

  return { editor, byId, selectTile, selectTool, clickCell, dragCells, room, countTile, checks };
}

// 1. Draw tool: only one portal destination per colour; different colours coexist.
{
  const h = createHarness();
  h.selectTool("draw");
  h.selectTile(51);
  h.clickCell(3, 3);
  assert.equal(h.room()[3 * W + 3], 51);
  assert.equal(h.countTile(51), 1);

  // Placing the same portal destination elsewhere replaces the previous one.
  h.clickCell(6, 4);
  assert.equal(h.room()[3 * W + 3], EMPTY, "previous portal 1 exit cleared");
  assert.equal(h.room()[4 * W + 6], 51, "new portal 1 exit placed");
  assert.equal(h.countTile(51), 1);

  // Dragging keeps only the final cell.
  h.dragCells([[7, 4], [8, 4], [9, 4]]);
  assert.equal(h.room()[4 * W + 6], EMPTY);
  assert.equal(h.room()[4 * W + 7], EMPTY);
  assert.equal(h.room()[4 * W + 8], EMPTY);
  assert.equal(h.room()[4 * W + 9], 51);
  assert.equal(h.countTile(51), 1);

  // Undo restores previous position.
  h.byId.get("editor-undo").click();
  assert.equal(h.room()[4 * W + 6], 51);
  assert.equal(h.room()[4 * W + 9], EMPTY);
  assert.equal(h.countTile(51), 1);

  // Other portal colours can each have their own destination simultaneously.
  for (let k = 1; k < 5; k++) {
    h.selectTile(51 + k);
    h.clickCell(10 + k, 5);
  }
  for (let k = 0; k < 5; k++) {
    assert.equal(h.countTile(51 + k), 1, `portal ${k + 1} exit preserved`);
  }

  // Multiple portal entrances of the same colour remain allowed.
  h.selectTile(46);
  h.clickCell(2, 2);
  h.clickCell(3, 2);
  h.clickCell(4, 2);
  assert.equal(h.countTile(46), 3, "multiple portal 1 entrances allowed");
}

// 2. Fill tool: never flood-fills portal destinations or ball starts.
{
  const h = createHarness();
  h.selectTool("draw");
  h.selectTile(52);
  h.clickCell(4, 4);
  assert.equal(h.countTile(52), 1);

  h.selectTool("fill");
  h.clickCell(10, 10);
  assert.equal(h.room()[4 * W + 4], EMPTY, "fill moved previous portal 2 exit");
  assert.equal(h.room()[10 * W + 10], 52, "fill placed portal 2 exit at target");
  assert.equal(h.countTile(52), 1, "fill did not create duplicate portal 2 exits");

  h.selectTile(35);
  h.clickCell(12, 10);
  let starts = 0;
  const d = h.room();
  for (let i = 0; i < N; i++) if (d[i] >= 35 && d[i] <= 40) starts++;
  assert.equal(starts, 1, "fill keeps only one ball start");
}

// 3. Rect tool: places only one portal destination without wiping other tiles in the rect.
{
  const h = createHarness();
  h.selectTool("draw");
  h.selectTile(7); // wall
  h.clickCell(5, 5);
  h.selectTile(53);
  h.clickCell(2, 2);

  h.selectTool("rect");
  h.dragCells([[4, 4], [7, 7]]);
  assert.equal(h.room()[2 * W + 2], EMPTY, "previous portal 3 exit cleared");
  assert.equal(h.room()[7 * W + 7], 53, "portal 3 exit placed at rect end");
  assert.equal(h.room()[5 * W + 5], 7, "interior wall preserved during unique-tile rect");
  assert.equal(h.countTile(53), 1, "rect did not create duplicate portal 3 exits");
}

// 4. Draft with pre-existing duplicate exits warns, and placing that colour cleans them up.
{
  const data = new Uint8Array(N + 1).fill(EMPTY);
  data[2 * W + 2] = 21; // fruit
  data[2 * W + 3] = 35; // ball start
  data[4 * W + 4] = 54;
  data[4 * W + 8] = 54;
  const h = createHarness({
    [draftKey]: JSON.stringify({
      id: null,
      name: "Dup exits",
      game: 1,
      data: Buffer.from(data).toString("base64"),
      saved: "",
    }),
  });
  assert.ok(
    h.checks().some((m) => m.includes("Portal 4 has multiple exits")),
    `expected duplicate exit warning, got: ${JSON.stringify(h.checks())}`,
  );
  h.selectTool("draw");
  h.selectTile(54);
  h.clickCell(4, 4);
  assert.equal(h.countTile(54), 1, "clicking existing duplicate removes extra copies");
  assert.equal(h.room()[4 * W + 8], EMPTY);
  assert.ok(!h.checks().some((m) => m.includes("multiple exits")));
}

console.log("PASS: editor allows only one portal destination per colour (draw, rect, fill, undo, checks)");
