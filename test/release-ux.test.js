const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupMockEnvironment, MockVideoElement } = require('./helpers/mock-dom');

const { CINEGLOW_LOOKUPS } = require('../shared/defaults');
const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function worker(grants = [], fetchFn = async () => { throw new Error('Unexpected lookup'); }, sleepFn = async () => {}) {
  const { chrome } = setupMockEnvironment();
  for (const key of grants) {
    chrome.permissions._origins.add(CINEGLOW_LOOKUPS[key].origin);
    chrome.storage.local._data[CINEGLOW_LOOKUPS[key].consentKey] = true;
  }
  const retry = require('../shared/network-backoff').fetchWithBackoff;
  const send = (url, opts, config) => retry(url, opts, { ...config, fetchFn, sleepFn });
  new Function('chrome', 'fetchWithBackoff', 'fetch', 'console',
    source('shared/defaults.js') + '\n' + source('background/background.js'))(
    chrome, send, fetchFn, { error() {}, warn() {}, info() {} });
  const query = type => new Promise(resolve => chrome.runtime.onMessage._listeners[0](
    { type, videoId: 'fixture0001' }, { id: chrome.runtime.id }, resolve));
  return { chrome, query };
}

for (const [type, key] of [
  ['FETCH_SPONSOR_BLOCK', 'sponsorBlockEnabled'],
  ['FETCH_DISLIKES', 'returnDislikes'],
  ['FETCH_ANNOTATIONS', 'restoreAnnotations']
]) {
  test(type + ' requires explicit opt-in and stops retries after revocation', async () => {
    let calls = 0;
    const { consentKey } = CINEGLOW_LOOKUPS[key];
    const { chrome, query } = worker([key], async () => {
      calls++;
      chrome.storage.local._data[consentKey] = false;
      return new Response(null, { status: 503 });
    });
    for (const value of [false, undefined, 'true']) {
      chrome.storage.local._data[consentKey] = value;
      assert.equal((await query(type)).success, false);
    }
    assert.equal(calls, 0);
    chrome.storage.local._data[consentKey] = true;
    assert.equal((await query(type)).success, false);
    assert.equal(calls, 1);
    chrome.storage.local.get = async () => { throw new Error('unavailable'); };
    assert.equal((await query(type)).success, false);
    assert.equal(calls, 1);
  });
}

test('a failed fresh settings write leaves filtering off', async () => {
  const { chrome } = worker();
  chrome.storage.sync.set = async () => { throw new Error('quota'); };
  await chrome.runtime.onInstalled._listeners[0]({ reason: 'install' });
  assert.deepEqual(chrome.declarativeNetRequest._enabledRulesetIds, []);
  chrome.storage.sync.get = async () => { throw new Error('read failure'); };
  chrome.declarativeNetRequest._enabledRulesetIds = ['adblock_rules'];
  await chrome.runtime.onStartup._listeners[0]();
  assert.deepEqual(chrome.declarativeNetRequest._enabledRulesetIds, []);
});

for (const compressed of [false, true]) {
  test('reject malformed annotation UTF-8 before caching, gzip=' + compressed, async () => {
    for (const bytes of [Buffer.alloc(400000, 0xff), Buffer.from([0xe2, 0x82])]) {
      const body = compressed ? require('node:zlib').gzipSync(bytes) : bytes;
      const { chrome, query } = worker(['restoreAnnotations'], async () => new Response(body));
      assert.deepEqual(await query('FETCH_ANNOTATIONS'), {
        success: false, error: 'Invalid annotation UTF-8'
      });
      assert.equal(chrome.storage.local._data.ar_fixture0001, undefined);
    }
  });

  test('annotation byte limit, gzip=' + compressed, async () => {
    for (const n of [1000000, 1000001]) {
      const text = 'é'.repeat(500000) + (n > 1000000 ? 'x' : '');
      const bytes = Buffer.from(text);
      const body = compressed ? require('node:zlib').gzipSync(bytes) : bytes;
      const { chrome, query } = worker(['restoreAnnotations'], async () =>
        new Response(new ReadableStream({ start(c) {
          c.enqueue(body.subarray(0, 1));
          c.enqueue(body.subarray(1));
          c.close();
        }})));
      const reply = await query('FETCH_ANNOTATIONS');
      assert.equal(reply.success, n === 1000000);
      assert.equal(reply.xml, reply.success ? text : undefined);
      if (!reply.success) assert.equal(chrome.storage.local._data.ar_fixture0001, undefined);
    }
  });
}

