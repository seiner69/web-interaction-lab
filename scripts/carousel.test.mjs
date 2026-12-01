import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

// Execute the actual carousel section with synthetic targets, never real user data.
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const start = app.indexOf('const records=');
const end = app.indexOf('/* Native-resolution', start);
assert(start >= 0 && end > start);
const carousel = new Script(app.slice(start, end), { filename: 'app.js:carousel' });

function harness() {
  class Target {
    listeners = new Map(); style = {}; dataset = {}; attrs = {};
    clientWidth = 1000; captured = new Set();
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn); this.listeners.set(type, list);
    }
    fire(type, extra = {}) {
      const event = { button: 0, buttons: 1, pointerId: 1, clientX: 500, preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (const fn of this.listeners.get(type) || []) fn(event);
      return event;
    }
    setAttribute(k, v) { this.attrs[k] = v; }
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) { this.captured.delete(id); this.fire('lostpointercapture', { pointerId: id }); }
    append(child) { discs.push(child); }
  }
  const discs = [], nodes = new Map(), window = new Target(), document = new Target();
  document.hidden = false; document.createElement = () => new Target();
  const $ = key => { if (!nodes.has(key)) nodes.set(key, new Target()); return nodes.get(key); };
  let now = 1000;
  const context = createContext({ $, $$: () => discs, window, document,
    effects: [{}, { value: 75 }], stopAuto() {}, clamp: (v,lo,hi) => Math.max(lo,Math.min(hi,v)),
    performance: { now: () => now } });
  carousel.runInContext(context); new Script('renderDiscs()').runInContext(context);
  return { track: $('#disc-track'), window, document, discs, nodes,
    center: () => discs[0].style.transform,
    title: () => $('#record-title').textContent,
    tick: () => { now += 301; } };
}

test('release outside before capture cannot turn later hover into a drag', () => {
  const h = harness(), before = h.center();
  h.track.fire('pointerdown');
  h.window.fire('pointerup', { buttons: 0 });
  h.track.fire('pointermove', { clientX: 650, buttons: 0 });
  assert.equal(h.center(), before);
  assert.equal(h.title(), 'AFTER HOURS');
});

test('missing release is recovered when move reports no pressed primary button', () => {
  const h = harness(), before = h.center();
  h.track.fire('pointerdown');
  h.track.fire('pointermove', { clientX: 350 });
  assert.notEqual(h.center(), before);
  h.track.fire('pointermove', { clientX: 300, buttons: 0 });
  assert.equal(h.center(), before);
  assert.equal(h.track.captured.size, 0);
});

test('another pointer cannot move, replace, release or cancel the active drag', () => {
  const h = harness();
  h.track.fire('pointerdown');
  h.track.fire('pointermove', { clientX: 400 });
  const during = h.center();
  h.track.fire('pointerdown', { pointerId: 2, clientX: 900 });
  h.track.fire('pointermove', { pointerId: 2, clientX: 50 });
  h.track.fire('pointerup', { pointerId: 2 });
  h.window.fire('pointercancel', { pointerId: 2 });
  assert.equal(h.center(), during);
  h.track.fire('pointerup', { buttons: 0 });
  assert.equal(h.title(), 'SUNSET RADIO');
});

for (const reason of ['pointercancel', 'lostpointercapture', 'blur', 'hidden']) {
  test(reason + ' restores position without selecting another record', () => {
    const h = harness(), before = h.center();
    h.track.fire('pointerdown');
    h.track.fire('pointermove', { clientX: 350 });
    if (reason === 'blur') h.window.fire('blur');
    else if (reason === 'hidden') { h.document.hidden = true; h.document.fire('visibilitychange'); }
    else h.track.fire(reason);
    assert.equal(h.center(), before);
    assert.equal(h.title(), 'AFTER HOURS');
    assert.equal(h.track.captured.size, 0);
    h.track.fire('pointermove', { clientX: 800, buttons: 0 });
    assert.equal(h.center(), before);
    h.track.fire('pointerdown'); h.track.fire('pointermove', { clientX: 350 });
    h.track.fire('pointerup', { buttons: 0 });
    assert.equal(h.title(), 'SUNSET RADIO');
  });
}

test('completed drag switches once and suppresses its synthetic follow-up click', () => {
  const h = harness();
  h.track.fire('pointerdown'); h.track.fire('pointermove', { clientX: 350 });
  h.track.fire('pointerup', { buttons: 0 });
  h.window.fire('pointerup', { buttons: 0 });
  assert.equal(h.title(), 'SUNSET RADIO');
  h.discs[5].fire('click'); assert.equal(h.title(), 'SUNSET RADIO');
  h.tick(); h.discs[5].fire('click'); assert.equal(h.title(), 'GOLDEN DAYS');
});

test('click without dragging and keyboard navigation stay usable', () => {
  const h = harness();
  h.track.fire('pointerdown'); h.track.fire('pointerup', { buttons: 0 });
  h.discs[3].fire('click'); assert.equal(h.title(), 'NEW WAVE');
  h.track.fire('keydown', { key: 'ArrowRight' }); assert.equal(h.title(), 'THE QUIET EARTH');
  h.track.fire('keydown', { key: 'ArrowLeft' }); assert.equal(h.title(), 'NEW WAVE');
});

test('secondary mouse button does not start a drag', () => {
  const h = harness(), before = h.center();
  h.track.fire('pointerdown', { button: 2, buttons: 2 });
  h.track.fire('pointermove', { clientX: 350, buttons: 2 });
  assert.equal(h.center(), before);
});

test('native text drag cannot take over the carousel pointer gesture', () => {
  const h = harness();
  assert.equal(h.track.fire('dragstart').defaultPrevented, true);
});
