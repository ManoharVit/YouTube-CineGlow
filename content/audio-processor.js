(() => {
  'use strict';

  const defaults = (typeof AURA_DEFAULTS !== 'undefined' ? AURA_DEFAULTS : (typeof window !== 'undefined' && window.AURA_DEFAULTS) || (typeof globalThis !== 'undefined' && globalThis.AURA_DEFAULTS)) || {};
  const initialSettings = {
    audioNormalizer: defaults.audioNormalizer || false,
    audioBoost: defaults.audioBoost !== undefined ? defaults.audioBoost : 100,
    bassBoost: defaults.bassBoost || 0,
    vocalBoost: defaults.vocalBoost || 0,
    eq60: defaults.eq60 || 0,
    eq250: defaults.eq250 || 0,
    eq1000: defaults.eq1000 || 0,
    eq4000: defaults.eq4000 || 0,
    eq12000: defaults.eq12000 || 0,
    audioReactive: defaults.audioReactive || false,
    enabled: defaults.enabled ?? true,
    screenXMode: defaults.screenXMode || false
  };
  const settings = { ...initialSettings };
  let preferencesLoaded = false;
  let loadingPreferences = false;
  const changedBeforeLoad = new Set();

  let audioCtx = null;
  let source = null;
  let sourceUsesDsp = false;
  let normalizerGain = null;
  let preCompressorGain = null;
  let compressor = null;
  let makeupGainNode = null;
  let compressedGain = null;
  let bassFilter = null;
  let vocalFilter = null;
  let eqFilter60 = null;
  let eqFilter250 = null;
  let eqFilter1000 = null;
  let eqFilter4000 = null;
  let eqFilter12000 = null;
  let gainNode = null;
  let limiterNode = null;
  let analyser = null;
  let dataArray = null;
  let analyserInput = null;
  let currentVideo = null;
  const videoSources = new WeakMap();
  const MAX_CAPTURED_VIDEOS = 16;
  const capturedVideos = new Set();

  function atCaptureLimit() {
    for (const ref of capturedVideos) {
      if (!ref.deref()) capturedVideos.delete(ref);
    }
    return capturedVideos.size >= MAX_CAPTURED_VIDEOS;
  }
  const unsupportedAudioVideos = new WeakSet();
  let resumeVideo = null;
  const recordingTapNodes = new Set();
  let isKilled = false;
  let onUserInteractionResume = null;

  const AUDIO_KEYS = [
    'audioNormalizer', 'audioBoost', 'bassBoost', 'vocalBoost',
    'eq60', 'eq250', 'eq1000', 'eq4000', 'eq12000', 'audioReactive', 'enabled', 'screenXMode'
  ];

  function isWatchPageAllowed() {
    if (typeof window === 'undefined' || !window.CineGlowPlayer) return true;
    return window.CineGlowPlayer.isWatchPage !== false;
  }

  function hasUnsupportedAudioMedia(video) {
    if (!video || unsupportedAudioVideos.has(video)) return true;
    if (video.mediaKeys) return true;
    try {
      const src = typeof video.currentSrc === 'string' ? video.currentSrc : '';
      if (
        src &&
        !src.startsWith('blob:') &&
        !src.startsWith('data:') &&
        !src.startsWith('mediastream:') &&
        typeof window !== 'undefined' &&
        window.location?.origin &&
        window.location.origin !== 'null'
      ) {
        const parsed = new URL(src, window.location.origin);
        if (parsed.origin !== window.location.origin && !video.crossOrigin) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function connectRecordingTaps(node) {
    if (!node || typeof node.connect !== 'function') return;
    for (const tap of recordingTapNodes) {
      try { node.connect(tap); } catch (_) {}
    }
  }

  function disconnectRecordingTapsFrom(node) {
    if (!node || typeof node.disconnect !== 'function') return;
    for (const tap of recordingTapNodes) {
      try { node.disconnect(tap); } catch (_) {}
    }
  }

  function registerRecordingTap(destNode) {
    if (!destNode || isKilled) return () => {};
    recordingTapNodes.add(destNode);
    const activeTapSource = sourceUsesDsp ? (limiterNode || gainNode) : source;
    if (activeTapSource) {
      try { activeTapSource.connect(destNode); } catch (_) {}
    }
    return () => {
      recordingTapNodes.delete(destNode);
      if (limiterNode) {
        try { limiterNode.disconnect(destNode); } catch (_) {}
      }
      if (gainNode) {
        try { gainNode.disconnect(destNode); } catch (_) {}
      }
      if (source) {
        try { source.disconnect(destNode); } catch (_) {}
      }
    };
  }

  const RESUME_EVENTS = ['play', 'playing', 'volumechange'];

  function onVideoPlaybackResume(event) {
    if (audioCtx?.state === 'suspended') {
      Promise.resolve(audioCtx.resume()).catch(() => {});
    }
    if (event.type === 'volumechange' && !isKilled && settings.audioNormalizer) {
      updateAudioParams();
    }
  }

  function detachResumeListeners() {
    if (!resumeVideo) return;
    for (const type of RESUME_EVENTS) {
      resumeVideo.removeEventListener(type, onVideoPlaybackResume);
    }
    resumeVideo._cineGlowResumeAttached = false;
    resumeVideo = null;
  }

  function ensureResumeListenersForVideo(video) {
    if (video === resumeVideo || typeof video.addEventListener !== 'function') return;
    detachResumeListeners();
    for (const type of RESUME_EVENTS) {
      video.addEventListener(type, onVideoPlaybackResume, { passive: true });
    }
    video._cineGlowResumeAttached = true;
    resumeVideo = video;
    if (!video.paused && audioCtx.state === 'suspended') {
      Promise.resolve(audioCtx.resume()).catch(() => {});
    }
  }

  function isDspEnabled() {
    const boost = Number(settings.audioBoost);
    const hasVolumeBoost = Number.isFinite(boost) && boost !== 100 && boost >= 0;
    const hasNormalizer = Boolean(settings.audioNormalizer);
    const hasBassBoost = Number(settings.bassBoost) !== 0;
    const hasVocalBoost = Number(settings.vocalBoost) !== 0;
    const hasEq = (
      Number(settings.eq60) !== 0 ||
      Number(settings.eq250) !== 0 ||
      Number(settings.eq1000) !== 0 ||
      Number(settings.eq4000) !== 0 ||
      Number(settings.eq12000) !== 0
    );
    return hasNormalizer || hasVolumeBoost || hasBassBoost || hasVocalBoost || hasEq;
  }

  function usesReactiveGlow() {
    const player = window.CineGlowPlayer;
    return settings.enabled && settings.audioReactive && !settings.screenXMode &&
      isWatchPageAllowed() && !player?.isMiniplayer && !player?.isFullscreen;
  }

  function setAnalyserInput(node) {
    if (node === analyserInput) return;
    if (analyserInput) analyserInput.disconnect(analyser);
    analyserInput = node;
    if (node) node.connect(analyser);
  }

  function disconnectActiveSource() {
    setAnalyserInput(null);
    if (source) {
      disconnectRecordingTapsFrom(source);
      try { source.disconnect(); } catch (_) {}
    }
    disconnectRecordingTapsFrom(limiterNode);
    source = null;
    sourceUsesDsp = false;
  }

  async function loadSettings() {
    if (isKilled || window.CineGlowKilled || loadingPreferences) return;
    loadingPreferences = true;
    try {
      const stored = await chrome.storage.sync.get(AUDIO_KEYS);
      if (isKilled || window.CineGlowKilled) return;
      for (const k of AUDIO_KEYS) {
        if (!changedBeforeLoad.has(k) && stored[k] !== undefined) settings[k] = stored[k];
      }
      changedBeforeLoad.clear();
      preferencesLoaded = true;
      attachToPlayer();
      updateAudioParams();
    } catch (err) {
      console.warn('[CineGlow Audio] Could not load settings:', err);
    } finally {
      loadingPreferences = false;
    }
  }

  const handleStorageChange = (changes, area) => {
    if (isKilled || (typeof window !== 'undefined' && window.CineGlowKilled)) return;
    if (area === 'sync') {
      let changed = false;
      for (const k of AUDIO_KEYS) {
        if (changes[k] !== undefined) {
          settings[k] = changes[k].newValue ?? initialSettings[k];
          if (!preferencesLoaded) changedBeforeLoad.add(k);
          changed = true;
        }
      }
      if (!changed) return;
      if (!preferencesLoaded) {
        loadSettings();
        return;
      }
      attachToPlayer();
      updateAudioParams();
    }
  };

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener(handleStorageChange);
  }

  function initAudio(video, force = false) {
    if (isKilled || (typeof window !== 'undefined' && window.CineGlowKilled)) return;
    if (!video || (!force && !preferencesLoaded)) return;
    if (video !== currentVideo) detachResumeListeners();

    const useDsp = force || isDspEnabled();
    const useAnalyser = usesReactiveGlow();

    // Leave uncaptured protected or cross-origin media on the native path.
    if (!videoSources.has(video) && (hasUnsupportedAudioMedia(video) ||
        (!force && video.paused && video.readyState < 2) ||
        ((useDsp || useAnalyser) && atCaptureLimit()))) {
      disconnectActiveSource();
      currentVideo = video;
      return;
    }

    if (!useDsp && !useAnalyser) {
      setAnalyserInput(null);
      if (currentVideo === video && !sourceUsesDsp) return;
      disconnectActiveSource();
      source = videoSources.get(video) || null;
      if (source) {
        source.connect(audioCtx.destination);
        connectRecordingTaps(source);
        ensureResumeListenersForVideo(video);
      }
      currentVideo = video;
      return;
    }

    if (!force && currentVideo === video && source && sourceUsesDsp === useDsp) {
      setAnalyserInput(useAnalyser ? (useDsp ? limiterNode : source) : null);
      return;
    }

    try {
      if (!audioCtx) {
        const AudioContextClass = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
                                  (typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext));
        if (!AudioContextClass) {
          console.warn('[CineGlow Audio] Web Audio API not supported in this environment');
          return;
        }
        audioCtx = new AudioContextClass({ latencyHint: 'playback' });
        if (typeof audioCtx.onstatechange !== 'undefined' || 'onstatechange' in audioCtx) {
          audioCtx.onstatechange = () => {
            if (!isKilled && currentVideo && !currentVideo.paused && audioCtx?.state === 'suspended') {
              Promise.resolve(audioCtx.resume()).catch(() => {});
            }
          };
        }

        // Preserve 5.1 / 7.1 surround channel layout when supported by output hardware
        if (audioCtx.destination && audioCtx.destination.maxChannelCount > 2) {
          try {
            audioCtx.destination.channelCount = audioCtx.destination.maxChannelCount;
            audioCtx.destination.channelCountMode = 'explicit';
          } catch (_) {}
        }

        // 1. Normalizer (Volume-compensated Compressor + Makeup Gain + Dry/Wet Crossfader)
        compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.knee.value = 24;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.25;

        normalizerGain = audioCtx.createGain(); // Dry path (when normalizer is OFF)
        compressedGain = audioCtx.createGain(); // Wet path (when normalizer is ON, scaled by player volume)

        // 2. Dedicated Bass Booster (80 Hz Low-Shelf)
        bassFilter = audioCtx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = 80;
        bassFilter.gain.value = Number(settings.bassBoost) || 0;

        // 3. Voice / Vocal Booster (2500 Hz Peaking Filter, Q=1.2)
        vocalFilter = audioCtx.createBiquadFilter();
        vocalFilter.type = 'peaking';
        vocalFilter.frequency.value = 2500;
        vocalFilter.Q.value = 1.2;
        vocalFilter.gain.value = Number(settings.vocalBoost) || 0;

        // 4. 5-Band Music Equalizer Filters
        eqFilter60 = audioCtx.createBiquadFilter();
        eqFilter60.type = 'lowshelf';
        eqFilter60.frequency.value = 60;
        eqFilter60.gain.value = Number(settings.eq60) || 0;

        eqFilter250 = audioCtx.createBiquadFilter();
        eqFilter250.type = 'peaking';
        eqFilter250.frequency.value = 250;
        eqFilter250.Q.value = 1.4;
        eqFilter250.gain.value = Number(settings.eq250) || 0;

        eqFilter1000 = audioCtx.createBiquadFilter();
        eqFilter1000.type = 'peaking';
        eqFilter1000.frequency.value = 1000;
        eqFilter1000.Q.value = 1.4;
        eqFilter1000.gain.value = Number(settings.eq1000) || 0;

        eqFilter4000 = audioCtx.createBiquadFilter();
        eqFilter4000.type = 'peaking';
        eqFilter4000.frequency.value = 4000;
        eqFilter4000.Q.value = 1.4;
        eqFilter4000.gain.value = Number(settings.eq4000) || 0;

        eqFilter12000 = audioCtx.createBiquadFilter();
        eqFilter12000.type = 'highshelf';
        eqFilter12000.frequency.value = 12000;
        eqFilter12000.gain.value = Number(settings.eq12000) || 0;

        // 5. Volume Boost Gain Node
        gainNode = audioCtx.createGain();
        gainNode.gain.value = computeEffectiveGain();

        // 5b. Gentle Makeup Gain Node on Compressor Wet Path (+3.5 dB = ~1.496x linear)
        makeupGainNode = audioCtx.createGain();
        makeupGainNode.gain.value = Math.pow(10, 3.5 / 20);

        // 5c. Pre-compressor volume compensation (created after existing gainNodes[0..3] to keep indices stable)
        preCompressorGain = audioCtx.createGain();
        preCompressorGain.gain.value = 1;

        // 6. Safety Brickwall Limiter (prevents digital clipping on heavy bass/volume boost)
        limiterNode = audioCtx.createDynamicsCompressor();
        limiterNode.threshold.value = -1.0;
        limiterNode.knee.value = 0;
        limiterNode.ratio.value = 20;
        limiterNode.attack.value = 0.001;
        limiterNode.release.value = 0.05;

        // 7. Analyser Node for Ambient Light Beat Reactive Glow
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        window.CineGlowAudioAnalyser = analyser;
        window.CineGlowAudioDataArray = dataArray;
        window.CineGlowAudioCtx = audioCtx;
        window.CineGlowAudioGainNode = gainNode;
        window.CineGlowAudioOutputNode = limiterNode;

        // --- Wire Node Connections ---
        preCompressorGain.connect(compressor);
        compressor.connect(makeupGainNode);
        makeupGainNode.connect(compressedGain);

        normalizerGain.connect(bassFilter);
        compressedGain.connect(bassFilter);

        bassFilter.connect(vocalFilter);
        vocalFilter.connect(eqFilter60);
        eqFilter60.connect(eqFilter250);
        eqFilter250.connect(eqFilter1000);
        eqFilter1000.connect(eqFilter4000);
        eqFilter4000.connect(eqFilter12000);

        eqFilter12000.connect(gainNode);
        gainNode.connect(limiterNode);
        limiterNode.connect(audioCtx.destination);

        // Auto-resume AudioContext on user interaction in capture phase so stopPropagation controls still resume
        if (!onUserInteractionResume && typeof window !== 'undefined') {
          onUserInteractionResume = () => {
            if (audioCtx && audioCtx.state === 'suspended') {
              Promise.resolve(audioCtx.resume()).catch(() => {});
            }
          };
          window.addEventListener('click', onUserInteractionResume, { capture: true, passive: true });
          window.addEventListener('keydown', onUserInteractionResume, { capture: true, passive: true });
          window.addEventListener('pointerdown', onUserInteractionResume, { capture: true, passive: true });
          window.addEventListener('touchstart', onUserInteractionResume, { capture: true, passive: true });
        }
      }

      disconnectActiveSource();

      // Retain and reuse each video's existing MediaElementAudioSourceNode
      let videoSource = videoSources.get(video);
      if (!videoSource) {
        videoSource = audioCtx.createMediaElementSource(video);
        videoSources.set(video, videoSource);
        capturedVideos.add(new WeakRef(video));
      } else {
        disconnectRecordingTapsFrom(videoSource);
        try {
          videoSource.disconnect();
        } catch (_) {}
      }

      if (useDsp) {
        setNormalizerMix(video, true);
        videoSource.connect(normalizerGain);
        videoSource.connect(preCompressorGain);
        connectRecordingTaps(limiterNode);
      } else {
        // Keep the direct destination route for multichannel audio.
        videoSource.connect(audioCtx.destination);
        connectRecordingTaps(videoSource);
      }
      setAnalyserInput(useAnalyser ? (useDsp ? limiterNode : videoSource) : null);
      sourceUsesDsp = useDsp;

      source = videoSource;
      currentVideo = video;
      video.cineGlowAudioAttached = true;

      ensureResumeListenersForVideo(video);
      updateAudioParams();
    } catch (err) {
      unsupportedAudioVideos.add(video);
      console.error('[CineGlow Audio] Failed to initialize AudioContext:', err);
    }
  }

  function computeEffectiveGain() {
    const boostVal = settings.audioBoost !== undefined && !isNaN(Number(settings.audioBoost)) ? Number(settings.audioBoost) : 100;
    const clampedBoost = Math.max(0, Math.min(300, boostVal));
    return clampedBoost / 100;
  }

  function clampEqDb(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-12, Math.min(12, n));
  }

  function computeCompressorVolumeComp(video) {
    const rawVol = (video && typeof video.volume === 'number' && Number.isFinite(video.volume))
      ? Math.max(0, Math.min(1, video.volume))
      : 1;
    if ((video && video.muted) || rawVol <= 0.001) {
      return { preGain: 1, wetScale: 0 };
    }
    // Undo player volume before compressor so threshold behaves consistently, then restore exact slider scaling downstream.
    const compScale = Math.max(0.05, rawVol);
    return { preGain: 1 / compScale, wetScale: compScale };
  }

  function setNormalizerMix(video, immediate = false) {
    if (!normalizerGain || !compressedGain || !preCompressorGain) return;
    const t = audioCtx.currentTime;
    const { preGain, wetScale } = computeCompressorVolumeComp(video);
    const on = settings.audioNormalizer;
    const set = (param, value) => {
      if (immediate) {
        // Clear the previous video's automation before the new source becomes audible.
        param.cancelScheduledValues?.(t);
        param.setValueAtTime(value, t);
      } else {
        param.setTargetAtTime(value, t, 0.02);
      }
    };
    set(normalizerGain.gain, on ? 0 : 1);
    set(compressedGain.gain, on ? wetScale : 0);
    set(preCompressorGain.gain, on ? preGain : 1);
  }

  function updateAudioParams() {
    if (isKilled || (typeof window !== 'undefined' && window.CineGlowKilled)) return;
    if (!audioCtx) return;
    const t = audioCtx.currentTime;

    // 1. Normalizer Crossfade + Player Volume Compensation
    setNormalizerMix(currentVideo);

    // 2. Extra Volume Boost (relying on limiterNode for clipping prevention)
    if (gainNode) {
      const vol = computeEffectiveGain();
      gainNode.gain.setTargetAtTime(vol, t, 0.02);
    }

    // 3. Dedicated Bass Booster (0 to +15 dB)
    if (bassFilter) {
      const bass = Math.max(0, Math.min(15, Number(settings.bassBoost) || 0));
      bassFilter.gain.setTargetAtTime(bass, t, 0.02);
    }

    // 4. Voice / Vocal Booster (0 to +12 dB)
    if (vocalFilter) {
      const vocal = Math.max(0, Math.min(12, Number(settings.vocalBoost) || 0));
      vocalFilter.gain.setTargetAtTime(vocal, t, 0.02);
    }

    // 5. 5-Band Music Equalizer (-12 to +12 dB each)
    if (eqFilter60) eqFilter60.gain.setTargetAtTime(clampEqDb(settings.eq60), t, 0.02);
    if (eqFilter250) eqFilter250.gain.setTargetAtTime(clampEqDb(settings.eq250), t, 0.02);
    if (eqFilter1000) eqFilter1000.gain.setTargetAtTime(clampEqDb(settings.eq1000), t, 0.02);
    if (eqFilter4000) eqFilter4000.gain.setTargetAtTime(clampEqDb(settings.eq4000), t, 0.02);
    if (eqFilter12000) eqFilter12000.gain.setTargetAtTime(clampEqDb(settings.eq12000), t, 0.02);
  }

  // Hook into the central player manager to find the video element
  function attachToPlayer() {
    if (isKilled || !preferencesLoaded || window.CineGlowKilled || !window.CineGlowPlayer) return;
    const video = window.CineGlowPlayer.video;
    // A captured miniplayer video still needs an audible destination.
    if (video && (isWatchPageAllowed() || videoSources.has(video))) {
      initAudio(video);
    } else {
      detachResumeListeners();
      disconnectActiveSource();
      currentVideo = null;
    }
  }

  // --- Emergency Kill-Switch Teardown ---
  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    if (typeof window !== 'undefined') window.CineGlowKilled = true;

    // 1. FP-6.3: Bypass DSP without calling audioCtx.close() and resume suspended context so audio plays natively
    setAnalyserInput(null);
    if (source && audioCtx) {
      disconnectRecordingTapsFrom(source);
      if (limiterNode) disconnectRecordingTapsFrom(limiterNode);
      try { source.disconnect(); } catch (_) {}
      try { source.connect(audioCtx.destination); } catch (_) {}
      if (audioCtx.state === 'suspended') {
        try { Promise.resolve(audioCtx.resume()).catch(() => {}); } catch (_) {}
      }
    }
    recordingTapNodes.clear();

    if (compressedGain && compressedGain.gain) {
      try { compressedGain.gain.value = 0; } catch (_) {}
    }
    if (preCompressorGain && preCompressorGain.gain) {
      try { preCompressorGain.gain.value = 1; } catch (_) {}
    }
    if (normalizerGain && normalizerGain.gain) {
      try { normalizerGain.gain.value = 1; } catch (_) {}
    }
    if (gainNode && gainNode.gain) {
      try { gainNode.gain.value = 1; } catch (_) {}
    }

    // 2. Clear global window hooks
    if (typeof window !== 'undefined') {
      window.CineGlowAudioAnalyser = null;
      window.CineGlowAudioDataArray = null;
      window.CineGlowAudioCtx = null;
      window.CineGlowAudioGainNode = null;
      window.CineGlowAudioOutputNode = null;
      window.CineGlowAudioRegisterTap = null;
      window.CineGlowAudioGetPreCompressorGainNode = null;
    }

    // 3. Detach storage listener
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.removeListener) {
      try {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      } catch (_) {}
    }

    // 4. Release the active video and its playback listeners.
    detachResumeListeners();
    if (currentVideo) currentVideo.cineGlowAudioAttached = false;
    currentVideo = null;

    // 5. Remove window interaction listeners
    if (onUserInteractionResume && typeof window !== 'undefined') {
      try {
        window.removeEventListener('click', onUserInteractionResume, { capture: true, passive: true });
        window.removeEventListener('keydown', onUserInteractionResume, { capture: true, passive: true });
        window.removeEventListener('pointerdown', onUserInteractionResume, { capture: true, passive: true });
        window.removeEventListener('touchstart', onUserInteractionResume, { capture: true, passive: true });
      } catch (_) {}
      onUserInteractionResume = null;
    }

    // 6. Remove player state listener
    if (typeof window !== 'undefined' && window.CineGlowPlayer && typeof window.CineGlowPlayer.removeEventListener === 'function') {
      try {
        window.CineGlowPlayer.removeEventListener('state-change', attachToPlayer);
      } catch (_) {}
    }
  }

  // Dual listener registration: Direct runtime message + In-tab fallback event
  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message && message.type === 'AURA_EMERGENCY_KILL_SWITCH') {
        teardownKillSwitch();
        if (typeof window !== 'undefined' && !window._cineglowKillEventFired) {
          window._cineglowKillEventFired = true;
          window.dispatchEvent(new CustomEvent('cineglow:kill-switch', { detail: message }));
        }
        if (typeof sendResponse === 'function') {
          sendResponse({ success: true, script: 'audio-processor.js' });
        }
      }
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('cineglow:kill-switch', () => {
      teardownKillSwitch();
    }, { once: true });
  }

  if (typeof window !== 'undefined' && window.CineGlowPlayer) {
    window.CineGlowPlayer.addEventListener('state-change', attachToPlayer);
    attachToPlayer();
  } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('load', () => {
      if (typeof window !== 'undefined' && window.CineGlowPlayer) {
        window.CineGlowPlayer.addEventListener('state-change', attachToPlayer);
        attachToPlayer();
      }
    }, { once: true });
  }

  window.CineGlowAudioComputeEffectiveGain = computeEffectiveGain;
  window.CineGlowAudioInit = (v, force = true) => initAudio(v, force);
  window.CineGlowAudioGetActiveSource = () => source;
  window.CineGlowAudioGetVideoSource = (v) => videoSources.get(v);
  window.CineGlowAudioRegisterTap = registerRecordingTap;
  window.CineGlowAudioTeardown = teardownKillSwitch;
  window.CineGlowAudioIsDspEnabled = isDspEnabled;
  window.CineGlowAudioGetMakeupGainNode = () => makeupGainNode;
  window.CineGlowAudioGetPreCompressorGainNode = () => preCompressorGain;

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('unhandledrejection', (event) => {
      if (event && event.reason && String(event.reason.message || event.reason).includes('Extension context invalidated')) {
        try { event.preventDefault(); } catch (_) {}
      }
    });
    window.addEventListener('error', (event) => {
      if (event && event.message && String(event.message).includes('Extension context invalidated')) {
        try { event.preventDefault(); } catch (_) {}
      }
    });
  }

  loadSettings();
})();