test('opt-out also blocks cached annotations', async () => {
  const { chrome, query } = worker(['restoreAnnotations']);
  await chrome.storage.local.remove('lookupV1_restoreAnnotations');
  chrome.storage.local._data.ar_fixture0001 = '<annotations/>';
  assert.equal((await query('FETCH_ANNOTATIONS')).success, false);
});

function qualityHarness(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = setupMockEnvironment('https://www.youtube.com/watch?v=fixture0001');
  const { window, document } = env;
  const player = document.createElement('div');
  env.elements.set('#movie_player', player);
  const ranges = [];
  const video = Object.assign(new MockVideoElement(), { currentTime: 0, duration: 90, paused: false });
  player.appendChild(video);
  player.getPlaybackQuality = () => 'hd720';
  const ready = () => { player.setPlaybackQualityRange = q => ranges.push(q); };
  new Function('window', 'document', 'location', source('content/main-world.js'))(window, document, window.location);
  const send = data => window.dispatchEvent(Object.assign(new Event('message'), {
    source: window, origin: window.location.origin, data: { type: 'AURA_SET_QUALITY', ...data }
  }));
  const tick = time => {
    video.currentTime = time;
    const event = new Event('timeupdate');
    Object.defineProperty(event, 'target', { value: video });
    document.dispatchEvent(event);
  };
  const choice = new Event('click');
  Object.defineProperties(choice, {
    isTrusted: { value: true },
    target: { value: { closest: s => s.includes('ytp-quality-menu') } }
  });
  return { document, player, video, ranges, ready, send, tick, choice };
}

for (const stale of [{ quality: 'large' }, { cancelRetry: true }, { release: true }]) {
  test('stale ' + Object.keys(stale)[0] + ' preserves the current retry', t => {
    const { send, ready, ranges } = qualityHarness(t);
    send({ videoId: 'fixture0001', quality: 'hd1080' });
    send({ videoId: 'fixture0002', ...stale });
    ready();
    t.mock.timers.tick(200);
    send({ videoId: 'fixture0002', release: true });
    assert.deepEqual(ranges, ['hd1080']);
    send({ release: true });
    assert.deepEqual(ranges, ['hd1080', 'auto']);
  });
}

test('early quality changes wait for progress and apply only the latest choice once', t => {
  const { send, ready, ranges, video, tick } = qualityHarness(t);
  ready();
  tick(3.6);
  send({ quality: 'large' });
  tick(5.02);
  send({ quality: 'medium' });
  t.mock.timers.tick(10000);
  tick(5.99);
  assert.deepEqual(ranges, []);
  video.seeking = true;
  tick(6);
  video.seeking = false;
  video.paused = true;
  tick(6);
  assert.deepEqual(ranges, []);
  video.paused = false;
  tick(6);
  assert.equal(video.currentTime, 6);
  tick(7);
  assert.deepEqual(ranges, ['medium']);
});

test('disable, ad start, navigation and manual selection cancel deferred quality', t => {
  const { send, ready, ranges, document, tick, choice } = qualityHarness(t);
  ready();
  for (const stop of [() => send({ release: true }), () => send({ cancelRetry: true }),
      () => document.dispatchEvent(new Event('yt-navigate-start')),
      () => document.dispatchEvent(choice)]) {
    tick(4);
    send({ quality: 'medium' });
    stop();
    tick(7);
    assert.deepEqual(ranges, []);
  }
});

test('short videos avoid mid-play changes and an unbounded stream stays immediate', t => {
  const { send, ready, ranges, video, tick } = qualityHarness(t);
  ready();
  video.duration = 6;
  tick(2);
  send({ quality: 'medium' });
  assert.deepEqual(ranges, []);
  video.duration = Infinity;
  send({ quality: 'medium' });
  assert.deepEqual(ranges, ['medium']);
});

test('a deferred quality request cannot follow a replaced player video', t => {
  const { send, ready, ranges, player, video, tick } = qualityHarness(t);
  ready();
  tick(4);
  send({ quality: 'medium' });
  video.remove();
  player.appendChild(new MockVideoElement());
  tick(7);
  assert.deepEqual(ranges, []);
});

