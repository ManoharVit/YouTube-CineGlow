// test/adblock-and-playback.test.js
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupMockEnvironment, MockVideoElement, MockElement, MockMutationObserver } = require('./helpers/mock-dom');

describe('AdBlock Rules & Video Playback Integrity', () => {
  let env;
  let originalWindow;
  let originalDocument;
  let originalChrome;

  beforeEach(() => {
    env = setupMockEnvironment('https://www.youtube.com/watch?v=videoTest123');
    env.chrome.storage.sync._data.adblockEnabled = true;
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalChrome = globalThis.chrome;

    globalThis.window = env.window;
    globalThis.document = env.document;
    globalThis.location = env.window.location;
    globalThis.chrome = env.chrome;
  });

  afterEach(() => {
    if (globalThis.window?.CineGlowAdBlock?.cleanup) {
      globalThis.window.CineGlowAdBlock.cleanup();
    }
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.chrome = originalChrome;
  });

  test('rules/adblock.json conforms to DNR schema and blocks ad tracking endpoints aggressively', () => {
    const raw = fs.readFileSync(path.join(__dirname, '../rules/adblock.json'), 'utf8');
    const rules = JSON.parse(raw);

    assert.ok(Array.isArray(rules), 'Rules must be an array');
    assert.ok(rules.length > 0, 'Rules must not be empty');

    // Verify ad tracking endpoints ARE blocked (aggressive Brave-style blocking)
    const blockedUrls = rules.map(r => r.condition?.urlFilter || '');
    assert.strictEqual(
      blockedUrls.some(u => u.includes('doubleclick.net')),
      true,
      'rules/adblock.json must block doubleclick.net'
    );
    assert.strictEqual(
      blockedUrls.some(u => u.includes('googlesyndication.com')),
      true,
      'rules/adblock.json must block googlesyndication.com'
    );

    // Verify third-party ad rules are scoped with initiatorDomains: ["youtube.com"] to avoid cross-site blocking (CG-FIND-02)
    // and exclude studio/accounts/consent subdomains matching manifest exclude_matches
    const scopedRuleIds = [1, 2, 3, 4, 8, 11];
    for (const rule of rules) {
      if (scopedRuleIds.includes(rule.id)) {
        assert.ok(
          Array.isArray(rule.condition.initiatorDomains) && rule.condition.initiatorDomains.includes('youtube.com'),
          `Rule ${rule.id} must scope initiatorDomains to ["youtube.com"]`
        );
      }
      assert.deepStrictEqual(
        rule.condition.excludedInitiatorDomains,
        ['studio.youtube.com', 'accounts.youtube.com', 'consent.youtube.com'],
        `Rule ${rule.id} must exclude excluded YouTube subdomains`
      );
    }

    // Verify all rules have valid structure
    for (const rule of rules) {
      assert.strictEqual(rule.action.type, 'block');
      assert.ok(rule.condition.resourceTypes && rule.condition.resourceTypes.length > 0,
        `Rule ${rule.id} (${rule.condition.urlFilter}) must specify resourceTypes`);
      assert.ok(typeof rule.id === 'number', `Rule must have numeric id`);
      assert.ok(typeof rule.condition.urlFilter === 'string', `Rule ${rule.id} must have urlFilter string`);
    }
  });

  test('manifest.json adheres to Phase 1 permission lockdown and origin-level host scoping', () => {
    const rawManifest = fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8');
    const manifest = JSON.parse(rawManifest);
    const rules = manifest.declarative_net_request.rule_resources;
    assert.equal(rules.find(r => r.id === 'adblock_rules').enabled, false);

    const perms = manifest.permissions || [];
    const hostPerms = manifest.host_permissions || [];

    // Verify forbidden high-risk permissions
    assert.strictEqual(perms.includes('<all_urls>'), false, '<all_urls> must not be declared in permissions');
    assert.strictEqual(perms.includes('tabs'), false, 'tabs permission must not be declared');
    assert.strictEqual(perms.includes('webRequest'), false, 'webRequest must not be declared');

    // Verify host permission isolation
    assert.strictEqual(hostPerms.includes('<all_urls>'), false, '<all_urls> must not be in host_permissions');
    assert.ok(
      hostPerms.includes('https://storage.googleapis.com/*'),
      'GCS path-style origin must be pinned in host_permissions'
    );
    assert.ok(
      hostPerms.includes('https://sponsor.ajay.app/*'),
      'SponsorBlock API origin must be declared in host_permissions'
    );
    assert.ok(
      manifest.content_scripts.every(cs => Array.isArray(cs.exclude_matches) && cs.exclude_matches.includes('*://studio.youtube.com/*')),
      'Non-player YouTube subdomains must be excluded from content script injection'
    );
  });

  test('normal video is not treated as an ad and playback is never interrupted or jumped', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.currentTime = 12.5;
    video.duration = 600.0;
    video.playbackRate = 1.0;
    video.muted = false;

    // Simulate standard YouTube DOM structure where static containers exist
    const adModule = new MockElement('div', { className: 'video-ads ytp-ad-module' });
    const emptySlot = new MockElement('div', { className: 'ytp-ad-skip-button-slot' });
    adModule.appendChild(emptySlot);
    player.appendChild(adModule);
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    // Load youtube-ads.js
    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;
    assert.ok(adBlock, 'CineGlowAdBlock should be exposed');

    // Check ad active state
    assert.strictEqual(adBlock.isAdActive(), false, 'Static placeholders must not be flagged as active ads');

    // Run skip check
    adBlock.skipVideoAds();

    // Verify video was untouched
    assert.strictEqual(video.currentTime, 12.5, 'Normal video currentTime must not be changed');
    assert.strictEqual(video.playbackRate, 1.0, 'Normal video playbackRate must remain 1.0');
    assert.strictEqual(video.muted, false, 'Normal video must not be muted');
  });

  test('ad audio starts once in the isolated world before idle player setup', () => {
    const { content_scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
    const ads = content_scripts.filter(s => s.js?.includes('content/youtube-ads.js'));
    const manager = content_scripts.find(s => s.js?.includes('content/player-manager.js'));
    assert.equal(ads.length, 1);
    assert.equal(ads[0].run_at, 'document_start');
    assert.equal(ads[0].world ?? 'ISOLATED', 'ISOLATED');
    assert.equal(manager.run_at, 'document_idle');
    assert.deepEqual(ads[0].matches, manager.matches);
    assert.deepEqual(ads[0].exclude_matches, manager.exclude_matches);
  });

  async function earlyAd() {
    document.readyState = 'loading';
    const load = name => new Function(fs.readFileSync(path.join(__dirname, '../content', name), 'utf8'))();
    load('youtube-ads.js');
    await new Promise(setImmediate);
    const player = new MockElement('div', { id: 'movie_player', class: 'ad-showing' });
    const video = Object.assign(new MockVideoElement(), { muted: false, playbackRate: 1 });
    player.appendChild(video);
    env.elements.set('#movie_player', player);
    return { player, video, load };
  }

  test('mute before playing, survive a source reset and hand off to the idle manager', async () => {
    const { player, video, load } = await earlyAd();
    video.dispatchEvent(new Event('loadstart'));
    assert.deepEqual([video.muted, video.playbackRate], [true, 1]);
    assert.equal(document.documentElement.classList.contains('aura-adblock'), false);
    video.muted = false;
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(video.muted, true);
    video.play();
    document.readyState = 'complete';
    env.elements.set('ytd-app', new MockElement('ytd-app'));
    load('player-manager.js');
    assert.equal(document.documentElement.classList.contains('aura-adblock'), true);
    player.classList.remove('ad-showing');
    window.CineGlowPlayer.checkState();
    assert.deepEqual([video.muted, video.playbackRate], [false, 1]);
    window.CineGlowPlayer.teardownKillSwitch();
  });

  test('wait for policy, then mute an active ad and restore on opt-out before idle', async () => {
    let resolvePolicy;
    chrome.storage.managed.get = () => new Promise(resolve => { resolvePolicy = resolve; });
    const { video } = await earlyAd();
    video.dispatchEvent(new Event('loadstart'));
    assert.equal(video.muted, false);
    resolvePolicy({});
    await new Promise(setImmediate);
    assert.equal(video.muted, true);
    for (const fn of chrome.storage.onChanged._listeners) {
      fn({ adblockEnabled: { newValue: false } }, 'sync');
    }
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(video.muted, false);
  });

  test('early mute ignores content, unrelated videos, SponsorBlock and teardown', async () => {
    const { player, video } = await earlyAd();
    const other = Object.assign(new MockVideoElement(), { muted: false });
    other.dispatchEvent(new Event('loadstart'));
    assert.deepEqual([video.muted, other.muted], [false, false]);
    player.classList.remove('ad-showing');
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(video.muted, false);
    player.classList.add('ad-showing');
    video.setAttribute('data-cineglow-sponsor-ff', 'true');
    video.dispatchEvent(new Event('loadstart'));
    assert.equal(video.muted, false);
    video.removeAttribute('data-cineglow-sponsor-ff');
    video.dispatchEvent(new Event('loadstart'));
    assert.equal(video.muted, true);
    window.CineGlowAdBlock.teardownKillSwitch();
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(video.muted, false);
  });

  for (const [area, key, value] of [
    ['sync', 'adblockEnabled', false], ['managed', 'DisableAdBlock', true],
    ['managed', 'KillSwitch', true], ['local', 'auraKillSwitchActive', true]
  ]) {
    test(`early mute respects ${key}`, async () => {
      chrome.storage[area]._data[key] = value;
      const { video } = await earlyAd();
      video.dispatchEvent(new Event('loadstart'));
      video.dispatchEvent(new Event('loadedmetadata'));
      assert.equal(video.muted, false);
    });
  }

  test('watch prerolls stay muted at native speed across sources and SPA navigation', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = Object.assign(new MockVideoElement(), { muted: false, playbackRate: 1 });
    player.appendChild(video);
    env.elements.set('#movie_player', player);
    player.classList.add('ad-showing');
    new Function(fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8'))();
    await new Promise(setImmediate);
    const check = window.CineGlowAdBlock.checkAdState;
    assert.deepEqual([video.muted, video.playbackRate], [true, 1]);
    video.muted = false;
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(video.muted, true, 'second ad must already be muted before playing');
    video.play();
    assert.deepEqual([video.muted, video.playbackRate], [true, 1]);
    player.classList.remove('ad-showing');
    check();
    assert.deepEqual([video.muted, video.playbackRate], [false, 1]);
    video.play();
    document.dispatchEvent(new Event('yt-navigate-start'));
    window.location.search = '?v=anotherVideo';
    player.classList.add('ad-showing');
    check();
    assert.deepEqual([video.muted, video.playbackRate], [true, 1]);
  });

  test('fast-forwards and mutes confirmed ads and restores normal playback when ad ends', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.currentTime = 2.0;
    video.duration = 15.0;
    video.playbackRate = 1.25; // User had custom speed
    video.muted = false;

    player.appendChild(video);
    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    video.play(); // Content must have started before a midroll.
    player.classList.add('ad-showing');
    assert.strictEqual(adBlock.isAdActive(), true);

    adBlock.skipVideoAds();

    // Ad should be muted and accelerated to 16x without jumping the main video currentTime
    assert.strictEqual(video.muted, true, 'Ad must be muted');
    assert.strictEqual(video.playbackRate, 16.0, 'Ad must be accelerated to 16x');
    assert.strictEqual(video.currentTime, 2.0, 'Ad must not skip main video currentTime');

    // Simulate ad finishing
    player.classList.remove('ad-showing');
    assert.strictEqual(adBlock.isAdActive(), false);

    // Check state update after ad
    adBlock.checkAdState();

    // Sound and original speed should be restored
    assert.strictEqual(video.muted, false, 'Audio must be unmuted after ad');
    assert.strictEqual(video.playbackRate, 1.25, 'Original playback speed must be restored');
  });

  function prerollTest(name, run) {
    test(name, async () => {
      try { await run(await preroll()); }
      finally { window.dispatchEvent(new Event('cineglow:kill-switch')); }
    });
  }

  async function preroll() {
    const player = new MockElement('div', { id: 'movie_player', class: 'ad-showing' });
    const video = Object.assign(new MockVideoElement(), {
      muted: false, paused: false, playbackRate: 1, currentTime: 6, duration: 90, currentSrc: 'blob:first'
    });
    const button = new MockElement('button', { class: 'ytp-skip-ad-button' });
    player.appendChild(video);
    player.appendChild(button);
    env.elements.set('#movie_player', player);
    document.elementFromPoint = () => button;
    let now = 0, timeout;
    const calls = { api: 0, clicks: 0 };
    player.skipAd = () => { calls.api++; };
    button.addEventListener('click', () => calls.clicks++);
    window.postMessage = data => window.dispatchEvent(Object.assign(new Event('message'), {
      source: window, origin: window.location.origin, data
    }));
    const read = file => fs.readFileSync(path.join(__dirname, '../content', file), 'utf8');
    new Function(read('main-world.js'))();
    new Function('performance', 'getComputedStyle', 'setTimeout', 'clearTimeout', read('youtube-ads.js'))(
      { now: () => now }, () => ({ visibility: 'visible', opacity: '1' }),
      (fn, ms) => (timeout = { fn, due: now + ms }), () => { timeout = null; });
    await new Promise(setImmediate);
    const tick = ms => {
      now += ms;
      if (timeout && now >= timeout.due) timeout.fn();
      video.dispatchEvent(new Event('timeupdate'));
    };
    return { video, player, button, calls, tick };
  }

  prerollTest('one native API request per eligible source, no synthetic clicks', ({ video, button, calls, tick }) => {
    button.disabled = true;
    tick(5000);
    button.disabled = false;
    document.elementFromPoint = () => null;
    tick(5000);
    assert.deepEqual(calls, { api: 0, clicks: 0 });
    document.elementFromPoint = () => button;
    for (let i = 0; i < 500; i++) {
      window.CineGlowAdBlock.checkAdState();
      tick(0);
    }
    assert.deepEqual(calls, { api: 1, clicks: 0 });
    video.dispatchEvent(new Event('loadedmetadata'));
    tick(0);
    assert.deepEqual(calls, { api: 2, clicks: 0 });
    button.click();
    assert.equal(calls.clicks, 1);
  });

  prerollTest('missing skipAd keeps Skip usable across two ads and a countdown', ({ player, video, button, calls, tick }) => {
    delete player.skipAd;
    let requests = 0;
    window.addEventListener('message', e => {
      if (e.data?.type === 'CINEGLOW_FORCE_SKIP_AD') requests++;
    });
    tick(0);
    tick(1000);
    assert.equal(video.playbackRate, 4);
    tick(20000);
    video.pause();
    Object.assign(video, { currentTime: 0, readyState: 0, duration: NaN });
    video.dispatchEvent(new Event('emptied'));
    tick(7200);
    assert.deepEqual([requests, video.paused, video.currentTime], [1, true, 0]);

    Object.assign(video, { currentSrc: 'blob:second', currentTime: 6, readyState: 4, duration: 90, paused: false });
    video.dispatchEvent(new Event('loadedmetadata'));
    for (let i = 0; i < 20; i++) tick(250);
    assert.deepEqual([requests, calls.clicks, video.playbackRate, video.muted], [2, 0, 1, true]);
    button.click();
    assert.equal(calls.clicks, 1);
    player.classList.remove('ad-showing');
    window.CineGlowAdBlock.checkAdState();
    assert.deepEqual([video.muted, video.playbackRate], [false, 1]);
  });

  prerollTest('preroll waits for Skip and caps 4x at 20 seconds per watch', ({ player, video, tick }) => {
    delete player.skipAd;
    tick(0);
    tick(999);
    assert.equal(video.playbackRate, 1);
    tick(1);
    assert.equal(video.playbackRate, 4);
    tick(19999);
    assert.equal(video.playbackRate, 4);
    tick(1);
    assert.equal(video.playbackRate, 1);
    video.currentSrc = 'blob:second';
    video.dispatchEvent(new Event('loadedmetadata'));
    tick(0);
    tick(2000);
    assert.equal(video.playbackRate, 1);
  });

  for (const rate of [1, 4]) {
    prerollTest(`native countdown after ${rate}x leaves Skip and content alone`, ({ player, video, tick, calls }) => {
      tick(0);
      if (rate === 4) tick(1000);
      assert.equal(video.playbackRate, rate);
      video.currentTime = video.duration;
      video.pause();
      assert.equal(video.playbackRate, 1);
      Object.assign(video, { currentTime: 0, readyState: 0, duration: NaN });
      video.dispatchEvent(new Event('emptied'));
      tick(7200);
      assert.deepEqual([video.paused, video.currentTime, video.muted], [true, 0, true]);
      assert.deepEqual(calls, { api: 1, clicks: 0 });

      player.classList.remove('ad-showing');
      window.CineGlowAdBlock.checkAdState();
      assert.deepEqual([video.muted, video.playbackRate, video.paused], [false, 1, true]);
    });
  }

  prerollTest('a second source waits for Skip and uses only the remaining budget', ({ video, tick, calls }) => {
    tick(0);
    tick(1000);
    assert.equal(video.playbackRate, 4);
    tick(7000);
    video.paused = true;
    video.dispatchEvent(new Event('emptied'));
    tick(7200); // The interstitial consumes no acceleration budget.
    video.paused = false;
    video.currentSrc = 'blob:second';
    video.dispatchEvent(new Event('loadedmetadata'));
    tick(0);
    tick(999);
    assert.equal(video.playbackRate, 1);
    tick(1);
    assert.equal(video.playbackRate, 4);
    tick(12999);
    assert.equal(video.playbackRate, 4);
    tick(1);
    assert.deepEqual([video.playbackRate, video.muted], [1, true]);
    assert.deepEqual(calls, { api: 2, clicks: 0 });
  });

  prerollTest('never boost a repeated source or a third source', ({ video, tick }) => {
    for (const [src, expected] of [['a', 4], ['a', 1], ['b', 4], ['c', 1]]) {
      video.currentSrc = 'blob:' + src;
      video.dispatchEvent(new Event('loadedmetadata'));
      tick(0);
      tick(1000);
      assert.equal(video.playbackRate, expected);
      tick(500);
      video.dispatchEvent(new Event('emptied'));
    }
  });

  prerollTest('navigation starts a full budget even during a boost', ({ video, tick }) => {
    tick(0);
    tick(1000);
    tick(6000);
    document.dispatchEvent(new Event('yt-navigate-start'));
    window.location.search = '?v=nextVideo';
    window.CineGlowAdBlock.checkAdState();
    tick(0);
    tick(1000);
    tick(19999);
    assert.equal(video.playbackRate, 4);
    tick(1);
    assert.equal(video.playbackRate, 1);
  });

  prerollTest('early, short, live and SponsorBlock playback stay at 1x', ({ video, tick }) => {
    video.currentTime = 2;
    tick(0);
    tick(1100);
    assert.equal(video.playbackRate, 1);
    video.currentTime = 6;
    video.duration = 8;
    tick(1000);
    assert.equal(video.playbackRate, 1);
    video.duration = Infinity;
    tick(1000);
    assert.equal(video.playbackRate, 1);
    video.duration = 90;
    video.setAttribute('data-cineglow-sponsor-ff', 'true');
    tick(1000);
    assert.equal(video.playbackRate, 1);
  });

  for (const reason of ['pause', 'emptied', 'navigation', 'hidden', 'manual', 'disable', 'end', 'kill']) {
    prerollTest(`preroll stops on ${reason} without losing manual speed`, ({ player, video, tick }) => {
      tick(0);
      tick(1000);
      assert.equal(video.playbackRate, 4);
      if (reason === 'manual') {
        video.playbackRate = 1.75;
        video.dispatchEvent(new Event('ratechange'));
      } else if (reason === 'navigation') {
        document.dispatchEvent(new Event('yt-navigate-start'));
      } else if (reason === 'hidden') {
        document.hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
      } else if (reason === 'disable') {
        chrome.storage.onChanged._listeners.forEach(fn => fn({ adblockEnabled: { newValue: false } }, 'sync'));
      } else if (reason === 'end') {
        player.classList.remove('ad-showing');
        window.CineGlowAdBlock.checkAdState();
      } else if (reason === 'kill') window.dispatchEvent(new Event('cineglow:kill-switch'));
      else video.dispatchEvent(new Event(reason));
      const expected = reason === 'manual' ? 1.75 : 1;
      assert.equal(video.playbackRate, expected);
      tick(25000);
      assert.equal(video.playbackRate, expected);
    });
  }

  test('dismissEnforcementModal removes anti-adblock modal and calls playVideo', async () => {
    let playVideoCalled = false;
    let videoPlayCalled = false;

    const player = new MockElement('div', { id: 'movie_player' });
    player.playVideo = () => { playVideoCalled = true; };

    const video = new MockVideoElement();
    video.paused = true;
    video.play = async () => { videoPlayCalled = true; };

    const modal = new MockElement('ytd-enforcement-message-view-model');
    let removed = false;
    modal.remove = () => { removed = true; };

    const backdrop = new MockElement('tp-yt-iron-overlay-backdrop');
    let backdropRemoved = false;
    backdrop.remove = () => { backdropRemoved = true; };

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);
    env.elements.set('ytd-enforcement-message-view-model', modal);
    env.elements.set('tp-yt-iron-overlay-backdrop, iron-overlay-backdrop, .scrim', [backdrop]);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;
    adBlock.dismissEnforcementModal();

    assert.strictEqual(removed, true, 'Enforcement modal must be removed');
    assert.strictEqual(backdropRemoved, true, 'Backdrop scrim must be removed');
    assert.strictEqual(playVideoCalled, true, 'moviePlayer.playVideo must be called');
    assert.strictEqual(videoPlayCalled, true, 'video.play must be called');
  });

  test('preserves user muted state when video was muted before ad started (BUG-1 fix)', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.currentTime = 5.0;
    video.duration = 15.0;
    video.playbackRate = 1.0;
    video.muted = true; // User intentionally muted video

    player.appendChild(video);
    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    // Simulate ad starting
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    adBlock.checkAdState();
    assert.strictEqual(video.muted, true, 'Video must remain muted during ad');

    // Simulate ad finishing
    player.classList.remove('ad-showing');
    adBlock.checkAdState();

    // Crucial check: Video must STILL be muted because user muted it initially!
    assert.strictEqual(video.muted, true, 'Initially muted video must not be forcibly unmuted after ad');
  });

  test('re-attaches listener and mutes new video element if replaced during ad (BUG-2 fix)', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video1 = new MockVideoElement();
    video1.muted = false;
    player.appendChild(video1);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video1);
    env.elements.set('video', video1);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    // Ad starts on video1
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    assert.strictEqual(video1.muted, true);

    // Swap to video2 mid-ad (YouTube player element recreation)
    const video2 = new MockVideoElement();
    video2.muted = false;
    player.removeChild(video1);
    player.appendChild(video2);
    env.elements.set('video.html5-main-video', video2);
    env.elements.set('video', video2);

    adBlock.checkAdState();
    assert.equal(video1.muted, false);
    assert.strictEqual(video2.muted, true, 'Replacement video element must be muted while ad is showing');
  });

  test('does not unmute a replacement video element when ad ends if replacement was not muted by controller', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video1 = new MockVideoElement();
    video1.muted = false; // video1 was originally unmuted
    player.appendChild(video1);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video1);
    env.elements.set('video', video1);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    // Ad starts and controller mutes video1
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    assert.strictEqual(video1.muted, true, 'video1 must be muted by adblock');

    // Video 2 replaces Video 1 right as ad finishes, and Video 2 is muted
    const video2 = new MockVideoElement();
    video2.muted = true; // New video was mounted in muted state
    player.removeChild(video1);
    player.appendChild(video2);
    env.elements.set('video.html5-main-video', video2);
    env.elements.set('video', video2);

    // Ad ends
    player.classList.remove('ad-showing');
    adBlock.checkAdState();

    // Verify video2 is NOT unmuted by stale video1 state
    assert.equal(video1.muted, false);
    assert.strictEqual(video2.muted, true, 'Replacement video element must not be unmuted by controller using stale element state');
  });

  for (const muted of [false, true]) {
    test(`consecutive ads on one video restore the initial state (muted=${muted})`, async () => {
      const player = new MockElement('div', { id: 'movie_player' });
      const video = Object.assign(new MockVideoElement(), { muted, playbackRate: 1.25 });
      const state = () => [video.muted, video.playbackRate, video.hasAttribute('data-cineglow-ad-muted')];
      player.appendChild(video);
      env.elements.set('#movie_player', player);
      new Function(fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8'))();
      video.play();
      player.classList.add('ad-showing');
      await new Promise(setImmediate);
      assert.deepEqual(state(), [true, 16, !muted]);

      video.dispatchEvent(new Event('emptied'));
      video.dispatchEvent(new Event('loadedmetadata'));
      video.playbackRate = 1;
      video.muted = false;
      video.dispatchEvent(new Event('volumechange'));
      video.play();
      assert.deepEqual(state(), [true, 16, !muted]);

      video.dispatchEvent(new Event('loadedmetadata'));
      player.classList.remove('ad-showing');
      video.dispatchEvent(new Event('playing'));
      assert.deepEqual(state(), [muted, 1.25, false]);
    });
  }

  test('Shorts only changes its own video and preserves manual adjustments', async () => {
    window.location.pathname = '/shorts/abcdefghijk';
    const shorts = new MockElement('div', { id: 'shorts-player' });
    const makeVideo = () => Object.assign(new MockVideoElement(), { muted: false, playbackRate: 1.25 });
    const other = makeVideo(), video = makeVideo();
    env.elements.set('video.html5-main-video', other);
    env.elements.set('#shorts-player', shorts);
    shorts.appendChild(video);
    new Function(fs.readFileSync(path.join(__dirname, '../content/player-manager.js'), 'utf8'))();
    new Function(fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8'))();
    await new Promise(setImmediate);
    const notifyChange = () => window.MutationObserver.instances
      .filter(observer => observer.target === shorts)
      .forEach(observer => observer.trigger([{ type: 'attributes', attributeName: 'class', target: shorts }]));
    shorts.classList.add('ad-showing');
    notifyChange();
    assert.deepEqual([other.muted, other.playbackRate], [false, 1.25]);
    assert.deepEqual([video.muted, video.playbackRate], [true, 16]);
    video.dispatchEvent(new Event('loadedmetadata'));
    video.dispatchEvent(new Event('playing'));
    video.muted = false;
    video.playbackRate = 1.5;
    video.dispatchEvent(new Event('volumechange'));
    video.dispatchEvent(new Event('playing'));
    assert.equal(video.hasAttribute('data-cineglow-ad-muted'), false);
    assert.deepEqual([video.muted, video.playbackRate], [false, 1.5]);
    notifyChange();
    shorts.classList.remove('ad-showing');
    notifyChange();
    assert.equal(video.hasAttribute('data-cineglow-ad-muted'), false);
    assert.deepEqual([video.muted, video.playbackRate], [false, 1.5]);
    window.CineGlowAdBlock.teardownKillSwitch();
    assert.equal(window.MutationObserver.instances.some(o => o.target === shorts), false);
  });

  test('missing or removed opt-in cannot enable early ad handling', async () => {
    delete chrome.storage.sync._data.adblockEnabled;
    const { video } = await earlyAd();
    video.dispatchEvent(new Event('loadstart'));
    assert.equal(video.muted, false);
    for (const value of [true, undefined, 'true']) {
      for (const fn of chrome.storage.onChanged._listeners) fn({ adblockEnabled: { newValue: value } }, 'sync');
      assert.equal(window.CineGlowAdBlock.settings.adblockEnabled, value === true);
    }
  });

  test('stored opt-out survives startup and removal of a managed restriction', async () => {
    const states = [];
    window.postMessage = msg => {
      if (msg.type === 'CINEGLOW_SET_ADBLOCK_STATE') states.push(msg.enabled);
    };
    chrome.storage.sync._data.adblockEnabled = false;
    chrome.storage.managed._data.DisableAdBlock = true;
    new Function(fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8'))();
    assert.equal(window.CineGlowAdBlock.settings.adblockEnabled, false);
    await new Promise(setImmediate);
    for (const fn of chrome.storage.onChanged._listeners) {
      fn({ DisableAdBlock: { newValue: false } }, 'managed');
    }
    assert.deepEqual(states, [false, false]);
    assert.equal(document.documentElement.classList.contains('aura-adblock'), false);
  });

  test('ad blocking stays off on a failed settings read and retries on the next toggle', async () => {
    const get = chrome.storage.managed.get;
    chrome.storage.managed.get = async () => { throw new Error('temporary storage failure'); };
    new Function(fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8'))();
    await new Promise(setImmediate);
    assert.equal(window.CineGlowAdBlock.settings.adblockEnabled, false);
    chrome.storage.managed.get = get;
    for (const fn of chrome.storage.onChanged._listeners) {
      fn({ adblockEnabled: { newValue: true } }, 'sync');
    }
    await new Promise(setImmediate);
    assert.equal(window.CineGlowAdBlock.settings.adblockEnabled, true);
    assert.equal(document.documentElement.classList.contains('aura-adblock'), true);
  });

  test('disabling AdBlock mid-ad restores modified playback state (muted and 16x speed)', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.muted = false;
    video.playbackRate = 1.0;
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    video.play();
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    assert.strictEqual(video.muted, true, 'Video must be muted during ad');
    assert.strictEqual(video.playbackRate, 16.0, 'Video playbackRate must be 16x during ad');

    video.dispatchEvent(new Event('loadedmetadata'));
    // User disables AdBlock mid-ad via storage sync toggle
    for (const listener of env.chrome.storage.onChanged._listeners) {
      listener({ adblockEnabled: { newValue: false } }, 'sync');
    }

    const { getEventListeners } = require('node:events');
    assert.equal(getEventListeners(video, 'loadedmetadata').length, 0);
    assert.equal(getEventListeners(video, 'playing').length, 0);
    video.dispatchEvent(new Event('playing'));
    assert.strictEqual(video.muted, false, 'Playback mute must be restored when adblock is disabled mid-ad');
    assert.strictEqual(video.playbackRate, 1.0, 'Playback rate must be restored from 16x back to 1.0 when adblock is disabled mid-ad');
  });

  test('disabling AdBlock mid-ad preserves user muted state if video was muted before ad started', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.muted = true; // User intentionally muted video prior to ad
    video.playbackRate = 1.25;
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const fn = new Function(code);
    fn();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    video.play();
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    assert.strictEqual(video.muted, true);
    assert.strictEqual(video.playbackRate, 16.0);

    // User disables AdBlock mid-ad
    for (const listener of env.chrome.storage.onChanged._listeners) {
      listener({ adblockEnabled: { newValue: false } }, 'sync');
    }

    assert.strictEqual(video.muted, true, 'User mute preference must be preserved when adblock is disabled mid-ad');
    assert.strictEqual(video.playbackRate, 1.25, 'Playback rate must be restored back to pre-ad rate (1.25)');
  });

  test('disabling AdBlock during normal video playback does not alter playback rate or mute state', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.muted = false;
    video.playbackRate = 1.75; // Custom user speed
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    new Function(code)();
    await new Promise(r => setTimeout(r, 10));

    // User disables AdBlock while watching normal content
    for (const listener of env.chrome.storage.onChanged._listeners) {
      listener({ adblockEnabled: { newValue: false } }, 'sync');
    }

    assert.strictEqual(video.playbackRate, 1.75, 'Normal playback rate (1.75x) must not be overwritten');
    assert.strictEqual(video.muted, false, 'Unmuted normal video must not be changed');
  });

  test('AD_CSS and content.css contain companion, sidebar, and engagement panel selectors', () => {
    const adsJs = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const contentCss = fs.readFileSync(path.join(__dirname, '../content/content.css'), 'utf8');

    for (const sel of [
      'ytd-companion-slot-renderer',
      '#secondary #companion',
      '[target-id="engagement-panel-ads"]',
      'ytd-ad-slot-renderer',
      'ytd-action-companion-ad-renderer'
    ]) {
      assert.ok(adsJs.includes(sel), `youtube-ads.js must include ${sel} in cosmetic ad suppression rules`);
      assert.ok(contentCss.includes(sel), `content.css must include ${sel} in static stylesheet`);
    }
  });

  test('main-world.js prunes adPlacements and playerAds from payload like Brave/uBlock', () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    assert.ok(mainWorldCode.includes('adPlacements'), 'main-world.js must neutralize adPlacements');
    assert.ok(mainWorldCode.includes('playerAds'), 'main-world.js must neutralize playerAds');
    assert.ok(mainWorldCode.includes('adSlots'), 'main-world.js must neutralize adSlots');
  });

  test('main-world keeps the native API without a Skip polling interval', () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    assert.ok(mainWorldCode.includes('/youtubei/v1/player/ad_break'), 'main-world.js must intercept ad_break endpoint');
    assert.ok(mainWorldCode.includes('player.skipAd()'), 'main-world.js must invoke unproxied player.skipAd');
    assert.ok(mainWorldCode.includes('CINEGLOW_FORCE_SKIP_AD'), 'main-world.js must listen for force skip messages');
    assert.ok(!mainWorldCode.includes('mainWorldAdInterval'));
    assert.ok(!mainWorldCode.includes('.ytp-ad-overlay-container'));
  });

  test('main-world.js eliminates Object.prototype pollution and binds evasion flags to window/yt (CG-FIND-05)', () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    assert.strictEqual(
      mainWorldCode.includes('Object.defineProperty(Object.prototype'),
      false,
      'main-world.js must NOT pollute Object.prototype'
    );
    assert.ok(mainWorldCode.includes("defineAdProperty(window, 'adBlocksFound'"), 'must define adBlocksFound on window');
    assert.ok(mainWorldCode.includes("defineAdProperty(window, 'hasAllowedInstreamAd'"), 'must define hasAllowedInstreamAd on window');
  });

  test('main-world.js respects CINEGLOW_SET_ADBLOCK_STATE and restores native APIs on kill switch (CG-FIND-01, CG-FIND-12)', () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    assert.ok(mainWorldCode.includes('CINEGLOW_SET_ADBLOCK_STATE'), 'must listen for CINEGLOW_SET_ADBLOCK_STATE');
    assert.ok(mainWorldCode.includes('window.fetch = origFetch'), 'must restore window.fetch on kill');
    assert.ok(mainWorldCode.includes('XMLHttpRequest.prototype.open = origOpen'), 'must restore XHR open on kill');
    assert.ok(mainWorldCode.includes('XMLHttpRequest.prototype.send = origSend'), 'must restore XHR send on kill');
    assert.ok(mainWorldCode.includes('JSON.parse = origJSONParse'), 'must restore JSON.parse on kill');
  });

  test('main-world.js camouflages patched methods with native [native code] toString and zero own-property detection leaks', () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    assert.strictEqual(mainWorldCode.includes('JSON.parse.toString ='), false, 'must not define own toString on JSON.parse');
    assert.strictEqual(mainWorldCode.includes('window.fetch.toString ='), false, 'must not define own toString on window.fetch');
    assert.strictEqual(mainWorldCode.includes('customFnToString.toString ='), false, 'must not define own toString on Function.prototype.toString');
    assert.ok(mainWorldCode.includes('Function.prototype.toString = customFnToString'), 'must replace Function.prototype.toString');
  });

  test('FP-1.1: eliminates generic button[aria-label*="Skip"] and scopes skip button queries inside isAdActive and player container', async () => {
    const adsJs = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');

    assert.strictEqual(adsJs.includes("'button[aria-label*=\"Skip\"]'"), false, 'youtube-ads.js must not include generic button[aria-label*="Skip"]');
    assert.strictEqual(mainWorld.includes("'button[aria-label*=\"Skip\"]'"), false, 'main-world.js must not include generic button[aria-label*="Skip"]');

    // Verify skip button query is strictly inside isAdActive() and scoped to player
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    player.appendChild(video);

    // Create accessibility "Skip navigation" button in document outside player
    const a11ySkipBtn = new MockElement('button', { ariaLabel: 'Skip navigation' });
    let a11yClicked = false;
    a11ySkipBtn.click = () => { a11yClicked = true; };

    // Create YouTube Jump Ahead button inside player
    const jumpAheadBtn = new MockElement('button', { ariaLabel: 'Skip ahead' });
    let jumpAheadClicked = false;
    jumpAheadBtn.click = () => { jumpAheadClicked = true; };
    player.appendChild(jumpAheadBtn);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);
    env.elements.set('button[aria-label*="Skip"]', a11ySkipBtn);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    new Function(code)();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;
    // Normal video playback: isAdActive is false
    adBlock.skipVideoAds();
    assert.strictEqual(a11yClicked, false, 'Accessibility skip button must NEVER be clicked');
    assert.strictEqual(jumpAheadClicked, false, 'Jump ahead button must NOT be clicked');

    // Even if ad is active, generic skip buttons must not be clicked
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();
    assert.strictEqual(a11yClicked, false, 'Accessibility skip button outside player must NEVER be clicked during ad');
    assert.strictEqual(jumpAheadClicked, false, 'Generic Jump Ahead button must not be clicked during ad');
  });

  test('ad scripts honor a saved opt-out and release their own hooks', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = Object.assign(new MockVideoElement(), { muted: true, playbackRate: 1.25 });
    player.appendChild(video);
    player.classList.add('ad-showing');
    env.elements.set('#movie_player', player);
    chrome.storage.sync._data.adblockEnabled = false;
    window.postMessage = data => window.dispatchEvent(Object.assign(new Event('message'), {
      source: window, origin: window.location.origin, data
    }));
    const load = file => new Function(fs.readFileSync(path.join(__dirname, '../content', file), 'utf8'))();
    const toggle = value => chrome.storage.onChanged._listeners.forEach(
      fn => fn({ adblockEnabled: { newValue: value } }, 'sync'));
    const parse = JSON.parse;
    try {
      load('main-world.js');
      window.ytInitialPlayerResponse = { adPlacements: [1, 2, 3] };
      load('youtube-ads.js');
      await new Promise(setImmediate);
      assert.equal(JSON.parse, parse);
      assert.deepEqual(window.ytInitialPlayerResponse.adPlacements, [1, 2, 3]);
      assert.equal(video.playbackRate, 1.25);
      player.classList.remove('ad-showing');
      video.play();
      player.classList.add('ad-showing');
      for (let i = 0; i < 2; i++) {
        toggle(true);
        window.CineGlowAdBlock.checkAdState();
        assert.equal(video.playbackRate, 16);
        toggle(false);
        assert.deepEqual([video.muted, video.playbackRate], [true, 1.25]);
        assert.equal(JSON.parse, parse);
        assert.equal(Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse').set, undefined);
      }
    } finally {
      window.dispatchEvent(new Event('cineglow:kill-switch'));
    }
  });

  test('ad toggles preserve other scripts wrapping the same browser APIs', async () => {
    const calls = [];
    const json = { parse: JSON.parse };
    const fn = { prototype: { toString: Function.prototype.toString } };
    class XHR {
      open() { calls.push('open'); }
      send() { calls.push('send'); }
      abort() { calls.push('abort'); }
    }
    window.XMLHttpRequest = XHR;
    window.fetch = async () => calls.push('fetch');
    const toggle = enabled => window.dispatchEvent(Object.assign(new Event('message'), {
      source: window, data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled }
    }));
    const code = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    new Function('JSON', 'Function', 'XMLHttpRequest', code)(json, fn, XHR);
    try {
      toggle(true);
      const methods = [[json, 'parse'], [window, 'fetch'], [fn.prototype, 'toString'],
        [XHR.prototype, 'open'], [XHR.prototype, 'send'], [XHR.prototype, 'abort']];
      const wrappers = methods.map(([target, key]) => {
        const previous = target[key];
        target[key] = function (...args) { return previous.apply(this, args); };
        return target[key];
      });
      toggle(false);
      toggle(true);
      for (const enabled of [true, false]) {
        if (!enabled) toggle(false);
        assert.equal(json.parse('{"answer":42}').answer, 42);
        assert.equal(typeof fn.prototype.toString.call(json.parse), 'string');
        await window.fetch('/watch');
        const xhr = new XHR();
        xhr.open('GET', '/watch');
        xhr.send();
        xhr.abort();
        assert.deepEqual(calls.splice(0), ['fetch', 'open', 'send', 'abort']);
      }
      methods.forEach(([target, key], i) => assert.equal(target[key], wrappers[i]));
    } finally {
      window.dispatchEvent(new Event('cineglow:kill-switch'));
    }
  });

  for (const timing of ['before', 'after']) {
    test(`preserve watch stream metadata assigned ${timing} ad hooks activate`, () => {
      const json = { parse: JSON.parse };
      const code = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
      new Function('JSON', 'Function', code)(json, { prototype: { toString: Function.prototype.toString } });
      const response = {
        streamingData: { formats: [] }, videoDetails: { videoId: 'videoTest123' },
        adPlacements: [1], adSlots: [2], playerAds: [3], adBreakHeartbeatParams: { a: 1 }
      };
      const payload = JSON.stringify({ playerResponse: response, adPlacements: [4] });
      try {
        if (timing === 'before') window.ytInitialPlayerResponse = structuredClone(response);
        window.dispatchEvent(Object.assign(new Event('message'), {
          source: window, data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled: true }
        }));
        if (timing === 'after') window.ytInitialPlayerResponse = structuredClone(response);
        assert.deepEqual(window.ytInitialPlayerResponse, response);
        const parsed = json.parse(payload);
        assert.deepEqual(parsed.playerResponse, response);
        assert.deepEqual(parsed.adPlacements, []);
      } finally {
        window.dispatchEvent(new Event('cineglow:kill-switch'));
      }
    });
  }

  test('FP-1.2: JSON.parse hook checks adBlockEnabled and preserves payloads when adblock is disabled', async () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');

    const listeners = [];
    const testGlobal = {
      window: {
        location: { origin: 'https://www.youtube.com' },
        addEventListener: (type, fn) => { listeners.push({ type, fn }); },
        removeEventListener: () => {},
        postMessage: () => {}
      },
      document: {
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        readyState: 'complete'
      },
      JSON: {
        parse: JSON.parse
      },
      Function: {
        prototype: {
          toString: Function.prototype.toString
        }
      },
      setTimeout: () => 0,
      setInterval: () => 0,
      clearInterval: () => {}
    };
    testGlobal.window.window = testGlobal.window;

    const fn = new Function('window', 'document', 'JSON', 'Function', 'setTimeout', 'setInterval', 'clearInterval', mainWorldCode);
    fn(testGlobal.window, testGlobal.document, testGlobal.JSON, testGlobal.Function, testGlobal.setTimeout, testGlobal.setInterval, testGlobal.clearInterval);

    const samplePayload = JSON.stringify({
      adPlacements: [{ ad: 1 }],
      playerAds: [{ ad: 2 }],
      videoDetails: { title: 'Test Video' }
    });

    const msgListener = listeners.find(l => l.fn.name === 'handleAdBlockStateMessage');
    const setEnabled = enabled => msgListener.fn({
      source: testGlobal.window, data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled }
    });
    const original = JSON.parse;
    assert.equal(testGlobal.JSON.parse, original);
    const initial = original(samplePayload);
    testGlobal.window.ytInitialPlayerResponse = initial;
    setEnabled(false);
    assert.equal(initial.adPlacements.length, 1);
    setEnabled(true);
    const parsedEnabled = testGlobal.JSON.parse(samplePayload);
    assert.deepStrictEqual(parsedEnabled.adPlacements, [], 'adPlacements should be pruned when enabled');
    assert.deepStrictEqual(parsedEnabled.playerAds, [], 'playerAds should be pruned when enabled');

    setEnabled(false);
    assert.equal(testGlobal.JSON.parse, original);

    // 3. When adblock is disabled, JSON.parse preserves ad keys intact
    const parsedDisabled = testGlobal.JSON.parse(samplePayload);
    assert.strictEqual(parsedDisabled.adPlacements.length, 1, 'adPlacements must not be pruned when adblock is disabled');
    assert.strictEqual(parsedDisabled.playerAds.length, 1, 'playerAds must not be pruned when adblock is disabled');
    assert.strictEqual(parsedDisabled.adPlacements[0].ad, 1);
  });

  test('FP-1.4: synchronizes video muting using data-cineglow-ad-muted attribute', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.muted = false;
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    new Function(code)();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    // Start ad
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();

    assert.strictEqual(video.muted, true, 'Video must be muted during ad');
    assert.strictEqual(video.getAttribute('data-cineglow-ad-muted'), 'true', 'Video must have data-cineglow-ad-muted attribute set to true');

    // End ad
    player.classList.remove('ad-showing');
    adBlock.checkAdState();

    assert.strictEqual(video.muted, false, 'Video must be unmuted after ad');
    assert.strictEqual(video.hasAttribute('data-cineglow-ad-muted'), false, 'data-cineglow-ad-muted attribute must be removed');
  });

  test('a stale DOM marker cannot authorize unmuting', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.muted = true;
    video.setAttribute('data-cineglow-ad-muted', 'true');
    player.appendChild(video);

    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    new Function(code)();
    await new Promise(r => setTimeout(r, 10));

    const adBlock = globalThis.window.CineGlowAdBlock;

    // Ad is active
    player.classList.add('ad-showing');
    adBlock.skipVideoAds();

    player.classList.remove('ad-showing');
    adBlock.checkAdState();

    assert.equal(video.muted, true);
    assert.strictEqual(video.hasAttribute('data-cineglow-ad-muted'), false, 'Attribute must be cleaned up');
  });

  test('FP-1.3 & FP-9.6: restores creator info cards, collaborator links, and merchandise shelves', () => {
    const adsJs = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');

    // FP-1.3: Info card buttons/teasers must NOT be in AD_CSS
    for (const sel of ['.ytp-cards-button', '.ytp-cards-teaser', '.ytp-cards-button-icon']) {
      assert.strictEqual(adsJs.includes(sel), false, `youtube-ads.js must NOT hide ${sel}`);
    }

    // FP-1.3: main-world must NOT prune cards or delete info card elements
    assert.strictEqual(mainWorld.includes("'cards'"), false, 'main-world.js AD_KEYS_TO_DELETE must not contain cards');
    assert.strictEqual(mainWorld.includes("'cardCollectionRenderer'"), false, 'main-world.js AD_KEYS_TO_DELETE must not contain cardCollectionRenderer');
    assert.strictEqual(mainWorld.includes("'cardsRenderer'"), false, 'main-world.js AD_KEYS_TO_DELETE must not contain cardsRenderer');
    assert.strictEqual(mainWorld.includes('.ytp-cards-button'), false, 'skipMainWorldAd must not delete .ytp-cards-button');
    assert.strictEqual(mainWorld.includes('.ytp-cards-teaser'), false, 'skipMainWorldAd must not delete .ytp-cards-teaser');

    // FP-9.6: Merchandise shelves must NOT be suppressed in AD_CSS
    assert.strictEqual(adsJs.includes('ytd-merch-shelf-renderer'), false, 'youtube-ads.js must NOT suppress ytd-merch-shelf-renderer');
  });

  test('branding waits with one observer and prunes only inside the player after it mounts', () => {
    const querySelectorAll = document.querySelectorAll.bind(document);
    let globalSearches = 0;
    document.querySelectorAll = selector => {
      if (selector.includes('branding-img')) globalSearches++;
      return querySelectorAll(selector);
    };
    const message = data => window.dispatchEvent(Object.assign(new Event('message'), {
      source: window,
      origin: window.location.origin,
      data
    }));
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    new Function('MutationObserver', mainWorld)(MockMutationObserver);
    try {
      message({ type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled: true });
      for (let i = 0; i < 3; i++) document.dispatchEvent(new Event('yt-navigate-finish'));
      const watchingRoot = () => MockMutationObserver.instances.filter(o => o.target === document.body);
      assert.strictEqual(watchingRoot().length, 1);
      assert.strictEqual(globalSearches, 0);

      const player = new MockElement('div', { id: 'movie_player' });
      const watermark = new MockElement('div', { class: 'branding-img-container' });
      const skip = new MockElement('button', { class: 'ytp-skip-ad-button' });
      player.appendChild(watermark);
      player.appendChild(skip);
      document.body.appendChild(player);
      env.elements.set('#movie_player', player);
      watchingRoot()[0].trigger([{ target: document.body, addedNodes: [player] }]);
      assert.strictEqual(watchingRoot().length, 0);
      assert.strictEqual(player.contains(watermark), false);
      assert.strictEqual(player.contains(skip), true);
      assert.strictEqual(globalSearches, 0);
    } finally {
      message({ type: 'AURA_EMERGENCY_KILL_SWITCH' });
    }
  });

  test('In-video branding watermark and subscribe overlay are fully suppressed in CSS and pruned by scripts', () => {
    const css = fs.readFileSync(path.join(__dirname, '../content/content.css'), 'utf8');
    const playerMgr = fs.readFileSync(path.join(__dirname, '../content/player-manager.js'), 'utf8');
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');

    // CSS targets
    assert.ok(css.includes('.branding-img-container'), 'content.css must suppress .branding-img-container');
    assert.ok(css.includes('.branding-img'), 'content.css must suppress .branding-img');
    assert.ok(css.includes('.iv-branding'), 'content.css must suppress .iv-branding');
    assert.ok(css.includes('.branding-context-container'), 'content.css must suppress .branding-context-container');
    assert.ok(css.includes('.ytp-featured-watermark'), 'content.css must suppress .ytp-featured-watermark');

    // DOM pruning in player-manager and main-world
    assert.ok(playerMgr.includes('.branding-img-container'), 'player-manager must prune .branding-img-container');
    assert.ok(mainWorld.includes('.branding-img-container'), 'main-world must prune .branding-img-container');
  });

  test('Thumbnail navigation and ad skipping recovers playback and calls playVideo if left paused', () => {
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    const adsJs = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');

    // Autoplay recovery in main-world.js
    assert.ok(mainWorld.includes('player.playVideo()'), 'main-world must call player.playVideo()');
    assert.ok(mainWorld.includes('resumePlaybackIfStalled'), 'main-world must have resumePlaybackIfStalled watchdog');

    // Autoplay recovery in youtube-ads.js
    assert.ok(adsJs.includes('player.playVideo()'), 'youtube-ads must call player.playVideo()');
  });

  test('Normal playback respects user pause: space bar or click does not get immediately unpaused', () => {
    const mainWorld = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    const adsJs = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');

    assert.doesNotMatch(mainWorld, /video\.muted\s*=/);
    assert.strictEqual(mainWorld.includes('state === 2'), false, 'main-world must not unpause state === 2 (paused)');
    assert.strictEqual(adsJs.includes('state === 2'), false, 'youtube-ads must not unpause state === 2 (paused)');
  });

  test('Slow-loading video click and Autoplay transitions resume cleanly on canplay without overriding user pause', () => {
    const env = setupMockEnvironment('https://www.youtube.com/watch?v=slowLoadVid');
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origLoc = globalThis.location;

    globalThis.window = env.window;
    globalThis.document = env.document;
    globalThis.location = env.window.location;

    try {
      const player = new MockElement('div', { id: 'movie_player' });
      const video = new MockVideoElement();
      video.paused = true;
      video.currentTime = 0;
      video.readyState = 1; // initially still loading metadata/buffer
      player.appendChild(video);

      let playCalls = 0;
      let playerState = 3; // buffering initially
      player.getPlayerState = () => playerState;
      player.playVideo = () => {
        playCalls++;
        video.paused = false;
        playerState = 1;
      };
      env.elements.set('#movie_player', player);

      new Function(fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8'))();

      // Simulate click/navigation onto watch page while video hasn't buffered yet
      env.window.location.href = 'https://www.youtube.com/watch?v=slowLoadVid2';
      env.document.dispatchEvent(new Event('yt-navigate-start'));
      env.document.dispatchEvent(new Event('yt-navigate-finish'));
      assert.strictEqual(playCalls, 0, 'Must not force playVideo while readyState < 2');

      // Video finishes loading later and emits canplay while still paused at 0s
      video.readyState = 3;
      playerState = -1;
      video.dispatchEvent(new Event('canplay'));
      assert.strictEqual(playCalls, 1, 'Must auto-play once video finishes loading (canplay)');

      // Autoplay next video after Video 1 ends
      video.ended = true;
      video.dispatchEvent(new Event('ended'));
      video.ended = false;
      video.paused = true;
      video.currentTime = 0;
      video.readyState = 3;
      video.dispatchEvent(new Event('loadedmetadata'));
      video.dispatchEvent(new Event('canplay'));
      assert.strictEqual(playCalls, 2, 'Autoplay next video must start cleanly on loadedmetadata + canplay');

      // User explicitly pauses via Spacebar after playback started -> canplay must NOT resume
      video.paused = false;
      video.currentTime = 12;
      video.dispatchEvent(new Event('timeupdate'));
      env.window.dispatchEvent(Object.assign(new Event('keydown'), { key: ' ' }));
      video.paused = true;
      video.dispatchEvent(new Event('canplay'));
      assert.strictEqual(playCalls, 2, 'User pause via Spacebar must never be auto-resumed');
    } finally {
      globalThis.window.dispatchEvent(new Event('cineglow:kill-switch'));
      globalThis.window = origWin;
      globalThis.document = origDoc;
      globalThis.location = origLoc;
    }
  });

  test('main-world.js blocks fetch(new URL(...)) targeting ad endpoints and restores cleanly', async () => {
    const env = setupMockEnvironment('https://www.youtube.com/watch?v=urlBlock1');
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origLoc = globalThis.location;
    const origFetch = env.window.fetch;
    let upstreamCalls = 0;
    env.window.fetch = async () => {
      upstreamCalls++;
      return new Response('ok', { status: 200 });
    };

    try {
      globalThis.window = env.window;
      globalThis.document = env.document;
      globalThis.location = env.window.location;

      new Function(fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8'))();
      env.window.dispatchEvent(Object.assign(new Event('message'), {
        source: env.window, data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled: true }
      }));
      const blockedResp = await env.window.fetch(new URL('https://doubleclick.net/pagead/ads'));
      assert.strictEqual(upstreamCalls, 0, 'Ad URL passed as URL instance must be blocked');
      assert.strictEqual(await blockedResp.text(), '{}');

      await env.window.fetch(new URL('https://www.youtube.com/api/stats/watchtime'));
      assert.strictEqual(upstreamCalls, 1, 'Non-ad URL instance must pass through');
    } finally {
      globalThis.window.dispatchEvent(new Event('cineglow:kill-switch'));
      env.window.fetch = origFetch;
      globalThis.window = origWin;
      globalThis.document = origDoc;
      globalThis.location = origLoc;
    }
  });

  test('restoreFallbackState preserves 16x speed and mute when SponsorBlock fast-forward owns playback', async () => {
    const player = new MockElement('div', { id: 'movie_player' });
    const video = new MockVideoElement();
    video.playbackRate = 1.25;
    video.muted = false;

    player.appendChild(video);
    env.elements.set('#movie_player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);

    const code = fs.readFileSync(path.join(__dirname, '../content/youtube-ads.js'), 'utf8');
    new Function(code)();
    await new Promise(r => setTimeout(r, 10));

    video.play();
    player.classList.add('ad-showing');
    window.CineGlowAdBlock.checkAdState();
    video.setAttribute('data-cineglow-sponsor-ff', 'true');
    globalThis.window.CineGlowAdBlock.cleanup();

    assert.strictEqual(video.playbackRate, 16.0, 'AdBlock cleanup must not reset SponsorBlock 16x speed');
    assert.strictEqual(video.muted, true, 'AdBlock cleanup must not unmute active SponsorBlock fast-forward');
    assert.strictEqual(video.hasAttribute('data-cineglow-ad-muted'), false, 'Ad mute marker must still clear');
  });

  test('Batch 2: preserves native skip-button overlay containers and respects adblockEnabled=false & query-param URLs', async () => {
    const mainWorldCode = fs.readFileSync(path.join(__dirname, '../content/main-world.js'), 'utf8');
    const cssCode = fs.readFileSync(path.join(__dirname, '../content/content.css'), 'utf8');

    // Never hide or delete native skip button containers (.ytp-ad-player-overlay / .ytp-ad-player-overlay-layout / .ytp-ad-preview-container)
    assert.strictEqual(mainWorldCode.includes('.ytp-ad-player-overlay,'), false, 'main-world.js must not delete .ytp-ad-player-overlay');
    assert.strictEqual(mainWorldCode.includes('.ytp-ad-player-overlay-layout'), false, 'main-world.js must not delete .ytp-ad-player-overlay-layout');
    assert.strictEqual(cssCode.includes('.ytp-ad-player-overlay,'), false, 'content.css must not hide .ytp-ad-player-overlay');
    assert.strictEqual(cssCode.includes('.ytp-ad-player-overlay-layout,'), false, 'content.css must not hide .ytp-ad-player-overlay-layout');
    for (const selector of ['.ytp-ad-preview-text', '.ytp-ad-message-container', '.ytp-ad-overlay-container']) {
      assert.equal(cssCode.includes(selector), false);
    }

    let upstreamCalls = 0;
    const origFetch = env.window.fetch;
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origLoc = globalThis.location;

    const fakePlayer = new MockElement('div', { id: 'movie_player' });
    let playerRateCalls = [];
    fakePlayer.setPlaybackRate = (r) => { playerRateCalls.push(r); };
    fakePlayer.getPlaybackRate = () => 1.0;
    const video = new MockVideoElement();
    video.playbackRate = 1.0;
    fakePlayer.appendChild(video);
    env.elements.set('#movie_player', fakePlayer);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('#movie_player video.html5-main-video', video);
    env.elements.set('video', video);

    env.window.fetch = async () => {
      upstreamCalls++;
      return { ok: true, text: async () => '{}' };
    };
    env.window.Response = class MockResponse {
      constructor(body, init) { this.body = body; this.init = init; }
      async text() { return this.body; }
    };

    try {
      globalThis.window = env.window;
      globalThis.document = env.document;
      globalThis.location = env.window.location;

      new Function(mainWorldCode)();
      env.window.dispatchEvent(Object.assign(new Event('message'), {
        source: env.window, data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled: true }
      }));

      // Benign watch/search URL mentioning doubleclick.net in query must NOT be blocked
      await env.window.fetch('https://www.youtube.com/watch?v=abc123&q=doubleclick.net');
      assert.strictEqual(upstreamCalls, 1, 'Watch URL with doubleclick.net in query param must not be blocked');

      // Disabling AdBlock makes ad globals writable/transparent and unblocks ad endpoints
      env.window.dispatchEvent(Object.assign(new Event('message'), {
        source: env.window,
        origin: 'https://www.youtube.com',
        data: { type: 'CINEGLOW_SET_ADBLOCK_STATE', enabled: false }
      }));

      env.window.adBlocksFound = 3;
      assert.strictEqual(env.window.adBlocksFound, 3, 'adBlocksFound must restore pass-through when adBlockEnabled is false');

      await env.window.fetch('https://doubleclick.net/pagead/ads');
      assert.strictEqual(upstreamCalls, 2, 'Ad fetch must pass through when adBlockEnabled is false');

      // Speeds > 2.0x must NOT invoke player.setPlaybackRate() so native YouTube clamp cannot snap back to 2.0x
      env.window.dispatchEvent(Object.assign(new Event('message'), {
        source: env.window,
        origin: 'https://www.youtube.com',
        data: { type: 'CINEGLOW_SET_PREFERRED_SPEED', speed: 3.5 }
      }));
      assert.deepStrictEqual(playerRateCalls, [], 'player.setPlaybackRate must NOT be called for speeds > 2.0');
      assert.strictEqual(video.playbackRate, 3.5);

      env.window.dispatchEvent(Object.assign(new Event('message'), {
        source: env.window,
        origin: 'https://www.youtube.com',
        data: { type: 'CINEGLOW_SET_PREFERRED_SPEED', speed: 1.5 }
      }));
      assert.deepStrictEqual(playerRateCalls, [1.5], 'player.setPlaybackRate must still be called for speeds in 0.25..2.0');
    } finally {
      globalThis.window.dispatchEvent(new Event('cineglow:kill-switch'));
      env.window.fetch = origFetch;
      globalThis.window = origWin;
      globalThis.document = origDoc;
      globalThis.location = origLoc;
    }
  });

  test('Batch 2: smart-pause pauses in app mode when IFRAME (live chat) lost window focus and sets coordination attr', async () => {
    const video = new MockVideoElement();
    video.paused = false;
    video.play = async () => { video.paused = false; };
    video.pause = () => { video.paused = true; };

    let focused = true;
    globalThis.document.hasFocus = () => focused;
    const iframe = new MockElement('iframe');
    Object.defineProperty(globalThis.document, 'activeElement', {
      configurable: true,
      get: () => iframe
    });

    globalThis.window.CineGlowPlayer = new (class extends EventTarget {
      constructor() {
        super();
        this.video = video;
        this.videoId = 'spVid1';
        this.isAdShowing = false;
        this.isPiP = false;
      }
    })();

    await env.chrome.storage.sync.set({ autoPauseMode: 'app' });
    new Function(fs.readFileSync(path.join(__dirname, '../content/smart-pause.js'), 'utf8'))();
    await new Promise(r => setTimeout(r, 15));

    try {
      // Focused inside browser while typing in Live Chat iframe -> must NOT pause
      assert.strictEqual(video.paused, false, 'Must not pause while document.hasFocus() is true inside iframe');

      // Alt-Tab away while iframe still had activeElement -> MUST pause and mark coordination attribute
      focused = false;
      globalThis.window.dispatchEvent(new Event('blur'));
      await new Promise(r => setTimeout(r, 180));
      assert.strictEqual(video.paused, true, 'Must pause when document.hasFocus() becomes false even if activeElement is IFRAME');
      assert.strictEqual(globalThis.document.documentElement.getAttribute('data-cineglow-auto-paused'), 'true');

      // Returning focus clears attribute and resumes
      focused = true;
      globalThis.window.dispatchEvent(new Event('focus'));
      assert.strictEqual(video.paused, false);
      assert.strictEqual(globalThis.document.documentElement.getAttribute('data-cineglow-auto-paused'), null);
    } finally {
      globalThis.window.dispatchEvent(new Event('cineglow:kill-switch'));
    }
  });
});
