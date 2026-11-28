// Twinkly 3D editor card.
//
//   type: custom:twinkly3d-card
//   entry_id: ...        (optional; the first Twinkly 3D device otherwise)
//
// Mobile first: everything is reachable with a thumb, inputs are 16px so iOS
// does not zoom, tap targets are at least 44px.
import * as E from "./twinkly3d-engine.js";

const LIVE_FPS = 20;
const CHUNK = 600 * 1024; // raw bytes per upload message (base64 ~800 kB)

const b64 = (u8) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const STYLE = `
:host { display:block; }
ha-card { overflow:hidden; }
.wrap { display:flex; flex-direction:column; gap:10px; padding:10px; }
.row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.grow { flex:1 1 auto; min-width:0; }
button, select, input[type=text], input[type=number] {
  font: inherit; font-size:16px; min-height:44px; border-radius:10px;
  border:1px solid var(--divider-color,#444); background:var(--card-background-color,#1c1c1c);
  color:var(--primary-text-color,#eee); padding:0 12px; box-sizing:border-box;
}
button { cursor:pointer; touch-action:manipulation; }
button:active { transform:scale(.97); filter:brightness(1.3); }
button.primary { background:var(--primary-color,#03a9f4); color:#fff; border-color:transparent; }
button.on { background:#e53935; color:#fff; border-color:transparent; }
button.danger { border-color:#e53935; color:#ff6b6b; }
button.sm { min-height:44px; min-width:44px; padding:0 8px; }
button[disabled] { opacity:.4; }
input[type=color] { width:44px; height:44px; padding:0; border:none; background:none; border-radius:10px; }
input[type=range] { flex:1; min-width:120px; height:44px; }
.stage { position:relative; width:100%; aspect-ratio: 3 / 4; max-height:62vh; background:radial-gradient(ellipse at 50% 80%, #1b2433, #07090d 70%); border-radius:12px; touch-action:none; overflow:hidden; }
canvas { width:100%; height:100%; display:block; }
.hud { position:absolute; left:8px; top:8px; right:8px; display:flex; justify-content:space-between; pointer-events:none; font-size:12px; color:#9ab; }
.hud b { color:#fff; }
.tools { position:absolute; right:8px; bottom:8px; display:flex; flex-direction:column; gap:6px; }
.tools button { background:rgba(0,0,0,.55); border-color:rgba(255,255,255,.2); }
.tools button.sel { background:var(--primary-color,#03a9f4); }
.chips { display:flex; gap:6px; overflow-x:auto; padding-bottom:4px; }
.chip { flex:0 0 auto; min-height:44px; padding:0 14px; border-radius:22px; }
.chip.sel { background:var(--primary-color,#03a9f4); color:#fff; border-color:transparent; }
.layer { border:1px solid var(--divider-color,#444); border-radius:12px; overflow:hidden; }
.layer.sel { border-color:var(--primary-color,#03a9f4); }
.lhead { display:flex; align-items:center; gap:6px; padding:4px 6px; }
.lhead .name { flex:1; min-height:44px; display:flex; align-items:center; gap:8px; cursor:pointer; font-size:16px; }
.lbody { padding:6px 10px 12px; display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--divider-color,#333); }
.field { display:flex; flex-direction:column; gap:2px; }
.field label { font-size:13px; color:var(--secondary-text-color,#aaa); }
.field .ctl { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.val { min-width:46px; text-align:right; font-variant-numeric:tabular-nums; font-size:14px; }
.sw { width:22px; height:22px; border-radius:50%; display:inline-block; border:1px solid #fff4; }
.muted { color:var(--secondary-text-color,#999); font-size:13px; }
.bar { height:8px; background:#333; border-radius:4px; overflow:hidden; }
.bar i { display:block; height:100%; background:var(--primary-color,#03a9f4); }
.movie { display:flex; align-items:center; gap:8px; padding:4px 0; border-bottom:1px solid var(--divider-color,#2a2a2a); }
.movie.cur .mn { color:var(--primary-color,#03a9f4); font-weight:600; }
.mn { flex:1; }
details > summary { min-height:44px; display:flex; align-items:center; cursor:pointer; font-weight:600; }
.err { color:#ff6b6b; font-size:14px; }
.ok { color:#66bb6a; font-size:14px; }
.addmenu { display:grid; grid-template-columns:repeat(auto-fill, minmax(140px,1fr)); gap:6px; }
@media (min-width: 900px) {
  .wrap { display:grid; grid-template-columns: minmax(360px, 1fr) minmax(360px, 1fr); align-items:start; }
  .left { position:sticky; top:8px; }
  .stage { max-height:78vh; }
}
`;