test('quality retries only while the same player is unready and releases a pending lock', t => {
  const { document, player, ranges, ready, send, choice } = qualityHarness(t);
  const apply = () => send({ quality: 'hd1080' });
  apply();
  t.mock.timers.tick(250);
  ready();
  t.mock.timers.tick(500);
  send({ release: true });
  assert.deepEqual(ranges, ['hd1080', 'auto']);
  apply();
  player.getPlaybackQuality = () => 'medium';
  send({ release: true });
  assert.deepEqual(ranges, ['hd1080', 'auto', 'hd1080']);
  apply();
  document.dispatchEvent(choice);
  send({ release: true });
  assert.equal(ranges.length, 4);
  for (const stop of [() => send({ release: true }), () => send({ cancelRetry: true }),
      () => document.dispatchEvent(new Event('yt-navigate-start')),
      () => { for (const delay of [200, 500, 1000]) t.mock.timers.tick(delay); }]) {
    delete player.setPlaybackQualityRange;
    apply();
    stop();
    ready();
    t.mock.timers.tick(3000);
    assert.equal(ranges.length, 4);
  }
});

async function installPreferences(stored, event) {
  const { chrome } = setupMockEnvironment();
  chrome.storage.sync._data = { ...stored };
  // Run the real service worker and capture its onInstalled listener.
  new Function('chrome', source('shared/defaults.js') + '\n' + source('background/background.js'))(chrome);
  assert.equal(chrome.runtime.onInstalled._listeners.length, 1);
  await chrome.runtime.onInstalled._listeners[0](event);
  return chrome.storage.sync._data;
}

test('fresh install enables the Professional Editor defaults without replacing synced choices', async () => {
  const expected = {
    adblockEnabled: true, hideInTheater: false, hideScrollbar: true,
    removeBlackBars: true, hideInfoCards: true, hideEndCards: true,
    audioReactive: true, screenXMode: true
  };
  assert.deepEqual(await installPreferences({}, { reason: 'install' }), expected);
  const chosen = {
    adblockEnabled: false, hideScrollbar: false, hideEndCards: false,
    opacity: 28, preferredSpeed: 1.25
  };
  assert.deepEqual(await installPreferences(chosen, { reason: 'install' }), { ...expected, ...chosen });
});

test('upgrades keep explicitly disabled Professional Editor defaults', async () => {
  const saved = {
    adblockEnabled: false, removeBlackBars: false, hideInfoCards: false,
    hideScrollbar: false, hideEndCards: false, screenXMode: false, audioReactive: false
  };
  for (const previousVersion of ['3.0.0', '3.0.1']) {
    assert.deepEqual(await installPreferences(saved, { reason: 'update', previousVersion }), saved);
  }
});

test('upgrade restores saved Classic tuning only if no explicit glow mode exists', async () => {
  const upgrade = { reason: 'update', previousVersion: '3.0.1' };
  const tuning = { opacity: 28, blur: 55, adblockEnabled: true, preferredSpeed: 1.25 };
  assert.deepEqual(await installPreferences(tuning, upgrade), { ...tuning, screenXMode: false });
  assert.deepEqual(
    await installPreferences({ ...tuning, screenXMode: true }, upgrade), { ...tuning, screenXMode: true }
  );
  assert.deepEqual(await installPreferences({ opacity: 90 }, upgrade), { opacity: 90 });
});

