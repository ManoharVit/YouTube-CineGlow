// YouTube ad filtering and playback fallback
// Author: Giri Manohar Vemula (https://www.linkedin.com/in/manoharv511)
(() => {
  'use strict';

  // Cosmetic ad suppression rules managed via content.css (html.aura-adblock):
  // ytd-companion-slot-renderer, #secondary #companion, [target-id="engagement-panel-ads"],
  // ytd-ad-slot-renderer, ytd-action-companion-ad-renderer

  const settings = { adblockEnabled: false };
  let userEnabled;
  let settingsLoaded = false;
  let settingsLoading = false;
  let isKilled = false;
  let isAdBlockPolicyDisabled;
  let popupObserver = null;
  let popupBootstrapObserver = null;
  let observedPopupContainer = null;
  let adPlayback = null;
  let playerReady = false;

  function safeSendMessage(msg) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
        chrome.runtime.sendMessage(msg, () => {
          try {
            if (chrome.runtime?.lastError) {}
          } catch (_) {}
        });
      }
    } catch (_) {}
  }

  function syncAdBlockStateToMainWorld() {
    // Let the page install its filters in the same turn as the policy decision.
    document.dispatchEvent(new CustomEvent('cineglow:ad-state', {
      detail: settings.adblockEnabled
    }));
  }

  function applyAdBlockClass() {
    if (isKilled || window.CineGlowKilled) {
      document.documentElement?.classList.remove('aura-adblock');
      return;
    }
    document.documentElement?.classList.toggle('aura-adblock', Boolean(settings.adblockEnabled));
  }

  async function loadSettings() {
    if (isKilled || window.CineGlowKilled || settingsLoading) return;
    settingsLoading = true;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage) {
        const [local, managed, stored] = await Promise.all([
          chrome.storage.local?.get(['auraKillSwitchActive']),
          chrome.storage.managed?.get(['DisableAdBlock', 'KillSwitch']),
          chrome.storage.sync.get(['adblockEnabled'])
        ]);

        if (local?.auraKillSwitchActive || managed?.KillSwitch) {
          teardownKillSwitch();
          return;
        }
        isAdBlockPolicyDisabled ??= managed?.DisableAdBlock === true;
        userEnabled ??= stored.adblockEnabled === true;
        settingsLoaded = true;
      }
    } catch (_) {
      // Fail closed until a new preference or policy change lets us retry.
      return;
    } finally {
      settingsLoading = false;
    }
    syncAdSettings();
  }

  function syncAdSettings() {
    if (isKilled || window.CineGlowKilled) return;
    settings.adblockEnabled = Boolean(settingsLoaded && userEnabled && !isAdBlockPolicyDisabled);
    // Start filtering after policy checks, even before the idle-time player setup.
    applyAdBlockClass();
    syncAdBlockStateToMainWorld();
    if (!playerReady) return checkAdState();
    if (settings.adblockEnabled) setupPopupObserver();
    else disconnectPopupObservers();
    checkAdState();
  }

  const disconnectPopupObservers = () => {
    if (popupBootstrapObserver) {
      popupBootstrapObserver.disconnect();
      popupBootstrapObserver = null;
    }
    if (popupObserver) {
      popupObserver.disconnect();
      popupObserver = null;
    }
    observedPopupContainer = null;
  };

  const handleStorageChange = (changes, area) => {
    if (isKilled || window.CineGlowKilled) return;
    if ((area === 'managed' && changes.KillSwitch?.newValue) ||
        (area === 'local' && changes.auraKillSwitchActive?.newValue)) {
      teardownKillSwitch();
      return;
    }
    if (area === 'managed' && changes.DisableAdBlock) {
      isAdBlockPolicyDisabled = changes.DisableAdBlock.newValue === true;
    } else if (area === 'sync' && changes.adblockEnabled) {
      userEnabled = changes.adblockEnabled.newValue === true;
    } else {
      return;
    }
    if (settingsLoaded) syncAdSettings();
    else loadSettings();
  };
  chrome.storage?.onChanged?.addListener(handleStorageChange);

  function getPlayerElement() {
    const path = window.location?.pathname || '';
    if (path.startsWith('/shorts/')) {
      const shortsPlayer = document.querySelector('#shorts-player');
      if (shortsPlayer) return shortsPlayer;
    }
    const moviePlayer = document.getElementById('movie_player');
    if (moviePlayer && !moviePlayer.closest?.('[hidden]')) {
      return moviePlayer;
    }
    return document.querySelector('#shorts-player, .html5-video-player') || moviePlayer;
  }

  function isAdActive(player = getPlayerElement()) {
    if (!player) return false;
    return Boolean(player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  }

  function dismissEnforcementModal() {
    if (!settings.adblockEnabled || isKilled) return;
    const enforcementModal = document.querySelector('ytd-enforcement-message-view-model');
    if (!enforcementModal) return;

    const dialog = enforcementModal.closest('tp-yt-paper-dialog');
    if (dialog && dialog.getAttribute('aria-hidden') === 'true') return;

    (dialog || enforcementModal).remove();
    const hasOtherOpenDialog = Boolean(document.querySelector('tp-yt-paper-dialog:not([aria-hidden="true"]):not([style*="display: none"])'));
    if (!hasOtherOpenDialog) {
      document.querySelectorAll('tp-yt-iron-overlay-backdrop, iron-overlay-backdrop, .scrim').forEach((b) => {
        if (b && typeof b.remove === 'function') b.remove();
      });
    }

    if (document.hidden) return;
    if (document.documentElement?.hasAttribute?.('cineglow-ai-watch-hidden')) return;
    if (document.documentElement?.hasAttribute?.('data-cineglow-auto-paused')) return;

    const moviePlayer = getPlayerElement();
    if (moviePlayer && typeof moviePlayer.playVideo === 'function') {
      moviePlayer.playVideo();
    }

    const video = moviePlayer?.querySelector?.('video') || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (video && video.paused) {
      video.play().catch(() => {});
    }
  }

  // Observe ytd-popup-container (where YouTube mounts enforcement dialogs), never document.body permanently
  function setupPopupObserver() {
    if (isKilled || !settings.adblockEnabled || typeof MutationObserver === 'undefined') return;
    const container = document.querySelector('ytd-popup-container');
    if (container) {
      if (popupBootstrapObserver) {
        popupBootstrapObserver.disconnect();
        popupBootstrapObserver = null;
      }
      if (observedPopupContainer === container && popupObserver) return;
      if (!popupObserver) {
        popupObserver = new MutationObserver(() => dismissEnforcementModal());
      }
      popupObserver.disconnect();
      observedPopupContainer = container;
      popupObserver.observe(container, { childList: true, subtree: true });
      dismissEnforcementModal();
      return;
    }

    if (!popupBootstrapObserver && document.body) {
      popupBootstrapObserver = new MutationObserver(() => {
        if (document.querySelector('ytd-popup-container')) {
          setupPopupObserver();
        }
      });
      popupBootstrapObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  const PREROLL_BUDGET_MS = 20000;
  const boostedSources = new Set();
  const attemptedAdRates = new Set();
  const requestedPlayerSkip = new Set();
  const attemptedSkips = new Set();
  // Track actual controls across video replacements within one ad break.
  let clickedSkipButtons = new WeakSet();
  let countdownButton = null;
  let playedWatchId = null, remainingBoostMs = PREROLL_BUDGET_MS;
  const watchId = () => new URLSearchParams(window.location.search).get('v');
  const resetWatch = () => {
    restoreFallbackState();
    playedWatchId = null;
    boostedSources.clear();
    remainingBoostMs = PREROLL_BUDGET_MS;
  };
  function onPlaying({ target }) {
    if (target?.tagName !== 'VIDEO') return;
    const player = getPlayerElement();
    if (isAdActive(player)) {
      // The player can gain its ad marker after loadedmetadata.
      if (adPlayback?.video !== target || adPlayback.player !== player) onAdSource({ target });
      return;
    }
    if (window.location.pathname === '/watch' && target === player?.querySelector('video.html5-main-video')) {
      playedWatchId = watchId();
    }
  }

  function currentAdVideo(player) {
    if (!isAdActive(player) || player !== getPlayerElement()) return null;
    return player.querySelector('video.html5-main-video') || player.querySelector('video');
  }

  const AD_RATE = 16;
  const FALLBACK_AD_RATE = 8;
  const RATE_RECOVERY_MS = 250;
  const SKIP_BUTTONS = [
    'button.ytp-skip-ad-button',
    'button.ytp-ad-skip-button-modern',
    'button.ytp-ad-skip-button',
    'button[id^="skip-button:"]',
    '.ytp-ad-skip-button-slot button',
    '.ytp-ad-skip-ad-slot button',
    '.ytp-ad-skip-button-container button',
    '[id^="skip-button:"] button'
  ].join(', ');

  // Ignore placeholders that YouTube has not made visible yet.
  function hasPlayerLayout(element, player) {
    if (element.closest('[hidden]')) return false;
    let node = element;
    while (node && node !== player) {
      if (node.style.display === 'none' || node.style.visibility === 'hidden' || node.style.opacity === '0') return false;
      node = node.parentElement;
    }
    if (node !== player) return false;
    const rect = element.getClientRects()[0];
    return Boolean(rect && rect.width > 0 && rect.height > 0);
  }

  function hasActiveCountdown(interstitial) {
    if (!interstitial) return false;
    for (const countdown of interstitial.querySelectorAll('.ytp-timed-pie-countdown')) {
      if (hasPlayerLayout(countdown, interstitial)) return true;
    }
    return false;
  }

  function findReadySkipButton(player) {
    for (const button of player.querySelectorAll(SKIP_BUTTONS)) {
      if (button.disabled || button.closest(
        '[inert], [aria-disabled="true"], [aria-hidden="true"], .ytp-ad-overlay-close-button, .ytp-ad-preview-container'
      )) continue;
      const interstitial = button.closest('.ytp-video-interstitial-buttoned-centered-layout');
      if (hasActiveCountdown(interstitial)) continue;
      if (hasPlayerLayout(button, player)) return button;
    }
    return null;
  }

  function setFastAdRate(video, rate = AD_RATE) {
    try {
      video.playbackRate = rate;
      return video.playbackRate === rate ? rate : 0;
    } catch (_) {
      return 0;
    }
  }

  function tryCountdownSkip(state) {
    if (!state || state !== adPlayback || countdownButton || !settings.adblockEnabled ||
        isKilled || window.CineGlowKilled || document.hidden) return;
    const { player, video, media } = state;
    // A normal pause still has media. Only handle the post-ad interstitial.
    if (!video.ended && !(video.paused && video.readyState === 0)) return;
    if (media.signal.aborted || !video.muted || video.seeking ||
        video.hasAttribute('data-cineglow-sponsor-ff') ||
        !player.classList.contains('ad-showing') || currentAdVideo(player) !== video) return;

    for (const button of player.querySelectorAll('button.ytp-skip-ad-button')) {
      const panel = button.parentElement;
      if (!panel?.matches('.ytp-video-interstitial-buttoned-centered-layout') ||
          clickedSkipButtons.has(button) || button.disabled ||
          button.closest('[inert], [aria-disabled="true"], [aria-hidden="true"], .ytp-ad-preview-container') ||
          !hasActiveCountdown(panel) || !hasPlayerLayout(button, player)) continue;

      // Mark before click because the player can synchronously replace the video.
      countdownButton = button;
      try { button.click(); } catch (_) {}
      if (!media.signal.aborted && currentAdVideo(player) !== video) checkAdState();
      return;
    }
  }

  function watchAdSkip(state) {
    const { player, video, media } = state;
    const { signal } = media;
    const eligible = source => source && video.currentSrc === source &&
      !signal.aborted && state === adPlayback && !attemptedSkips.has(source) &&
      settings.adblockEnabled && !isKilled && !window.CineGlowKilled && !document.hidden &&
      !video.paused && !video.ended && !video.seeking && video.readyState >= 2 && video.muted &&
      !video.hasAttribute('data-cineglow-sponsor-ff') &&
      player.classList.contains('ad-showing') && currentAdVideo(player) === video;

    function trySkip(progress = false) {
      const source = video.currentSrc;
      if (!eligible(source)) return;
      // DOM churn must not spend the fallback while the player is handling Skip.
      if (requestedPlayerSkip.has(source) && !progress) return;
      const button = findReadySkipButton(player);
      if (!button || button === countdownButton) return;

      if (!requestedPlayerSkip.has(source)) {
        requestedPlayerSkip.add(source);
        const request = new Event('cineglow:try-ad-skip', { bubbles: true, cancelable: true });
        video.dispatchEvent(request);
        if (!signal.aborted && currentAdVideo(player) !== video) checkAdState();
        // A missing or throwing API needs no extra playback tick. Revalidate
        // because the player may have changed the source or replaced the button.
        if (request.defaultPrevented || !eligible(source) ||
            button === countdownButton || findReadySkipButton(player) !== button) return;
      }

      attemptedSkips.add(source);
      clickedSkipButtons.add(button);
      try { button.click(); } catch (_) {}
      if (!signal.aborted && currentAdVideo(player) !== video) checkAdState();
    }

    state.trySkip = trySkip;
    video.addEventListener('playing', () => trySkip(), { signal });
    video.addEventListener('timeupdate', () => trySkip(true), { signal });
    trySkip();
  }

  function applyFastRate(state, recovery = false) {
    const { video, player } = state;
    state.rateSource = video.currentSrc;
    state.appliedRate = recovery ? 0 : setFastAdRate(video);
    if (!state.appliedRate && video.playbackRate === 1 && !state.manualSpeed &&
        !state.media.signal.aborted && video.currentSrc === state.rateSource &&
        !document.hidden && video.muted && !video.paused && !video.ended && !video.seeking &&
        video.readyState >= 2 && !video.hasAttribute('data-cineglow-sponsor-ff') &&
        player.classList.contains('ad-showing') && currentAdVideo(player) === video) {
      state.appliedRate = setFastAdRate(video, FALLBACK_AD_RATE);
    }
  }

  function watchAdRate(state) {
    const { player, video, media, rate } = state;
    const preroll = rate === null;
    const id = watchId();
    if (preroll && !id) return;
    const { signal } = media;
    let timer = null, recovery = null;
    let boostStart = 0;
    const stop = () => {
      recovery = null;
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      remainingBoostMs = Math.max(0, remainingBoostMs - (performance.now() - boostStart));
      const applied = state.appliedRate;
      state.appliedRate = 0;
      if (video.playbackRate === applied && !video.hasAttribute('data-cineglow-sponsor-ff')) {
        try { video.playbackRate = 1; } catch (_) {}
      }
    };
    signal.addEventListener('abort', stop, { once: true });
    document.addEventListener('visibilitychange', stop, { signal });
    for (const type of ['pause', 'seeking', 'ended', 'emptied']) {
      video.addEventListener(type, stop, { signal });
    }

    const canBoost = () => watchId() === id && !document.hidden && !video.paused &&
      !video.ended && !video.seeking && video.readyState >= 2 && video.muted &&
      Number.isFinite(video.currentTime) && video.currentTime >= 0 &&
      Number.isFinite(video.duration) && video.currentTime < video.duration &&
      player.classList.contains('ad-showing') && !video.hasAttribute('data-cineglow-sponsor-ff') &&
      currentAdVideo(player) === video;

    video.addEventListener('loadedmetadata', () => {
      // Repeated metadata must not end a live boost or restart its deadline.
      // A pending recovery, a new source or a transition still cancels it.
      if (timer !== null && !state.manualSpeed && video.currentSrc === state.rateSource &&
          video.playbackRate === state.appliedRate && canBoost()) return;
      stop();
    }, { signal });
    video.addEventListener('ratechange', () => {
      if (video.playbackRate === state.appliedRate) return;
      if (video.playbackRate !== 1) state.manualSpeed = true;
      const canRecover = state.appliedRate === AD_RATE && !state.manualSpeed &&
        video.currentSrc && video.currentSrc === state.rateSource &&
        !document.hidden && !video.paused && !video.ended && !video.seeking &&
        video.muted && !video.hasAttribute('data-cineglow-sponsor-ff') &&
        player.classList.contains('ad-showing') && currentAdVideo(player) === video;
      if (!state.appliedRate && !state.manualSpeed) return;
      stop();
      state.appliedRate = 0;
      if (canRecover) {
        recovery = { source: video.currentSrc, time: video.currentTime, at: performance.now() };
      }
    }, { signal });

    const tryBoost = () => {
      if (state.appliedRate || state.manualSpeed || (!preroll && !recovery)) return;
      const source = video.currentSrc;
      if (recovery && recovery.source !== source) recovery = null;
      if (!source || video.playbackRate !== 1 || (preroll && remainingBoostMs <= 0) || !canBoost()) return;

      if (recovery) {
        // A reset is recoverable only on further progress of this same ad.
        if (video.currentTime <= recovery.time || performance.now() - recovery.at < RATE_RECOVERY_MS) return;
        recovery = null;
        applyFastRate(state, true);
      } else {
        if (!preroll || boostedSources.has(source)) return;
        boostedSources.add(source);
        applyFastRate(state);
      }
      if (!preroll || !state.appliedRate) return;
      boostStart = performance.now();
      timer = setTimeout(stop, remainingBoostMs);
    };
    video.addEventListener('playing', tryBoost, { signal });
    video.addEventListener('timeupdate', tryBoost, { signal });
    if (preroll) {
      state.tryBoost = tryBoost;
      tryBoost();
    }
  }

  function onAdSource({ target }) {
    if (target?.tagName !== 'VIDEO' || !settings.adblockEnabled ||
        isKilled || window.CineGlowKilled || target.hasAttribute('data-cineglow-sponsor-ff')) return;
    const player = getPlayerElement();
    if (currentAdVideo(player) !== target) return;
    if (adPlayback?.video === target && adPlayback.player === player) muteAd(target);
    else fallbackSkipAd();
  }

  function fallbackSkipAd() {
    if (isKilled || window.CineGlowKilled || !settings.adblockEnabled) return;
    const player = getPlayerElement();
    if (!isAdActive(player)) {
      restoreFallbackState();
      return;
    }

    const video = currentAdVideo(player);
    if (adPlayback && (video !== adPlayback.video || player !== adPlayback.player)) {
      // Replacing the media element can keep the same ad and Skip button.
      restoreFallbackState(player);
    }
    if (!video || video.hasAttribute('data-cineglow-sponsor-ff')) return;
    if (adPlayback) {
      if (playerReady && !adPlayback.started) startAdControls(adPlayback);
      return;
    }

    const observer = new MutationObserver(records => {
      if (adPlayback?.observer !== observer) return;
      if (!isAdActive(player) || !player.contains(video) || player !== getPlayerElement()) {
        checkAdState();
        return;
      }
      if (!adPlayback.started) return;
      if (adPlayback.rate !== null && adPlayback.appliedRate === undefined &&
          video.playbackRate === adPlayback.rate && player.classList.contains('ad-showing')) {
        // A midroll can start with only the transition marker.
        applyAdRate(adPlayback);
      }
      const state = adPlayback;
      if (records.some(record => record.target === player && record.attributeName === 'class')) {
        state.tryBoost?.();
      }
      state.trySkip();
      tryCountdownSkip(state);
    });
    const media = new AbortController();
    const { signal } = media;
    // Watch prerolls share a bounded budget. Other ads restore the user's original rate.
    const accelerate = window.location.pathname !== '/watch' || (playedWatchId && playedWatchId === watchId());
    const rate = accelerate ? video.playbackRate : null;
    adPlayback = { player, video, observer, media, muted: video.muted, rate };
    observer.observe(player, {
      attributes: true, childList: true, subtree: true,
      attributeFilter: ['class', 'disabled', 'aria-disabled', 'aria-hidden', 'hidden', 'inert']
    });
    // YouTube can replace the source without ending the ad break.
    const onSourcePlaying = () => {
      if (isKilled || window.CineGlowKilled || !settings.adblockEnabled ||
          currentAdVideo(player) !== video || video.hasAttribute('data-cineglow-sponsor-ff')) {
        return restoreFallbackState();
      }
      muteAd(video);
      if (adPlayback.started) applyAdRate(adPlayback);
    };
    video.addEventListener('loadedmetadata', () => {
      video.addEventListener('playing', onSourcePlaying, { once: true, signal });
    }, { signal });
    video.addEventListener('volumechange', () => {
      if (!video.muted) video.removeAttribute('data-cineglow-ad-muted');
    }, { signal });
    muteAd(video);
    if (playerReady || rate === null) startAdControls(adPlayback);
  }

  function startAdControls(state) {
    state.started = true;
    watchAdRate(state);
    applyAdRate(state);
    watchAdSkip(state);
    if (state.media.signal.aborted) return;
    // An empty media element may never emit another timeupdate.
    const checkCountdown = () => tryCountdownSkip(state);
    for (const type of ['ended', 'emptied', 'pause']) {
      state.video.addEventListener(type, checkCountdown, { signal: state.media.signal });
    }
    checkCountdown();
  }

  function muteAd(video) {
    if (!video.muted) {
      video.muted = true;
      if (!adPlayback.muted) video.setAttribute('data-cineglow-ad-muted', 'true');
    }
  }

  function applyAdRate(state) {
    const { player, video } = state;
    if (state.rate !== null && !state.manualSpeed && player.classList.contains('ad-showing') && video.muted &&
        video.playbackRate !== state.appliedRate && !video.hasAttribute('data-cineglow-sponsor-ff') &&
        currentAdVideo(player) === video) {
      // Repeated metadata for the same midroll must not restart the 16×/8× sequence.
      if (video.currentSrc) {
        if (attemptedAdRates.has(video.currentSrc)) return;
        attemptedAdRates.add(video.currentSrc);
      }
      applyFastRate(state);
    }
  }

  function restoreFallbackState(continuingPlayer) {
    if (!continuingPlayer || continuingPlayer !== adPlayback?.player) {
      attemptedAdRates.clear();
      requestedPlayerSkip.clear();
      attemptedSkips.clear();
      clickedSkipButtons = new WeakSet();
      countdownButton = null;
    }
    if (!adPlayback) return;
    const { video, observer, media, muted, rate, appliedRate } = adPlayback;
    adPlayback = null;
    observer.disconnect();
    media.abort();
    video.removeAttribute('data-cineglow-ad-muted');
    if (video.hasAttribute('data-cineglow-sponsor-ff')) return;
    if (!muted && video.muted) video.muted = false;
    if (appliedRate && video.playbackRate === appliedRate) {
      try { video.playbackRate = rate ?? 1; } catch (_) {}
    }
  }

  // The shared player manager watches #movie_player, which can be hidden on Shorts.
  let shortsPlayer = null;
  let shortsObserver = null;
  function observeShortsPlayer(player) {
    if (player === shortsPlayer) return;
    shortsObserver?.disconnect();
    shortsPlayer = player;
    if (!player) return;
    shortsObserver ??= new MutationObserver(() => {
      if (!adPlayback && isAdActive(shortsPlayer)) checkAdState();
    });
    shortsObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
  }

  function checkAdState() {
    if (isKilled || window.CineGlowKilled) return;
    const onShorts = settings.adblockEnabled && window.location?.pathname?.startsWith('/shorts/');
    observeShortsPlayer(onShorts ? document.querySelector('#shorts-player') : null);
    if (!settings.adblockEnabled) return restoreFallbackState();
    fallbackSkipAd();
  }

  const onPlayerStateChange = () => checkAdState();
  let navFinishTimer = null;
  const onNavigateFinish = () => {
    if (isKilled) return;
    if (settings.adblockEnabled) {
      setupPopupObserver();
    } else {
      disconnectPopupObservers();
    }
    checkAdState();
    clearTimeout(navFinishTimer);
    navFinishTimer = setTimeout(() => {
      if (!settings.adblockEnabled || isKilled || document.hidden) return;
      if (document.documentElement?.hasAttribute?.('cineglow-ai-watch-hidden')) return;
      if (document.documentElement?.hasAttribute?.('data-cineglow-auto-paused')) return;
      const path = window.location?.pathname || '';
      if (path !== '/watch' && !path.startsWith('/watch') && !path.startsWith('/live/')) return;
      const player = getPlayerElement();
      const video = (player && player.querySelector?.('video')) || document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (video && video.paused && video.currentTime < 0.5 && !video.ended && !isAdActive(player)) {
        try {
          if (player && typeof player.playVideo === 'function') {
            const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
            if (state === -1 || state === 5) {
              player.playVideo();
            }
          } else {
            video.play().catch(() => {});
          }
        } catch (_) {}
      }
    }, 300);
    if (typeof navFinishTimer?.unref === 'function') navFinishTimer.unref();
  };
  document.addEventListener('playing', onPlaying, true);
  document.addEventListener('yt-navigate-start', resetWatch);
  document.addEventListener('loadstart', onAdSource, true);
  document.addEventListener('loadedmetadata', onAdSource, true);

  function attachPlayer() {
    if (playerReady || isKilled || window.CineGlowKilled) return;
    playerReady = true;
    if (window.CineGlowPlayer?.isPlaying) onPlaying({ target: window.CineGlowPlayer.video });
    window.CineGlowPlayer?.addEventListener('state-change', onPlayerStateChange);
    document.addEventListener('yt-page-data-updated', checkAdState, { passive: true });
    document.addEventListener('yt-navigate-finish', onNavigateFinish, { passive: true });
    if (settingsLoaded) syncAdSettings();
  }

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    settings.adblockEnabled = false;
    window.CineGlowKilled = true;
    clearTimeout(navFinishTimer);
    navFinishTimer = null;

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    document.removeEventListener('loadstart', onAdSource, true);
    document.removeEventListener('loadedmetadata', onAdSource, true);
    document.removeEventListener('playing', onPlaying, true);
    document.removeEventListener('yt-navigate-start', resetWatch);
    window.CineGlowPlayer?.removeEventListener?.('state-change', onPlayerStateChange);
    document.removeEventListener('yt-page-data-updated', checkAdState);
    document.removeEventListener('yt-navigate-finish', onNavigateFinish);

    observeShortsPlayer(null);
    disconnectPopupObservers();

    syncAdBlockStateToMainWorld();
    restoreFallbackState();
    document.documentElement?.classList.remove('aura-adblock');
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
          sendResponse({ success: true, script: 'youtube-ads.js' });
        }
      }
    });
  }

  window.addEventListener('cineglow:kill-switch', () => {
    teardownKillSwitch();
  }, { once: true });

  window.CineGlowAdBlock = {
    settings,
    attachPlayer,
    isAdBlockPolicyDisabled: () => isAdBlockPolicyDisabled,
    isAutomaticAdRate: video => adPlayback?.video === video && Boolean(adPlayback?.appliedRate) &&
      video.playbackRate === adPlayback.appliedRate,
    cancelRateRecovery(video) {
      if (adPlayback?.video === video) adPlayback.manualSpeed = true;
    },
    isAdActive,
    skipVideoAds: fallbackSkipAd,
    checkAdState,
    dismissEnforcementModal,
    restoreModifiedPlaybackState: restoreFallbackState,
    syncAdBlockStateToMainWorld,
    cleanup: restoreFallbackState,
    teardownKillSwitch
  };

  if (window.CineGlowPlayer || document.readyState !== 'loading') attachPlayer();
  loadSettings();
})();
