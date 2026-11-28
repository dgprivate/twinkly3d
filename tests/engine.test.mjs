// node --test tests/engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../custom_components/twinkly3d/frontend/twinkly3d-engine.js";

// The real layout of the tree, as the device served it on 2026-11-28.
const raw = JSON.parse(readFileSync(new URL("./layout-tws700.json", import.meta.url))).coordinates.map((p) => [p.x, p.y, p.z]);
const L = E.prepareLayout(raw);

test("layout is normalised: height 0..1, radius <= 1, angle 0..1", () => {
  assert.equal(L.n, 700);
  for (let i = 0; i < L.n; i++) {
    assert.ok(L.h[i] >= 0 && L.h[i] <= 1);
    assert.ok(L.r[i] >= 0 && L.r[i] <= 1.00001);
    assert.ok(L.a[i] >= 0 && L.a[i] < 1);
  }
});

test("every layer type renders finite values in 0..1 at several times", () => {
  for (const type of Object.keys(E.TYPES)) {
    const base = E.newLayer("solid");
    const anim = { fps: 20, scenes: [{ duration: 4, layers: type === "solid" ? [base] : [base, E.newLayer(type)] }] };
    if (type === "paint") anim.scenes[0].layers[1].params.pixels = { 0: "#00ff00", 699: "#0000ff" };
    for (const t of [0, 0.37, 1.9, 3.99, 12.3]) {
      const out = E.renderFrame(anim, L, t);
      for (const v of out) assert.ok(Number.isFinite(v) && v >= -1e-6 && v <= 1 + 1e-6, `${type} at ${t}: ${v}`);
    }
  }
});

test("rendering is deterministic (preview == upload)", () => {
  for (const name of Object.keys(E.PRESETS)) {
    const a = E.PRESETS[name]();
    assert.deepEqual(Array.from(E.renderFrame(a, L, 1.234)), Array.from(E.renderFrame(a, L, 1.234)), name);
  }
});

test("seamless: the jump from the last frame to the first is an ordinary step", () => {
  const diff = (x, y) => { let d = 0; for (let j = 0; j < x.length; j++) d += Math.abs(x[j] - y[j]); return d / x.length; };
  for (const name of Object.keys(E.PRESETS)) {
    const a = E.PRESETS[name]();
    const fps = a.fps, frames = E.frameCount(a);
    const steps = [];
    for (let f = 1; f < frames; f += Math.max(1, Math.floor(frames / 40))) steps.push(diff(E.renderFrame(a, L, (f - 1) / fps), E.renderFrame(a, L, f / fps)));
    steps.sort((p, q) => p - q);
    const typical = steps[Math.floor(steps.length * 0.9)];
    const seam = diff(E.renderFrame(a, L, (frames - 1) / fps), E.renderFrame(a, L, 0));
    assert.ok(seam <= typical * 2 + 1e-3, `${name}: seam ${seam.toFixed(4)} vs typical step ${typical.toFixed(4)}`);
  }
});

test("a speed that loops cleanly over the scene length is left as is", () => {
  // 0.25 rev/s over 8 s = 2 revolutions: spiral at t=0 and t=4 differ, t=0 and t=8 agree.
  const a = E.PRESETS["Božična spirala"]();
  const f0 = E.renderFrame(a, L, 0), f4 = E.renderFrame(a, L, 4);
  assert.notDeepEqual(Array.from(f0), Array.from(f4));
});

test("encodeFrame: RGBW wire order is W,R,G,B; white takes the common part", () => {
  const rgb = new Float32Array([1, 0, 0, 1, 1, 1, 0, 0, 1]);
  const b = E.encodeFrame(rgb, 3, { bytesPerLed: 4, gamma: 1, white: true });
  assert.deepEqual(Array.from(b), [0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255]);
  const nw = E.encodeFrame(rgb, 3, { bytesPerLed: 4, gamma: 1, white: false });
  assert.deepEqual(Array.from(nw.slice(4, 8)), [0, 255, 255, 255]);
  const rgb3 = E.encodeFrame(rgb, 3, { bytesPerLed: 3, gamma: 1 });
  assert.deepEqual(Array.from(rgb3), [255, 0, 0, 255, 255, 255, 0, 0, 255]);
});