for (const route of ['/watch?v=qualityTest', '/live/qualityTest']) {
  test(`quality overrides on ${route} make no direct preference writes`, async () => {
    const env = setupMockEnvironment('https://www.youtube.com' + route);
    const { window, document, chrome } = env;
    const video = new MockVideoElement();
    window.CineGlowPlayer = Object.assign(new EventTarget(), {
      video, videoId: 'qualityTest', isWatchPage: true, isAdShowing: false
    });
    function changeSettings(items) {
      Object.assign(chrome.storage.sync._data, items);
      const changes = Object.fromEntries(Object.entries(items).map(([key, value]) => [key, { newValue: value }]));
      for (const listener of chrome.storage.onChanged._listeners) listener(changes, 'sync');
    }
    const ranges = [];
    let selected = 'hd720';
    const player = document.createElement('div');
    player.setPlaybackQualityRange = (min, max) => ranges.push([min, max]);
    player.getPlaybackQuality = () => selected;
    player.setPlaybackQuality = next => { selected = next; };
    player.appendChild(video);
    env.elements.set('#movie_player', player);
    window.postMessage = data => {
      window.dispatchEvent(Object.assign(new Event('message'), { source: window, origin: window.location.origin, data }));
    };
    window.localStorage.setItem('yt-player-quality', 'youtube-user-preference');
    const withGlobals = new Function('window', 'document', 'chrome', 'location',
      source('content/main-world.js') + '\n' + source('content/youtube-quality.js'));
    withGlobals(window, document, chrome, window.location);
    try {
      await window.CineGlowQuality.loadSettings();
      changeSettings({ qualityEnabled: true, preferredQuality: 'hd1080' });
      window.CineGlowQuality.applyQuality();
      assert.deepEqual(ranges, [['hd1080', 'hd1080']]);
      selected = 'hd720';
      changeSettings({ opacity: 20 });
      assert.equal(selected, 'hd720');
      assert.equal(ranges.length, 1);
      changeSettings({ qualityEnabled: false });
      assert.equal(selected, 'hd720');
      assert.deepEqual(ranges, [['hd1080', 'hd1080']]);
      changeSettings({ qualityEnabled: true });
      window.CineGlowQuality.applyQuality();
      changeSettings({ qualityEnabled: false });
      assert.deepEqual(ranges.at(-1), ['auto', 'auto']);
      assert.equal(window.localStorage.getItem('yt-player-quality'), 'youtube-user-preference');
    } finally {
      window.dispatchEvent(new Event('cineglow:kill-switch'));
    }
  });
}

test('popup checks content response and refuses a reload after changing tabs', async () => {
  const env = setupMockEnvironment();
  const { window, document, chrome } = env;
  function put(tag, id) {
    const el = document.createElement(tag);
    el.setAttribute('id', id);
    env.elements.set('#' + id, el);
    return el;
  }
  const status = put('span', 'masterStatusTag');
  const enabled = put('input', 'enabled');
  const button = put('button', 'reloadTabBtn');
  const codecNote = put('div', 'codecReloadNote');
  enabled.checked = true;
  codecNote.hidden = true;
  let tab = { id: 0, url: 'https://www.youtube.com/watch?v=qualityTest' };
  let response = { active: true };
  let queries = 0;
  const reloads = [];
  chrome.tabs.query = (_, cb) => {
    if (cb) cb([tab]);
    return Promise.resolve([tab]);
  };
  chrome.tabs.sendMessage = (_id, _payload, cb) => { queries++; cb(response); };
  chrome.tabs.reload = async id => reloads.push(id);
  const popup = new Function('window', 'document', 'chrome',
    source('popup/popup.js').replace(/\ninit\(\);\s*$/, '') +
    '\nreturn {syncLiveEdgeColors, reloadCheckedYouTubeTab};')(window, document, chrome);
  popup.syncLiveEdgeColors();
  assert.equal(status.textContent, 'Active');
  assert.equal(await popup.reloadCheckedYouTubeTab(), true);
  assert.deepEqual(reloads, [0]);
  response = { active: false };
  popup.syncLiveEdgeColors();
  assert.equal(status.textContent, 'Ready');
  response = null;
  popup.syncLiveEdgeColors();
  assert.equal(status.textContent, 'Reload needed');
  tab = { id: 0, url: 'https://studio.youtube.com/channel/demo' };
  assert.equal(await popup.reloadCheckedYouTubeTab(), false);
  popup.syncLiveEdgeColors();
  assert.equal(status.textContent, 'Open YouTube');
  assert.equal(button.disabled, true);
  tab = { id: 0, url: 'https://example.com/?redirect=https://youtube.com' };
  popup.syncLiveEdgeColors();
  assert.equal(status.textContent, 'Open YouTube');
  assert.equal(queries, 3);
  assert.deepEqual(reloads, [0]);
});

test('ScreenX hides bass controls and Classic restores both saved bass choices and tuning', () => {
  const { window, document, chrome, elements } = setupMockEnvironment();
  const put = (tag, id) => {
    const el = document.createElement(tag);
    el.setAttribute('id', id);
    elements.set('#' + id, el);
    return el;
  };
  const bassRow = put('label', 'bassRow');
  const bass = put('input', 'audioReactive');
  const classic = put('input', 'useClassicGlow');
  const opacity = put('input', 'opacity');
  opacity.value = '28';
  const sync = new Function('window', 'document', 'chrome',
    source('popup/popup.js').replace(/\ninit\(\);\s*$/, '') +
    '\nreturn syncScreenXLock;')(window, document, chrome);
  for (const checked of [true, false]) {
    bass.checked = checked;
    sync(true);
    assert.equal(bassRow.hidden, true);
    assert.equal(bass.disabled, true);
    assert.equal(opacity.disabled, true);
    assert.equal(classic.checked, false);
    sync(false);
    assert.equal(bassRow.hidden, false);
    assert.equal(bass.disabled, false);
    assert.equal(bass.checked, checked);
    assert.equal(classic.checked, true);
    assert.equal(opacity.disabled, false);
    assert.equal(opacity.value, '28');
  }
});

