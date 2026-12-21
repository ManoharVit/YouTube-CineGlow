// Auto-HD Quality Controller for YouTube
(() => {
  'use strict';

  const defaultQualityEnabled = (typeof AURA_DEFAULTS !== 'undefined' && AURA_DEFAULTS.qualityEnabled !== undefined)
    ? AURA_DEFAULTS.qualityEnabled
    : false;
  const defaultPreferredQuality = (typeof AURA_DEFAULTS !== 'undefined' && AURA_DEFAULTS.preferredQuality !== undefined)
    ? AURA_DEFAULTS.preferredQuality
    : 'hd1080';

  let settings = {
    qualityEnabled: defaultQualityEnabled,
    preferredQuality: defaultPreferredQuality
  };

  let userQualityEnabled = defaultQualityEnabled;
  let userPreferredQuality = defaultPreferredQuality;
  let forcedQualityPolicy = null;
  let settingsLoaded = false;
  let preferenceRevision = 0;
  let enabledRevision = 0;
  let qualityRevision = 0;
  let managedRevision = 0;
  let hasQualityOverride = false;
  let isKilled = false;
  let applyTimer = null;
  let lastAppliedKey = '';
  let pendingCanPlayVideo = null;
  let pendingCanPlayHandler = null;

  function clearPendingCanPlay() {
    if (pendingCanPlayVideo && pendingCanPlayHandler) {
      pendingCanPlayVideo.removeEventListener('canplay', pendingCanPlayHandler);
    }
    pendingCanPlayVideo = null;
    pendingCanPlayHandler = null;
  }

  async function loadSettings() {
    if (isKilled || window.CineGlowKilled) return;
    const readRevision = preferenceRevision;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage) {
        const [local, managed, stored] = await Promise.all([
          chrome.storage.local?.get(['auraKillSwitchActive']).catch(() => ({})),
          chrome.storage.managed?.get(['ForceDefaultQuality', 'KillSwitch']).catch(() => ({})),
          chrome.storage.sync?.get({
            qualityEnabled: defaultQualityEnabled,
            preferredQuality: defaultPreferredQuality
          }).catch(() => ({}))
        ]);

        if (local?.auraKillSwitchActive || managed?.KillSwitch) {
          teardownKillSwitch();
          return;
        }
        if (managedRevision <= readRevision) forcedQualityPolicy = managed?.ForceDefaultQuality || null;
        if (enabledRevision <= readRevision) userQualityEnabled = stored?.qualityEnabled ?? defaultQualityEnabled;
        if (qualityRevision <= readRevision) userPreferredQuality = stored?.preferredQuality ?? defaultPreferredQuality;
      }
    } catch (err) {
      console.warn('[Aura Quality] Could not load settings:', err);
    }

    settingsLoaded = true;
    syncQualitySettings();
  }

  function syncQualitySettings() {
    settings.qualityEnabled = Boolean(forcedQualityPolicy || userQualityEnabled);
    settings.preferredQuality = forcedQualityPolicy || userPreferredQuality;
  }

  function releaseQualityOverride() {
    if (!hasQualityOverride) return;
    hasQualityOverride = false;
    window.postMessage({ type: 'AURA_SET_QUALITY', release: true }, window.location.origin);
  }

  const handleStorageChange = (changes, area) => {
    if (isKilled || window.CineGlowKilled) return;
    if ((area === 'managed' && changes.KillSwitch?.newValue === true) ||
        (area === 'local' && changes.auraKillSwitchActive?.newValue === true)) {
      teardownKillSwitch();
      return;
    }
    if (area === 'managed' && 'ForceDefaultQuality' in changes) {
      managedRevision = ++preferenceRevision;
      forcedQualityPolicy = changes.ForceDefaultQuality.newValue || null;
    } else if (area === 'sync' && (changes.qualityEnabled || changes.preferredQuality)) {
      if (changes.qualityEnabled) {
        enabledRevision = ++preferenceRevision;
        userQualityEnabled = changes.qualityEnabled.newValue ?? defaultQualityEnabled;
      }
      if (changes.preferredQuality) {
        qualityRevision = ++preferenceRevision;
        userPreferredQuality = changes.preferredQuality.newValue ?? defaultPreferredQuality;
      }
    } else {
      return;
    }
    const previousEnabled = settings.qualityEnabled;
    const previousQuality = settings.preferredQuality;
    syncQualitySettings();
    if (settings.qualityEnabled === previousEnabled && settings.preferredQuality === previousQuality) return;
    lastAppliedKey = '';
    clearTimeout(applyTimer);
    clearPendingCanPlay();
    if (settings.qualityEnabled) scheduleApplyQuality(0);
    else releaseQualityOverride();
  };
  chrome.storage?.onChanged?.addListener(handleStorageChange);

  function applyQuality(force = false) {
    if (isKilled || window.CineGlowKilled) return;
    if (!settingsLoaded || !settings.qualityEnabled || !settings.preferredQuality) return;

    const state = window.CineGlowPlayer;
    if (state && (!state.isWatchPage || !state.video || state.isAdShowing)) return;

    const applyKey = `${state?.videoId || 'unknown'}:${settings.preferredQuality}`;
    if (!force && applyKey === lastAppliedKey) return;
    lastAppliedKey = applyKey;

    hasQualityOverride = true;
    window.postMessage({
      type: 'AURA_SET_QUALITY',
      videoId: state?.videoId,
      quality: settings.preferredQuality
    }, window.location.origin);
  }

  function scheduleApplyQuality(delay = 350) {
    clearTimeout(applyTimer);
    clearPendingCanPlay();
    if (!settingsLoaded || !settings.qualityEnabled) return;
    const runWhenReady = () => {
      const state = window.CineGlowPlayer;
      const v = state?.video;
      if (v && v.readyState !== undefined && v.readyState < 2) {
        clearPendingCanPlay();
        pendingCanPlayVideo = v;
        pendingCanPlayHandler = () => {
          clearPendingCanPlay();
          if (!isKilled && !window.CineGlowKilled) {
            applyQuality(true);
          }
        };
        v.addEventListener('canplay', pendingCanPlayHandler, { once: true, passive: true });
        return;
      }
      applyQuality(true);
    };
    applyTimer = setTimeout(runWhenReady, delay);
    if (applyTimer && typeof applyTimer.unref === 'function') {
      applyTimer.unref();
    }
  }

  let lastVideo = null;
  let lastVideoId = null;
  let wasAdShowing = false;

  const onPlayerStateChange = (e) => {
    if (isKilled || window.CineGlowKilled) return;
    const state = e?.detail;
    if (!state) return;
    const adJustEnded = wasAdShowing && !state.isAdShowing;
    if (!wasAdShowing && state.isAdShowing && hasQualityOverride) {
      window.postMessage({ type: 'AURA_SET_QUALITY', cancelRetry: true }, window.location.origin);
    }
    wasAdShowing = Boolean(state.isAdShowing);

    if (state.video !== lastVideo || state.videoId !== lastVideoId || adJustEnded) {
      lastVideo = state.video;
      lastVideoId = state.videoId;
      lastAppliedKey = '';
      if (state.isWatchPage && state.video && !state.isAdShowing) {
        scheduleApplyQuality(350);
      } else {
        clearTimeout(applyTimer);
        clearPendingCanPlay();
        if (!state.isWatchPage || !state.video) releaseQualityOverride();
      }
    }
  };

  if (window.CineGlowPlayer) {
    window.CineGlowPlayer.addEventListener('state-change', onPlayerStateChange);
  }

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    settings.qualityEnabled = false;
    forcedQualityPolicy = null;
    window.CineGlowKilled = true;
    clearTimeout(applyTimer);
    clearPendingCanPlay();
    releaseQualityOverride();
    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    window.CineGlowPlayer?.removeEventListener?.('state-change', onPlayerStateChange);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === 'AURA_EMERGENCY_KILL_SWITCH') {
        teardownKillSwitch();
        if (!window._cineglowKillEventFired) {
          window._cineglowKillEventFired = true;
          window.dispatchEvent(new CustomEvent('cineglow:kill-switch', { detail: message }));
        }
        if (typeof sendResponse === 'function') {
          sendResponse({ success: true, script: 'youtube-quality.js' });
        }
      }
    });
  }

  window.addEventListener('cineglow:kill-switch', () => {
    teardownKillSwitch();
  }, { once: true });

  window.CineGlowQuality = {
    settings,
    loadSettings,
    applyQuality: () => applyQuality(true),
    teardownKillSwitch,
    isForcedByPolicy: () => !!forcedQualityPolicy
  };

  loadSettings().then(() => {
    if (!isKilled && !window.CineGlowKilled) {
      scheduleApplyQuality(200);
    }
  });
})();
