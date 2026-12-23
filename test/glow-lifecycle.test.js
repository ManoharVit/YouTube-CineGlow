const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupMockEnvironment, MockVideoElement } = require('./helpers/mock-dom');

const source = fs.readFileSync(path.join(__dirname, '../content/content.js'), 'utf8');
const defaults = new Function(fs.readFileSync(path.join(__dirname, '../shared/defaults.js'), 'utf8') + '\nreturn AURA_DEFAULTS;')();

async function setup(t, { nativeFrames = true, screenXMode = true, initialDark = null, route = '/watch?v=12345678901' } = {}) {
  const { window, document, chrome } = setupMockEnvironment('https://www.youtube.com' + route);
  Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
  const root = document.documentElement;
  root.getAttribute = name => root.attributes.get(name) ?? null;

  const animations = new Map();
  const frames = new Map();
  const viewportObservers = new Set();
  const themeObservers = new Set();
  const drawn = [];
  let layoutReads = 0;
  let nextId = 1;
  let now = 0;
  let top = 10;

  class ViewportObserver {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.target = target; viewportObservers.add(this); }
    disconnect() { viewportObservers.delete(this); }
  }

  class ThemeObserver {
    constructor(callback) { this.callback = callback; this.records = []; }
    observe(target, options) { assert.equal(target, root); assert.deepEqual(options.attributeFilter, ['dark']); themeObservers.add(this); }
    disconnect() { themeObservers.delete(this); this.records = []; }
    takeRecords() { return this.records.splice(0); }
  }

  function notifyTheme(name) {
    if (name !== 'dark') return;
    for (const observer of themeObservers) {
      observer.records.push({ attributeName: name, target: root });
      queueMicrotask(() => {
        const records = observer.takeRecords();
        if (records.length) observer.callback(records);
      });
    }
  }

  const setAttribute = root.setAttribute.bind(root);
  const removeAttribute = root.removeAttribute.bind(root);
  root.setAttribute = (name, value) => { setAttribute(name, value); notifyTheme(name); };
  root.removeAttribute = name => { if (root.hasAttribute(name)) notifyTheme(name); removeAttribute(name); };
  if (initialDark !== null) root.setAttribute('dark', initialDark);

  const createElement = document.createElement;
  document.createElement = tag => {
    const el = createElement(tag);
    if (tag === 'canvas') el.getContext = () => ({
      drawImage: (media) => drawn.push(media), save() {}, restore() {}, translate() {}, scale() {}
    });
    return el;
  };

  function makeVideo() {
    const video = new MockVideoElement();
    Object.assign(video, {
      paused: false, currentTime: 1, videoWidth: 1280, videoHeight: 720,
      getBoundingClientRect() {
        layoutReads++;
        return { left: 12, top, right: 1292, bottom: top + 720, width: 1280, height: 720 };
      }
    });
    if (nativeFrames) {
      video.requestVideoFrameCallback = callback => {
        const id = nextId++;
        frames.set(id, callback);
        return id;
      };
      video.cancelVideoFrameCallback = id => frames.delete(id);
    }
    return video;
  }

  const v = makeVideo();
  const player = Object.assign(new EventTarget(), {
    video: v, videoId: '12345678901', isWatchPage: window.location.pathname === '/watch'
  });
  window.CineGlowPlayer = player;
  const request = callback => {
    const id = nextId++;
    animations.set(id, callback);
    return id;
  };
  const cancel = id => animations.delete(id);
  new Function('window', 'document', 'location', 'chrome', 'AURA_DEFAULTS', 'IntersectionObserver', 'MutationObserver',
    'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', source)(
    window, document, window.location, chrome, { ...defaults, screenXMode },
    nativeFrames ? ViewportObserver : undefined, ThemeObserver, window.ResizeObserver, request, cancel
  );
  t.after(() => window.CineGlowTeardown());
  await new Promise(setImmediate);

  function tick(ms = 34, newMediaTime) {
    now += ms;
    if (newMediaTime !== undefined) player.video.currentTime = newMediaTime;
    const callbacks = [...animations.values(), ...(newMediaTime !== undefined ? frames.values() : [])];
    animations.clear();
    if (newMediaTime !== undefined) frames.clear();
    for (const callback of callbacks) callback(now, { mediaTime: player.video?.currentTime });
  }

  function viewport(visible) {
    top = visible ? 10 : 1350;
    for (const observer of viewportObservers) {
      observer.callback([{ target: observer.target, isIntersecting: visible }]);
    }
    if (!nativeFrames) window.dispatchEvent(new Event('scroll'));
  }

  function state(next) {
    Object.assign(player, next);
    player.dispatchEvent(new CustomEvent('state-change', { detail: player }));
  }

  return { v, window, document, chrome, root, tick, viewport, state, makeVideo, drawn,
    renders: () => window.CineGlowMetrics.renderCount, reads: () => layoutReads,
    pending: () => [animations.size, frames.size], viewportObservers };
}

test('ScreenX samples video frames at the configured limit and leaves no offscreen or hidden work', async t => {
  const h = await setup(t);
  h.tick();
  assert.equal(h.renders(), 1);
  assert.deepEqual(h.pending(), [0, 1]);

  h.tick(10, 1.01);
  assert.equal(h.renders(), 1);
  h.tick(24, 1.034);
  assert.equal(h.renders(), 2);

  const reads = h.reads();
  h.viewport(false);
  assert.deepEqual(h.pending(), [0, 0]);
  for (let i = 0; i < 10; i++) h.tick(34, 2 + i);
  assert.equal(h.reads(), reads);
  assert.equal(h.document.documentElement.classList.contains('aura-active'), false);

  h.viewport(true);
  h.tick();
  assert.equal(h.renders(), 3);
  h.document.hidden = true;
  h.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(h.pending(), [0, 0]);

  h.document.hidden = false;
  h.document.dispatchEvent(new Event('visibilitychange'));
  h.tick();
  assert.equal(h.renders(), 4);
  assert.deepEqual(h.pending(), [0, 1]);
});