const serviceTypes = {
  sponsorBlockEnabled: 'FETCH_SPONSOR_BLOCK',
  returnDislikes: 'FETCH_DISLIKES',
  restoreAnnotations: 'FETCH_ANNOTATIONS'
};
const serviceKeys = Object.keys(serviceTypes);
const allEnabled = Object.fromEntries(serviceKeys.map(key => [key, true]));
const tick = () => new Promise(resolve => setImmediate(resolve));

async function expectNoLookup(event, synced, inheritedHosts) {
  let requests = 0;
  const { chrome, query } = worker([], async () => {
    requests++;
    return new Response('[]');
  });
  Object.assign(chrome.storage.sync._data, synced);
  if (inheritedHosts) {
    for (const { origin } of Object.values(CINEGLOW_LOOKUPS)) chrome.permissions._origins.add(origin);
  }
  await chrome.runtime.onInstalled._listeners[0](event);
  if (inheritedHosts) assert.equal(chrome.permissions._origins.size, 0);
  for (const key of serviceKeys) {
    assert.notEqual(chrome.storage.local._data[CINEGLOW_LOOKUPS[key].consentKey], true);
    assert.equal((await query(serviceTypes[key])).success, false);
  }
  assert.equal(requests, 0);
}

test('CWS-T01 fresh installation denies all optional network requests', async () => {
  await expectNoLookup({ reason: 'install' }, {}, false);
});

for (const [id, previousVersion] of [['02', '3.0.0'], ['03', '3.0.1']]) {
  test('CWS-T' + id + ' upgrade from ' + previousVersion + ' cannot inherit consent', async () => {
    // Simulate Chrome retaining the old required host grants.
    await expectNoLookup({ reason: 'update', previousVersion }, allEnabled, true);
  });
}

test('CWS-T04 a sync update cannot create local approval', async () => {
  let requests = 0;
  const { chrome, query } = worker([], async () => { requests++; return new Response('[]'); });
  const changes = {};
  for (const key of serviceKeys) {
    chrome.permissions._origins.add(CINEGLOW_LOOKUPS[key].origin);
    changes[key] = { newValue: true };
    changes[CINEGLOW_LOOKUPS[key].consentKey] = { newValue: true };
  }
  await chrome.storage.sync.set(Object.fromEntries(Object.keys(changes).map(key => [key, true])));
  for (const fn of chrome.storage.onChanged._listeners) await fn(changes, 'sync');
  for (const type of Object.values(serviceTypes)) assert.equal((await query(type)).success, false);
  assert.equal(requests, 0);
});

test('CWS-T05 a grant authorizes only its own endpoint', async () => {
  for (const key of serviceKeys) {
    const origins = [];
    const { query } = worker([key], async url => {
      origins.push(new URL(url).origin);
      return new Response(key === 'restoreAnnotations' ? '<annotations/>' : '[]');
    });
    for (const other of serviceKeys) {
      assert.equal((await query(serviceTypes[other])).success, key === other, other);
    }
    assert.deepEqual(origins, [new URL(CINEGLOW_LOOKUPS[key].origin).origin]);
  }
});

test('CWS-T06 upgrades preserve unrelated settings and segment preferences', async () => {
  const saved = {
    opacity: 42, screenXMode: true, preferredSpeed: 1.25, audioBoost: 115,
    sponsorBlockMode: 'fastforward', sponsorBlockCategories: ['sponsor']
  };
  for (const previousVersion of ['3.0.0', '3.0.1']) {
    const updated = await installPreferences(saved, { reason: 'update', previousVersion });
    assert.deepEqual(updated, saved);
  }
});

test('CWS-T08 host access alone cannot authorize a lookup', async () => {
  let calls = 0;
  const { chrome, query } = worker([], async () => { calls++; return new Response('[]'); });
  for (const key of serviceKeys) {
    chrome.permissions._origins.add(CINEGLOW_LOOKUPS[key].origin);
    assert.equal((await query(serviceTypes[key])).success, false);
  }
  assert.equal(calls, 0);
});