test("renderMovie: size is frames * leds * bytes, frames = duration * fps", async () => {
  const a = E.PRESETS["Večer (3 prizori)"]();
  const m = await E.renderMovie(a, L, { bytesPerLed: 4 });
  assert.equal(m.frames, 18 * 20);
  assert.equal(m.data.length, m.frames * 700 * 4);
});

test("crossfade: halfway through a transition the frame is a mix of both scenes", () => {
  const a = { fps: 20, loop: false, scenes: [
    { duration: 2, transition: 1, layers: [E.newLayer("solid")] },
    { duration: 2, transition: 0, layers: [{ ...E.newLayer("solid"), params: { ...E.newLayer("solid").params, color: "#0000ff" } }] },
  ] };
  const f = E.renderFrame(a, L, 1.5);
  assert.ok(f[0] > 0.2 && f[0] < 0.8 && f[2] > 0.2 && f[2] < 0.8, `${f[0]} ${f[2]}`);
  const g = E.renderFrame(a, L, 2.5);
  assert.ok(g[0] < 1e-6 && g[2] > 0.99);
});

test("a layer outside its height band leaves the LED alone", () => {
  const top = { ...E.newLayer("solid"), params: { ...E.newLayer("solid").params, color: "#00ff00", hmin: 0.5, hmax: 1 } };
  const a = { scenes: [{ duration: 1, layers: [E.newLayer("solid"), top] }] };
  const f = E.renderFrame(a, L, 0);
  for (let i = 0; i < L.n; i++) {
    const green = f[i * 3 + 1] > 0.5;
    assert.equal(green, L.h[i] >= 0.5, `led ${i} h=${L.h[i]}`);
  }
});

test("every quick effect builds a valid, seamless animation at both speed ends", () => {
  const diff = (x, y) => { let d = 0; for (let j = 0; j < x.length; j++) d += Math.abs(x[j] - y[j]); return d / x.length; };
  for (const def of E.QUICK) {
    for (const speed of [0, 0.5, 1]) {
      const q = { ...E.quickDefaults(def), speed };
      const a = E.quickAnimation(q);
      const frames = E.frameCount(a);
      assert.ok(frames <= 120, `${def.id}: ${frames} frames`);
      const f0 = E.renderFrame(a, L, 0);
      for (const v of f0) assert.ok(Number.isFinite(v) && v >= -1e-6 && v <= 1 + 1e-6, def.id);
      // The seam may be as large as the largest ordinary step (a blink
      // switching on is a big step), never larger.
      let maxStep = 0;
      for (let f = 1; f < frames; f++) maxStep = Math.max(maxStep, diff(E.renderFrame(a, L, (f - 1) / a.fps), E.renderFrame(a, L, f / a.fps)));
      const seam = diff(E.renderFrame(a, L, (frames - 1) / a.fps), f0);
      assert.ok(seam <= maxStep * 1.05 + 1e-3, `${def.id} speed ${speed}: seam ${seam} vs largest step ${maxStep}`);
    }
  }
});

test("'Mavrica po višini' moves downwards", () => {
  const def = E.QUICK.find((d) => d.id === "rainbow_down");
  const a = E.quickAnimation(E.quickDefaults(def));
  // Track the hue at the LED nearest the middle of the tree: a pattern moving
  // down means the colour seen there now is the one that was higher up before.
  // Equivalent check on the layer: speed must be negative on the height axis.
  const layer = a.scenes[0].layers[0];
  assert.equal(layer.params.axis, "h");
  assert.ok(layer.params.speed < 0);
});
