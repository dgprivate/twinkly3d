// Twinkly 3D editor card -- three modes behind tabs:
//
//   Efekti   one tap starts an effect; only colours, speed and one amount
//   Barvaj   the tree large, a palette and a brush
//   Napredno scenes and layers, for whoever wants to build something
//
// The tree stays visible in every mode.  Mobile first: the card fills the
// screen, the tabs sit under the thumb, inputs are 16px, targets >= 44px.
//
//   type: custom:twinkly3d-card
//   entry_id: ...        (optional; the first Twinkly 3D device otherwise)
import * as E from "./twinkly3d-engine.js";

const LIVE_FPS = 20;
const CHUNK = 600 * 1024;
const PALETTE = ["#ff0000", "#ff6a00", "#ffd000", "#00c040", "#00e5ff", "#0044ff", "#8a2be2", "#ff2d95", "#ffd9a0", "#ffffff"];
const BRUSH = { S: 14, M: 26, L: 46 };

const b64 = (u8) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (name) => `<ha-icon icon="${name}"></ha-icon>`;
// A slider value as the slider's step shows it: 0.35, not 0.35000000000000003.
const fmt = (v, step = 1) => { const d = String(step).includes(".") ? String(step).split(".")[1].length : 0; return Number(v).toFixed(d); };

const STYLE = `
:host { display:block; --t3d-r: 14px; }
ha-card { display:block; overflow:hidden; position:relative; }  /* the sheet is positioned against it */
* { box-sizing:border-box; }
.layout { display:flex; flex-direction:column; height: calc(100dvh - var(--header-height, 56px) - 16px); min-height:560px; }

/* ---------- stage */
.stage { position:relative; flex:0 0 42%; background: radial-gradient(ellipse at 50% 85%, #16202c 0%, #0a0d12 65%, #06070a 100%); touch-action:none; overflow:hidden; transition: flex-basis .25s ease; }
.layout.paint .stage { flex-basis:58%; }
canvas.tree { width:100%; height:100%; display:block; }
.ov { position:absolute; display:flex; gap:8px; align-items:center; pointer-events:none; }
.ov > * { pointer-events:auto; }
.ov.tl { left:10px; top:10px; right:10px; justify-content:space-between; }
.ov.bl { left:10px; bottom:10px; }
.ov.br { right:10px; bottom:10px; }
.chip { display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 12px; border-radius:16px; font-size:13px; background:rgba(0,0,0,.45); color:#dfe6ee; border:1px solid rgba(255,255,255,.12); backdrop-filter: blur(6px); max-width:55%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.pill { height:40px; padding:0 14px; border-radius:20px; font-size:14px; font-weight:500; background:rgba(0,0,0,.45); color:#fff; border:1px solid rgba(255,255,255,.18); backdrop-filter: blur(6px); display:inline-flex; align-items:center; gap:8px; cursor:pointer; }
.pill.on { background:#d32f2f; border-color:transparent; }
.pill.on .dot { width:8px; height:8px; border-radius:50%; background:#fff; animation: blink 1s infinite; }
@keyframes blink { 50% { opacity:.25 } }
.round { width:44px; height:44px; border-radius:50%; background:rgba(0,0,0,.45); color:#fff; border:1px solid rgba(255,255,255,.18); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; backdrop-filter: blur(6px); }
.chip.src { cursor:pointer; font: inherit; font-size:13px; }
.stagemsg { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(80%, 340px); padding:14px 16px; border-radius:14px; background:rgba(0,0,0,.6); color:#e6edf3; font-size:14px; line-height:1.4; text-align:center; backdrop-filter: blur(6px); pointer-events:none; }
.round:active, .pill:active, button:active, .tile:active, .sw:active { transform: scale(.96); }

/* ---------- panel */
.panel { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; background: var(--card-background-color); }
.content { flex:1 1 auto; overflow-y:auto; padding:14px 14px 8px; -webkit-overflow-scrolling: touch; }
.actionbar { flex:0 0 auto; display:flex; gap:8px; align-items:center; padding:10px 14px; border-top:1px solid var(--divider-color); }
.tabs { display:flex; border-top:1px solid var(--divider-color); background: var(--card-background-color); }
.tabs button { flex:1; height:58px; border:none; background:none; color: var(--secondary-text-color); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; font-size:12px; cursor:pointer; }
.tabs button.sel { color: var(--primary-color); }
.tabs button.sel ha-icon { background: color-mix(in srgb, var(--primary-color) 18%, transparent); border-radius:14px; padding:2px 16px; }
.tabs.top { display:none; }

h3 { margin:6px 0 10px; font-size:15px; font-weight:600; color: var(--primary-text-color); }
h3 .sub { font-weight:400; color: var(--secondary-text-color); font-size:13px; margin-left:6px; }
.sec { margin-bottom:18px; }
.muted { color: var(--secondary-text-color); font-size:13px; }

button.btn { height:48px; padding:0 18px; border-radius:24px; font: inherit; font-size:15px; font-weight:500; cursor:pointer; border:1px solid var(--divider-color); background:none; color: var(--primary-text-color); display:inline-flex; align-items:center; justify-content:center; gap:8px; }
button.btn.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color:transparent; flex:1; }
button.btn.danger { color: var(--error-color, #db4437); border-color: color-mix(in srgb, var(--error-color, #db4437) 50%, transparent); }
button.btn.icon { width:48px; padding:0; flex:0 0 auto; }
button.btn[disabled] { opacity:.45; pointer-events:none; }
.progress { position:relative; overflow:hidden; }
.progress i { position:absolute; left:0; top:0; bottom:0; background: rgba(255,255,255,.22); }

/* effect gallery */
.grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap:10px; }
.tile { border-radius: var(--t3d-r); border:2px solid transparent; background: var(--secondary-background-color, #222); padding:6px 6px 8px; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:6px; }
.tile.sel { border-color: var(--primary-color); }
.tile canvas { width:100%; aspect-ratio: 4/5; border-radius:10px; background:#07090d; display:block; }
.tile span { font-size:13px; color: var(--primary-text-color); text-align:center; }
.mine { display:flex; gap:8px; overflow-x:auto; padding-bottom:4px; }
.mine button { flex:0 0 auto; height:40px; padding:0 14px; border-radius:20px; border:1px solid var(--divider-color); background:none; color: var(--primary-text-color); font-size:14px; display:inline-flex; gap:6px; align-items:center; cursor:pointer; }
.mine button.sel { border-color: var(--primary-color); color: var(--primary-color); }

/* controls */
.ctlrow { display:flex; align-items:center; gap:12px; min-height:52px; }
.ctlrow > label { flex:0 0 92px; font-size:14px; color: var(--secondary-text-color); }
.ctlrow input[type=range] { flex:1; min-width:0; height:44px; accent-color: var(--primary-color); }
.ctlrow .val { flex:0 0 44px; text-align:right; font-variant-numeric: tabular-nums; font-size:14px; }
.ends { display:flex; justify-content:space-between; font-size:11px; color: var(--secondary-text-color); margin:-10px 56px 0 104px; }
.swatches { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
.sw { position:relative; width:44px; height:44px; border-radius:50%; border:2px solid rgba(255,255,255,.25); cursor:pointer; overflow:hidden; padding:0; }
.sw.sel { outline:3px solid var(--primary-color); outline-offset:2px; }
.sw input { position:absolute; inset:0; opacity:0; width:100%; height:100%; cursor:pointer; }
.sw.add, .sw.rem { display:flex; align-items:center; justify-content:center; background:none; color: var(--secondary-text-color); border-style:dashed; }
.swl { font-size:11px; color: var(--secondary-text-color); text-align:center; margin-top:2px; }
.swwrap { display:flex; flex-direction:column; align-items:center; }
.seg { display:inline-flex; border:1px solid var(--divider-color); border-radius:22px; overflow:hidden; }
.seg button { height:44px; min-width:52px; padding:0 14px; border:none; background:none; color: var(--primary-text-color); font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.seg button.sel { background: var(--primary-color); color: var(--text-primary-color, #fff); }
.wrap { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
.switch { display:inline-flex; align-items:center; gap:10px; min-height:44px; font-size:14px; cursor:pointer; }
.switch input { width:20px; height:20px; accent-color: var(--primary-color); }
input[type=text] { height:48px; border-radius:12px; border:1px solid var(--divider-color); background:none; color: var(--primary-text-color); padding:0 14px; font: inherit; font-size:16px; width:100%; }
select { height:44px; border-radius:12px; border:1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); padding:0 10px; font: inherit; font-size:16px; }

/* advanced */
.scenes { display:flex; gap:8px; overflow-x:auto; padding-bottom:4px; }
.scenes button { flex:0 0 auto; height:44px; padding:0 14px; border-radius:22px; border:1px solid var(--divider-color); background:none; color: var(--primary-text-color); font-size:14px; cursor:pointer; }
.scenes button.sel { background: var(--primary-color); color: var(--text-primary-color,#fff); border-color:transparent; }
.stepper { display:inline-flex; align-items:center; border:1px solid var(--divider-color); border-radius:22px; }
.stepper button { width:44px; height:44px; border:none; background:none; color: var(--primary-text-color); font-size:20px; cursor:pointer; }
.stepper span { min-width:56px; text-align:center; font-variant-numeric: tabular-nums; }
.layers { display:flex; flex-direction:column-reverse; gap:8px; }
.lrow { display:flex; align-items:center; gap:10px; min-height:56px; padding:0 6px 0 12px; border-radius:12px; background: var(--secondary-background-color, #222); cursor:pointer; }
.lrow .nm { flex:1; display:flex; align-items:center; gap:8px; font-size:15px; }
.lrow.off .nm { opacity:.45; }
.dots { display:inline-flex; gap:3px; }
.dots i { width:12px; height:12px; border-radius:50%; display:inline-block; border:1px solid rgba(255,255,255,.25); }
.lrow .eye { width:44px; height:44px; border:none; background:none; color: var(--secondary-text-color); cursor:pointer; }
details { border-top:1px solid var(--divider-color); }
details > summary { min-height:52px; display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:500; list-style:none; }
details > summary::-webkit-details-marker { display:none; }
details > summary ha-icon { color: var(--secondary-text-color); }
.movie { display:flex; align-items:center; gap:8px; min-height:48px; border-bottom:1px solid var(--divider-color); }
.movie .mn { flex:1; }
.movie.cur .mn { color: var(--primary-color); font-weight:600; }
.bar { height:6px; border-radius:3px; background: var(--divider-color); overflow:hidden; margin:6px 0 10px; }
.bar i { display:block; height:100%; background: var(--primary-color); }

/* bottom sheet */
.sheet-bg { position:absolute; inset:0; background:rgba(0,0,0,.35); opacity:0; pointer-events:none; transition: opacity .2s; z-index:5; }
.sheet { position:absolute; left:0; right:0; bottom:0; max-height:62%; display:flex; flex-direction:column; background: var(--card-background-color); border-radius:18px 18px 0 0; box-shadow: 0 -8px 24px rgba(0,0,0,.4); transform: translateY(105%); transition: transform .25s ease; z-index:6; }
.sheet.open { transform:none; }
.sheet-bg.open { opacity:1; pointer-events:auto; }
.sheet .grab { width:40px; height:4px; border-radius:2px; background: var(--divider-color); margin:8px auto 2px; }
.sheet .sh { display:flex; align-items:center; gap:6px; padding:4px 8px 8px 16px; border-bottom:1px solid var(--divider-color); }
.sheet .sh b { flex:1; font-size:16px; }
.sheet .sb { overflow-y:auto; padding:10px 16px 18px; }
.types { display:grid; grid-template-columns: repeat(auto-fill, minmax(140px,1fr)); gap:8px; }
.types button { height:52px; border-radius:12px; border:1px solid var(--divider-color); background:none; color: var(--primary-text-color); font-size:14px; display:flex; align-items:center; gap:8px; padding:0 12px; cursor:pointer; text-align:left; }

.toast { position:absolute; left:50%; bottom:140px; transform: translateX(-50%) translateY(20px); background: #323232; color:#fff; padding:10px 16px; border-radius:20px; font-size:14px; opacity:0; transition: all .25s; pointer-events:none; z-index:7; max-width:90%; text-align:center; }
.toast.show { opacity:1; transform: translateX(-50%); }
.toast.err { background: var(--error-color, #db4437); }

@media (min-width: 900px) {
  .layout { flex-direction:row; height: calc(100dvh - var(--header-height, 56px) - 16px); }
  .stage, .layout.paint .stage { flex: 1 1 58%; }
  .panel { flex: 0 0 42%; max-width:560px; border-left:1px solid var(--divider-color); }
  .tabs.bottom { display:none; }
  .tabs.top { display:flex; order:-1; border-top:none; border-bottom:1px solid var(--divider-color); }
  .tabs.top button { height:52px; flex-direction:row; gap:8px; font-size:14px; }
  .sheet { left:auto; width:42%; max-width:560px; max-height:75%; }
  .toast { left:auto; right:21%; transform:none; bottom:90px; }
  .toast.show { transform:none; }
}
`;

