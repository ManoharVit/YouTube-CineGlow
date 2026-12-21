// test/recording-and-media.test.js
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupMockEnvironment, MockElement, MockVideoElement } = require('./helpers/mock-dom');

describe('Media Recording & Codec Selection Pipeline', () => {
  let env;
  let originalWindow;
  let originalDocument;
  let originalChrome;
  let originalMediaRecorder;

  beforeEach(() => {
    env = setupMockEnvironment('https://www.youtube.com/watch?v=recTest123');
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalChrome = globalThis.chrome;
    originalMediaRecorder = globalThis.MediaRecorder;

    globalThis.window = env.window;
    globalThis.document = env.document;
    globalThis.chrome = env.chrome;
    if (!globalThis.requestAnimationFrame) {
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16);
    }
    if (!globalThis.cancelAnimationFrame) {
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
    }

    // Set up mock MediaRecorder constructor
    globalThis.MediaRecorder = class MockMediaRecorder extends EventTarget {
      constructor(stream, options = {}) {
        super();
        this.stream = stream;
        this.mimeType = options.mimeType || 'video/webm';
        this.state = 'inactive';
        this.ondataavailable = null;
        this.onstop = null;
      }
      start(_timeslice) {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        if (this.onstop) this.onstop();
      }
      static isTypeSupported(_type) {
        return false;
      }
    };
    globalThis.window.MediaRecorder = globalThis.MediaRecorder;
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.chrome = originalChrome;
    globalThis.MediaRecorder = originalMediaRecorder;
  });

  function loadRecorder() {
    const code = fs.readFileSync(path.join(__dirname, '../content/record-button.js'), 'utf8');
    const fn = new Function(code);
    fn();
    return globalThis.window.CineGlowRecorder;
  }

  test('FORMAT_CONFIGS defines valid configurations for mp4, mkv, and webm', () => {
    const recorder = loadRecorder();
    const configs = recorder.FORMAT_CONFIGS;

    assert.ok(configs.mp4, 'mp4 configuration must exist');
    assert.strictEqual(configs.mp4.ext, 'mp4');
    assert.strictEqual(configs.mp4.badge, 'MP4');

    assert.ok(configs.mkv, 'mkv configuration must exist');
    assert.strictEqual(configs.mkv.ext, 'mkv');
    assert.strictEqual(configs.mkv.badge, 'MKV');

    assert.ok(configs.webm, 'webm configuration must exist');
    assert.strictEqual(configs.webm.ext, 'webm');
    assert.strictEqual(configs.webm.badge, 'WEBM');
  });

  test('selects preferred AVC1 + AAC MIME type when mp4 is requested and supported', () => {
    const supported = new Set(['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']);
    globalThis.MediaRecorder.isTypeSupported = (t) => supported.has(t);

    const recorder = loadRecorder();
    const selected = recorder.selectMimeType('mp4');
    assert.strictEqual(selected, 'video/mp4;codecs=avc1,mp4a.40.2');
  });

  test('falls back gracefully to webm when browser does not support mp4 recording', () => {
    const supported = new Set(['video/webm;codecs=vp9,opus', 'video/webm']);
    globalThis.MediaRecorder.isTypeSupported = (t) => supported.has(t);

    const recorder = loadRecorder();
    const selected = recorder.selectMimeType('mp4');
    assert.strictEqual(selected, 'video/webm;codecs=vp9,opus');
  });

  test('selects Matroska AVC1 or VP9/Opus for MKV recordings', () => {
    const supported = new Set(['video/x-matroska;codecs=avc1', 'video/webm;codecs=vp9,opus']);
    globalThis.MediaRecorder.isTypeSupported = (t) => supported.has(t);

    const recorder = loadRecorder();
    const selected = recorder.selectMimeType('mkv');
    assert.strictEqual(selected, 'video/x-matroska;codecs=avc1');
  });

  test('defaults to plain video/webm when no specialized codecs are supported', () => {
    globalThis.MediaRecorder.isTypeSupported = () => false;

    const recorder = loadRecorder();
    const selected = recorder.selectMimeType('webm');
    assert.strictEqual(selected, 'video/webm');
  });

  test('deriveContainerExtension derives extension from container type and requested format', () => {
    const recorder = loadRecorder();

    // Actual MP4 mime overrides whatever was requested
    assert.strictEqual(recorder.deriveContainerExtension('video/mp4;codecs=avc1,mp4a.40.2', 'mp4'), 'mp4');
    assert.strictEqual(recorder.deriveContainerExtension('video/mp4', 'webm'), 'mp4');

    // Matroska container
    assert.strictEqual(recorder.deriveContainerExtension('video/x-matroska;codecs=avc1', 'mkv'), 'mkv');

    // MKV requested with WebM fallback (EBML DocType rewrite)
    assert.strictEqual(recorder.deriveContainerExtension('video/webm;codecs=vp9,opus', 'mkv'), 'mkv');

    // WebM requested
    assert.strictEqual(recorder.deriveContainerExtension('video/webm;codecs=vp9,opus', 'webm'), 'webm');

    // MP4 requested but fell back to WebM
    assert.strictEqual(recorder.deriveContainerExtension('video/webm;codecs=vp9,opus', 'mp4'), 'webm');
  });

  test('generates clean recording download filenames using production sanitizer', () => {
    const recorder = loadRecorder();
    const rawTitle = 'Lo-Fi Chill Beats / 24/7 Stream | Relax & Study! - YouTube';
    const cleanTitle = recorder.sanitizeRecordingTitle(rawTitle);
    const durationSec = 45;
    const ext = 'mkv';

    assert.strictEqual(cleanTitle, 'Lo-Fi Chill Beats  247 Stream  Relax & Study!');
    assert.ok(!cleanTitle.includes('/'), 'Title must not contain illegal slashes');
    assert.ok(!cleanTitle.includes('|'), 'Title must not contain pipe symbols');
    assert.ok(!cleanTitle.endsWith('- YouTube'), 'Title must strip - YouTube suffix');

    const filename = recorder.getRecordingFilename(rawTitle, durationSec, ext);
    assert.strictEqual(filename, 'Recording_Lo-Fi Chill Beats  247 Stream  Relax & Study!_45s.mkv');

    // Title consisting only of stripped or illegal characters falls back to 'YouTube'
    assert.strictEqual(recorder.sanitizeRecordingTitle(' - YouTube'), 'YouTube');
    assert.strictEqual(recorder.sanitizeRecordingTitle('///:::***???'), 'YouTube');
    assert.strictEqual(recorder.sanitizeRecordingTitle(''), 'YouTube');
    assert.strictEqual(recorder.getRecordingFilename(' - YouTube', 10, 'mp4'), 'Recording_YouTube_10s.mp4');
  });

  test('MediaRecorder constructor fallback to default options updates activeRecordedMimeType and derives correct webm extension', () => {
    const recorder = loadRecorder();

    // Mock MediaRecorder constructor throwing on specialized MIME options
    const originalMR = globalThis.MediaRecorder;
    class ThrowingMediaRecorder extends EventTarget {
      constructor(stream, options) {
        super();
        if (options && options.mimeType) {
          throw new Error('NotSupportedError: MIME type not supported');
        }
        this.stream = stream;
        this.mimeType = 'video/webm;codecs=vp8,opus';
        this.state = 'recording';
      }
      start() {}
      stop() {}
      static isTypeSupported() { return true; }
    }
    globalThis.MediaRecorder = ThrowingMediaRecorder;
    globalThis.window.MediaRecorder = ThrowingMediaRecorder;

    try {
      const mockVideo = new MockVideoElement();
      mockVideo.videoWidth = 1280;
      mockVideo.videoHeight = 720;

      recorder.setCurrentFormat('mp4');
      recorder.startRecording(mockVideo);

      // Verify activeRecordedMimeType was updated from mediaRecorder.mimeType fallback
      assert.strictEqual(recorder.getActiveRecordedMimeType(), 'video/webm;codecs=vp8,opus');

      // Verify deriveContainerExtension derives 'webm', NOT 'mp4'
      const ext = recorder.deriveContainerExtension(recorder.getActiveRecordedMimeType(), recorder.getActiveRecordingFormat());
      assert.strictEqual(ext, 'webm', 'Must derive webm extension when constructor fell back to default WebM');
    } finally {
      recorder.stopRecording();
      globalThis.MediaRecorder = originalMR;
      globalThis.window.MediaRecorder = originalMR;
    }
  });

  test('recording finalization preserves actual container and extension even when user preference changes mid-recording (remedy for Finding 6)', async () => {
    const recorder = loadRecorder();
    globalThis.document.title = 'Epic Video - YouTube';

    // Track downloaded files
    const downloadedFiles = [];
    const origAppendChild = globalThis.document.body.appendChild.bind(globalThis.document.body);
    globalThis.document.body.appendChild = (child) => {
      origAppendChild(child);
      if (child.tagName === 'A' && child.download) {
        downloadedFiles.push({
          download: child.download,
          href: child.href
        });
      }
      return child;
    };

    // 1. Simulate starting an MP4 recording
    recorder.setActiveRecordingFormat('mp4');
    recorder.setActiveRecordedMimeType('video/mp4;codecs=avc1,mp4a.40.2');
    recorder.setRecordingStartTime(Date.now() - 5000); // 5s ago
    recorder.setRecordedChunks([new Blob(['mock-mp4-data'], { type: 'video/mp4' })]);

    // 2. Mid-recording, user switches preference to 'webm' via popup
    recorder.setCurrentFormat('webm');

    // 3. Finalize recording
    await recorder.finalizeRecording();

    assert.strictEqual(downloadedFiles.length, 1, 'Should trigger download link');
    const dl = downloadedFiles[0];
    assert.ok(dl.download.endsWith('.mp4'), `Download filename must end in .mp4, got: ${dl.download}`);
    assert.strictEqual(dl.download, 'Recording_Epic Video_5s.mp4');

    // 4. Test MKV recording whose preference is switched to 'mp4' mid-recording
    downloadedFiles.length = 0;
    recorder.setActiveRecordingFormat('mkv');
    recorder.setActiveRecordedMimeType('video/webm;codecs=vp9,opus');
    recorder.setRecordingStartTime(Date.now() - 10000); // 10s ago
    recorder.setRecordedChunks([new Blob(['mock-webm-chunks'], { type: 'video/webm' })]);

    recorder.setCurrentFormat('mp4'); // changed mid-recording

    await recorder.finalizeRecording();

    assert.strictEqual(downloadedFiles.length, 1);
    const dlMkv = downloadedFiles[0];
    assert.ok(dlMkv.download.endsWith('.mkv'), `Download filename must end in .mkv, got: ${dlMkv.download}`);
    assert.strictEqual(dlMkv.download, 'Recording_Epic Video_10s.mkv');

    // Allow revokeObjectURL timeouts to settle cleanly
    await new Promise(r => setTimeout(r, 1050));
  });

  test('updateHUD mounts isolated Shadow DOM with complete styling, host positioning, blinking dot, and separated badge tag', () => {
    const player = new MockElement('div', { id: 'movie_player' });
    env.elements.set('#movie_player', player);
    env.elements.set('movie_player', player);
    env.document.body.appendChild(player);

    const recorder = loadRecorder();

    recorder.setCurrentFormat('mkv');
    recorder.setCurrentFps(30);

    // Call updateHUD for 12 seconds elapsed
    recorder.updateHUD(12);

    const hudHost = recorder.getHUDHost();
    assert.ok(hudHost, 'hudHost must be created and appended');
    assert.strictEqual(hudHost.id, 'cineglow-hud-host');
    assert.strictEqual(hudHost.style.position, 'absolute');
    assert.strictEqual(hudHost.style.top, '18px');
    assert.strictEqual(hudHost.style.right, '22px');
    assert.strictEqual(hudHost.style.zIndex, '70');

    // Shadow DOM style verification
    const shadowRoot = hudHost.shadowRoot;
    assert.ok(shadowRoot, 'hudHost must have Shadow DOM attached');
    const styleEl = shadowRoot.children.find(c => c.tagName === 'STYLE');
    assert.ok(styleEl, 'Shadow DOM must contain encapsulated <style> tag');
    assert.ok(styleEl.textContent.includes('.cineglow-rec-hud'), 'Style must define .cineglow-rec-hud');
    assert.ok(styleEl.textContent.includes('.cineglow-rec-dot'), 'Style must define .cineglow-rec-dot');
    assert.ok(styleEl.textContent.includes('cineglow-rec-blink'), 'Style must define blinking animation');
    assert.ok(styleEl.textContent.includes('.cineglow-rec-badge-tag'), 'Style must define .cineglow-rec-badge-tag');

    // HUD Element structure verification
    const hudEl = recorder.getHUDElement();
    assert.ok(hudEl, 'hudEl must be mounted inside shadow root');
    assert.strictEqual(hudEl.className, 'cineglow-rec-hud');
    assert.strictEqual(hudEl.style.display, 'inline-flex');
    assert.strictEqual(hudEl.style.gap, '8px');

    const dot = hudEl.children.find(c => c.className === 'cineglow-rec-dot');
    assert.ok(dot, 'Recording dot must exist');
    assert.strictEqual(dot.style.background, '#ef4444');
    assert.strictEqual(dot.style.width, '9px');
    assert.strictEqual(dot.style.height, '9px');

    const recText = hudEl.children.find(c => c.className === 'cineglow-rec-hud-text');
    assert.ok(recText, 'REC timer text element must exist');
    assert.strictEqual(recText.textContent, 'REC 0:12');

    const tag = hudEl.children.find(c => c.className === 'cineglow-rec-badge-tag');
    assert.ok(tag, 'Format and FPS badge tag must exist');
    assert.ok(tag.textContent.startsWith('MKV • 30 FPS'), `Badge tag text must include MKV • 30 FPS, got: ${tag.textContent}`);
    assert.strictEqual(tag.style.marginLeft, '4px', 'Badge tag must have 4px margin separation from timer text');

    // Clean up
    recorder.hideHUD();
    assert.strictEqual(recorder.getHUDElement(), null);
    assert.strictEqual(recorder.getHUDHost(), null);
  });

  test('prefers Web Audio tap when video is owned by audio-processor so recording is never silent', () => {
    const recorder = loadRecorder();
    const tapTrack = { kind: 'audio', stopCalled: false, stop() { this.stopCalled = true; } };
    const silentCaptureTrack = { kind: 'audio', stopCalled: false, stop() { this.stopCalled = true; } };
    const mockDest = { stream: { getAudioTracks: () => [tapTrack], getTracks: () => [tapTrack] } };
    let registeredTap = false;
    let unregisteredTap = false;

    globalThis.window.CineGlowAudioCtx = {
      state: 'running',
      resume: async () => {},
      createMediaStreamDestination: () => mockDest
    };
    globalThis.window.CineGlowAudioGetVideoSource = () => ({ connected: true });
    globalThis.window.CineGlowAudioRegisterTap = (dest) => {
      registeredTap = dest === mockDest;
      return () => { unregisteredTap = true; };
    };

    const mockVideo = new MockVideoElement();
    mockVideo.videoWidth = 1280;
    mockVideo.videoHeight = 720;
    mockVideo.captureStream = () => ({
      getVideoTracks: () => [{ stop: () => {} }],
      getAudioTracks: () => [silentCaptureTrack],
      getTracks: () => [silentCaptureTrack]
    });

    recorder.startRecording(mockVideo);
    assert.strictEqual(registeredTap, true, 'Must tap post-limiter Web Audio output when audio-processor owns video');
    assert.strictEqual(silentCaptureTrack.stopCalled, false, 'Should not even need captureStream silent audio track when Web Audio tap succeeds');
    recorder.stopRecording();
    assert.strictEqual(unregisteredTap, true, 'Must unregister Web Audio tap on stop');
  });

  test('a native video without a track never taps a previous audio graph', () => {
    const recorder = loadRecorder();
    const video = new MockVideoElement();
    let taps = 0;
    window.CineGlowAudioGetVideoSource = () => undefined;
    window.CineGlowAudioCtx = { createMediaStreamDestination() { taps++; } };
    video.captureStream = () => ({ getVideoTracks: () => [], getAudioTracks: () => [] });
    recorder.startRecording(video);
    recorder.stopRecording();
    assert.equal(taps, 0);
  });

  test('cleans up streams and canvas pipeline when mediaRecorder.start() throws', () => {
    const recorder = loadRecorder();
    const player = new MockElement('div', { id: 'movie_player' });
    env.elements.set('#movie_player', player);

    const originalMR = globalThis.MediaRecorder;
    const stoppedTracks = [];
    class StartFailMediaRecorder extends EventTarget {
      constructor(stream) {
        super();
        this.stream = stream;
        this.state = 'inactive';
        this.mimeType = 'video/webm';
      }
      start() {
        throw new Error('InvalidStateError: Track ended');
      }
      stop() {}
      static isTypeSupported() { return true; }
    }
    globalThis.MediaRecorder = StartFailMediaRecorder;
    globalThis.window.MediaRecorder = StartFailMediaRecorder;

    const mockVideo = new MockVideoElement();
    mockVideo.videoWidth = 1280;
    mockVideo.videoHeight = 720;
    mockVideo.captureStream = () => ({
      getVideoTracks: () => [],
      getAudioTracks: () => [{ kind: 'audio', stop() { stoppedTracks.push('audio'); } }],
      getTracks: () => []
    });

    try {
      recorder.startRecording(mockVideo);
      assert.ok(stoppedTracks.includes('audio'), 'Captured tracks must be stopped when mediaRecorder.start() throws');
      const toast = player.querySelector('.cineglow-rec-toast');
      assert.ok(toast && toast.textContent.includes('unavailable'), 'Must surface error toast instead of leaking');
    } finally {
      globalThis.MediaRecorder = originalMR;
      globalThis.window.MediaRecorder = originalMR;
    }
  });

  test('Batch 3: screenshot-button crops active black-bar insets cleanly and restores full resolution when cleared', async () => {
    const video = new MockVideoElement();
    video.readyState = 4;
    video.videoWidth = 1920;
    video.videoHeight = 1080;
    video.currentTime = 12;

    const player = new MockElement('div', { id: 'movie_player' });
    env.elements.set('#movie_player', player);
    globalThis.window.CineGlowPlayer = {
      isWatchPage: true,
      player,
      video,
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    const drawCalls = [];
    const origCreateElement = env.document.createElement.bind(env.document);
    env.document.createElement = (tag) => {
      const el = origCreateElement(tag);
      if (tag === 'canvas') {
        el.getContext = () => ({
          drawImage: (...args) => {
            drawCalls.push({ w: el.width, h: el.height, args });
          }
        });
        el.toBlob = (cb) => cb(new Blob(['png'], { type: 'image/png' }));
      }
      return el;
    };
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:mock-shot';
    URL.revokeObjectURL = () => {};

    try {
      new Function(fs.readFileSync(path.join(__dirname, '../content/screenshot-button.js'), 'utf8'))();
      await new Promise((r) => setTimeout(r, 15));

      const btn = player.querySelector('.cineglow-screenshot-button');
      assert.ok(btn, 'Screenshot button must inject on watch page');

      globalThis.window.CineGlowCrop = { top: 0.125, bottom: 0.125, left: 0, right: 0 };
      btn.click();
      assert.strictEqual(drawCalls.length, 1);
      assert.strictEqual(drawCalls[0].w, 1920);
      assert.strictEqual(drawCalls[0].h, 810);
      assert.deepStrictEqual(drawCalls[0].args.slice(1), [0, 135, 1920, 810, 0, 0, 1920, 810]);

      globalThis.window.CineGlowCrop = null;
      btn.click();
      assert.strictEqual(drawCalls.length, 2);
      assert.strictEqual(drawCalls[1].w, 1920);
      assert.strictEqual(drawCalls[1].h, 1080);
    } finally {
      globalThis.window.CineGlowScreenshotTeardown?.();
      delete globalThis.window.CineGlowCrop;
      URL.createObjectURL = origCreateUrl;
      URL.revokeObjectURL = origRevokeUrl;
    }
  });
});
