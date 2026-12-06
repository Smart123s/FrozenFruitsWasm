/* Batched WebGL 2 / WebGL 1 instanced sprite renderer with sharp-bilinear
   pixel-art presentation and seam-free HiDPI SVG texture sampling. */
window.FrozenRenderer = (() => {
  "use strict";

  const MAX_BATCH = 2048;

  const QUAD_VS = `
    precision highp float;
    attribute vec2 a_corner;
    attribute vec4 a_dst;
    attribute vec4 a_src;
    uniform vec2 u_res;
    uniform vec4 u_view;
    uniform vec2 u_texNative;
    uniform vec2 u_texPx;
    uniform float u_inset;
    varying vec2 v_uv;
    varying vec4 v_bounds;
    void main() {
      vec2 pos = u_view.xy + (a_dst.xy + a_corner * a_dst.zw) * u_view.zw;
      vec2 ndc = (pos / u_res) * 2.0 - 1.0;
      gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      vec2 uv0 = a_src.xy / u_texNative;
      vec2 uv1 = (a_src.xy + a_src.zw) / u_texNative;
      v_uv = mix(uv0, uv1, a_corner);
      if (u_inset > 0.5) {
        vec2 pad = 0.5 / max(u_texPx, vec2(1.0));
        vec2 lo = min(uv0, uv1) + pad;
        vec2 hi = max(uv0, uv1) - pad;
        v_bounds = vec4(min(lo, hi), max(lo, hi));
      } else {
        v_bounds = vec4(0.0, 0.0, 1.0, 1.0);
      }
    }
  `;

  const QUAD_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D u_tex;
    varying vec2 v_uv;
    varying vec4 v_bounds;
    void main() {
      vec4 c = texture2D(u_tex, clamp(v_uv, v_bounds.xy, v_bounds.zw));
      if (c.a < 0.004) discard;
      gl_FragColor = c;
    }
  `;

  const RECT_VS = `
    precision highp float;
    attribute vec2 a_corner;
    uniform vec2 u_res;
    uniform vec4 u_view;
    uniform vec4 u_rect;
    void main() {
      vec2 pos = u_view.xy + (u_rect.xy + a_corner * u_rect.zw) * u_view.zw;
      vec2 ndc = (pos / u_res) * 2.0 - 1.0;
      gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
    }
  `;

  const RECT_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform vec4 u_colA;
    uniform vec4 u_colB;
    uniform float u_striped;
    void main() {
      if (u_striped > 0.5 && mod(floor(gl_FragCoord.y), 2.0) >= 0.5) {
        gl_FragColor = u_colB;
      } else {
        gl_FragColor = u_colA;
      }
    }
  `;

  const PRESENT_VS = `
    precision highp float;
    attribute vec2 a_corner;
    varying vec2 v_uv;
    void main() {
      v_uv = a_corner;
      gl_Position = vec4(a_corner * 2.0 - 1.0, 0.0, 1.0);
    }
  `;

  // Exact sharp-bilinear: integer-crisp pixel interiors with 1-screen-pixel
  // anti-aliased transitions at fractional display/zoom ratios.
  const PRESENT_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D u_tex;
    uniform vec2 u_srcSize;
    uniform vec2 u_scale;
    varying vec2 v_uv;
    void main() {
      vec2 texel = v_uv * u_srcSize;
      vec2 base = floor(texel);
      vec2 frac = texel - base;
      vec2 s = clamp(frac * u_scale, 0.0, 0.5) +
               clamp((frac - 1.0) * u_scale + 0.5, 0.0, 0.5);
      vec2 uv = (base + s) / u_srcSize;
      gl_FragColor = texture2D(u_tex, uv);
    }
  `;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw Error("WebGL shader error: " + log);
    }
    return sh;
  }

  function link(gl, vsSrc, fsSrc) {
    const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw Error("WebGL link error: " + log);
    }
    return prog;
  }

  function parseHex(hex) {
    const n = parseInt(hex.slice(1), 16);
    if (hex.length === 4) {
      return [
        ((n >> 8) & 15) / 15,
        ((n >> 4) & 15) / 15,
        (n & 15) / 15,
        1,
      ];
    }
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }

  function create(canvas, onRestore) {
    const opts = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    };
    let gl = canvas.getContext("webgl2", opts);
    let isGL2 = !!gl;
    let instExt = null;
    if (!gl) {
      gl = canvas.getContext("webgl", opts) ||
        canvas.getContext("experimental-webgl", opts);
      if (!gl) return null;
      instExt = gl.getExtension("ANGLE_instanced_arrays");
      if (!instExt) return null;
    }

    const drawInstanced = isGL2
      ? (mode, first, count, instances) =>
        gl.drawArraysInstanced(mode, first, count, instances)
      : (mode, first, count, instances) =>
        instExt.drawArraysInstancedANGLE(mode, first, count, instances);
    const attribDivisor = isGL2
      ? (loc, div) => gl.vertexAttribDivisor(loc, div)
      : (loc, div) => instExt.vertexAttribDivisorANGLE(loc, div);

    let quadProg, rectProg, presentProg;
    let quadLoc, rectLoc, presentLoc;
    let unitBuf, instBuf;
    let fbo = null, fboTex = null, fboW = 0, fboH = 0;
    let lost = false;
    const textures = new Map();
    const batch = new Float32Array(MAX_BATCH * 8);
    let batchCount = 0;
    let batchTex = null;

    let targetW = 640, targetH = 480;
    let backW = 640, backH = 480;
    let logicalW = 640, logicalH = 480;
    let useFbo = false;
    let viewX = 0, viewY = 0, viewSX = 1, viewSY = 1;
    let activeProg = null;

    function initGL() {
      quadProg = link(gl, QUAD_VS, QUAD_FS);
      rectProg = link(gl, RECT_VS, RECT_FS);
      presentProg = link(gl, PRESENT_VS, PRESENT_FS);

      quadLoc = {
        corner: gl.getAttribLocation(quadProg, "a_corner"),
        dst: gl.getAttribLocation(quadProg, "a_dst"),
        src: gl.getAttribLocation(quadProg, "a_src"),
        res: gl.getUniformLocation(quadProg, "u_res"),
        view: gl.getUniformLocation(quadProg, "u_view"),
        texNative: gl.getUniformLocation(quadProg, "u_texNative"),
        texPx: gl.getUniformLocation(quadProg, "u_texPx"),
        inset: gl.getUniformLocation(quadProg, "u_inset"),
        tex: gl.getUniformLocation(quadProg, "u_tex"),
      };
      rectLoc = {
        corner: gl.getAttribLocation(rectProg, "a_corner"),
        res: gl.getUniformLocation(rectProg, "u_res"),
        view: gl.getUniformLocation(rectProg, "u_view"),
        rect: gl.getUniformLocation(rectProg, "u_rect"),
        colA: gl.getUniformLocation(rectProg, "u_colA"),
        colB: gl.getUniformLocation(rectProg, "u_colB"),
        striped: gl.getUniformLocation(rectProg, "u_striped"),
      };
      presentLoc = {
        corner: gl.getAttribLocation(presentProg, "a_corner"),
        tex: gl.getUniformLocation(presentProg, "u_tex"),
        srcSize: gl.getUniformLocation(presentProg, "u_srcSize"),
        scale: gl.getUniformLocation(presentProg, "u_scale"),
      };

      unitBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
        gl.STATIC_DRAW,
      );

      instBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, batch.byteLength, gl.DYNAMIC_DRAW);

      fbo = gl.createFramebuffer();
      fboTex = null;
      fboW = 0;
      fboH = 0;
      activeProg = null;

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }

    initGL();

    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;

    function uploadRaw(entry) {
      if (lost) return;
      if (!entry.tex) entry.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      const filt = entry.linear ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        entry.source,
      );
      entry.pxW = entry.source.naturalWidth || entry.source.width ||
        entry.nativeW;
      entry.pxH = entry.source.naturalHeight || entry.source.height ||
        entry.nativeH;
    }

    function uploadTexture(key, source, nativeW, nativeH, linear) {
      let entry = textures.get(key);
      if (!entry) {
        entry = { tex: null, source, nativeW, nativeH, pxW: nativeW, pxH: nativeH, linear };
        textures.set(key, entry);
      } else {
        entry.source = source;
        entry.nativeW = nativeW;
        entry.nativeH = nativeH;
        entry.linear = linear;
      }
      uploadRaw(entry);
    }

    function ensureFbo(w, h) {
      if (fboTex && fboW === w && fboH === h) return;
      fboW = w;
      fboH = h;
      if (!fboTex) fboTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        fboTex,
        0,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function bindQuadPipeline() {
      if (activeProg === quadProg) return;
      activeProg = quadProg;
      gl.useProgram(quadProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf);
      gl.enableVertexAttribArray(quadLoc.corner);
      gl.vertexAttribPointer(quadLoc.corner, 2, gl.FLOAT, false, 0, 0);
      attribDivisor(quadLoc.corner, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.enableVertexAttribArray(quadLoc.dst);
      gl.vertexAttribPointer(quadLoc.dst, 4, gl.FLOAT, false, 32, 0);
      attribDivisor(quadLoc.dst, 1);
      gl.enableVertexAttribArray(quadLoc.src);
      gl.vertexAttribPointer(quadLoc.src, 4, gl.FLOAT, false, 32, 16);
      attribDivisor(quadLoc.src, 1);

      gl.uniform1i(quadLoc.tex, 0);
    }

    function bindRectPipeline() {
      if (activeProg === rectProg) return;
      activeProg = rectProg;
      gl.useProgram(rectProg);
      if (quadLoc.dst >= 0) {
        gl.disableVertexAttribArray(quadLoc.dst);
        attribDivisor(quadLoc.dst, 0);
      }
      if (quadLoc.src >= 0) {
        gl.disableVertexAttribArray(quadLoc.src);
        attribDivisor(quadLoc.src, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf);
      gl.enableVertexAttribArray(rectLoc.corner);
      gl.vertexAttribPointer(rectLoc.corner, 2, gl.FLOAT, false, 0, 0);
      attribDivisor(rectLoc.corner, 0);
    }

    function flush() {
      if (lost || batchCount === 0 || !batchTex) {
        batchCount = 0;
        return;
      }
      const entry = textures.get(batchTex);
      if (!entry || !entry.tex) {
        batchCount = 0;
        return;
      }
      bindQuadPipeline();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.uniform2f(quadLoc.res, logicalW, logicalH);
      gl.uniform4f(quadLoc.view, viewX, viewY, viewSX, viewSY);
      gl.uniform2f(quadLoc.texNative, entry.nativeW, entry.nativeH);
      gl.uniform2f(quadLoc.texPx, entry.pxW, entry.pxH);
      gl.uniform1f(quadLoc.inset, entry.linear ? 1.0 : 0.0);
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.subarray(0, batchCount * 8));
      drawInstanced(gl.TRIANGLE_STRIP, 0, 4, batchCount);
      batchCount = 0;
    }

    function drawWasmQuads(texKey, float32View, count) {
      if (lost || count <= 0) return;
      flush();
      const entry = textures.get(texKey);
      if (!entry || !entry.tex) return;
      bindQuadPipeline();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.uniform2f(quadLoc.res, logicalW, logicalH);
      gl.uniform4f(quadLoc.view, viewX, viewY, viewSX, viewSY);
      gl.uniform2f(quadLoc.texNative, entry.nativeW, entry.nativeH);
      gl.uniform2f(quadLoc.texPx, entry.pxW, entry.pxH);
      gl.uniform1f(quadLoc.inset, entry.linear ? 1.0 : 0.0);
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      // Upload directly from WASM linear memory view in chunks if > MAX_BATCH.
      let offset = 0;
      while (offset < count) {
        const n = Math.min(MAX_BATCH, count - offset);
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          float32View.subarray(offset * 8, (offset + n) * 8),
        );
        drawInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        offset += n;
      }
    }

    function quad(texKey, dx, dy, dw, dh, sx, sy, sw, sh) {
      if (lost || dw <= 0 || dh <= 0) return;
      if (batchTex !== texKey || batchCount >= MAX_BATCH) {
        flush();
        batchTex = texKey;
      }
      const o = batchCount * 8;
      batch[o] = dx;
      batch[o + 1] = dy;
      batch[o + 2] = dw;
      batch[o + 3] = dh;
      batch[o + 4] = sx;
      batch[o + 5] = sy;
      batch[o + 6] = sw;
      batch[o + 7] = sh;
      batchCount++;
    }

    function drawRectRaw(x, y, w, h, colA, colB, striped) {
      if (lost || w <= 0 || h <= 0) return;
      flush();
      bindRectPipeline();
      gl.uniform2f(rectLoc.res, logicalW, logicalH);
      gl.uniform4f(rectLoc.view, viewX, viewY, viewSX, viewSY);
      gl.uniform4f(rectLoc.rect, x, y, w, h);
      gl.uniform4fv(rectLoc.colA, colA);
      gl.uniform4fv(rectLoc.colB, colB);
      gl.uniform1f(rectLoc.striped, striped ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    const colorCache = new Map();
    function getColor(hex) {
      let c = colorCache.get(hex);
      if (!c) {
        c = new Float32Array(parseHex(hex));
        colorCache.set(hex, c);
      }
      return c;
    }

    function rect(x, y, w, h, hex) {
      const c = getColor(hex);
      drawRectRaw(x, y, w, h, c, c, false);
    }

    function stripedRect(x, y, w, h, hexA, hexB, border) {
      drawRectRaw(x, y, w, h, getColor(hexA), getColor(hexB), true);
      if (border) {
        const px = logicalW / Math.max(1, targetW) / Math.max(0.001, viewSX);
        const py = logicalH / Math.max(1, targetH) / Math.max(0.001, viewSY);
        const c1 = getColor("#2131a5");
        const c2 = getColor("#7b8cde");
        drawRectRaw(x, y, w, py, c1, c1, false);
        drawRectRaw(x, y, px, h, c1, c1, false);
        drawRectRaw(x + w - px, y, px, h, c2, c2, false);
        drawRectRaw(x, y + h - py, w, py, c2, c2, false);
      }
    }

    function setView(ox, oy, sx = 1, sy = 1) {
      if (ox === viewX && oy === viewY && sx === viewSX && sy === viewSY) return;
      flush();
      viewX = ox;
      viewY = oy;
      viewSX = sx;
      viewSY = sy;
    }

    function setClip(x, y, w, h) {
      if (lost) return;
      flush();
      const px0 = Math.round((viewX + x * viewSX) * targetW / logicalW);
      const py0 = Math.round((viewY + y * viewSY) * targetH / logicalH);
      const px1 = Math.round((viewX + (x + w) * viewSX) * targetW / logicalW);
      const py1 = Math.round((viewY + (y + h) * viewSY) * targetH / logicalH);
      const sw = Math.max(0, px1 - px0);
      const sh = Math.max(0, py1 - py0);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(px0, targetH - py1, sw, sh);
    }

    function clearClip() {
      if (lost) return;
      flush();
      gl.disable(gl.SCISSOR_TEST);
    }

    function beginFrame(bw, bh, lw, lh, pixelArtSharp) {
      if (lost) return false;
      backW = bw;
      backH = bh;
      logicalW = lw;
      logicalH = lh;
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      useFbo = !!pixelArtSharp && (bw !== lw || bh !== lh);
      if (useFbo) {
        ensureFbo(lw, lh);
        targetW = lw;
        targetH = lh;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      } else {
        targetW = bw;
        targetH = bh;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, targetW, targetH);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      viewX = 0;
      viewY = 0;
      viewSX = 1;
      viewSY = 1;
      batchCount = 0;
      batchTex = null;
      return true;
    }

    function presentFbo() {
      if (lost || !useFbo) return;
      flush();
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, backW, backH);
      gl.disable(gl.BLEND);
      activeProg = presentProg;
      gl.useProgram(presentProg);
      if (quadLoc.dst >= 0) {
        gl.disableVertexAttribArray(quadLoc.dst);
        attribDivisor(quadLoc.dst, 0);
      }
      if (quadLoc.src >= 0) {
        gl.disableVertexAttribArray(quadLoc.src);
        attribDivisor(quadLoc.src, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf);
      gl.enableVertexAttribArray(presentLoc.corner);
      gl.vertexAttribPointer(presentLoc.corner, 2, gl.FLOAT, false, 0, 0);
      attribDivisor(presentLoc.corner, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      gl.uniform1i(presentLoc.tex, 0);
      gl.uniform2f(presentLoc.srcSize, fboW, fboH);
      gl.uniform2f(presentLoc.scale, backW / fboW, backH / fboH);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND);
      useFbo = false;
      targetW = backW;
      targetH = backH;
      viewX = 0;
      viewY = 0;
      viewSX = 1;
      viewSY = 1;
    }

    function endFrame() {
      if (lost) return;
      flush();
      gl.disable(gl.SCISSOR_TEST);
      if (useFbo) presentFbo();
    }

    function readPixels(x, y, w, h) {
      if (lost) return new Uint8Array(w * h * 4);
      const raw = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(x, backH - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const out = new Uint8Array(w * h * 4);
      const row = w * 4;
      for (let r = 0; r < h; r++) {
        out.set(raw.subarray((h - 1 - r) * row, (h - r) * row), r * row);
      }
      return out;
    }

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      lost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      lost = false;
      for (const entry of textures.values()) entry.tex = null;
      initGL();
      for (const entry of textures.values()) uploadRaw(entry);
      if (onRestore) onRestore();
    });

    return {
      kind: isGL2 ? "webgl2" : "webgl1",
      maxTextureSize,
      uploadTexture,
      beginFrame,
      presentFbo,
      endFrame,
      setView,
      setClip,
      clearClip,
      drawWasmQuads,
      quad,
      rect,
      stripedRect,
      flush,
      readPixels,
    };
  }

  return { create };
})();
