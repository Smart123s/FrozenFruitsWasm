/* Asset provider shared by the standalone and static-site builds. */
window.FrozenAssets = (() => {
  "use strict";
  const config = window.FROZEN_CONFIG;
  const decoded = new Map(), pending = new Map();
  const entries = config.paths;
  function path(name) {
    if (!(name in entries)) throw Error("Unknown asset: " + name);
    return new URL(entries[name], document.baseURI).href;
  }
  function get(name) {
    if (decoded.has(name)) return Promise.resolve(decoded.get(name));
    if (pending.has(name)) return pending.get(name);
    const p = (async () => {
      let b;
      if (config.embedded && name in config.embedded) {
        const raw = atob(config.embedded[name]);
        b = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
      } else {
        const response = await fetch(path(name));
        if (!response.ok) throw Error(name + ": HTTP " + response.status);
        b = new Uint8Array(await response.arrayBuffer());
      }
      decoded.set(name, b);
      return b;
    })().finally(() => pending.delete(name));
    pending.set(name, p);
    return p;
  }
  function bytes(name) {
    const b = decoded.get(name);
    if (!b) throw Error("Asset not prepared: " + name);
    return b;
  }
  function image(name) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(Error("Cannot load image " + name));
      const mime = name.endsWith(".svg") ? "image/svg+xml" : "image/png";
      img.src = config.embedded
        ? `data:${mime};base64,` + config.embedded[name]
        : path(name);
    });
  }
  function rasterize(img, scale) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    c.height = Math.max(
      1,
      Math.round((img.naturalHeight || img.height) * scale),
    );
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  async function worker() {
    if (!config.embedded) return new Worker(path("slopgs-worker.js"));
    const b = await get("slopgs-worker.js");
    const url = URL.createObjectURL(new Blob([b], { type: "text/javascript" }));
    try {
      return new Worker(url);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  return {
    get,
    bytes,
    image,
    rasterize,
    worker,
    path,
    has: (n) => n in entries,
    config,
  };
})();