class Twinkly3dCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.info = null;
    this.L = null;
    this.anim = E.blankAnimation();
    this.sel = { scene: 0, layer: 0 };
    this.open = new Set([0]);
    this.view = { yaw: 0.6, pitch: 0.18, zoom: 1, height: 2.1 };
    this.tool = "rotate";
    this.brush = { color: "#ff0000", size: 26, erase: false, front: true };
    this.playing = true;
    this.t0 = performance.now();
    this.tPaused = 0;
    this.live = false;
    this.inflight = 0;
    this.lastLive = 0;
    this.msg = null;
    this.busy = null;
    this.dirty = false;
    this.rgb = null;
    this._raf = null;
  }

  setConfig(config) { this.config = config || {}; }
  getCardSize() { return 14; }
  static getStubConfig() { return {}; }

  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) this.load();
  }

  connectedCallback() { this.loop(); }
  disconnectedCallback() {
    cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this.live) this.setLive(false);
  }

  ws(type, extra = {}) {
    const msg = { type, ...extra };
    if (this.config?.entry_id && !("entry_id" in extra) && !type.startsWith("twinkly3d/animation") && !type.startsWith("twinkly3d/upload/chunk") && !type.startsWith("twinkly3d/upload/commit")) msg.entry_id = this.config.entry_id;
    return this._hass.connection.sendMessagePromise(msg);
  }

  async load() {
    try {
      this.info = await this.ws("twinkly3d/info");
      this.L = E.prepareLayout(this.info.layout);
      this.rgb = new Float32Array(this.L.n * 3);
      this.msg = null;
    } catch (e) {
      this.msg = { err: `Ne dobim podatkov o napravi: ${e.message || e.code || e}` };
    }
    this.render();
  }

  // ------------------------------------------------------------- state ops
  get scene() { return this.anim.scenes[this.sel.scene]; }
  get layer() { return this.scene?.layers[this.sel.layer]; }
  touch() {
    this.dirty = true;
    const b = this.shadowRoot.querySelector(".save");
    if (b) b.textContent = "Shrani •";
  }
  now() { return this.playing ? (performance.now() - this.t0) / 1000 : this.tPaused; }

  setAnim(a, keepDirty = false) {
    this.anim = a;
    this.sel = { scene: 0, layer: Math.max(0, (a.scenes[0]?.layers.length || 1) - 1) };
    this.open = new Set([this.sel.layer]);
    this.dirty = keepDirty;
    this.t0 = performance.now();
    this.render();
  }

  // ------------------------------------------------------------ live mode
  async setLive(on) {
    this.live = on;
    if (!on) {
      try { await this.ws("twinkly3d/rt/stop"); } catch (e) { /* the server stops by itself after 2.5 s */ }
    }
    this.renderToolbar();
  }

  pushLive() {
    if (!this.live || !this.L || this.inflight > 2) return;
    const now = performance.now();
    if (now - this.lastLive < 1000 / LIVE_FPS) return;
    this.lastLive = now;
    const bytes = E.encodeFrame(this.rgb, this.L.n, { bytesPerLed: this.info.bytes_per_led, gamma: this.anim.gamma || 2.2, white: this.anim.white !== false });
    this.inflight++;
    this.ws("twinkly3d/rt/frame", { data: b64(bytes) })
      .catch((e) => { this.live = false; this.flash({ err: `V živo ne gre: ${e.message || e.code}` }); this.renderToolbar(); })
      .finally(() => { this.inflight--; });
  }

  // ------------------------------------------------------------ 3D canvas
  loop() {
    if (this._raf) return;
    const step = () => {
      this._raf = requestAnimationFrame(step);
      this.draw();
    };
    this._raf = requestAnimationFrame(step);
  }

  project() {
    const L = this.L, c = this.canvas;
    const W = c.width, H = c.height;
    const cy = Math.cos(this.view.yaw), sy = Math.sin(this.view.yaw);
    const cp = Math.cos(this.view.pitch), sp = Math.sin(this.view.pitch);
    const camD = 4.2;
    // Tree width (2 units) fills ~80% of the width, its height ~85% of the height.
    const f = Math.min(0.4 * W, (0.85 * H) / this.view.height) * camD * this.view.zoom;
    const pts = this._pts || (this._pts = new Array(L.n));
    for (let i = 0; i < L.n; i++) {
      const x = L.x[i], y = (L.h[i] - 0.5) * this.view.height, z = L.z[i];
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const k = f / (camD + z2);
      pts[i] = { i, sx: W / 2 + x1 * k, sy: H * 0.52 - y2 * k, z: z2, k, front: z1 < 0.05 };
    }
    return pts;
  }

  draw() {
    if (!this.L || !this.canvas) return;
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const t = this.now();
    E.renderFrame(this.anim, this.L, t, this.rgb);
    this.pushLive();
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const pts = this.project().slice().sort((a, b) => b.z - a.z);
    ctx.globalCompositeOperation = "lighter";
    for (const p of pts) {
      const r = this.rgb[p.i * 3], g = this.rgb[p.i * 3 + 1], b = this.rgb[p.i * 3 + 2];
      const lum = Math.max(r, g, b);
      const depth = 0.55 + 0.45 * (1 - (p.z + 1.2) / 2.4);
      const rad = Math.max(1.2, 0.016 * p.k);   // p.k: pixels per tree unit at this depth
      if (lum < 0.03) {
        ctx.fillStyle = `rgba(120,130,150,${0.18 * depth})`;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, rad * 0.45, 0, 6.283); ctx.fill();
        continue;
      }
      const R = Math.round(r * 255), G = Math.round(g * 255), B = Math.round(b * 255);
      ctx.fillStyle = `rgba(${R},${G},${B},${0.12 * depth * lum})`;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, rad * 2.4, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgba(${R},${G},${B},${depth})`;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, rad, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    if (this.tool === "paint" && this._hover) {
      ctx.strokeStyle = this.brush.erase ? "#fff8" : this.brush.color;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.arc(this._hover.x, this._hover.y, this.brush.size * dpr, 0, 6.283); ctx.stroke();
    }
    const total = E.totalDuration(this.anim);
    if (this.hudTime) this.hudTime.textContent = `${(((t % total) + total) % total).toFixed(1)} / ${total.toFixed(1)} s`;
    if (this.scrub && this.playing && document.activeElement !== this.scrub) this.scrub.value = String((((t % total) + total) % total) / total);
  }

  canvasPoint(ev) {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return { x: (ev.clientX - r.left) * dpr, y: (ev.clientY - r.top) * dpr };
  }

  paintAt(ev) {
    let layer = this.layer;
    if (!layer || layer.type !== "paint") {
      // Painting always goes into a paint layer, on top of the scene.
      const existing = this.scene.layers.findIndex((l) => l.type === "paint");
      if (existing >= 0) this.sel.layer = existing;
      else { this.scene.layers.push(E.newLayer("paint")); this.sel.layer = this.scene.layers.length - 1; }
      layer = this.layer;
      this.renderLayers();
    }
    const px = (layer.params.pixels = layer.params.pixels || {});
    const pt = this.canvasPoint(ev);
    const dpr = window.devicePixelRatio || 1;
    const rr = (this.brush.size * dpr) ** 2;
    for (const p of this.project()) {
      if (this.brush.front && !p.front) continue;
      if ((p.sx - pt.x) ** 2 + (p.sy - pt.y) ** 2 > rr) continue;
      if (this.brush.erase) delete px[p.i]; else px[p.i] = this.brush.color;
    }
    this.touch();
  }

  bindStage() {
    const c = this.canvas;
    const ptrs = new Map();
    let last = null, pinch = null;
    c.addEventListener("pointerdown", (ev) => {
      c.setPointerCapture(ev.pointerId);
      ptrs.set(ev.pointerId, ev);
      last = ev;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom: this.view.zoom };
      } else if (this.tool === "paint") this.paintAt(ev);
    });
    c.addEventListener("pointermove", (ev) => {
      this._hover = this.canvasPoint(ev);
      if (!ptrs.has(ev.pointerId)) return;
      ptrs.set(ev.pointerId, ev);
      if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        this.view.zoom = Math.min(3, Math.max(0.5, pinch.zoom * (d / pinch.d)));
        return;
      }
      if (this.tool === "paint") { this.paintAt(ev); return; }
      if (last) {
        this.view.yaw += (ev.clientX - last.clientX) * 0.01;
        this.view.pitch = Math.max(-1.2, Math.min(1.2, this.view.pitch + (ev.clientY - last.clientY) * 0.006));
      }
      last = ev;
    });
    const up = (ev) => {
      const wasPainting = this.tool === "paint" && ptrs.has(ev.pointerId);
      ptrs.delete(ev.pointerId);
      if (ptrs.size < 2) pinch = null;
      last = null;
      if (wasPainting) this.renderLayers();   // the LED count on the paint layer
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => { this._hover = null; });
    c.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      this.view.zoom = Math.min(3, Math.max(0.5, this.view.zoom * (ev.deltaY < 0 ? 1.1 : 0.9)));
    }, { passive: false });
  }

  // ------------------------------------------------------------ rendering
  flash(m) { this.msg = m; this.renderStatus(); }

  render() {
    const root = this.shadowRoot;
    if (!this.info) {
      root.innerHTML = `<style>${STYLE}</style><ha-card><div class="wrap"><div>${this.msg ? `<div class="err">${esc(this.msg.err)}</div>` : "Nalagam smrekco…"}</div></div></ha-card>`;
      return;
    }
    root.innerHTML = `<style>${STYLE}</style>
<ha-card>
  <div class="wrap">
    <div class="left">
      <div class="stage">
        <canvas></canvas>
        <div class="hud"><span><b>${esc(this.info.name)}</b> · ${this.info.leds} LED</span><span class="t"></span></div>
        <div class="tools">
          <button class="sm" data-tool="rotate" title="Vrti">⟲</button>
          <button class="sm" data-tool="paint" title="Barvaj">🖌</button>
          <button class="sm" data-act="resetview" title="Pogled">⌂</button>
        </div>
      </div>
      <div class="toolbar"></div>
      <div class="painter"></div>
    </div>
    <div class="right">
      <div class="animhead"></div>
      <div class="scenes"></div>
      <div class="layers"></div>
      <div class="status"></div>
      <div class="device"></div>
    </div>
  </div>
</ha-card>`;
    this.canvas = root.querySelector("canvas");
    this.hudTime = root.querySelector(".hud .t");
    this.bindStage();
    root.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => { this.tool = b.dataset.tool; this.renderTools(); this.renderPainter(); }));
    root.querySelector('[data-act="resetview"]').addEventListener("click", () => { this.view = { yaw: 0.6, pitch: 0.18, zoom: 1, height: this.view.height }; });
    this.renderTools();
    this.renderToolbar();
    this.renderPainter();
    this.renderHead();
    this.renderScenes();
    this.renderLayers();
    this.renderStatus();
    this.renderDevice();
  }

  renderTools() {
    this.shadowRoot.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("sel", b.dataset.tool === this.tool));
  }

  renderToolbar() {
    const el = this.shadowRoot.querySelector(".toolbar");
    if (!el) return;
    el.innerHTML = `
<div class="row" style="margin-top:8px">
  <button class="sm play">${this.playing ? "⏸" : "▶"}</button>
  <input class="scrub grow" type="range" min="0" max="1" step="0.001" value="0" aria-label="Čas">
  <button class="live ${this.live ? "on" : ""}">${this.live ? "● V živo" : "Na smreko v živo"}</button>
</div>`;
    this.scrub = el.querySelector(".scrub");
    el.querySelector(".play").addEventListener("click", () => {
      if (this.playing) { this.tPaused = this.now(); this.playing = false; }
      else { this.t0 = performance.now() - this.tPaused * 1000; this.playing = true; }
      this.renderToolbar();
    });
    this.scrub.addEventListener("input", () => {
      this.tPaused = Number(this.scrub.value) * E.totalDuration(this.anim);
      this.t0 = performance.now() - this.tPaused * 1000;
    });
    el.querySelector(".live").addEventListener("click", () => this.setLive(!this.live));
  }

  renderPainter() {
    const el = this.shadowRoot.querySelector(".painter");
    if (!el) return;
    if (this.tool !== "paint") { el.innerHTML = ""; return; }
    const b = this.brush;
    el.innerHTML = `
<div class="row" style="margin-top:8px">
  <input type="color" class="bc" value="${b.color}" aria-label="Barva čopiča">
  <div class="field grow"><label>Velikost čopiča</label><div class="ctl"><input type="range" class="bs" min="6" max="80" value="${b.size}"></div></div>
</div>
<div class="row">
  <button class="er ${b.erase ? "on" : ""}">${b.erase ? "Radirka ✓" : "Radirka"}</button>
  <button class="fr ${b.front ? "primary" : ""}">${b.front ? "Samo sprednja stran" : "Skozi celo smreko"}</button>
  <button class="fill">Pobarvaj vse</button>
  <button class="clr">Počisti barvanje</button>
</div>`;
    el.querySelector(".bc").addEventListener("input", (e) => { b.color = e.target.value; b.erase = false; this.renderPainter(); });
    el.querySelector(".bs").addEventListener("input", (e) => { b.size = Number(e.target.value); });
    el.querySelector(".er").addEventListener("click", () => { b.erase = !b.erase; this.renderPainter(); });
    el.querySelector(".fr").addEventListener("click", () => { b.front = !b.front; this.renderPainter(); });
    const paintLayer = () => {
      let i = this.scene.layers.findIndex((l) => l.type === "paint");
      if (i < 0) { this.scene.layers.push(E.newLayer("paint")); i = this.scene.layers.length - 1; }
      this.sel.layer = i;
      return this.scene.layers[i];
    };
    el.querySelector(".fill").addEventListener("click", () => {
      const l = paintLayer();
      l.params.pixels = {};
      for (let i = 0; i < this.L.n; i++) l.params.pixels[i] = b.color;
      this.touch(); this.renderLayers();
    });
    el.querySelector(".clr").addEventListener("click", () => { const l = paintLayer(); l.params.pixels = {}; this.touch(); this.renderLayers(); });
  }

  renderHead() {
    const el = this.shadowRoot.querySelector(".animhead");
    const anims = this.info.animations || [];
    const a = this.anim;
    const frames = E.frameCount(a);
    el.innerHTML = `
<div class="row">
  <select class="pick grow" aria-label="Animacija">
    <option value="">— ${a.id ? "shranjene animacije" : "nova (ni shranjena)"} —</option>
    ${anims.map((x) => `<option value="${esc(x.id)}" ${x.id === a.id ? "selected" : ""}>${esc(x.name)}${x.movie_uid ? " ✓" : ""}</option>`).join("")}
    <optgroup label="Predloge">${Object.keys(E.PRESETS).map((k) => `<option value="preset:${esc(k)}">${esc(k)}</option>`).join("")}</optgroup>
  </select>
  <button class="new">Nova</button>
</div>
<div class="row">
  <input type="text" class="name grow" value="${esc(a.name)}" maxlength="32" aria-label="Ime">
  <button class="save primary">${this.dirty ? "Shrani •" : "Shrani"}</button>
</div>
<details>
  <summary>Nastavitve animacije</summary>
  <div class="lbody">
    ${this.numField("fps", "Sličic na sekundo", a.fps || 20, 5, 25, 1)}
    ${this.numField("gamma", "Gama (2,2 = kot na zaslonu)", a.gamma || 2.2, 1, 3, 0.1)}
    <label class="row"><input type="checkbox" class="white" ${a.white !== false ? "checked" : ""}> Bela LED za mešane barve</label>
    <label class="row"><input type="checkbox" class="seam" ${a.seamless !== false ? "checked" : ""}> Brezšivna zanka (hitrosti se zaokrožijo)</label>
    <div class="muted">${frames} sličic · ${E.totalDuration(a).toFixed(1)} s · prosto na smreki ${Math.max(0, (this.info.available_frames || 0) - 3)}</div>
    ${this.numField("vheight", "Višina v predogledu", this.view.height, 1, 3.5, 0.1)}
  </div>
</details>`;
    el.querySelector(".pick").addEventListener("change", (e) => {
      const v = e.target.value;
      if (!v) return;
      if (this.dirty && !confirm("Neshranjene spremembe se izgubijo. Nadaljujem?")) { e.target.value = a.id || ""; return; }
      if (v.startsWith("preset:")) { const p = E.PRESETS[v.slice(7)](); this.setAnim({ ...E.blankAnimation(), ...p }, true); }
      else this.setAnim(clone(anims.find((x) => x.id === v)));
      this.renderAll();
    });
    el.querySelector(".new").addEventListener("click", () => {
      if (this.dirty && !confirm("Neshranjene spremembe se izgubijo. Nadaljujem?")) return;
      this.setAnim(E.blankAnimation(), true); this.renderAll();
    });
    el.querySelector(".name").addEventListener("input", (e) => { a.name = e.target.value; this.touch(); });
    el.querySelector(".save").addEventListener("click", () => this.save());
    this.bindNum(el, "fps", (v) => { a.fps = v; });
    this.bindNum(el, "gamma", (v) => { a.gamma = v; });
    this.bindNum(el, "vheight", (v) => { this.view.height = v; }, false);
    el.querySelector(".white").addEventListener("change", (e) => { a.white = e.target.checked; this.touch(); });
    el.querySelector(".seam").addEventListener("change", (e) => { a.seamless = e.target.checked; this.touch(); });
  }

  numField(key, label, value, min, max, step) {
    return `<div class="field"><label>${esc(label)}</label><div class="ctl"><input type="range" data-num="${key}" min="${min}" max="${max}" step="${step}" value="${value}"><span class="val" data-val="${key}">${value}</span></div></div>`;
  }
  bindNum(root, key, set, dirty = true) {
    const inp = root.querySelector(`[data-num="${key}"]`), val = root.querySelector(`[data-val="${key}"]`);
    if (!inp) return;
    inp.addEventListener("input", () => { const v = Number(inp.value); val.textContent = String(v); set(v); if (dirty) this.touch(); });
    inp.addEventListener("change", () => this.renderHeadFooter());
  }
  // The frame count and the fit-on-the-tree check depend on fps and durations.
  renderHeadFooter() {
    const d = this.shadowRoot.querySelector(".animhead details");
    const open = d?.open;
    this.renderHead();
    if (open) this.shadowRoot.querySelector(".animhead details").open = true;
    this.renderStatus();
  }

  renderScenes() {
    const el = this.shadowRoot.querySelector(".scenes");
    const s = this.scene;
    el.innerHTML = `
<div class="chips">
  ${this.anim.scenes.map((x, i) => `<button class="chip ${i === this.sel.scene ? "sel" : ""}" data-scene="${i}">${esc(x.name || `Prizor ${i + 1}`)} · ${(+x.duration).toFixed(1)}s</button>`).join("")}
  <button class="chip addscene">+ prizor</button>
</div>
<div class="row">
  <input type="text" class="sname grow" value="${esc(s.name || "")}" aria-label="Ime prizora">
  <button class="sm sl" title="Premakni prizor prej">⇠</button>
  <button class="sm sr" title="Premakni prizor kasneje">⇢</button>
  <button class="sm sdup" title="Podvoji">⧉</button>
  <button class="sm sdel danger" title="Izbriši" ${this.anim.scenes.length < 2 ? "disabled" : ""}>✕</button>
</div>
${this.numField("sdur", "Trajanje prizora (s)", s.duration, 0.5, 30, 0.5)}
${this.numField("strans", "Prehod v naslednji prizor (s)", s.transition || 0, 0, 5, 0.1)}`;
    el.querySelectorAll("[data-scene]").forEach((b) => b.addEventListener("click", () => {
      this.sel = { scene: +b.dataset.scene, layer: 0 };
      this.open = new Set([0]);
      // Jump the preview to the start of this scene.
      const D = E.sceneDurations(this.anim);
      this.tPaused = D.slice(0, this.sel.scene).reduce((p, q) => p + q, 0) + 0.01;
      this.t0 = performance.now() - this.tPaused * 1000;
      this.renderScenes(); this.renderLayers();
    }));
    el.querySelector(".addscene").addEventListener("click", () => {
      this.anim.scenes.push({ name: `Prizor ${this.anim.scenes.length + 1}`, duration: 5, transition: 1, layers: [E.newLayer("solid")] });
      this.sel = { scene: this.anim.scenes.length - 1, layer: 0 }; this.open = new Set([0]);
      this.touch(); this.renderScenes(); this.renderLayers(); this.renderHeadFooter();
    });
    el.querySelector(".sname").addEventListener("input", (e) => { s.name = e.target.value; this.touch(); });
    el.querySelector(".sname").addEventListener("change", () => this.renderScenes());
    const move = (d) => {
      const i = this.sel.scene, j = i + d;
      if (j < 0 || j >= this.anim.scenes.length) return;
      const sc = this.anim.scenes; [sc[i], sc[j]] = [sc[j], sc[i]]; this.sel.scene = j; this.touch(); this.renderScenes();
    };
    el.querySelector(".sl").addEventListener("click", () => move(-1));
    el.querySelector(".sr").addEventListener("click", () => move(1));
    el.querySelector(".sdup").addEventListener("click", () => {
      const c = clone(s); c.name = `${s.name || "Prizor"} (kopija)`;
      this.anim.scenes.splice(this.sel.scene + 1, 0, c); this.sel.scene++; this.touch(); this.renderScenes(); this.renderLayers(); this.renderHeadFooter();
    });
    el.querySelector(".sdel").addEventListener("click", () => {
      if (this.anim.scenes.length < 2 || !confirm(`Izbrišem prizor „${s.name}“?`)) return;
      this.anim.scenes.splice(this.sel.scene, 1); this.sel = { scene: Math.max(0, this.sel.scene - 1), layer: 0 };
      this.touch(); this.renderScenes(); this.renderLayers(); this.renderHeadFooter();
    });
    this.bindNum(el, "sdur", (v) => { s.duration = v; });
    this.bindNum(el, "strans", (v) => { s.transition = v; });
    el.querySelectorAll("input[type=range]").forEach((i) => i.addEventListener("change", () => { this.renderScenes(); this.renderHeadFooter(); }));
  }

  renderLayers() {
    const el = this.shadowRoot.querySelector(".layers");
    if (!el) return;
    const layers = this.scene.layers;
    el.innerHTML = `
<div class="row" style="justify-content:space-between;margin:6px 0"><b>Plasti</b><span class="muted">spodnja je zadaj, zgornja spredaj</span></div>
<div class="list" style="display:flex;flex-direction:column-reverse;gap:8px"></div>
<details class="add" style="margin-top:8px"><summary>+ Dodaj plast</summary>
  <div class="addmenu">${Object.entries(E.TYPES).map(([k, T]) => `<button data-add="${k}">${T.icon} ${esc(T.label)}</button>`).join("")}</div>
</details>`;
    const list = el.querySelector(".list");
    layers.forEach((layer, i) => {
      const T = E.TYPES[layer.type];
      const d = document.createElement("div");
      d.className = `layer ${i === this.sel.layer ? "sel" : ""}`;
      const isOpen = this.open.has(i);
      const swatch = (layer.params.colors || (layer.params.color ? [layer.params.color] : [])).slice(0, 4).map((c) => `<span class="sw" style="background:${esc(c)}"></span>`).join("");
      d.innerHTML = `
<div class="lhead">
  <input type="checkbox" class="en" ${layer.enabled ? "checked" : ""} aria-label="Vklopljena" style="width:22px;height:22px">
  <div class="name">${T?.icon || "?"} ${esc(T?.label || layer.type)} ${swatch}${layer.type === "paint" ? `<span class="muted">${Object.keys(layer.params.pixels || {}).length} LED</span>` : ""}</div>
  <button class="sm up" title="Naprej">▲</button>
  <button class="sm dn" title="Nazaj">▼</button>
  <button class="sm del danger" title="Izbriši">✕</button>
</div>
${isOpen ? `<div class="lbody">${this.paramsForm(layer)}</div>` : ""}`;
      d.querySelector(".en").addEventListener("change", (e) => { layer.enabled = e.target.checked; this.touch(); });
      d.querySelector(".name").addEventListener("click", () => {
        this.sel.layer = i;
        if (isOpen) this.open.delete(i); else this.open.add(i);
        this.renderLayers();
      });
      d.querySelector(".up").addEventListener("click", () => this.moveLayer(i, 1));
      d.querySelector(".dn").addEventListener("click", () => this.moveLayer(i, -1));
      d.querySelector(".del").addEventListener("click", () => {
        layers.splice(i, 1); this.open = new Set(); this.sel.layer = Math.max(0, i - 1); this.touch(); this.renderLayers();
      });
      if (isOpen) this.bindParams(d.querySelector(".lbody"), layer);
      list.appendChild(d);
    });
    el.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
      layers.push(E.newLayer(b.dataset.add));
      this.sel.layer = layers.length - 1; this.open = new Set([this.sel.layer]);
      if (b.dataset.add === "paint") { this.tool = "paint"; this.renderTools(); this.renderPainter(); }
      this.touch(); this.renderLayers();
    }));
  }

  moveLayer(i, d) {
    const L = this.scene.layers, j = i + d;
    if (j < 0 || j >= L.length) return;
    [L[i], L[j]] = [L[j], L[i]];
    this.sel.layer = j; this.open = new Set([j]); this.touch(); this.renderLayers();
  }

  paramsForm(layer) {
    const T = E.TYPES[layer.type];
    const defs = [...(T?.params || []), ...E.COMMON_PARAMS.filter((c) => !(T?.modifier && c.k === "blend"))];
    return defs.map((d) => {
      const v = layer.params[d.k] ?? d.d;
      const id = `p-${d.k}`;
      switch (d.t) {
        case "color": return `<div class="field"><label>${esc(d.label)}</label><div class="ctl"><input type="color" data-p="${d.k}" value="${esc(v)}"></div></div>`;
        case "colors": return `<div class="field"><label>${esc(d.label)}</label><div class="ctl">${v.map((c, i) => `<input type="color" data-pc="${d.k}" data-i="${i}" value="${esc(c)}">`).join("")}<button class="sm" data-pcadd="${d.k}">+</button><button class="sm" data-pcdel="${d.k}" ${v.length < 2 ? "disabled" : ""}>−</button></div></div>`;
        case "select": return `<div class="field"><label>${esc(d.label)}</label><div class="ctl"><select data-p="${d.k}">${d.options.map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div></div>`;
        case "bool": return `<label class="row"><input type="checkbox" data-p="${d.k}" ${v ? "checked" : ""} style="width:22px;height:22px"> ${esc(d.label)}</label>`;
        case "int": return `<div class="field"><label>${esc(d.label)}</label><div class="ctl"><input type="range" data-p="${d.k}" data-int="1" min="${d.min}" max="${d.max}" step="1" value="${v}"><span class="val" data-v="${d.k}">${v}</span></div></div>`;
        default: return `<div class="field"><label>${esc(d.label)}</label><div class="ctl"><input type="range" data-p="${d.k}" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}" id="${id}"><span class="val" data-v="${d.k}">${v}</span></div></div>`;
      }
    }).join("") + (layer.type === "paint" ? `<div class="muted">Barvaš z orodjem 🖌 desno spodaj na sliki smreke.</div>` : "");
  }

  bindParams(root, layer) {
    const p = layer.params;
    root.querySelectorAll("[data-p]").forEach((inp) => {
      const k = inp.dataset.p;
      const ev = inp.type === "checkbox" || inp.tagName === "SELECT" ? "change" : "input";
      inp.addEventListener(ev, () => {
        if (inp.type === "checkbox") p[k] = inp.checked;
        else if (inp.type === "range") { p[k] = inp.dataset.int ? parseInt(inp.value, 10) : Number(inp.value); const v = root.querySelector(`[data-v="${k}"]`); if (v) v.textContent = inp.value; }
        else p[k] = inp.value;
        this.touch();
      });
      if (inp.type === "color") inp.addEventListener("change", () => this.renderLayers());
    });
    root.querySelectorAll("[data-pc]").forEach((inp) => inp.addEventListener("input", () => { p[inp.dataset.pc][+inp.dataset.i] = inp.value; this.touch(); }));
    root.querySelectorAll("[data-pcadd]").forEach((b) => b.addEventListener("click", () => { const a = p[b.dataset.pcadd]; a.push(a[a.length - 1] || "#ffffff"); this.touch(); this.renderLayers(); }));
    root.querySelectorAll("[data-pcdel]").forEach((b) => b.addEventListener("click", () => { const a = p[b.dataset.pcdel]; if (a.length > 1) a.pop(); this.touch(); this.renderLayers(); }));
  }

  renderStatus() {
    const el = this.shadowRoot.querySelector(".status");
    if (!el) return;
    const frames = E.frameCount(this.anim);
    const free = Math.max(0, (this.info.available_frames || 0) - 3);
    const fits = frames <= free;
    el.innerHTML = `
<div class="row" style="margin-top:10px">
  <button class="upload primary grow" ${this.busy || !fits ? "disabled" : ""}>⬆ Naloži na smreko (${frames} sličic)</button>
</div>
${!fits ? `<div class="err">Ne gre na smreko: potrebuje ${frames} sličic, prostih je ${free}. Skrajšaj animacijo, znižaj sličice na sekundo ali počisti smreko.</div>` : ""}
${this.busy ? `<div class="muted">${esc(this.busy.label)}</div><div class="bar"><i style="width:${Math.round(this.busy.p * 100)}%"></i></div>` : ""}
${this.msg ? `<div class="${this.msg.err ? "err" : "ok"}">${esc(this.msg.err || this.msg.ok)}</div>` : ""}`;
    el.querySelector(".upload").addEventListener("click", () => this.upload());
  }

  renderDevice() {
    const el = this.shadowRoot.querySelector(".device");
    if (!el) return;
    const i = this.info;
    const cur = i.current || {};
    const used = (i.max_capacity || 0) - (i.available_frames || 0);
    el.innerHTML = `
<details style="margin-top:10px">
  <summary>Na smreki: ${i.movies.length} animacij · zasedeno ${used}/${i.max_capacity || "?"} sličic</summary>
  <div class="bar" style="margin:4px 0 8px"><i style="width:${Math.round((used / (i.max_capacity || 1)) * 100)}%"></i></div>
  ${i.movies.map((m) => `<div class="movie ${cur.mode === "movie" && cur.id === m.id ? "cur" : ""}"><span class="mn">${esc(m.name)} <span class="muted">${m.frames} sl. @ ${m.fps} fps</span></span><button class="sm" data-play="${m.id}">▶</button></div>`).join("")}
  <div class="muted" style="margin:8px 0">Twinkly ne zna izbrisati posamezne animacije, samo vse naenkrat.</div>
  <div class="row">
    <button class="danger clear">Počisti vse animacije na smreki</button>
    <button class="reload">Osveži</button>
  </div>
  ${this.anim.id ? `<div class="row" style="margin-top:8px"><button class="danger delanim">Izbriši „${esc(this.anim.name)}“ iz HA</button></div>` : ""}
</details>`;
    el.querySelectorAll("[data-play]").forEach((b) => b.addEventListener("click", async () => {
      try { if (this.live) await this.setLive(false); Object.assign(this.info, await this.ws("twinkly3d/movie/play", { movie_id: +b.dataset.play })); this.renderDevice(); }
      catch (e) { this.flash({ err: e.message || e.code }); }
    }));
    el.querySelector(".reload").addEventListener("click", () => this.refresh());
    el.querySelector(".clear").addEventListener("click", async () => {
      const typed = prompt("To izbriše VSE animacije na smreki, tudi tiste iz aplikacije Twinkly (Molten Rainbow, Rainbow …). Shranjene animacije v HA ostanejo in jih lahko znova naložiš.\n\nZa potrditev vpiši: IZBRIŠI");
      if (typed !== "IZBRIŠI") return;
      try { Object.assign(this.info, await this.ws("twinkly3d/movies/clear", { confirm: "DELETE ALL" })); await this.refresh(); this.flash({ ok: "Smreka je počiščena." }); }
      catch (e) { this.flash({ err: e.message || e.code }); }
    });
    el.querySelector(".delanim")?.addEventListener("click", async () => {
      if (!confirm(`Izbrišem „${this.anim.name}“ iz HA? Animacija na smreki ostane.`)) return;
      try { await this.ws("twinkly3d/animation/delete", { animation_id: this.anim.id }); delete this.anim.id; this.dirty = true; await this.refresh(); }
      catch (e) { this.flash({ err: e.message || e.code }); }
    });
  }

  renderAll() { this.renderHead(); this.renderScenes(); this.renderLayers(); this.renderStatus(); this.renderDevice(); this.renderPainter(); }

  async refresh() {
    try { this.info = await this.ws("twinkly3d/info"); } catch (e) { this.flash({ err: e.message || e.code }); return; }
    this.renderHead(); this.renderStatus(); this.renderDevice();
  }

  // ---------------------------------------------------------- save/upload
  async save() {
    if (!this.anim.name?.trim()) { this.flash({ err: "Animacija potrebuje ime." }); return null; }
    try {
      const saved = await this.ws("twinkly3d/animation/save", { animation: this.anim });
      this.anim.id = saved.id;
      this.anim.movie_uid = saved.movie_uid;
      this.dirty = false;
      await this.refresh();
      this.flash({ ok: `Shranjeno: ${saved.name}` });
      return saved;
    } catch (e) { this.flash({ err: `Ni shranjeno: ${e.message || e.code}` }); return null; }
  }

  async upload() {
    if (this.busy) return;
    const saved = await this.save();
    if (!saved) return;
    const wasLive = this.live;
    try {
      if (wasLive) await this.setLive(false);
      this.busy = { label: "Računam sličice…", p: 0 }; this.renderStatus();
      const movie = await E.renderMovie(this.anim, this.L, { bytesPerLed: this.info.bytes_per_led }, (p) => { this.busy.p = p * 0.5; this.renderStatus(); });
      const begin = await this.ws("twinkly3d/upload/begin", { name: this.anim.name.slice(0, 32), fps: movie.fps, frames: movie.frames, animation_id: saved.id });
      const n = Math.ceil(movie.data.length / CHUNK);
      for (let i = 0; i < n; i++) {
        this.busy = { label: `Pošiljam na smreko… ${i + 1}/${n}`, p: 0.5 + (0.45 * i) / n }; this.renderStatus();
        await this.ws("twinkly3d/upload/chunk", { upload_id: begin.upload_id, index: i, data: b64(movie.data.subarray(i * CHUNK, (i + 1) * CHUNK)) });
      }
      this.busy = { label: "Smreka zapisuje…", p: 0.97 }; this.renderStatus();
      const res = await this.ws("twinkly3d/upload/commit", { upload_id: begin.upload_id });
      this.busy = null;
      await this.refresh();
      this.flash({ ok: res.movie ? `Na smreki: „${res.movie.name}“ se predvaja.` : "Naloženo." });
    } catch (e) {
      this.busy = null;
      this.flash({ err: `Nalaganje ni uspelo: ${e.message || e.code || e}` });
    }
  }
}

if (!customElements.get("twinkly3d-card")) {
  customElements.define("twinkly3d-card", Twinkly3dCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "twinkly3d-card", name: "Twinkly 3D", description: "3D urejevalnik animacij za Twinkly smreko", preview: false });
}