test('CWS-T09 a local flag cannot substitute for the correct host permission', async () => {
  let calls = 0;
  const { chrome, query } = worker([], async () => { calls++; return new Response('[]'); });
  for (const key of serviceKeys) {
    chrome.storage.local._data[CINEGLOW_LOOKUPS[key].consentKey] = true;
    assert.equal((await query(serviceTypes[key])).success, false);
  }
  assert.equal(calls, 0);
});

test('CWS-T10 Chrome revocation clears only the matching profile approval', async () => {
  const { chrome, query } = worker(serviceKeys);
  const { origin, consentKey } = CINEGLOW_LOOKUPS.returnDislikes;
  await chrome.permissions.remove({ origins: [origin] });
  await tick();
  assert.equal(chrome.storage.local._data[consentKey], undefined);
  assert.equal(chrome.storage.local._data.lookupV1_sponsorBlockEnabled, true);
  chrome.permissions._origins.add(origin);
  assert.equal((await query('FETCH_DISLIKES')).success, false);
});

test('CWS-T11 an origin revoked during backoff prevents a second request', async () => {
  let calls = 0;
  const { origin } = CINEGLOW_LOOKUPS.sponsorBlockEnabled;
  const { chrome, query } = worker(['sponsorBlockEnabled'], async () => {
    calls++;
    return new Response(null, { status: 503 });
  }, () => chrome.permissions.remove({ origins: [origin] }));
  assert.equal((await query('FETCH_SPONSOR_BLOCK')).success, false);
  assert.equal(calls, 1);
  assert.equal(chrome.permissions._origins.has(origin), false);
});

test('CWS-T12 revoke and re-enable does not revive the previous response', async () => {
  const pending = Promise.withResolvers();
  let signal;
  const { chrome, query } = worker(['returnDislikes'], async (_, options) => {
    signal = options.signal;
    return pending.promise;
  });
  const result = query('FETCH_DISLIKES');
  await tick();
  assert.equal(signal.aborted, false);
  const { origin, consentKey } = CINEGLOW_LOOKUPS.returnDislikes;
  await chrome.permissions.remove({ origins: [origin] });
  assert.equal(signal.aborted, true);
  chrome.permissions._origins.add(origin);
  await chrome.storage.local.set({ [consentKey]: true });
  pending.resolve(new Response('{"dislikes": 99}'));
  const reply = await result;
  assert.equal(reply.success, false);
  assert.equal(reply.data, undefined);
});

test('CWS-T13 annotation revocation clears old XML and blocks a late write', async () => {
  const pending = Promise.withResolvers();
  let calls = 0;
  const { chrome, query } = worker(['restoreAnnotations'], async () => {
    calls++;
    return pending.promise;
  });
  const local = chrome.storage.local;
  await local.set({
    ar_archive1234: '<annotations/>',
    ar_cache_keys: ['ar_archive1234', 'unrelated'],
    unrelated: 'preserve'
  });
  const result = query('FETCH_ANNOTATIONS');
  await tick();
  assert.equal(calls, 1);
  const key = 'lookupV1_restoreAnnotations';
  await local.remove(key);
  for (const fn of chrome.storage.onChanged._listeners) await fn({ [key]: { oldValue: true } }, 'local');
  pending.resolve(new Response('<annotations/>'));
  assert.equal((await result).success, false);
  assert.equal(local._data.ar_archive1234, undefined);
  assert.equal(local._data.ar_cache_keys, undefined);
  assert.equal(local._data.ar_fixture0001, undefined);
  assert.equal(local._data.unrelated, 'preserve');
  await local.set({ ar_fixture0001: '<annotations/>' });
  assert.equal((await query('FETCH_ANNOTATIONS')).success, false);
  assert.equal(calls, 1);
});

test('CWS-T22 every lookup excludes credentials, referrer and redirects', async () => {
  const sent = [];
  const { query } = worker(serviceKeys, async (url, options) => {
    sent.push({ url, options });
    const isArchive = new URL(url).origin === 'https://storage.googleapis.com';
    return new Response(isArchive ? '<annotations/>' : '[]');
  });
  for (const type of Object.values(serviceTypes)) assert.equal((await query(type)).success, true);
  assert.equal(sent.length, 3);
  for (const { url, options } of sent) {
    assert.equal(new URL(url).protocol, 'https:');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
  }
});