class Twinkly3dCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.info = null;
    this.L = null;
    this.tab = "effects";
    this.quick = E.quickDefaults(E.QUICK[0]);
    this.anim = E.quickAnimation(this.quick);
    this.sel = { scene: 0 };
    this.view = { yaw: 0.6, pitch: 0.16, zoom: 1, height: 2.1 };
    this.lastTouch = 0;
    this.brush = { color: PALETTE[0], size: "M", erase: false, front: true };
    this.history = [];
    this.playing = true;
    this.t0 = performance.now();
    this.tPaused = 0;
    this.live = false;
    this.inflight = 0;
    this.lastLive = 0;
    this.busy = null;
    this.dirty = false;
    this._sprites = new Map();
    // What the 3D view shows: 'tree' mirrors what the tree is doing, 'draft'
    // is what is being edited.  Opening the card shows the tree.
    this.source = "tree";
  }

  setConfig(config) { this.config = config || {}; }
  getCardSize() { return 16; }
  static getStubConfig() { return {}; }

  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) this.load();
  }

  connectedCallback() {
    this.loop();
    this._poll = setInterval(() => this.info && !this.busy && this.refresh(true), 30000);
  }
  disconnectedCallback() {
    cancelAnimationFrame(this._raf);
    this._raf = null;
    clearInterval(this._poll);
    if (this.live) this.setLive(false);
  }

  ws(type, extra = {}) {
    const msg = { type, ...extra };
    const scoped = ["twinkly3d/info", "twinkly3d/rt/frame", "twinkly3d/rt/stop", "twinkly3d/upload/begin", "twinkly3d/movie/play", "twinkly3d/movies/clear"];
    if (this.config?.entry_id && scoped.includes(type)) msg.entry_id = this.config.entry_id;
    return this._hass.connection.sendMessagePromise(msg);
  }

  async load() {
    try {
      this.info = await this.ws("twinkly3d/info");
      this.L = E.prepareLayout(this.info.layout);
      this.rgb = new Float32Array(this.L.n * 3);
      this.envelope = this.computeEnvelope();
    } catch (e) {
      this.loadError = e.message || e.code || String(e);
    }
    this.render();
  }

  // ---------------------------------------------------------------- state
  get scene() { return this.anim.scenes[Math.min(this.sel.scene, this.anim.scenes.length - 1)]; }
  now() { return this.playing ? (performance.now() - this.t0) / 1000 : this.tPaused; }
  restart() { this.t0 = performance.now(); this.tPaused = 0; }

  // Any edit means the user wants to see their draft.
  useDraft() {
    if (this.source === "draft") return;
    this.source = "draft";
    this.renderStageOverlay();
  }

  // What the tree is doing, as something the view can draw.  Only what can be
  // known is drawn: a movie made here is rendered from its saved recipe, a
  // static colour is that colour.  Twinkly does not let a movie's frames be
  // read back (measured: movies/<id> is 404, led/movie/full returns only a
  // count), so for the app's own movies the view says so instead of guessing.
  treeView() {
    const cur = this.info.current || {};
    if (cur.mode === "off") return { fill: [0, 0, 0], label: "Smreka je ugasnjena" };
    if (cur.mode === "color") {
      const c = this.info.color || {};
      const w = (c.white || 0) / 255;
      return { fill: [Math.min(1, (c.red || 0) / 255 + w), Math.min(1, (c.green || 0) / 255 + w), Math.min(1, (c.blue || 0) / 255 + w)], label: "Smreka: ena barva" };
    }
    if (cur.mode === "movie") {
      const m = this.info.movies.find((x) => x.id === cur.id);
      const spec = m && (this.info.animations || []).find((a) => a.movie_uid && a.movie_uid === m.unique_id);
      if (spec) return { anim: spec, label: `Smreka: ${m.name}` };
      return { label: `Smreka: ${m?.name || "animacija"}`, msg: `„${m?.name || "Ta animacija"}“ ni narejena tukaj. Twinkly njenih barv ne izda, zato je ne morem pokazati.` };
    }
    if (cur.mode === "effect") return { label: "Smreka: vgrajeni efekt", msg: "Vgrajenih efektov Twinkly ne izda, zato jih ne morem pokazati." };
    if (cur.mode === "rt") return { label: "Smreka: predogled v živo", msg: "Smreko trenutno krmili predogled v živo." };
    return { label: `Smreka: ${cur.mode || "?"}`, msg: "Tega načina ne morem pokazati." };
  }

  snapshot() {
    this.history.push(JSON.stringify(this.anim));
    if (this.history.length > 40) this.history.shift();
  }
  undo() {
    const s = this.history.pop();
    if (!s) return;
    this.anim = JSON.parse(s);
    if (this.anim.quick) this.quick = { ...this.anim.quick };
    this.sel.scene = Math.min(this.sel.scene, this.anim.scenes.length - 1);
    this.changed(true);
  }
  // Something about the animation changed.  `structural`: re-render the panel.
  changed(structural = false) {
    this.dirty = true;
    this.useDraft();
    if (structural) this.renderContent();
    this.renderActions();
  }

  setQuick(q) {
    this.useDraft();
    this.quick = q;
    const keep = this.anim.id ? { id: this.anim.id, name: this.anim.name } : null;
    this.anim = E.quickAnimation(q);
    if (keep) Object.assign(this.anim, keep);
    this.sel.scene = 0;
    this.dirty = true;
    this.renderActions();
  }

  // ------------------------------------------------------------ live mode
  async setLive(on) {
    this.live = on;
    this.renderStageOverlay();
    if (!on) {
      try { await this.ws("twinkly3d/rt/stop"); } catch (e) { /* the server stops by itself after 2.5 s */ }
      this.refresh(true);
    }
  }

  pushLive() {
    if (!this.live || !this.L || this.inflight > 2) return;
    const now = performance.now();
    if (now - this.lastLive < 1000 / LIVE_FPS) return;
    this.lastLive = now;
    const bytes = E.encodeFrame(this.rgb, this.L.n, { bytesPerLed: this.info.bytes_per_led, gamma: this.anim.gamma || 2.2, white: this.anim.white !== false });
    this.inflight++;
    this.ws("twinkly3d/rt/frame", { data: b64(bytes) })
      .catch((e) => { this.live = false; this.toast(`Predogled na smreki ne gre: ${e.message || e.code}`, true); this.renderStageOverlay(); })
      .finally(() => { this.inflight--; });
  }

  // --------------------------------------------------------- 3D drawing
  // The outline of the tree: per height band, the 85th percentile radius.
  computeEnvelope() {
    const L = this.L, bins = 10, rs = Array.from({ length: bins }, () => []);
    for (let i = 0; i < L.n; i++) rs[Math.min(bins - 1, Math.floor(L.h[i] * bins))].push(L.r[i]);
    const env = rs.map((a) => { if (!a.length) return null; a.sort((x, y) => x - y); return a[Math.floor(a.length * 0.85)]; });
    for (let i = 0; i < bins; i++) if (env[i] == null) env[i] = i ? env[i - 1] : 0.5;
    // A tree narrows upwards: a band is never wider than the widest below it.
    for (let i = 1; i < bins; i++) env[i] = Math.min(env[i], Math.max(...env.slice(0, i)));
    return env.map((r, i) => ({ h: (i + 0.5) / bins, r: r * 1.08 }));
  }

  loop() {
    if (this._raf) return;
    let last = performance.now();
    const step = (t) => {
      this._raf = requestAnimationFrame(step);
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      if (this.tab !== "paint" && performance.now() - this.lastTouch > 4000) this.view.yaw += dt * 0.25;
      this.draw();
      this.drawThumbs(t);
    };
    this._raf = requestAnimationFrame(step);
  }

  proj(W, H) {
    const cy = Math.cos(this.view.yaw), sy = Math.sin(this.view.yaw);
    const cp = Math.cos(this.view.pitch), sp = Math.sin(this.view.pitch);
    const camD = 4.2;
    const k0 = Math.min(0.36 * W, (0.8 * H) / this.view.height) * this.view.zoom;
    const f = k0 * camD;
    return (x, h, z) => {
      const y = (h - 0.5) * this.view.height;
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const k = f / (camD + z2);
      return { sx: W / 2 + x1 * k, sy: H * 0.52 - y2 * k, z: z2, k, front: z1 < 0.05 };
    };
  }

  // A soft glow per colour, drawn once and reused: 700 radial gradients a
  // frame are too slow on a phone, 700 drawImage calls are not.
  sprite(R, G, B) {
    const key = ((R >> 3) << 10) | ((G >> 3) << 5) | (B >> 3);
    let s = this._sprites.get(key);
    if (s) return s;
    s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.12, `rgba(${R},${G},${B},1)`);
    grd.addColorStop(0.35, `rgba(${R},${G},${B},.35)`);
    grd.addColorStop(1, `rgba(${R},${G},${B},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    if (this._sprites.size > 3000) this._sprites.clear();
    this._sprites.set(key, s);
    return s;
  }

  draw() {
    const c = this.canvas;
    if (!this.L || !c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const tv = !this.live && this.source === "tree" ? this.treeView() : null;
    if (tv && !tv.anim) {
      for (let i = 0; i < this.L.n; i++) this.rgb.set(tv.fill || [0, 0, 0], i * 3);
    } else {
      E.renderFrame(tv ? tv.anim : this.anim, this.L, this.now(), this.rgb);
    }
    this.pushLive();
    if (this.stageMsg) {
      const m = tv?.msg || "";
      if (this.stageMsg.textContent !== m) { this.stageMsg.textContent = m; this.stageMsg.style.display = m ? "" : "none"; }
    }
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    const P = this.proj(W, H);

    // ground shadow and trunk
    const base = P(0, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,.45)";
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy + base.k * 0.1, base.k * 0.95, base.k * 0.16, 0, 0, 6.283); ctx.fill();
    const trunkBot = P(0, -0.09, 0);
    ctx.fillStyle = "#3a2716";
    ctx.fillRect(base.sx - base.k * 0.06, base.sy - base.k * 0.02, base.k * 0.12, trunkBot.sy - base.sy + base.k * 0.02);

    // silhouette: per band, the projected extremes of a ring at that radius
    const left = [], right = [];
    for (const b of this.envelope) {
      let lo = null, hi = null;
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * 6.283;
        const p = P(Math.cos(ang) * b.r, b.h, Math.sin(ang) * b.r);
        if (!lo || p.sx < lo.sx) lo = p;
        if (!hi || p.sx > hi.sx) hi = p;
      }
      left.push(lo); right.push(hi);
    }
    const top = P(0, 1.05, 0);
    const grd = ctx.createLinearGradient(0, top.sy, 0, base.sy);
    grd.addColorStop(0, "rgba(46,100,66,.28)");
    grd.addColorStop(1, "rgba(22,60,40,.45)");
    ctx.fillStyle = grd;
    // A smooth outline: curve through the midpoints of the band extremes.
    const ring = [{ sx: base.sx, sy: base.sy }, ...left, top, ...right.slice().reverse(), { sx: base.sx, sy: base.sy }];
    ctx.beginPath();
    ctx.moveTo(ring[0].sx, ring[0].sy);
    for (let j = 1; j < ring.length - 1; j++) {
      const mx = (ring[j].sx + ring[j + 1].sx) / 2, my = (ring[j].sy + ring[j + 1].sy) / 2;
      ctx.quadraticCurveTo(ring[j].sx, ring[j].sy, mx, my);
    }
    ctx.closePath();
    ctx.fill();

    // LEDs, back to front
    const L = this.L;
    const pts = new Array(L.n);
    for (let i = 0; i < L.n; i++) { const p = P(L.x[i], L.h[i], L.z[i]); p.i = i; pts[i] = p; }
    this._pts = pts;
    const order = pts.slice().sort((a, b) => b.z - a.z);
    for (const p of order) {
      const r = this.rgb[p.i * 3], g = this.rgb[p.i * 3 + 1], b = this.rgb[p.i * 3 + 2];
      const lum = Math.max(r, g, b);
      // The far side shows through, but dimmer, or a spiral reads as noise.
      const depth = 0.22 + 0.78 * Math.min(1, Math.max(0, (1.3 - p.z) / 2.6)) ** 1.5;
      if (lum < 0.04) {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(150,160,175,${0.22 * depth})`;
        ctx.fillRect(p.sx - 1, p.sy - 1, 2, 2);
        continue;
      }
      const size = Math.max(2.5, p.k * 0.075);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = depth * Math.min(1, 0.35 + lum);
      ctx.drawImage(this.sprite(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)), p.sx - size, p.sy - size, size * 2, size * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    if (this.tab === "paint" && this._hover) {
      ctx.strokeStyle = this.brush.erase ? "rgba(255,255,255,.7)" : this.brush.color;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.arc(this._hover.x, this._hover.y, BRUSH[this.brush.size] * dpr, 0, 6.283); ctx.stroke();
    }
  }

  // Gallery tiles: a cheap 2D front view, one tile refreshed per call.
  drawThumbs(t) {
    if (this.tab !== "effects" || !this.thumbs?.length || !this.L) return;
    if (t - (this._thumbT || 0) < 60) return;
    this._thumbT = t;
    this._thumbI = ((this._thumbI || 0) + 1) % this.thumbs.length;
    const { canvas, def } = this.thumbs[this._thumbI];
    if (!canvas.isConnected) return;
    const q = this.quick.id === def.id && this.anim.quick ? this.quick : E.quickDefaults(def);
    const cache = (this._thumbAnims ||= new Map());
    const key = JSON.stringify(q);
    let a = cache.get(def.id);
    if (!a || a.key !== key) { a = { key, anim: E.quickAnimation(q) }; cache.set(def.id, a); }
    const rgb = E.renderFrame(a.anim, this.L, t / 1000);
    const g = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    g.fillStyle = "#07090d"; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.L.n; i++) {
      const r = rgb[i * 3], gg = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      if (Math.max(r, gg, b) < 0.04) continue;
      g.fillStyle = `rgb(${(r * 255) | 0},${(gg * 255) | 0},${(b * 255) | 0})`;
      const sx = W / 2 + this.L.x[i] * W * 0.42, sy = H * 0.94 - this.L.h[i] * H * 0.86;
      g.fillRect(sx - 1.5, sy - 1.5, 3, 3);
    }
    g.globalCompositeOperation = "source-over";
  }

  canvasPoint(ev) {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return { x: (ev.clientX - r.left) * dpr, y: (ev.clientY - r.top) * dpr };
  }

  paintLayer() {
    let i = this.scene.layers.findIndex((l) => l.type === "paint");
    if (i < 0) { this.scene.layers.push(E.newLayer("paint")); i = this.scene.layers.length - 1; }
    // Painting turns a quick effect into an animation of its own.
    delete this.anim.quick;
    return this.scene.layers[i];
  }

  paintAt(ev) {
    const layer = this.paintLayer();
    const px = (layer.params.pixels = layer.params.pixels || {});
    const pt = this.canvasPoint(ev);
    const dpr = window.devicePixelRatio || 1;
    const rr = (BRUSH[this.brush.size] * dpr) ** 2;
    for (const p of this._pts || []) {
      if (this.brush.front && !p.front) continue;
      if ((p.sx - pt.x) ** 2 + (p.sy - pt.y) ** 2 > rr) continue;
      if (this.brush.erase) delete px[p.i]; else px[p.i] = this.brush.color;
    }
  }

  bindStage() {
    const c = this.canvas;
    const ptrs = new Map();
    let last = null, pinch = null, lastTap = 0;
    c.addEventListener("pointerdown", (ev) => {
      c.setPointerCapture(ev.pointerId);
      ptrs.set(ev.pointerId, ev);
      last = ev;
      this.lastTouch = performance.now();
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom: this.view.zoom };
      } else if (this.tab === "paint") {
        this.useDraft();
        this.snapshot();
        this.paintAt(ev);
      } else if (performance.now() - lastTap < 300) {
        this.view.zoom = 1; this.view.pitch = 0.16;   // double tap: reset the view
      }
      lastTap = performance.now();
    });
    c.addEventListener("pointermove", (ev) => {
      this._hover = this.canvasPoint(ev);
      if (!ptrs.has(ev.pointerId)) return;
      ptrs.set(ev.pointerId, ev);
      this.lastTouch = performance.now();
      if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()];
        this.view.zoom = Math.min(2.5, Math.max(0.6, pinch.zoom * (Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d)));
        return;
      }
      if (this.tab === "paint") { this.paintAt(ev); return; }
      if (last) {
        this.view.yaw += (ev.clientX - last.clientX) * 0.01;
        this.view.pitch = Math.max(-0.5, Math.min(0.9, this.view.pitch + (ev.clientY - last.clientY) * 0.004));
      }
      last = ev;
    });
    const up = (ev) => {
      const painted = this.tab === "paint" && ptrs.has(ev.pointerId) && ptrs.size === 1;
      ptrs.delete(ev.pointerId);
      if (ptrs.size < 2) pinch = null;
      last = null;
      if (painted) this.changed(true);
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => { this._hover = null; });
    c.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      this.lastTouch = performance.now();
      this.view.zoom = Math.min(2.5, Math.max(0.6, this.view.zoom * (ev.deltaY < 0 ? 1.1 : 0.9)));
    }, { passive: false });
  }

  // ----------------------------------------------------------- rendering
  toast(text, err = false) {
    const t = this.shadowRoot.querySelector(".toast");
    if (!t) return;
    t.textContent = text;
    t.className = `toast show ${err ? "err" : ""}`;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.className = "toast"; }, err ? 5000 : 2800);
  }

  render() {
    const root = this.shadowRoot;
    if (!this.info) {
      root.innerHTML = `<style>${STYLE}</style><ha-card><div style="padding:24px">${this.loadError ? `Ne dobim podatkov o smreki: ${esc(this.loadError)}` : "Nalagam smrekco…"}</div></ha-card>`;
      return;
    }
    const tabs = (cls) => `<nav class="tabs ${cls}">
      <button data-tab="effects">${icon("mdi:auto-fix")}<span>Efekti</span></button>
      <button data-tab="paint">${icon("mdi:brush")}<span>Barvaj</span></button>
      <button data-tab="advanced">${icon("mdi:tune-variant")}<span>Napredno</span></button>
    </nav>`;
    root.innerHTML = `<style>${STYLE}</style>
<ha-card>
  <div class="layout">
    <section class="stage">
      <canvas class="tree"></canvas>
      <div class="ov tl"></div>
      <div class="ov bl"></div>
      <div class="ov br"></div>
      <div class="stagemsg" style="display:none"></div>
    </section>
    <section class="panel">
      ${tabs("top")}
      <div class="content"></div>
      <div class="actionbar"></div>
      ${tabs("bottom")}
    </section>
  </div>
  <div class="sheet-bg"></div>
  <div class="sheet"><div class="grab"></div><div class="sh"></div><div class="sb"></div></div>
  <div class="toast"></div>
</ha-card>`;
    this.canvas = root.querySelector("canvas.tree");
    this.stageMsg = root.querySelector(".stagemsg");
    this.bindStage();
    root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => this.setTab(b.dataset.tab)));
    root.querySelector(".sheet-bg").addEventListener("click", () => this.closeSheet());
    this.setTab(this.tab);
  }

  setTab(tab) {
    this.tab = tab;
    this.closeSheet();
    const root = this.shadowRoot;
    root.querySelector(".layout")?.classList.toggle("paint", tab === "paint");
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("sel", b.dataset.tab === tab));
    this.renderStageOverlay();
    this.renderContent();
    this.renderActions();
  }


  renderStageOverlay() {
    const r = this.shadowRoot;
    const tl = r.querySelector(".ov.tl"), bl = r.querySelector(".ov.bl"), br = r.querySelector(".ov.br");
    if (!tl) return;
    tl.innerHTML = `
      <button class="chip src" title="Preklopi: kaj dela smreka / tvoj osnutek">${this.live ? `${icon("mdi:pine-tree")} Smreka kaže tvoj osnutek` : this.source === "tree" ? `${icon("mdi:pine-tree")} ${esc(this.treeView().label)}` : `${icon("mdi:pencil-outline")} Osnutek · tapni za smreko`}</button>
      <button class="pill ${this.live ? "on" : ""}" title="Kar vidiš tu, takoj tudi na smreki">${this.live ? `<span class="dot"></span> V živo` : `${icon("mdi:broadcast")} Na smreki v živo`}</button>`;
    tl.querySelector(".pill").addEventListener("click", () => { if (!this.live) this.source = "draft"; this.setLive(!this.live); });
    tl.querySelector(".src").addEventListener("click", () => { if (this.live) return; this.source = this.source === "tree" ? "draft" : "tree"; this.renderStageOverlay(); });
    bl.innerHTML = `<button class="round play" title="${this.playing ? "Ustavi" : "Predvajaj"}">${icon(this.playing ? "mdi:pause" : "mdi:play")}</button>`;
    bl.querySelector(".play").addEventListener("click", () => {
      if (this.playing) { this.tPaused = this.now(); this.playing = false; }
      else { this.t0 = performance.now() - this.tPaused * 1000; this.playing = true; }
      this.renderStageOverlay();
    });
    br.innerHTML = this.tab === "paint"
      ? `<button class="round" data-rot="-1" title="Obrni levo">${icon("mdi:rotate-left")}</button><button class="round" data-rot="1" title="Obrni desno">${icon("mdi:rotate-right")}</button>`
      : "";
    br.querySelectorAll("[data-rot]").forEach((b) => b.addEventListener("click", () => { this.view.yaw += (Number(b.dataset.rot) * Math.PI) / 4; }));
  }

  renderContent() {
    const el = this.shadowRoot.querySelector(".content");
    if (!el) return;
    this.thumbs = [];
    if (this.tab === "effects") this.renderEffects(el);
    else if (this.tab === "paint") this.renderPaint(el);
    else this.renderAdvanced(el);
  }

  onTree(a) {
    return a?.movie_uid ? this.info.movies.find((m) => m.unique_id === a.movie_uid) : null;
  }

  // ------------------------------------------------------------ Efekti
  renderEffects(el) {
    const mine = this.info.animations || [];
    const isQuick = !!this.anim.quick;
    const def = E.QUICK.find((d) => d.id === this.quick.id);
    el.innerHTML = `
${mine.length ? `<div class="sec"><h3>Moje animacije</h3><div class="mine">${mine.map((a) => `<button data-mine="${esc(a.id)}" class="${a.id === this.anim.id ? "sel" : ""}">${this.onTree(a) ? icon("mdi:pine-tree") : ""}${esc(a.name)}</button>`).join("")}</div></div>` : ""}
<div class="sec"><h3>Efekti<span class="sub">tapni in že teče</span></h3>
  <div class="grid">${E.QUICK.map((d) => `<div class="tile ${isQuick && d.id === this.quick.id ? "sel" : ""}" data-q="${d.id}"><canvas width="96" height="120"></canvas><span>${esc(d.name)}</span></div>`).join("")}</div>
</div>
${isQuick && def ? this.quickControls(def) : `<div class="sec muted">To je tvoja animacija. Urejaš jo v zavihku Napredno ali Barvaj. Za nov začetek izberi efekt zgoraj.</div>`}`;
    el.querySelectorAll(".tile").forEach((t) => {
      const d = E.QUICK.find((x) => x.id === t.dataset.q);
      this.thumbs.push({ canvas: t.querySelector("canvas"), def: d });
      t.addEventListener("click", () => {
        this.snapshot();
        const q = this.quick.id === d.id && this.anim.quick ? this.quick : E.quickDefaults(d);
        delete this.anim.id;
        this.setQuick(q);
        this.restart();
        this.renderContent();
      });
    });
    el.querySelectorAll("[data-mine]").forEach((b) => b.addEventListener("click", () => this.openSaved(b.dataset.mine)));
    if (isQuick && def) this.bindQuickControls(el, def);
  }

  quickControls(def) {
    const q = this.quick;
    const colors = def.maxColors ? `
<div class="sec"><h3>Barve</h3><div class="swatches">
  ${q.colors.map((c, i) => `<div class="swwrap"><label class="sw" style="background:${esc(c)}"><input type="color" data-qc="${i}" value="${esc(c)}"></label>${def.colorLabels?.[i] ? `<div class="swl">${esc(def.colorLabels[i])}</div>` : ""}</div>`).join("")}
  ${q.colors.length < def.maxColors ? `<button class="sw add" data-qadd title="Dodaj barvo">${icon("mdi:plus")}</button>` : ""}
  ${q.colors.length > 1 && !def.colorLabels ? `<button class="sw rem" data-qrem title="Odstrani barvo">${icon("mdi:minus")}</button>` : ""}
</div></div>` : "";
    const speed = def.speed != null ? `
<div class="ctlrow"><label>Hitrost</label><input type="range" data-qs min="0" max="1" step="0.01" value="${q.speed}"><span class="val"></span></div>
<div class="ends"><span>počasi</span><span>hitro</span></div>` : "";
    const amount = def.amount ? `
<div class="ctlrow"><label>${esc(def.amount.label)}</label><input type="range" data-qa min="${def.amount.min}" max="${def.amount.max}" step="${def.amount.step}" value="${q.amount}"><span class="val" data-qav>${fmt(q.amount, def.amount.step)}</span></div>` : "";
    return colors + (speed || amount ? `<div class="sec">${speed}${amount}</div>` : "") +
      `<div class="sec"><button class="btn" data-goadv>${icon("mdi:tune-variant")} Uredi naprej</button></div>`;
  }

  bindQuickControls(el, def) {
    const q = this.quick;
    const apply = () => this.setQuick({ ...q, colors: [...q.colors] });
    el.querySelectorAll("[data-qc]").forEach((inp) => {
      inp.addEventListener("input", () => { q.colors[+inp.dataset.qc] = inp.value; inp.parentElement.style.background = inp.value; apply(); });
    });
    el.querySelector("[data-qadd]")?.addEventListener("click", () => { q.colors.push(PALETTE[(q.colors.length * 3) % PALETTE.length]); apply(); this.renderContent(); });
    el.querySelector("[data-qrem]")?.addEventListener("click", () => { q.colors.pop(); apply(); this.renderContent(); });
    el.querySelector("[data-qs]")?.addEventListener("input", (e) => { q.speed = Number(e.target.value); apply(); });
    el.querySelector("[data-qa]")?.addEventListener("input", (e) => { q.amount = Number(e.target.value); el.querySelector("[data-qav]").textContent = fmt(e.target.value, def.amount.step); apply(); });
    el.querySelector("[data-goadv]")?.addEventListener("click", () => this.setTab("advanced"));
  }

  openSaved(id) {
    const a = (this.info.animations || []).find((x) => x.id === id);
    if (!a) return;
    this.snapshot();
    this.anim = clone(a);
    if (a.quick) this.quick = { ...a.quick };
    this.sel.scene = 0;
    this.dirty = false;
    this.useDraft();
    this.restart();
    this.renderContent();
    this.renderActions();
  }

  // ------------------------------------------------------------ Barvaj
  renderPaint(el) {
    const b = this.brush;
    const custom = !PALETTE.includes(b.color);
    const paint = this.scene.layers.find((l) => l.type === "paint");
    const count = paint ? Object.keys(paint.params.pixels || {}).length : 0;
    el.innerHTML = `
<div class="sec"><h3>Barva</h3><div class="swatches">
  ${PALETTE.map((c) => `<button class="sw ${!b.erase && b.color === c ? "sel" : ""}" style="background:${c}" data-pc="${c}" title="${c}"></button>`).join("")}
  <label class="sw ${!b.erase && custom ? "sel" : ""}" style="background:${custom ? esc(b.color) : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)"}" title="Druga barva"><input type="color" data-pcustom value="${esc(b.color)}"></label>
</div></div>
<div class="sec wrap">
  <div class="seg">
    <button data-mode="brush" class="${!b.erase ? "sel" : ""}">${icon("mdi:brush")} Čopič</button>
    <button data-mode="erase" class="${b.erase ? "sel" : ""}">${icon("mdi:eraser")} Radirka</button>
  </div>
  <div class="seg">${Object.keys(BRUSH).map((k) => `<button data-size="${k}" class="${b.size === k ? "sel" : ""}">${k}</button>`).join("")}</div>
</div>
<div class="sec">
  <label class="switch"><input type="checkbox" data-front ${b.front ? "checked" : ""}> Barvaj samo sprednjo stran</label>
  <div class="muted">Z enim prstom barvaš. Smreko obračaš z gumboma desno spodaj. Pobarvanih LED: ${count} od ${this.L.n}.</div>
</div>
<div class="sec wrap">
  <button class="btn" data-undo ${this.history.length ? "" : "disabled"}>${icon("mdi:undo")} Razveljavi</button>
  <button class="btn" data-fill>${icon("mdi:format-color-fill")} Pobarvaj vse</button>
  <button class="btn danger" data-clear ${count ? "" : "disabled"}>${icon("mdi:delete-outline")} Počisti</button>
</div>`;
    el.querySelectorAll("[data-pc]").forEach((x) => x.addEventListener("click", () => { b.color = x.dataset.pc; b.erase = false; this.renderContent(); }));
    el.querySelector("[data-pcustom]").addEventListener("input", (e) => { b.color = e.target.value; b.erase = false; });
    el.querySelector("[data-pcustom]").addEventListener("change", () => this.renderContent());
    el.querySelectorAll("[data-mode]").forEach((x) => x.addEventListener("click", () => { b.erase = x.dataset.mode === "erase"; this.renderContent(); }));
    el.querySelectorAll("[data-size]").forEach((x) => x.addEventListener("click", () => { b.size = x.dataset.size; this.renderContent(); }));
    el.querySelector("[data-front]").addEventListener("change", (e) => { b.front = e.target.checked; });
    el.querySelector("[data-undo]").addEventListener("click", () => this.undo());
    el.querySelector("[data-fill]").addEventListener("click", () => {
      this.snapshot();
      const l = this.paintLayer();
      l.params.pixels = {};
      for (let i = 0; i < this.L.n; i++) l.params.pixels[i] = b.color;
      this.changed(true);
    });
    el.querySelector("[data-clear]").addEventListener("click", () => {
      this.snapshot();
      this.paintLayer().params.pixels = {};
      this.changed(true);
    });
  }

  // ---------------------------------------------------------- Napredno
  renderAdvanced(el) {
    const a = this.anim, s = this.scene;
    const total = E.totalDuration(a);
    el.innerHTML = `
<div class="sec"><input type="text" data-name value="${esc(a.name)}" maxlength="32" placeholder="Ime animacije" aria-label="Ime animacije"></div>
<div class="sec"><h3>Prizori<span class="sub">${a.scenes.length} · skupaj ${total.toFixed(1)} s</span></h3>
  <div class="scenes">${a.scenes.map((x, i) => `<button data-scene="${i}" class="${i === this.sel.scene ? "sel" : ""}">${esc(x.name || `Prizor ${i + 1}`)}</button>`).join("")}
    <button data-addscene title="Nov prizor">${icon("mdi:plus")}</button></div>
  <div class="wrap" style="margin-top:10px">
    <span class="muted" style="flex:0 0 64px">Trajanje</span><span class="stepper"><button data-dur="-0.5">−</button><span>${(+s.duration).toFixed(1)} s</span><button data-dur="0.5">+</button></span>
  </div>
  ${a.scenes.length > 1 ? `<div class="wrap" style="margin-top:6px"><span class="muted" style="flex:0 0 64px">Prehod</span><span class="stepper"><button data-tr="-0.5">−</button><span>${(+(s.transition || 0)).toFixed(1)} s</span><button data-tr="0.5">+</button></span></div>` : ""}
  <div class="wrap" style="margin-top:6px">
    <button class="btn icon" data-sl title="Prej">${icon("mdi:chevron-left")}</button>
    <button class="btn icon" data-sr title="Kasneje">${icon("mdi:chevron-right")}</button>
    <button class="btn icon" data-sdup title="Podvoji prizor">${icon("mdi:content-copy")}</button>
    <button class="btn icon danger" data-sdel title="Izbriši prizor" ${a.scenes.length < 2 ? "disabled" : ""}>${icon("mdi:delete-outline")}</button>
    <button class="btn icon" data-undo title="Razveljavi" ${this.history.length ? "" : "disabled"}>${icon("mdi:undo")}</button>
  </div>
</div>
<div class="sec"><h3>Plasti<span class="sub">zgornja je spredaj · tapni za nastavitve</span></h3>
  <div class="layers">${s.layers.map((l, i) => this.layerRow(l, i)).join("")}</div>
  <button class="btn" data-addlayer style="margin-top:10px;width:100%">${icon("mdi:layers-plus")} Dodaj plast</button>
</div>
<details class="sec"><summary>${icon("mdi:cog-outline")} Nastavitve animacije</summary>
  <div class="ctlrow"><label>Sličic/s</label><input type="range" data-fps min="5" max="25" step="1" value="${a.fps || 20}"><span class="val">${a.fps || 20}</span></div>
  <div class="ctlrow"><label>Gama</label><input type="range" data-gamma min="1" max="3" step="0.1" value="${a.gamma || 2.2}"><span class="val">${a.gamma || 2.2}</span></div>
  <label class="switch"><input type="checkbox" data-white ${a.white !== false ? "checked" : ""}> Bela LED za svetle barve</label><br>
  <label class="switch"><input type="checkbox" data-seam ${a.seamless !== false ? "checked" : ""}> Brezšivna zanka</label>
</details>
${this.libraryHtml()}`;
    el.querySelector("[data-name]").addEventListener("input", (e) => { a.name = e.target.value; this.dirty = true; this.renderActions(); });
    el.querySelectorAll("[data-scene]").forEach((b) => b.addEventListener("click", () => {
      this.sel.scene = +b.dataset.scene;
      const D = E.sceneDurations(a);
      this.tPaused = D.slice(0, this.sel.scene).reduce((p, q) => p + q, 0) + 0.01;
      this.t0 = performance.now() - this.tPaused * 1000;
      this.renderContent();
    }));
    const edit = (fn) => { this.snapshot(); delete a.quick; fn(); this.changed(true); };
    el.querySelector("[data-addscene]").addEventListener("click", () => edit(() => { a.scenes.push({ name: `Prizor ${a.scenes.length + 1}`, duration: 5, transition: 1, layers: [E.newLayer("solid")] }); this.sel.scene = a.scenes.length - 1; }));
    el.querySelectorAll("[data-dur]").forEach((b) => b.addEventListener("click", () => edit(() => { s.duration = Math.max(0.5, Math.min(60, +s.duration + +b.dataset.dur)); })));
    el.querySelectorAll("[data-tr]").forEach((b) => b.addEventListener("click", () => edit(() => { s.transition = Math.max(0, Math.min(s.duration * 0.9, +(s.transition || 0) + +b.dataset.tr)); })));
    const move = (d) => { const i = this.sel.scene, j = i + d; if (j < 0 || j >= a.scenes.length) return; edit(() => { [a.scenes[i], a.scenes[j]] = [a.scenes[j], a.scenes[i]]; this.sel.scene = j; }); };
    el.querySelector("[data-sl]").addEventListener("click", () => move(-1));
    el.querySelector("[data-sr]").addEventListener("click", () => move(1));
    el.querySelector("[data-sdup]").addEventListener("click", () => edit(() => { const c = clone(s); c.name = `${s.name || "Prizor"} 2`; a.scenes.splice(this.sel.scene + 1, 0, c); this.sel.scene++; }));
    el.querySelector("[data-sdel]").addEventListener("click", () => { if (a.scenes.length > 1) edit(() => { a.scenes.splice(this.sel.scene, 1); this.sel.scene = Math.max(0, this.sel.scene - 1); }); });
    el.querySelector("[data-undo]").addEventListener("click", () => this.undo());
    el.querySelectorAll("[data-layer]").forEach((r) => r.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-eye]")) return;
      this.openLayerSheet(+r.dataset.layer);
    }));
    el.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => edit(() => { const l = s.layers[+b.dataset.eye]; l.enabled = !l.enabled; })));
    el.querySelector("[data-addlayer]").addEventListener("click", () => this.openAddSheet());
    const num = (sel, set) => el.querySelector(sel).addEventListener("input", (e) => { set(Number(e.target.value)); e.target.nextElementSibling.textContent = e.target.value; this.changed(false); });
    num("[data-fps]", (v) => { a.fps = v; });
    num("[data-gamma]", (v) => { a.gamma = v; });
    el.querySelector("[data-white]").addEventListener("change", (e) => { a.white = e.target.checked; this.changed(false); });
    el.querySelector("[data-seam]").addEventListener("change", (e) => { a.seamless = e.target.checked; this.changed(false); });
    this.bindLibrary(el);
  }

  layerRow(l, i) {
    const T = E.TYPES[l.type] || { label: l.type, icon: "?" };
    const cols = (l.params.colors || (l.params.color ? [l.params.color] : [])).slice(0, 5);
    const extra = l.type === "paint" ? `<span class="muted">${Object.keys(l.params.pixels || {}).length} LED</span>` : "";
    return `<div class="lrow ${l.enabled ? "" : "off"}" data-layer="${i}">
      <span class="nm"><span>${T.icon}</span>${esc(T.label)} <span class="dots">${cols.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span>${extra}</span>
      <button class="eye" data-eye="${i}" title="${l.enabled ? "Skrij" : "Pokaži"}">${icon(l.enabled ? "mdi:eye-outline" : "mdi:eye-off-outline")}</button>
    </div>`;
  }

  libraryHtml() {
    const i = this.info, cur = i.current || {};
    const used = (i.max_capacity || 0) - (i.available_frames || 0);
    const mine = i.animations || [];
    return `
<details class="sec"><summary>${icon("mdi:content-save-outline")} Shranjene v HA <span class="muted">(${mine.length})</span></summary>
  ${mine.length ? mine.map((a) => `<div class="movie"><span class="mn">${esc(a.name)}${this.onTree(a) ? ` <span class="muted">· na smreki</span>` : ""}</span>
    <button class="btn icon" data-open="${esc(a.id)}" title="Odpri">${icon("mdi:folder-open-outline")}</button>
    <button class="btn icon danger" data-del="${esc(a.id)}" title="Izbriši iz HA">${icon("mdi:delete-outline")}</button></div>`).join("") : `<div class="muted">Še nič. „Prižgi na smreki“ animacijo tudi shrani.</div>`}
</details>
<details class="sec"><summary>${icon("mdi:pine-tree")} Na smreki <span class="muted">(${i.movies.length})</span></summary>
  <div class="muted">Zasedeno ${used} od ${i.max_capacity} sličic</div>
  <div class="bar"><i style="width:${Math.round((used / (i.max_capacity || 1)) * 100)}%"></i></div>
  ${i.movies.map((m) => `<div class="movie ${cur.mode === "movie" && cur.id === m.id ? "cur" : ""}"><span class="mn">${esc(m.name)} <span class="muted">${(m.frames / (m.fps || 1)).toFixed(1)} s</span></span>
    <button class="btn icon" data-play="${m.id}" title="Predvajaj na smreki">${icon("mdi:play")}</button></div>`).join("")}
  <div class="muted" style="margin:10px 0">Twinkly ne zna izbrisati ene same animacije, samo vse naenkrat.</div>
  <button class="btn danger" data-clearall>${icon("mdi:delete-sweep-outline")} Počisti vse na smreki</button>
</details>`;
  }

  bindLibrary(el) {
    el.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => this.openSaved(b.dataset.open)));
    el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      const a = this.info.animations.find((x) => x.id === b.dataset.del);
      if (!confirm(`Izbrišem „${a?.name}“ iz HA? Na smreki ostane.`)) return;
      try { await this.ws("twinkly3d/animation/delete", { animation_id: b.dataset.del }); if (this.anim.id === b.dataset.del) delete this.anim.id; await this.refresh(); }
      catch (e) { this.toast(e.message || e.code, true); }
    }));
    el.querySelectorAll("[data-play]").forEach((b) => b.addEventListener("click", async () => {
      try { if (this.live) await this.setLive(false); Object.assign(this.info, await this.ws("twinkly3d/movie/play", { movie_id: +b.dataset.play })); this.source = "tree"; this.renderStageOverlay(); this.renderContent(); }
      catch (e) { this.toast(e.message || e.code, true); }
    }));
    el.querySelector("[data-clearall]")?.addEventListener("click", async () => {
      const typed = prompt("To izbriše VSE animacije na smreki, tudi tiste iz aplikacije Twinkly. Shranjene v HA ostanejo in jih lahko znova naložiš.\n\nZa potrditev vpiši: IZBRIŠI");
      if (typed !== "IZBRIŠI") return;
      try { await this.ws("twinkly3d/movies/clear", { confirm: "DELETE ALL" }); await this.refresh(); this.toast("Smreka je počiščena."); }
      catch (e) { this.toast(e.message || e.code, true); }
    });
  }

  // ------------------------------------------------------------ sheets
  openSheet(head, body, bind) {
    const r = this.shadowRoot;
    r.querySelector(".sheet .sh").innerHTML = head;
    r.querySelector(".sheet .sb").innerHTML = body;
    r.querySelector(".sheet").classList.add("open");
    r.querySelector(".sheet-bg").classList.add("open");
    r.querySelector(".sheet [data-close]")?.addEventListener("click", () => { this.closeSheet(); this.renderContent(); });
    bind(r.querySelector(".sheet"));
  }
  closeSheet() {
    const r = this.shadowRoot;
    r.querySelector(".sheet")?.classList.remove("open");
    r.querySelector(".sheet-bg")?.classList.remove("open");
  }

  openAddSheet() {
    this.openSheet(
      `<b>Dodaj plast</b><button class="btn icon" data-close title="Zapri">${icon("mdi:close")}</button>`,
      `<div class="types">${Object.entries(E.TYPES).map(([k, T]) => `<button data-type="${k}"><span>${T.icon}</span>${esc(T.label)}</button>`).join("")}</div>`,
      (sh) => sh.querySelectorAll("[data-type]").forEach((b) => b.addEventListener("click", () => {
        this.snapshot();
        delete this.anim.quick;
        this.scene.layers.push(E.newLayer(b.dataset.type));
        this.changed(true);
        if (b.dataset.type === "paint") { this.setTab("paint"); return; }
        this.openLayerSheet(this.scene.layers.length - 1);
      })),
    );
  }

  openLayerSheet(i, more = false) {
    const layer = this.scene.layers[i];
    if (!layer) return;
    const T = E.TYPES[layer.type];
    const common = E.COMMON_PARAMS.filter((c) => !(T.modifier && c.k === "blend"));
    const body = (T.params.length ? T.params.map((d) => this.field(d, layer.params[d.k] ?? d.d)).join("") : `<div class="muted">Barvaš v zavihku Barvaj.</div>`) +
      `<button class="btn" data-more style="margin:12px 0">${icon(more ? "mdi:chevron-up" : "mdi:chevron-down")} ${more ? "Manj" : "Več: prosojnost, mešanje, višina"}</button>` +
      (more ? common.map((d) => this.field(d, layer.params[d.k] ?? d.d)).join("") : "");
    this.openSheet(
      `<b>${T.icon} ${esc(T.label)}</b>
       <button class="btn icon" data-lup title="Naprej">${icon("mdi:arrow-up")}</button>
       <button class="btn icon" data-ldn title="Nazaj">${icon("mdi:arrow-down")}</button>
       <button class="btn icon danger" data-ldel title="Izbriši plast">${icon("mdi:delete-outline")}</button>
       <button class="btn icon" data-close title="Končano">${icon("mdi:check")}</button>`,
      body,
      (sh) => {
        const p = layer.params;
        sh.querySelector("[data-more]").addEventListener("click", () => this.openLayerSheet(i, !more));
        const moveL = (d) => { const L = this.scene.layers, j = i + d; if (j < 0 || j >= L.length) return; this.snapshot(); [L[i], L[j]] = [L[j], L[i]]; this.changed(true); this.openLayerSheet(j, more); };
        sh.querySelector("[data-lup]").addEventListener("click", () => moveL(1));
        sh.querySelector("[data-ldn]").addEventListener("click", () => moveL(-1));
        sh.querySelector("[data-ldel]").addEventListener("click", () => { this.snapshot(); this.scene.layers.splice(i, 1); this.closeSheet(); this.changed(true); });
        let snap = false;
        const touch = () => { if (!snap) { this.snapshot(); snap = true; delete this.anim.quick; } };
        sh.querySelectorAll("[data-p]").forEach((inp) => {
          const k = inp.dataset.p;
          const ev = inp.type === "checkbox" || inp.tagName === "SELECT" ? "change" : "input";
          inp.addEventListener(ev, () => {
            touch();
            if (inp.type === "checkbox") p[k] = inp.checked;
            else if (inp.type === "range") { p[k] = inp.dataset.int ? parseInt(inp.value, 10) : Number(inp.value); const v = sh.querySelector(`[data-v="${k}"]`); if (v) v.textContent = fmt(inp.value, inp.dataset.step || 1); }
            else { p[k] = inp.value; if (inp.type === "color") inp.parentElement.style.background = inp.value; }
            this.changed(false);
          });
        });
        sh.querySelectorAll("[data-pc]").forEach((inp) => inp.addEventListener("input", () => { touch(); p[inp.dataset.pc][+inp.dataset.i] = inp.value; inp.parentElement.style.background = inp.value; this.changed(false); }));
        sh.querySelectorAll("[data-pcadd]").forEach((b) => b.addEventListener("click", () => { touch(); const a = p[b.dataset.pcadd]; a.push(PALETTE[(a.length * 3) % PALETTE.length]); this.changed(false); this.openLayerSheet(i, more); }));
        sh.querySelectorAll("[data-pcdel]").forEach((b) => b.addEventListener("click", () => { touch(); const a = p[b.dataset.pcdel]; if (a.length > 1) a.pop(); this.changed(false); this.openLayerSheet(i, more); }));
      },
    );
  }

  field(d, v) {
    switch (d.t) {
      case "color": return `<div class="ctlrow"><label>${esc(d.label)}</label><label class="sw" style="background:${esc(v)}"><input type="color" data-p="${d.k}" value="${esc(v)}"></label></div>`;
      case "colors": return `<div class="sec"><div class="muted" style="margin-bottom:6px">${esc(d.label)}</div><div class="swatches">${v.map((c, i) => `<label class="sw" style="background:${esc(c)}"><input type="color" data-pc="${d.k}" data-i="${i}" value="${esc(c)}"></label>`).join("")}
        <button class="sw add" data-pcadd="${d.k}" title="Dodaj barvo">${icon("mdi:plus")}</button>${v.length > 1 ? `<button class="sw rem" data-pcdel="${d.k}" title="Odstrani barvo">${icon("mdi:minus")}</button>` : ""}</div></div>`;
      case "select": return `<div class="ctlrow"><label>${esc(d.label)}</label><select data-p="${d.k}">${d.options.map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
      case "bool": return `<label class="switch"><input type="checkbox" data-p="${d.k}" ${v ? "checked" : ""}> ${esc(d.label)}</label>`;
      case "int": return `<div class="ctlrow"><label>${esc(d.label)}</label><input type="range" data-p="${d.k}" data-int="1" min="${d.min}" max="${d.max}" step="1" value="${v}"><span class="val" data-v="${d.k}">${v}</span></div>`;
      default: return `<div class="ctlrow"><label>${esc(d.label)}</label><input type="range" data-p="${d.k}" data-step="${d.step}" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}"><span class="val" data-v="${d.k}">${fmt(v, d.step)}</span></div>`;
    }
  }

  // ------------------------------------------------------------ actions
  renderActions() {
    const el = this.shadowRoot.querySelector(".actionbar");
    if (!el || !this.info) return;
    if (this.busy) {
      el.innerHTML = `<button class="btn primary progress" disabled><i style="width:${Math.round(this.busy.p * 100)}%"></i>${esc(this.busy.label)}</button>`;
      return;
    }
    const frames = E.frameCount(this.anim);
    const free = Math.max(0, (this.info.available_frames || 0) - 3);
    const fits = frames <= free;
    const saved = this.anim.id && !this.dirty ? (this.info.animations || []).find((a) => a.id === this.anim.id) : null;
    const onTree = this.onTree(saved);
    el.innerHTML = `
      <button class="btn icon" data-save title="Shrani v HA">${icon(this.dirty ? "mdi:content-save-edit-outline" : "mdi:content-save-outline")}</button>
      <button class="btn primary" data-up ${fits || onTree ? "" : "disabled"}>${icon(onTree ? "mdi:play" : "mdi:upload")} ${onTree ? "Predvajaj na smreki" : fits ? "Prižgi na smreki" : `Predolga: ${frames} od ${free} sličic`}</button>`;
    el.querySelector("[data-save]").addEventListener("click", () => this.save(true));
    el.querySelector("[data-up]").addEventListener("click", () => (onTree ? this.playMovie(onTree, saved.name) : this.upload()));
  }

  async playMovie(m, name) {
    try {
      if (this.live) await this.setLive(false);
      Object.assign(this.info, await this.ws("twinkly3d/movie/play", { movie_id: m.id }));
      this.source = "tree";
      this.renderStageOverlay();
      this.toast(`Na smreki: ${name}`);
    } catch (e) { this.toast(e.message || e.code, true); }
  }

  async refresh(quiet = false) {
    try { this.info = await this.ws("twinkly3d/info"); }
    catch (e) { if (!quiet) this.toast(e.message || e.code, true); return; }
    this.renderStageOverlay();
    // A periodic refresh must not rebuild a panel under the user's finger.
    if (!quiet) this.renderContent();
    this.renderActions();
  }

  async save(announce) {
    if (!this.anim.name?.trim()) this.anim.name = "Animacija";
    try {
      const saved = await this.ws("twinkly3d/animation/save", { animation: this.anim });
      this.anim.id = saved.id;
      this.anim.movie_uid = saved.movie_uid;
      this.dirty = false;
      await this.refresh(true);
      if (this.tab === "effects") this.renderContent();
      if (announce) this.toast(`Shranjeno: ${saved.name}`);
      return saved;
    } catch (e) { this.toast(`Ni shranjeno: ${e.message || e.code}`, true); return null; }
  }

  async upload() {
    if (this.busy) return;
    const saved = await this.save(false);
    if (!saved) return;
    try {
      if (this.live) await this.setLive(false);
      this.busy = { label: "Pripravljam…", p: 0 }; this.renderActions();
      const movie = await E.renderMovie(this.anim, this.L, { bytesPerLed: this.info.bytes_per_led }, (p) => { this.busy.p = p * 0.5; this.renderActions(); });
      const begin = await this.ws("twinkly3d/upload/begin", { name: this.anim.name.slice(0, 32), fps: movie.fps, frames: movie.frames, animation_id: saved.id });
      const n = Math.ceil(movie.data.length / CHUNK);
      for (let i = 0; i < n; i++) {
        this.busy = { label: "Pošiljam na smreko…", p: 0.5 + (0.45 * i) / n }; this.renderActions();
        await this.ws("twinkly3d/upload/chunk", { upload_id: begin.upload_id, index: i, data: b64(movie.data.subarray(i * CHUNK, (i + 1) * CHUNK)) });
      }
      this.busy = { label: "Smreka zapisuje…", p: 0.97 }; this.renderActions();
      const res = await this.ws("twinkly3d/upload/commit", { upload_id: begin.upload_id });
      this.busy = null;
      await this.refresh(true);
      if (this.tab === "effects") this.renderContent();
      this.source = "tree";
      this.renderStageOverlay();
      this.toast(res.movie ? `Na smreki: ${res.movie.name}` : "Naloženo.");
    } catch (e) {
      this.busy = null;
      this.renderActions();
      this.toast(`Ni šlo na smreko: ${e.message || e.code || e}`, true);
    }
  }
}

if (!customElements.get("twinkly3d-card")) {
  customElements.define("twinkly3d-card", Twinkly3dCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "twinkly3d-card", name: "Twinkly 3D", description: "3D urejevalnik animacij za Twinkly smreko", preview: false });
}
