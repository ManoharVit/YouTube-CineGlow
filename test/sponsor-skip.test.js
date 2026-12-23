// test/sponsor-skip.test.js
// CineGlow Pro for YouTube - Creator Branded Content & Sponsor Segment Skipping Test Suite
// Author: Giri Manohar Vemula (https://www.linkedin.com/in/manoharv511)

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupMockEnvironment, MockVideoElement, MockElement } = require('./helpers/mock-dom');

describe('Creator Branded Content & In-Video Sponsor Segment Skipping', () => {
  let env;
  let originalWindow;
  let originalDocument;
  let originalChrome;
  let originalFetch;
  let originalLocation;
  let video;
  let player;
  let progressBar;

  function loadDefaults() {
    const code = fs.readFileSync(path.join(__dirname, '../shared/defaults.js'), 'utf8');
    const fn = new Function(`'use strict'; ${code}; return AURA_DEFAULTS;`);
    return fn();
  }

  function loadSponsorSkip() {
    const code = fs.readFileSync(path.join(__dirname, '../content/sponsor-skip.js'), 'utf8');
    const fn = new Function(code);
    fn();
  }

  beforeEach(() => {
    env = setupMockEnvironment('https://www.youtube.com/watch?v=sponsorTest123');
    env.chrome.storage.local._data.lookupV1_sponsorBlockEnabled = true;
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalChrome = globalThis.chrome;
    originalFetch = globalThis.fetch;
    originalLocation = globalThis.location;

    globalThis.window = env.window;
    globalThis.document = env.document;
    globalThis.chrome = env.chrome;
    globalThis.location = env.window.location;

    // Load defaults into global scope
    globalThis.AURA_DEFAULTS = loadDefaults();
    globalThis.window.AURA_DEFAULTS = globalThis.AURA_DEFAULTS;

    // Create YouTube player DOM hierarchy
    player = new MockElement('div', { id: 'movie_player', class: 'html5-video-player' });
    progressBar = new MockElement('div', { class: 'ytp-progress-bar' });
    video = new MockVideoElement();
    video.currentTime = 10.0;
    video.duration = 600.0;
    video.playbackRate = 1.0;
    video.muted = false;
    video.paused = false;

    player.appendChild(progressBar);
    player.appendChild(video);

    env.document.body.appendChild(player);
    env.elements.set('#movie_player', player);
    env.elements.set('.html5-video-player', player);
    env.elements.set('video.html5-main-video', video);
    env.elements.set('video', video);
    env.elements.set('.ytp-progress-bar', progressBar);
  });

  afterEach(() => {
    if (globalThis.window?.CineGlowSponsorBlock?.teardownKillSwitch) {
      globalThis.window.CineGlowSponsorBlock.teardownKillSwitch();
    }
    delete globalThis.AURA_DEFAULTS;
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.chrome = originalChrome;
    globalThis.fetch = originalFetch;
    globalThis.location = originalLocation;
  });

  describe('1. Default Settings & Configuration Schema', () => {
    for (const mode of ['delay', 'failure', 'stale']) {
      test('no lookup while disabled, settings ' + mode, async () => {
        let finish;
        let calls = 0;
        const pending = new Promise(resolve => { finish = resolve; });
        chrome.storage.local.get = () => mode === 'failure' ? Promise.reject(new Error()) : pending;
        chrome.runtime.sendMessage = (_, cb) => { calls++; cb({ success: true, segments: [] }); };
        loadSponsorSkip();
        document.dispatchEvent(new Event('yt-navigate-finish'));
        if (mode === 'stale') {
          chrome.storage.local.get = async () => ({ lookupV1_sponsorBlockEnabled: false });
          for (const fn of chrome.storage.onChanged._listeners) fn({ lookupV1_sponsorBlockEnabled: { newValue: false } }, 'local');
        }
        finish({ lookupV1_sponsorBlockEnabled: mode === 'stale' });
        await new Promise(setImmediate);
        document.dispatchEvent(new Event('yt-page-data-updated'));
        assert.equal(calls, 0);
        assert.equal(window.CineGlowSponsorBlock.settings.sponsorBlockEnabled, false);
      });
    }
    test('AURA_DEFAULTS includes sponsor block settings with calibrated defaults', () => {
      const defaults = loadDefaults();
      assert.equal(defaults.sponsorBlockEnabled, false);
      assert.strictEqual(defaults.sponsorBlockMode, 'skip', 'sponsorBlockMode default must be skip');
      assert.deepStrictEqual(defaults.sponsorBlockCategories, ['sponsor', 'selfpromo', 'interaction'], 'Default categories must cover sponsor, selfpromo, interaction');
      assert.strictEqual(defaults.sponsorBlockNotice, true, 'sponsorBlockNotice default must be true');
      assert.strictEqual('sponsorBlockCount' in defaults, false, 'sponsorBlockCount must be removed');
      assert.strictEqual('adblockCount' in defaults, false, 'adblockCount must be removed');
    });

    test('initializes with settings from storage.sync and listens for live updates', async () => {
      await env.chrome.storage.sync.set({
        sponsorBlockMode: 'fastforward',
        sponsorBlockNotice: false
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.ok(api, 'CineGlowSponsorBlock API must be exposed on window');
      assert.strictEqual(api.settings.sponsorBlockEnabled, true);
      assert.strictEqual(api.settings.sponsorBlockMode, 'fastforward');
      assert.strictEqual(api.settings.sponsorBlockNotice, false);

      // Trigger live storage change
      env.chrome.storage.onChanged._listeners.forEach(fn => fn({
        sponsorBlockMode: { newValue: 'skip' },
        sponsorBlockNotice: { newValue: true }
      }, 'sync'));

      assert.strictEqual(api.settings.sponsorBlockMode, 'skip', 'Sponsor block mode must update live');
      assert.strictEqual(api.settings.sponsorBlockNotice, true, 'Sponsor block notice must update live');
    });

    test('disabling sponsorBlockEnabled tears down markers, notices, and modifications', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'seg1', start: 30, end: 60, category: 'sponsor', actionType: 'skip' }
      ]);
      api.renderMarkers();

      let markers = player.querySelector('.cineglow-sponsor-markers');
      assert.ok(markers, 'Markers must be rendered when enabled');

      // Disable via storage change
      env.chrome.storage.onChanged._listeners.forEach(fn => fn({
        lookupV1_sponsorBlockEnabled: { newValue: false }
      }, 'local'));

      markers = player.querySelector('.cineglow-sponsor-markers');
      assert.strictEqual(markers, null, 'Markers must be removed when sponsor block is disabled');
      assert.strictEqual(api.settings.sponsorBlockEnabled, false);
    });
  });

  describe('2. SponsorBlock API Network Integration & Caching', () => {
    test('fetches sponsor segments via background service worker relay', async () => {
      const mockSegments = [
        {
          UUID: 'uuid-1234',
          segment: [45.2, 75.8],
          category: 'sponsor',
          actionType: 'skip'
        },
        {
          UUID: 'uuid-5678',
          segment: [120.0, 150.0],
          category: 'selfpromo',
          actionType: 'skip'
        }
      ];

      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          assert.strictEqual(message.videoId, 'sponsorTest123');
          sendResponse({ success: true, segments: mockSegments });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const segs = api.getSegments();
      assert.strictEqual(segs.length, 2, 'Must load 2 segments');
      assert.strictEqual(segs[0].id, 'uuid-1234');
      assert.strictEqual(segs[0].start, 45.2);
      assert.strictEqual(segs[0].end, 75.8);
      assert.strictEqual(segs[0].category, 'sponsor');
      assert.strictEqual(segs[1].category, 'selfpromo');
    });

    for (const managed of [false, true]) {
      test('a denied segment request affects later videos only for managed policy, managed=' + managed, async () => {
        const calls = [];
        chrome.runtime.sendMessage = (message, done) => {
          calls.push(message.videoId);
          if (managed) return done({ success: false, error: 'Blocked by enterprise policy' });
          if (calls.length === 1) return done({ success: false, status: 403 });
          done({ success: true, segments: [{ UUID: 'later', segment: [45, 50] }] });
        };
        loadSponsorSkip();
        await new Promise(setImmediate);
        const api = window.CineGlowSponsorBlock;
        assert.deepEqual(calls, ['sponsorTest123']);
        const items = await api.fetchSegments('anotherTest');
        assert.equal(api.isThirdPartyDisabled(), managed);
        assert.deepEqual(calls, managed ? ['sponsorTest123'] : ['sponsorTest123', 'anotherTest']);
        assert.deepEqual(items.map(item => item.id), managed ? [] : ['later']);
      });
    }

    test('gracefully handles 404 / no segments found without error', async () => {
      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          sendResponse({ success: true, segments: [] });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const segs = api.getSegments();
      assert.strictEqual(segs.length, 0, 'Segments must be empty array when 404/none exist');
    });

    test('in-memory cache prevents redundant duplicate network requests for same videoId', async () => {
      let callCount = 0;
      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          callCount++;
          sendResponse({
            success: true,
            segments: [{ UUID: 'u1', segment: [10, 20], category: 'sponsor' }]
          });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));
      assert.strictEqual(callCount, 1, 'Initial request made');

      const api = globalThis.window.CineGlowSponsorBlock;
      // Second fetch for same videoId should hit cache
      const cached = await api.fetchSegments('sponsorTest123');
      assert.strictEqual(cached.length, 1);
      assert.strictEqual(callCount, 1, 'Duplicate query must be served from cache');
    });
  });

  describe('3. Native YouTube Chapter Sponsor Detection (Zero-Network Fallback)', () => {
    test('detects sponsor segments from YouTube player getChapters API', async () => {
      player.getChapters = () => [
        { title: 'Introduction', time: 0 },
        { title: 'Sponsor: NordVPN Special Offer', time: 60, end_time: 120 },
        { title: 'Deep Dive Tutorial', time: 120 }
      ];

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const chs = api.detectChaptersFromDOM();
      assert.strictEqual(chs.length, 1, 'Must detect NordVPN sponsor chapter');
      assert.strictEqual(chs[0].start, 60);
      assert.strictEqual(chs[0].end, 120);
      assert.strictEqual(chs[0].category, 'sponsor');
    });

    test('detects sponsor segments from DOM chapter markers on progress bar', async () => {
      const chapterMarker = new MockElement('div', {
        class: 'ytp-chapter-marker',
        title: 'A word from our sponsor',
        'data-start': '90',
        'data-end': '150'
      });
      chapterMarker.dataset = { start: '90', end: '150' };
      progressBar.appendChild(chapterMarker);

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const chs = api.detectChaptersFromDOM();
      assert.strictEqual(chs.length, 1);
      assert.strictEqual(chs[0].start, 90);
      assert.strictEqual(chs[0].end, 150);
    });

    test('merges chapter segments with SponsorBlock segments without duplicates', async () => {
      player.getChapters = () => [
        { title: 'Sponsored Segment', time: 50, end_time: 80 }
      ];

      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          sendResponse({
            success: true,
            segments: [
              // Overlaps with chapter (start ~50) -> chapter won't be duplicated
              { UUID: 'sb-1', segment: [50, 80], category: 'sponsor' },
              // Distinct sponsor segment
              { UUID: 'sb-2', segment: [200, 240], category: 'sponsor' }
            ]
          });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const segs = api.getSegments();
      assert.strictEqual(segs.length, 2, 'Should have exactly 2 deduplicated segments');
      assert.strictEqual(segs[0].start, 50);
      assert.strictEqual(segs[1].start, 200);
    });
  });

  describe('4. Timeline Scrubber Marker Rendering', () => {
    test('renders colored sponsor markers onto progress bar at calculated percentages', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      video.duration = 1000.0;
      api.setSegments([
        { id: 's1', start: 100, end: 200, category: 'sponsor' },       // 10% to 20%
        { id: 's2', start: 500, end: 600, category: 'selfpromo' }     // 50% to 60%
      ]);

      api.renderMarkers();

      const container = progressBar.querySelector('.cineglow-sponsor-markers');
      assert.ok(container, 'Marker container must be attached to progress bar');

      const markers = container.querySelectorAll('.cineglow-sponsor-marker');
      assert.strictEqual(markers.length, 2, 'Must render 2 marker divs');

      assert.strictEqual(markers[0].style.left, '10%');
      assert.strictEqual(markers[0].style.width, '10%');
      assert.strictEqual(markers[0].dataset.category, 'sponsor');

      assert.strictEqual(markers[1].style.left, '50%');
      assert.strictEqual(markers[1].style.width, '10%');
      assert.strictEqual(markers[1].dataset.category, 'selfpromo');
    });

    test('re-renders markers when video fires durationchange event', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      video.duration = 0; // Duration unknown initially
      api.setSegments([
        { id: 's1', start: 50, end: 100, category: 'sponsor' }
      ]);
      api.renderMarkers();

      let container = progressBar.querySelector('.cineglow-sponsor-markers');
      assert.strictEqual(container, null, 'Must not render when duration is 0');

      // Video metadata loads and duration becomes 500s
      video.duration = 500.0;
      video.dispatchEvent(new Event('durationchange'));

      container = progressBar.querySelector('.cineglow-sponsor-markers');
      assert.ok(container, 'Markers must be rendered when durationchange event fires');
      const marker = container.querySelector('.cineglow-sponsor-marker');
      assert.ok(marker);
      assert.strictEqual(marker.style.left, '10%'); // 50 / 500 = 10%
    });
  });

  describe('5. Auto-Skip Playback Mode', () => {
    test('instantly seeks video past sponsor segment when playback reaches start point', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'seg-sponsor-1', start: 30.0, end: 60.0, category: 'sponsor', actionType: 'skip' }
      ]);

      // Playhead enters sponsor segment at 30.5s: jumps to 60.0s
      video.currentTime = 30.5;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 60.0, 'Must immediately seek to end of sponsor segment');

      // Shows HUD toast notice
      const notice = player.querySelector('.cineglow-sponsor-notice');
      assert.ok(notice, 'HUD toast notice must appear after skipping');
      assert.ok((notice.getAttribute('data-notice-text') || notice.textContent || '').includes('Skipped Sponsor (0:30 - 1:00)'));
    });

    test('does not seek video when user is actively scrubbing (video.seeking = true)', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'seg-sponsor-1', start: 30.0, end: 60.0, category: 'sponsor', actionType: 'skip' }
      ]);

      video.seeking = true;
      video.currentTime = 45.0;
      api.checkSegmentState();

      assert.strictEqual(video.currentTime, 45.0, 'Must not jump while user is scrubbing');
    });
  });

  describe('6. Fast-Forward Playback Mode', () => {
    for (const event of ['error', 'emptied']) {
      test(`${event} clears fast-forward and allows retry on the same video`, async () => {
        chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
        loadSponsorSkip();
        await new Promise(setImmediate);
        const api = window.CineGlowSponsorBlock;
        api.settings.sponsorBlockMode = 'fastforward';
        api.setSegments([{ id: 'ff', start: 52, end: 65, category: 'sponsor' }]);
        const state = () => [video.muted, video.playbackRate, video.hasAttribute('data-cineglow-sponsor-ff')];
        video.playbackRate = 1.25;
        video.currentTime = 59;
        video.dispatchEvent(new Event('timeupdate'));
        video.pause();
        assert.deepEqual(state(), [true, 16, true]);
        assert.ok(player.querySelector('.cineglow-sponsor-notice'));

        if (event === 'error') video.error = { code: 2 };
        else video.readyState = 0;
        video.dispatchEvent(new Event(event));
        assert.deepEqual(state(), [false, 1.25, false]);
        assert.equal(video.paused, true);
        assert.equal(player.querySelector('.cineglow-sponsor-notice'), null);
        video.paused = false;
        video.currentTime = 54;
        video.dispatchEvent(new Event('seeked'));
        video.dispatchEvent(new Event('timeupdate'));
        assert.deepEqual(state(), [false, 1.25, false]);

        video.error = null;
        video.readyState = 4;
        video.dispatchEvent(new Event('playing'));
        assert.deepEqual(state(), [true, 16, true]);
        video.playbackRate = 1.5;
        video.muted = false;
        video.dispatchEvent(new Event(event));
        assert.deepEqual(state(), [false, 1.5, false]);
      });
    }

    test('accelerates to 16x and mutes during sponsor segment, restoring speed & audio when exited', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'seg-ff-1', start: 100.0, end: 140.0, category: 'sponsor', actionType: 'skip' }
      ]);

      video.playbackRate = 1.25;
      video.muted = false;

      // 1. Enter sponsor segment at 105s
      video.currentTime = 105.0;
      api.checkSegmentState();

      assert.strictEqual(video.playbackRate, 16.0, 'Playback rate must accelerate to 16.0x during sponsor');
      assert.strictEqual(video.muted, true, 'Audio must be muted during fast-forward');

      const notice = player.querySelector('.cineglow-sponsor-notice');
      assert.ok(notice, 'HUD toast must show fast-forwarding state');
      assert.ok((notice.getAttribute('data-notice-text') || notice.textContent || '').includes('Fast-forwarding Sponsor'));

      // 2. Playhead passes end of segment at 141s
      video.currentTime = 141.0;
      api.checkSegmentState();

      assert.strictEqual(video.playbackRate, 1.25, 'Playback rate must restore to pre-fastforward 1.25x');
      assert.strictEqual(video.muted, false, 'Audio must unmute upon exiting sponsor segment');
    });

    test('preserves user pre-muted state when exiting fast-forward mode', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'seg-ff-2', start: 100.0, end: 140.0, category: 'sponsor', actionType: 'skip' }
      ]);

      // User had already muted video beforehand
      video.muted = true;
      video.playbackRate = 1.0;

      video.currentTime = 105.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0);
      assert.strictEqual(video.muted, true);

      // Exit segment
      video.currentTime = 142.0;
      api.checkSegmentState();

      assert.strictEqual(video.playbackRate, 1.0);
      assert.strictEqual(video.muted, true, 'Must preserve pre-existing user mute state');
    });
  });

  describe('7. Interactive HUD Notice & Undo Mechanism', () => {
    test('clicking Undo seeks back to segment start and prevents re-skipping in current session', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'undo-seg', start: 50.0, end: 80.0, category: 'sponsor', actionType: 'skip' }
      ]);

      // Trigger skip
      video.currentTime = 51.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 80.0, 'Skipped to 80.0');

      let notice = player.querySelector('.cineglow-sponsor-notice');
      assert.ok(notice);

      const undoBtn = notice.querySelector('.cineglow-sponsor-undo');
      assert.ok(undoBtn, 'Undo button must be present in HUD notice');

      // Click Undo
      undoBtn.dispatchEvent(new Event('click'));

      assert.strictEqual(video.currentTime, 50.0, 'Undo must seek back to segment start (50.0)');
      notice = player.querySelector('.cineglow-sponsor-notice');
      assert.strictEqual(notice, null, 'Notice must dismiss on undo');

      // Subsequent timeupdate in the same segment must NOT re-skip
      video.currentTime = 52.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 52.0, 'Segment must not be re-skipped after undo');
    });
  });

  describe('8. Enterprise Policy Compliance & Emergency Kill-Switch', () => {
    test('DisableThirdPartyAPIs: true prevents outbound SponsorBlock queries and falls back to chapters', async () => {
      let networkRequested = false;
      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          networkRequested = true;
          sendResponse({ success: false, error: 'Should not be called' });
        }
      });

      // Managed policy sets DisableThirdPartyAPIs
      env.chrome.storage.managed._data.DisableThirdPartyAPIs = true;

      player.getChapters = () => [
        { title: 'Sponsor: Corporate Sponsor', time: 70, end_time: 110 }
      ];

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.strictEqual(api.isThirdPartyDisabled(), true, 'isThirdPartyDisabled must be true');
      assert.strictEqual(networkRequested, false, 'Outbound network calls to SponsorBlock API must be blocked by enterprise policy');

      // Local chapter hints remain available as markers
      const segs = api.getSegments();
      assert.strictEqual(segs.length, 1, 'Local chapter sponsor detection must function even when third-party APIs are disabled');
      assert.strictEqual(segs[0].start, 70);
    });

    test('emergency kill-switch dismantles markers, notices, intervals, and restores playback state', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'k1', start: 20, end: 50, category: 'sponsor' }
      ]);
      api.renderMarkers();
      api.showNotice({ category: 'sponsor', start: 20, end: 50 });

      assert.ok(player.querySelector('.cineglow-sponsor-markers'));
      assert.ok(player.querySelector('.cineglow-sponsor-notice'));

      // Dispatch emergency kill switch event
      globalThis.window.dispatchEvent(new CustomEvent('cineglow:kill-switch'));

      assert.strictEqual(api.isKilled(), true, 'Must report isKilled = true');
      assert.strictEqual(api.settings.sponsorBlockEnabled, false);
      assert.strictEqual(player.querySelector('.cineglow-sponsor-markers'), null, 'Markers must be destroyed');
      assert.strictEqual(player.querySelector('.cineglow-sponsor-notice'), null, 'Notices must be destroyed');
    });

    test('teardownKillSwitch responds to runtime message AURA_EMERGENCY_KILL_SWITCH', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.strictEqual(api.isKilled(), false);

      env.chrome.runtime.onMessage.dispatch({ type: 'AURA_EMERGENCY_KILL_SWITCH' });

      assert.strictEqual(api.isKilled(), true, 'Must activate teardown upon receiving AURA_EMERGENCY_KILL_SWITCH');
    });
  });

  describe('9. SPA Navigation & Edge Cases', () => {
    function addChapter(panel, title, time) {
      const item = new MockElement('ytd-macro-markers-list-item-renderer');
      const heading = new MockElement('h3', { class: 'macro-markers' });
      const stamp = new MockElement('div', { id: 'time' });
      heading.textContent = title;
      stamp.textContent = time;
      item.appendChild(heading);
      item.appendChild(stamp);
      return panel.appendChild(item);
    }

    const observerFor = root => window.MutationObserver.instances.find(o => o.target === root);

    test('YouTube h3 chapter titles produce a marker only', async () => {
      const panel = new MockElement('div', { id: 'panels' });
      env.elements.set('#panels', panel);
      addChapter(panel, 'Sponsor iFixit', '0:54');
      addChapter(panel, 'Review', '1:14');
      chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
      video.currentTime = 56;
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      assert.equal(player.querySelector('.cineglow-sponsor-marker')?.title, 'Possible sponsor (0:54 - 1:14)');
      for (const mode of ['skip', 'fastforward']) {
        api.settings.sponsorBlockMode = mode;
        api.checkSegmentState();
        assert.deepEqual([video.currentTime, video.muted, video.playbackRate], [56, false, 1]);
      }
    });

    test('a late panel adds a hint after an empty response without refetching', async () => {
      const watch = new MockElement('ytd-watch-flexy');
      player.remove();
      document.body.appendChild(watch);
      watch.appendChild(player);
      let requests = 0;
      chrome.runtime.sendMessage = (_, reply) => {
        requests++;
        reply({ success: true, segments: [] });
      };
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      assert.deepEqual(api.getSegments(), []);
      video.currentTime = 56;
      const panel = watch.appendChild(new MockElement('div', { id: 'panels' }));
      env.elements.set('#panels', panel);
      addChapter(panel, 'Sponsor iFixit', '0:54');
      addChapter(panel, 'Review', '1:14');
      observerFor(watch)?.trigger([{ target: watch, addedNodes: [panel], removedNodes: [] }]);

      assert.equal(player.querySelector('.cineglow-sponsor-marker')?.title, 'Possible sponsor (0:54 - 1:14)');
      assert.deepEqual([video.currentTime, video.muted, video.playbackRate], [56, false, 1]);
      assert.equal(observerFor(watch), undefined);
      assert.ok(observerFor(panel));
      await api.updateForCurrentVideo(true);
      assert.equal(api.getSegments()[0].source, 'chapter');
      assert.equal(requests, 1);
    });

    test('late rows respect confirmed skips and replace provisional chapter ends', async () => {
      const panel = new MockElement('div', { id: 'panels' });
      env.elements.set('#panels', panel);
      chrome.runtime.sendMessage = (_, reply) => reply({
        success: true, segments: [{ segment: [52, 65], category: 'sponsor' }]
      });
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      const rows = [addChapter(panel, 'Sponsor iFixit', '0:54'), addChapter(panel, 'Sponsor', '2:10')];
      const notify = addedNodes => observerFor(panel)?.trigger([{ target: panel, addedNodes, removedNodes: [] }]);
      notify(rows);
      assert.equal(api.getSegments()[1]?.end, 150);
      const marker = player.querySelector('.cineglow-sponsor-marker');
      notify([new MockElement('div')]);
      assert.equal(player.querySelector('.cineglow-sponsor-marker'), marker);
      const next = addChapter(panel, 'Review', '2:55');
      notify([next]);
      notify([next]);
      assert.deepEqual(api.getSegments().map(s => [s.source, s.start, s.end]), [
        ['sponsorblock', 52, 65], ['chapter', 130, 175]
      ]);
      assert.equal(player.querySelectorAll('.cineglow-sponsor-marker').length, 2);
      const heading = rows[1].querySelector('h3');
      heading.textContent = 'Review';
      observerFor(panel).trigger([{ type: 'characterData', target: { parentElement: heading } }]);
      assert.deepEqual(api.getSegments().map(s => s.source), ['sponsorblock']);
    });

    test('navigation, disable and teardown retire the previous chapter observer', async () => {
      chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      const watch = new MockElement('ytd-watch-flexy', { 'video-id': api.getVideoId() });
      const panel = watch.appendChild(new MockElement('div', { id: 'panels' }));
      env.elements.set('#panels', panel);
      addChapter(panel, 'Sponsor', '0:54');
      document.dispatchEvent(new Event('yt-page-data-updated'));
      assert.equal(api.getSegments().length, 1);
      const old = observerFor(panel);
      window.location.search = '?v=videoB';
      await api.updateForCurrentVideo();
      assert.equal(old.target, null);
      assert.deepEqual(api.getSegments(), []);
      const toggle = value => chrome.storage.onChanged._listeners.forEach(
        fn => fn({ lookupV1_sponsorBlockEnabled: { newValue: value } }, 'local'));
      toggle(false);
      assert.equal(observerFor(panel), undefined);
      toggle(true);
      await new Promise(setImmediate);
      assert.ok(observerFor(panel));
      api.teardownKillSwitch();
      assert.equal(observerFor(panel), undefined);
    });

    test('chapter guesses never seek, mute or speed up playback', async () => {
      player.getChapters = () => [
        { title: 'How sponsorships work', time: 30 },
        { title: 'Conclusion', time: 225 }
      ];
      chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
      video.currentTime = 32;
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      assert.equal(api.getSegments()[0].source, 'chapter');
      for (const mode of ['skip', 'fastforward']) {
        api.settings.sponsorBlockMode = mode;
        api.checkSegmentState();
        assert.deepEqual([video.currentTime, video.muted, video.playbackRate], [32, false, 1]);
      }
    });

    test('markers and confirmed skips use the main video when a preview comes first', async () => {
      const preview = new MockVideoElement();
      preview.classList.remove('html5-main-video');
      preview.currentTime = 32;
      player.removeChild(video);
      player.appendChild(preview);
      player.appendChild(video);
      // Chrome returns the first matching node in document order for a selector list.
      player.querySelector = selector => player.querySelectorAll(selector)[0] || null;
      chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      api.setSegments([{ id: 'guess', source: 'chapter', start: 30, end: 80, category: 'sponsor' }]);
      api.renderMarkers();
      assert.match(player.querySelector('.cineglow-sponsor-marker')?.title || '', /^Possible sponsor/);
      api.setSegments([{ id: 'confirmed', source: 'sponsorblock', start: 30, end: 80, category: 'sponsor', actionType: 'skip' }]);
      video.currentTime = 32;
      video.dispatchEvent(new Event('timeupdate'));
      assert.equal(video.currentTime, 80);
      assert.equal(preview.currentTime, 32);
    });

    test('a reused video exits sponsor fast-forward before navigation finishes', async () => {
      chrome.runtime.sendMessage = (_, reply) => reply({ success: true, segments: [] });
      loadSponsorSkip();
      await new Promise(setImmediate);
      const api = window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([{ id: 'videoA', start: 30, end: 80, category: 'sponsor', actionType: 'skip' }]);
      video.playbackRate = 1.25;
      video.currentTime = 32;
      video.dispatchEvent(new Event('timeupdate'));
      assert.deepEqual([video.muted, video.playbackRate], [true, 16]);

      window.location.search = '?v=videoB';
      video.currentTime = 0;
      video.dispatchEvent(new Event('timeupdate'));
      assert.deepEqual([video.muted, video.playbackRate], [false, 1.25]);
      assert.equal(video.hasAttribute('data-cineglow-sponsor-ff'), false);
      video.currentTime = 32;
      video.dispatchEvent(new Event('seeked'));
      assert.deepEqual([video.currentTime, video.muted, video.playbackRate], [32, false, 1.25]);
    });

    test('re-enabling on B cannot use A timestamps or late replies', async () => {
      const calls = [];
      chrome.runtime.sendMessage = (msg, reply) => calls.push({ id: msg.videoId, reply });
      const toggle = value => chrome.storage.onChanged._listeners.forEach(
        fn => fn({ lookupV1_sponsorBlockEnabled: { newValue: value } }, 'local'));
      const spans = { success: true, segments: [{ segment: [30, 80], category: 'sponsor' }] };
      loadSponsorSkip();
      await new Promise(setImmediate);
      calls[0].reply(spans);
      await new Promise(setImmediate);
      toggle(false);
      window.location.search = '?v=videoB';
      document.dispatchEvent(new Event('yt-navigate-finish'));
      video.currentTime = 32;
      toggle(true);
      assert.equal(video.currentTime, 32);
      assert.equal(calls[1].id, 'videoB');
      toggle(false);
      toggle(true);
      calls[2].reply({ success: true, segments: [] });
      calls[1].reply(spans);
      await new Promise(setImmediate);
      assert.equal(video.currentTime, 32);
      assert.deepEqual(window.CineGlowSponsorBlock.getSegments(), []);
    });

    test('navigating to a new video resets segments, clears markers, and queries new videoId', async () => {
      let requestedVideoIds = [];
      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          requestedVideoIds.push(message.videoId);
          sendResponse({
            success: true,
            segments: [{ UUID: `seg_${message.videoId}`, segment: [10, 30], category: 'sponsor' }]
          });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.strictEqual(requestedVideoIds.includes('sponsorTest123'), true);

      // Simulate SPA navigation to videoB
      globalThis.window.location.search = '?v=videoB';
      env.document.dispatchEvent(new Event('yt-navigate-finish'));
      await new Promise(r => setTimeout(r, 20));

      assert.strictEqual(requestedVideoIds.includes('videoB'), true, 'Must request segments for newly navigated video');
      assert.strictEqual(api.getVideoId(), 'videoB');
    });

    test('replacement video element mid-playback automatically receives timeupdate listener', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'rep-seg', start: 40, end: 70, category: 'sponsor', actionType: 'skip' }
      ]);

      // YouTube replaces <video> element
      video.remove();
      const newVideo = new MockVideoElement();
      newVideo.currentTime = 42.0;
      newVideo.duration = 500.0;
      newVideo.paused = false;
      player.appendChild(newVideo);
      env.elements.set('video.html5-main-video', newVideo);
      env.elements.set('video', newVideo);

      // Broadcast update
      env.document.dispatchEvent(new Event('yt-page-data-updated'));
      await new Promise(r => setTimeout(r, 15));

      newVideo.dispatchEvent(new Event('timeupdate'));
      assert.strictEqual(newVideo.currentTime, 70.0, 'New video element must trigger sponsor skip');

      api.settings.sponsorBlockMode = 'fastforward';
      newVideo.currentTime = 42;
      newVideo.dispatchEvent(new Event('timeupdate'));
      video.dispatchEvent(new Event('error'));
      video.dispatchEvent(new Event('emptied'));
      assert.deepEqual([newVideo.muted, newVideo.playbackRate], [true, 16]);
      assert.ok(newVideo.hasAttribute('data-cineglow-sponsor-ff'));
    });

    test('segment ending at or beyond video duration clamps seek to video.duration without crash', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockCategories = ['sponsor', 'outro'];
      video.duration = 120.0;
      api.setSegments([
        { id: 'end-seg', start: 110.0, end: 130.0, category: 'outro', actionType: 'skip' }
      ]);

      video.currentTime = 112.0;
      api.checkSegmentState();

      assert.strictEqual(video.currentTime, 120.0, 'Must clamp jump to video.duration (120.0)');
    });
  });

  describe('10. Background Service Worker Counter Removal', () => {
    test('background.js does not persist removed adblockCount or sponsorBlockCount telemetry', async () => {
      const bgCode = fs.readFileSync(path.join(__dirname, '../background/background.js'), 'utf8');
      new Function(bgCode)();

      env.chrome.runtime.onMessage.dispatch({ type: 'SPONSOR_BLOCKED', count: 1 });
      env.chrome.runtime.onMessage.dispatch({ type: 'AD_BLOCKED', count: 1 });
      await new Promise(r => setTimeout(r, 30));

      const local = await env.chrome.storage.local.get(['sponsorBlockCount', 'adblockCount']);
      assert.strictEqual(local.sponsorBlockCount, undefined, 'sponsorBlockCount must not be persisted');
      assert.strictEqual(local.adblockCount, undefined, 'adblockCount must not be persisted');
    });
  });

  describe('11. Robustness, Coexistence & Edge Case Fixes', () => {
    test('category filtering: segments with disabled categories are neither skipped nor marked', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      // User only enables 'sponsor', but NOT 'selfpromo'
      api.settings.sponsorBlockCategories = ['sponsor'];
      api.setSegments([
        { id: 'promo-1', start: 30, end: 60, category: 'selfpromo', actionType: 'skip' },
        { id: 'spon-1', start: 100, end: 140, category: 'sponsor', actionType: 'skip' }
      ]);

      api.renderMarkers();
      const container = progressBar.querySelector('.cineglow-sponsor-markers');
      assert.ok(container);
      const markers = container.querySelectorAll('.cineglow-sponsor-marker');
      assert.strictEqual(markers.length, 1, 'Only enabled category (sponsor) should have markers rendered');
      assert.strictEqual(markers[0].dataset.category, 'sponsor');

      // Playhead enters selfpromo segment at 35s
      video.currentTime = 35.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 35.0, 'Disabled category (selfpromo) must NOT be skipped');

      // Playhead enters sponsor segment at 105s
      video.currentTime = 105.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 140.0, 'Enabled category (sponsor) MUST be skipped');
    });

    test('ad playback isolation: does not seek or alter playback while in-stream ad is showing', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'spon-ad-1', start: 30, end: 60, category: 'sponsor', actionType: 'skip' }
      ]);

      // YouTube player enters ad-showing state
      player.classList.add('ad-showing');
      assert.strictEqual(api.isAdActive(), true);

      video.currentTime = 35.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 35.0, 'Must NOT jump while in-stream ad is playing');

      // Ad ends
      player.classList.remove('ad-showing');
      assert.strictEqual(api.isAdActive(), false);

      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 60.0, 'Jumps once ad is no longer active');
    });

    test('consecutive adjacent segments in fast-forward mode transition cleanly and update notices', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'segA', start: 10, end: 30, category: 'sponsor', actionType: 'skip' },
        { id: 'segB', start: 30, end: 50, category: 'selfpromo', actionType: 'skip' }
      ]);

      // Enter segA
      video.currentTime = 15.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0);
      let notice = player.querySelector('.cineglow-sponsor-notice');
      assert.ok((notice.getAttribute('data-notice-text') || notice.textContent || '').includes('Fast-forwarding Sponsor'));

      // Advance directly to segB at 35.0s
      video.currentTime = 35.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0);
      notice = player.querySelector('.cineglow-sponsor-notice');
      assert.ok((notice.getAttribute('data-notice-text') || notice.textContent || '').includes('Fast-forwarding Self-Promo'), 'HUD notice must update to next segment');

      // Exit segB at 51.0s
      video.currentTime = 51.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 1.0, 'Rate restored after exiting last segment');
    });

    test('mode change mid-fastforward immediately restores speed and audio', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'ff-switch', start: 20, end: 60, category: 'sponsor' }
      ]);

      video.currentTime = 25.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0);
      assert.strictEqual(video.muted, true);

      // User changes mode in popup to 'skip'
      env.chrome.storage.onChanged._listeners.forEach(fn => fn({
        sponsorBlockMode: { newValue: 'skip' }
      }, 'sync'));

      assert.strictEqual(video.playbackRate, 1.0, 'Playback rate must restore immediately when mode changed from fastforward');
      assert.strictEqual(video.muted, false, 'Audio must unmute immediately');
    });

    test('false-positive chapter discrimination: rejects "Tennis Partner" and "Not Sponsored"', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.strictEqual(api.isSponsorTitle('Tennis Partner Drills'), false, 'Non-commercial partner title must NOT be a sponsor');
      assert.strictEqual(api.isSponsorTitle('Interview with Business Partner'), false);
      assert.strictEqual(api.isSponsorTitle('Not Sponsored Today'), false, 'Negated sponsor title must NOT be a sponsor');
      assert.strictEqual(api.isSponsorTitle('No Sponsors This Week'), false);

      assert.strictEqual(api.isSponsorTitle('Official Partner: NordVPN'), true);
      assert.strictEqual(api.isSponsorTitle('Brand Partner Shoutout'), true);
      assert.strictEqual(api.isSponsorTitle('Sponsor: Squarespace'), true);
      assert.strictEqual(api.isSponsorTitle('Sponsored Segment'), true);
      assert.strictEqual(api.isSponsorTitle('Paid Promotion'), true);
    });

    test('enterprise policy block from background worker aborts fallback direct fetch', async () => {
      let directFetchAttempted = false;
      globalThis.fetch = async () => {
        directFetchAttempted = true;
        return { ok: true, json: async () => [] };
      };

      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          sendResponse({ success: false, error: 'Blocked by enterprise policy' });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const segs = await api.fetchSegments('sponsorTest123');
      assert.strictEqual(directFetchAttempted, false, 'Fallback direct fetch must NOT be attempted when blocked by enterprise policy');
      assert.strictEqual(api.isThirdPartyDisabled(), true);
      assert.deepStrictEqual(segs, []);
    });

    test('paused video does not auto-skip', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'pause-test', start: 50, end: 80, category: 'sponsor' }
      ]);

      video.paused = true;
      video.currentTime = 55.0;
      api.checkSegmentState();

      assert.strictEqual(video.currentTime, 55.0, 'Must NOT jump while video is paused');
    });

    test('live streams with Infinity duration do not render timeline markers', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      video.duration = Infinity;
      api.setSegments([
        { id: 'live-seg', start: 10, end: 40, category: 'sponsor' }
      ]);

      api.renderMarkers();
      const container = progressBar.querySelector('.cineglow-sponsor-markers');
      assert.strictEqual(container, null, 'Markers must not be rendered when video duration is Infinity');
    });

    test('context invalidation tears down intervals and listeners cleanly', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      assert.strictEqual(api.isContextValid(), true);

      // Simulate context invalidation
      delete globalThis.chrome.runtime.id;
      assert.strictEqual(api.isContextValid(), false);

      // Calling checkSegmentState should tear down without error
      api.checkSegmentState();
      assert.strictEqual(api.isKilled(), true, 'Must automatically trigger teardown on invalid context');
    });

    test('AURA_DEFAULTS excludes removed adblockCount and sponsorBlockCount telemetry keys', () => {
      const defaults = loadDefaults();
      assert.strictEqual('adblockCount' in defaults, false);
      assert.strictEqual('sponsorBlockCount' in defaults, false);
    });
  });

  describe('12. Remediation Verification (FP-2.1, FP-2.2, FP-2.3, FP-2.4)', () => {
    test('FP-2.1: rejects bare keywords and exclusions (chess, sports, unboxings, patreon Q&A)', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;

      // Bare words must be rejected
      assert.strictEqual(api.isSponsorTitle('Promotion'), false, 'Bare "Promotion" must not match');
      assert.strictEqual(api.isSponsorTitle('Merchandise'), false, 'Bare "Merchandise" must not match');
      assert.strictEqual(api.isSponsorTitle('Partners'), false, 'Bare "Partners" must not match');
      assert.strictEqual(api.isSponsorTitle('Patreon'), false, 'Bare "Patreon" must not match');

      // Exclusions must be rejected
      assert.strictEqual(api.isSponsorTitle('Pawn Promotion'), false, 'Chess "Pawn Promotion" must be rejected');
      assert.strictEqual(api.isSponsorTitle('Endgame Tactics: Pawn Promotion'), false, 'Chess pawn promotion must be rejected');
      assert.strictEqual(api.isSponsorTitle('Sports Promotion'), false, 'Sports promotion must be rejected');
      assert.strictEqual(api.isSponsorTitle('Premier League Promotion Race'), false, 'League promotion must be rejected');
      assert.strictEqual(api.isSponsorTitle('Unboxing Mystery Box'), false, 'Unboxings must be rejected');
      assert.strictEqual(api.isSponsorTitle('Merch Unboxing'), false, 'Merch unboxing must be rejected');
      assert.strictEqual(api.isSponsorTitle('Patreon Q&A'), false, 'Patreon Q&A must be rejected');
      assert.strictEqual(api.isSponsorTitle('Patreon Q&A Session with Fans'), false, 'Patreon Q&A must be rejected');

      // Compound qualifiers must match
      assert.strictEqual(api.isSponsorTitle('Brand Partner: Acme Corp'), true, 'Compound brand partner must match');
      assert.strictEqual(api.isSponsorTitle('Channel Promo & Updates'), true, 'Compound channel promo must match');
      assert.strictEqual(api.isSponsorTitle('Merch Plug'), true, 'Compound merch plug must match');
      assert.strictEqual(api.isSponsorTitle('Patreon Shoutout'), true, 'Compound patreon shoutout must match');
      assert.strictEqual(api.isSponsorTitle('Support us on Patreon!'), true, 'Compound support us on patreon must match');
      assert.strictEqual(api.isSponsorTitle('Paid Promotion: NordVPN'), true, 'Paid promotion must match');
    });

    test('FP-2.2: calculates chapter fallback end from subsequent chapter start and clamps final chapter', async () => {
      // 1. getChapters API with missing end_time / duration
      player.getChapters = () => [
        { title: 'Intro', time: 0 },
        { title: 'Brand Partner: Acme', time: 30 }, // No end_time: should fallback to next chapter start (85)
        { title: 'Deep Dive Tutorial', time: 85 },
        { title: 'Channel Promo', time: 200 } // Final chapter: clamps to Math.min(start + 20, video.duration) = 220
      ];

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      const chs = api.detectChaptersFromDOM();

      assert.strictEqual(chs.length, 2, 'Must detect the 2 sponsor chapters');
      assert.strictEqual(chs[0].start, 30);
      assert.strictEqual(chs[0].end, 85, 'Fallback end must be derived from subsequent chapter start time (85)');

      assert.strictEqual(chs[1].start, 200);
      assert.strictEqual(chs[1].end, 220, 'Final chapter fallback must clamp to Math.min(start + 20, duration)');
    });

    test('FP-2.2: macro markers without duration calculate end from subsequent chapter', async () => {
      const container = new MockElement('div', { id: 'macro-markers' });
      const item1 = new MockElement('ytd-macro-markers-list-item-renderer');
      const title1 = new MockElement('div', { id: 'title' });
      title1.textContent = 'Brand Partner: TechCorp';
      const time1 = new MockElement('div', { id: 'time' });
      time1.textContent = '1:15'; // 75 seconds
      item1.appendChild(title1);
      item1.appendChild(time1);

      const item2 = new MockElement('ytd-macro-markers-list-item-renderer');
      const title2 = new MockElement('div', { id: 'title' });
      title2.textContent = 'Gameplay Walkthrough';
      const time2 = new MockElement('div', { id: 'time' });
      time2.textContent = '2:40'; // 160 seconds
      item2.appendChild(title2);
      item2.appendChild(time2);

      container.appendChild(item1);
      container.appendChild(item2);
      player.appendChild(container);

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      const chs = api.detectChaptersFromDOM();

      const macroSeg = chs.find(c => c.id.startsWith('chapter_macro_75'));
      assert.ok(macroSeg, 'Must detect macro marker chapter');
      assert.strictEqual(macroSeg.start, 75);
      assert.strictEqual(macroSeg.end, 160, 'End must be calculated from next chapter start (160s)');
    });

    test('FP-2.3: video seeked event auto-registers unskippedSegments preventing scrubbing lockout', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      const testSeg = { id: 'sponsor-scrub-1', start: 50, end: 90, category: 'sponsor', actionType: 'skip' };
      api.setSegments([testSeg]);

      // Manually scrub directly inside the sponsor segment
      video.currentTime = 65;
      video.seeking = false;
      video.dispatchEvent(new Event('seeked'));

      // Verify seg.id is registered in unskippedSegments
      const unskipped = api.getUnskippedSegments();
      assert.ok(unskipped.has('sponsor-scrub-1'), 'Scrubbed segment must be registered in unskippedSegments');

      // Now checkSegmentState() should NOT jump currentTime forward to 90
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 65, 'Playback head must remain at user scrub target (65s), not skipped to 90s');
    });

    test('FP-2.4: live streams and premieres bypass checkSegmentState to prevent 16x buffer stalling', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'live-seg-1', start: 10, end: 50, category: 'sponsor', actionType: 'skip' }
      ]);

      // 1. Video with non-finite duration (e.g. Infinity for live streams)
      video.currentTime = 25;
      video.duration = Infinity;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 1.0, 'Must not accelerate playback rate on live stream (duration=Infinity)');

      // 2. Document with .ytp-live badge present
      video.duration = 600;
      const liveBadge = new MockElement('div', { class: 'ytp-live-badge' });
      player.appendChild(liveBadge);
      env.elements.set('.ytp-live, .ytp-live-badge', liveBadge);

      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 1.0, 'Must not accelerate playback rate when live badge element is present');
    });

    test('FP-2.5: deduplicates intersecting chapter segments with SponsorBlock segments beyond 5s start delta', async () => {
      // API segment: [60, 150]. Chapter segment: [75, 150] (start delta 15s > 5s, but fully inside [60, 150])
      player.getChapters = () => [
        { title: 'Sponsor Segment', time: 75, end_time: 150 }
      ];

      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          sendResponse({
            success: true,
            segments: [
              { UUID: 'sb-intersect', segment: [60, 150], category: 'sponsor' }
            ]
          });
        }
      });

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));

      const api = globalThis.window.CineGlowSponsorBlock;
      const segs = api.getSegments();
      assert.strictEqual(segs.length, 1, 'Should deduplicate intersecting chapter segment to exactly 1 segment');
      assert.strictEqual(segs[0].start, 60);
      assert.strictEqual(segs[0].end, 150);
    });
  });

  describe('13. Opening Intro Segments, Hidden Live Badges & Cross-Script Coexistence', () => {
    test('ignores hidden static .ytp-live-badge inside VOD .ytp-time-display in skip and fastforward modes', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const timeDisplay = new MockElement('div', { class: 'ytp-time-display notranslate' });
      const hiddenBadge = new MockElement('button', { class: 'ytp-live-badge ytp-button', disabled: 'true' });
      hiddenBadge.style.display = 'none';
      hiddenBadge.getBoundingClientRect = () => ({ top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 });
      hiddenBadge.getClientRects = () => [];
      timeDisplay.appendChild(hiddenBadge);
      player.appendChild(timeDisplay);
      env.elements.set('.ytp-live, .ytp-live-badge', hiddenBadge);

      const api = globalThis.window.CineGlowSponsorBlock;
      api.setSegments([
        { id: 'open-sponsor-1', start: 0, end: 4.94, category: 'sponsor', actionType: 'skip' }
      ]);

      // Skip mode should still trigger despite hidden .ytp-live-badge in VOD player
      video.currentTime = 0.0;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 4.94, 'Hidden VOD .ytp-live-badge must not block opening auto-skip');

      // Fast-forward mode should also trigger on another segment
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'mid-sponsor-2', start: 20, end: 35, category: 'sponsor', actionType: 'skip' }
      ]);
      video.currentTime = 22.0;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0, 'Hidden VOD .ytp-live-badge must not block fast-forward');
      assert.strictEqual(video.muted, true);
    });

    test('opening [0, 4.94] segment survives startup seeked at t=0 and triggers immediately on play/playing', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      video.paused = true;
      video.currentTime = 0.0;
      api.setSegments([
        { id: 'open-0', start: 0, end: 4.94, category: 'sponsor', actionType: 'skip' },
        { id: 'adjacent-1', start: 4.94, end: 15.0, category: 'selfpromo', actionType: 'skip' }
      ]);

      // YouTube fires initial startup/ad-exit seeked at t=0.05 while initializing playback
      video.currentTime = 0.05;
      video.seeking = false;
      video.dispatchEvent(new Event('seeked'));

      assert.strictEqual(api.getUnskippedSegments().has('open-0'), false, 'Startup seeked at t=0 must NOT lock out opening sponsor');

      // Playback starts -> play/playing triggers immediate skip without waiting 4.94s
      video.paused = false;
      video.dispatchEvent(new Event('playing'));

      assert.strictEqual(video.currentTime, 4.94, 'Must immediately auto-skip opening segment on playing event');

      // Async Chrome seeked completion at 4.94 must NOT poison adjacent segment starting at 4.94
      video.dispatchEvent(new Event('seeked'));
      assert.strictEqual(api.getUnskippedSegments().has('adjacent-1'), false, 'Programmatic skip completion at boundary must not lock adjacent segment');
      assert.strictEqual(video.currentTime, 15.0, 'Adjacent segment after 4.94 skips cleanly too');
    });

    test('opening [0, 4.94] fast-forward engages on playing and resists rate resets during sponsor', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      video.paused = true;
      video.muted = false;
      video.playbackRate = 1.0;
      video.currentTime = 0.0;
      api.setSegments([
        { id: 'open-ff', start: 0, end: 4.94, category: 'sponsor', actionType: 'skip' }
      ]);

      video.paused = false;
      video.dispatchEvent(new Event('playing'));
      assert.strictEqual(video.playbackRate, 16.0, 'Fast-forward must engage at 16x immediately when opening sponsor starts playing');
      assert.strictEqual(video.muted, true);
      assert.strictEqual(video.getAttribute('data-cineglow-sponsor-ff'), 'true');

      // Simulated YouTube ABR/player rate reset to 1.0x during the sponsor segment
      video.playbackRate = 1.0;
      video.dispatchEvent(new Event('ratechange'));
      assert.strictEqual(video.playbackRate, 16.0, 'Fast-forward must re-assert 16x if rate is externally reset mid-sponsor');

      // Exiting sponsor segment cleans up 16x speed, audio, and attribute
      video.currentTime = 5.2;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 1.0);
      assert.strictEqual(video.muted, false);
      assert.strictEqual(video.getAttribute('data-cineglow-sponsor-ff'), null);
    });

    test('manual timeline scrub into opening [0, 4.94] still respects user intent and stops fast-forward', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'open-scrub', start: 0, end: 4.94, category: 'sponsor', actionType: 'skip' }
      ]);

      video.currentTime = 0.5;
      api.checkSegmentState();
      assert.strictEqual(video.playbackRate, 16.0);

      // User explicitly scrubs timeline back into [0, 4.94] via progress bar pointerdown
      progressBar.dispatchEvent(new Event('pointerdown'));
      video.currentTime = 0.2;
      video.dispatchEvent(new Event('seeked'));
      assert.strictEqual(api.getUnskippedSegments().has('open-scrub'), true, 'Pointer scrub on progress bar into [0, 4.94] must register unskipped segment');
      assert.strictEqual(video.playbackRate, 1.0, 'Manual pointer scrub exits fast-forward so user can watch intro');
    });

    test('seeking back into [0, 4.94] after passing segment end registers unskipped segment even without pointer event', async () => {
      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 15));

      const api = globalThis.window.CineGlowSponsorBlock;
      api.settings.sponsorBlockMode = 'fastforward';
      api.setSegments([
        { id: 'open-backtrack', start: 0, end: 4.94, category: 'sponsor', actionType: 'skip' }
      ]);

      // Advance past opening segment first
      video.currentTime = 12.0;
      api.checkSegmentState();

      // Seek back near start after already watching past 4.94s
      video.currentTime = 0.4;
      video.dispatchEvent(new Event('seeked'));
      assert.strictEqual(api.getUnskippedSegments().has('open-backtrack'), true, 'Backtrack into [0, 4.94] after passing end must register unskipped segment');
      assert.strictEqual(video.playbackRate, 1.0);
    });

    test('Batch 2: transient API failure is not permanently cached, home/watch resets tracking, and A-B loop suppresses ping-pong', async () => {
      let retryVidCalls = 0;
      env.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message.type === 'FETCH_SPONSOR_BLOCK') {
          if (message.videoId === 'retryVid123') {
            retryVidCalls++;
            if (retryVidCalls === 1) {
              sendResponse({ success: false, status: 503 });
              return;
            }
          }
          sendResponse({
            success: true,
            segments: [{ UUID: 'recovered-1', segment: [15, 25], category: 'sponsor', actionType: 'skip' }]
          });
        }
      });
      let direct = 0;
      globalThis.fetch = async () => { direct++; return new Response(null, { status: 503 }); };

      loadSponsorSkip();
      await new Promise(r => setTimeout(r, 20));
      const api = globalThis.window.CineGlowSponsorBlock;

      // Transient 503 must NOT cache empty array forever
      const firstTry = await api.fetchSegments('retryVid123');
      assert.equal(direct, 0);
      assert.deepStrictEqual(firstTry, []);
      const secondTry = await api.fetchSegments('retryVid123');
      assert.strictEqual(secondTry.length, 1, 'Transient 503 failure must not populate segmentCache with []');
      assert.strictEqual(secondTry[0].id, 'recovered-1');

      // Watch A -> Home (null) -> Watch A resets tracking so opening [0, 5] at t=0.3 is not treated as backtrack
      api.setSegments([
        { id: 'home-return-open', start: 0, end: 5, category: 'sponsor', actionType: 'skip' }
      ]);
      video.paused = false;
      video.currentTime = 12;
      api.checkSegmentState();

      env.window.location.href = 'https://www.youtube.com/';
      env.window.location.pathname = '/';
      env.window.location.search = '';
      if (globalThis.window.CineGlowPlayer) globalThis.window.CineGlowPlayer.videoId = null;
      api.checkSegmentState();

      env.window.location.href = 'https://www.youtube.com/watch?v=sponsorTest123';
      env.window.location.pathname = '/watch';
      env.window.location.search = '?v=sponsorTest123';
      if (globalThis.window.CineGlowPlayer) globalThis.window.CineGlowPlayer.videoId = 'sponsorTest123';
      video.currentTime = 0.3;
      video.dispatchEvent(new Event('seeked'));
      assert.strictEqual(api.getUnskippedSegments().has('home-return-open'), false, 'Returning from Home to same video must reset maxObservedPlaybackTime');

      // Hyphenated Non-Sponsored exclusion check
      assert.strictEqual(api.isSponsorTitle('Non-Sponsored Segment'), false);

      // Coexistence with active A-B Loop: overlapping segment & A-B loop rewind must NOT conflict
      let abPointA = 10;
      let abPointB = 30;
      let abLooping = true;
      globalThis.window.CineGlowABLoop = {
        getState: () => ({ pointA: abPointA, pointB: abPointB, isLooping: abLooping })
      };

      api.setSegments([
        { id: 'overlap-seg', start: 15, end: 25, category: 'sponsor', actionType: 'skip' }
      ]);
      video.paused = false;
      video.currentTime = 18;
      api.checkSegmentState();
      assert.strictEqual(video.currentTime, 18, 'SponsorBlock must yield while overlapping A-B Loop is active');

      // Explicit A-B loop jump marker into segment must NOT mark segment as manually unskipped
      abLooping = false;
      globalThis.window.CineGlowAbLoopSeekTarget = { target: 16, expiresAt: Date.now() + 1500 };
      video.currentTime = 16;
      video.dispatchEvent(new Event('seeked'));
      assert.strictEqual(api.getUnskippedSegments().has('overlap-seg'), false);
    });
  });
});