test('ScreenX suspends during buffering and pause, with one draw for each seek, resize or settings change', async t => {
  const h = await setup(t);
  h.tick();

  h.v.readyState = 2;
  h.v.dispatchEvent(new Event('waiting'));
  assert.deepEqual(h.pending(), [0, 0]);
  h.tick();
  assert.equal(h.renders(), 1);
  h.v.readyState = 4;
  h.v.dispatchEvent(new Event('canplay'));
  h.tick(34, 2);
  assert.equal(h.renders(), 2);

  h.v.pause();
  h.tick();
  assert.deepEqual(h.pending(), [0, 0]);
  assert.equal(h.renders(), 2);
  h.v.currentTime = 40;
  h.v.dispatchEvent(new Event('seeked'));
  h.tick();
  assert.equal(h.renders(), 3);
  assert.deepEqual(h.pending(), [0, 0]);
  h.window.dispatchEvent(new Event('resize'));
  h.tick();
  assert.equal(h.renders(), 4);
  h.chrome.storage.onChanged._listeners.forEach(fn => fn({ glowTop: { newValue: false } }, 'sync'));
  h.tick();
  assert.equal(h.renders(), 5);
  assert.deepEqual(h.pending(), [0, 0]);
});

test('the animation-frame fallback suspends offscreen and restarts when scrolled back', async t => {
  const h = await setup(t, { nativeFrames: false });
  h.tick();
  assert.deepEqual(h.pending(), [1, 0]);
  h.viewport(false);
  h.tick(34, 2);
  assert.equal(h.renders(), 1);
  assert.deepEqual(h.pending(), [0, 0]);
  h.viewport(true);
  h.tick();
  assert.equal(h.renders(), 2);
  assert.deepEqual(h.pending(), [1, 0]);
});

test('Classic smoothing settles after pause and then stops scheduling', async t => {
  const h = await setup(t, { screenXMode: false });
  h.tick();
  h.tick(34, 2);
  h.v.pause();
  for (let i = 0; i < 31; i++) h.tick();
  assert.equal(h.renders(), 32);
  assert.deepEqual(h.pending(), [0, 0]);
});

test('replacing a video cancels its pending callback and detaches its viewport observer', async t => {
  const h = await setup(t);
  h.tick();
  assert.deepEqual(h.pending(), [0, 1]);
  const replacement = h.makeVideo();
  h.state({ video: replacement, videoId: '98765432109' });
  assert.deepEqual(h.pending(), [1, 0]);
  assert.deepEqual([...h.viewportObservers].map(observer => observer.target), [replacement]);
  h.tick();
  assert.equal(h.drawn.at(-1), replacement);
  h.window.CineGlowTeardown();
  assert.deepEqual(h.pending(), [0, 0]);
  assert.equal(h.viewportObservers.size, 0);
});

for (const initialDark of [null, 'false', '']) {
  test(`watch exit preserves the original dark attribute ${JSON.stringify(initialDark)} with a removed video`, async t => {
    const h = await setup(t, { initialDark });
    assert.equal(h.root.getAttribute('dark'), '');
    assert.equal(h.root.hasAttribute('data-aura-dark-override'), initialDark !== '');
    h.state({ video: null, videoId: null, isWatchPage: false });
    assert.equal(h.root.getAttribute('dark'), initialDark);
    assert.equal(h.root.hasAttribute('data-aura-dark-override'), false);
  });
}

test('a theme change during playback survives refreshes and miniplayer navigation', async t => {
  const h = await setup(t);
  h.root.setAttribute('dark', 'false');
  await new Promise(setImmediate); // Deliver the YouTube theme mutation before a later state update.
  h.state({ isTheater: true });
  assert.equal(h.root.getAttribute('dark'), 'false');
  assert.equal(h.root.hasAttribute('data-aura-dark-override'), false);
  h.state({ isWatchPage: false, isMiniplayer: true, videoId: null });
  assert.equal(h.root.getAttribute('dark'), 'false');
});

test('a same-value native Dark choice is preserved even if navigation precedes observer delivery', async t => {
  const h = await setup(t);
  h.root.setAttribute('dark', '');
  h.state({ video: null, videoId: null, isWatchPage: false });
  assert.equal(h.root.getAttribute('dark'), '');
  assert.equal(h.root.hasAttribute('data-aura-dark-override'), false);
});

for (const [description, routes] of [
  ['CWS-T20 watch pages load no external font stylesheet', ['/watch?v=12345678901']],
  ['CWS-T21 feed and Shorts load no external font stylesheet', ['/', '/feed/subscriptions', '/shorts/12345678901']]
]) {
  test(description, async t => {
    for (const route of routes) {
      const { document } = await setup(t, { route });
      assert.equal(document.documentElement.classList.contains('aura-watch-page'), route.startsWith('/watch'), route);
      for (const root of [document.head, document.body, document.documentElement]) {
        for (const link of root.querySelectorAll('link')) {
          assert.doesNotMatch(link.href || link.getAttribute('href') || '', /^https?:/i, route);
        }
      }
    }
    const css = fs.readFileSync(path.join(__dirname, '../content/content.css'), 'utf8');
    assert.doesNotMatch(css, /fonts\.(googleapis|gstatic)\.com/i);
  });
}
