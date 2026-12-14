// YouTube specific ad blocking/skipping content script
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
    try {
      const origin = window.location?.origin || 'https://www.youtube.com';
      window.postMessage({
        type: 'CINEGLOW_SET_ADBLOCK_STATE',
        enabled: settings.adblockEnabled
      }, origin);
    } catch (_) {}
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
        userEnabled ??= stored.adblockEnabled ?? true;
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
    applyAdBlockClass();
    syncAdBlockStateToMainWorld();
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
      userEnabled = changes.adblockEnabled.newValue ?? true;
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

  const SKIP_BUTTON_SELECTOR = [
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button',
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button-slot button',
    '[id^="skip-button:"] button',
    'button.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button-container button',
    '.ytp-ad-overlay-close-button'
  ].join(', ');

  function currentAdVideo(player) {
    if (!isAdActive(player) || player !== getPlayerElement()) return null;
    return player.querySelector('video.html5-main-video') || player.querySelector('video');
  }

  function fallbackSkipAd() {
    if (isKilled || window.CineGlowKilled || !settings.adblockEnabled) return;
    const player = getPlayerElement();
    if (!isAdActive(player)) {
      restoreFallbackState();
      return;
    }

    try {
      window.postMessage({ type: 'CINEGLOW_FORCE_SKIP_AD' }, window.location.origin);
    } catch (_) {}

    const btn = player?.querySelector?.(SKIP_BUTTON_SELECTOR);
    if (btn) {
      try {
        (btn.tagName !== 'BUTTON' ? btn.querySelector('button, [role="button"]') || btn : btn).click();
      } catch (_) {}
    }

    // A synchronous skip may already have ended the ad.
    const video = currentAdVideo(player);
    if (adPlayback && (video !== adPlayback.video || player !== adPlayback.player)) {
      restoreFallbackState();
    }
    if (!video || adPlayback || video.hasAttribute('data-cineglow-sponsor-ff')) return;

    const observer = new MutationObserver(() => {
      if (!isAdActive(player) || !player.contains(video) || player !== getPlayerElement()) {
        checkAdState();
      }
    });
    const media = new AbortController();
    const { signal } = media;
    adPlayback = { player, video, observer, media, muted: video.muted, rate: video.playbackRate };
    observer.observe(player, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    // YouTube can replace the source without ending the ad break.
    const onSourcePlaying = () => {
      if (isKilled || window.CineGlowKilled || !settings.adblockEnabled ||
          currentAdVideo(player) !== video || video.hasAttribute('data-cineglow-sponsor-ff')) {
        return restoreFallbackState();
      }
      applyAdPlayback(video);
    };
    video.addEventListener('loadedmetadata', () => {
      video.addEventListener('playing', onSourcePlaying, { once: true, signal });
    }, { signal });
    video.addEventListener('volumechange', () => {
      if (!video.muted) video.removeAttribute('data-cineglow-ad-muted');
    }, { signal });
    applyAdPlayback(video);
  }

  function applyAdPlayback(video) {
    if (!video.muted) {
      video.muted = true;
      if (!adPlayback.muted) video.setAttribute('data-cineglow-ad-muted', 'true');
    }
    try { video.playbackRate = 16; } catch (_) {}
  }

  function restoreFallbackState() {
    if (!adPlayback) return;
    const { video, observer, media, muted, rate } = adPlayback;
    adPlayback = null;
    observer.disconnect();
    media.abort();
    video.removeAttribute('data-cineglow-ad-muted');
    if (video.hasAttribute('data-cineglow-sponsor-ff')) return;
    if (!muted && video.muted) video.muted = false;
    if (video.playbackRate === 16) {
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
  window.CineGlowPlayer?.addEventListener('state-change', onPlayerStateChange);
  document.addEventListener('yt-page-data-updated', checkAdState, { passive: true });
  document.addEventListener('yt-navigate-finish', onNavigateFinish, { passive: true });

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    settings.adblockEnabled = false;
    window.CineGlowKilled = true;
    clearTimeout(navFinishTimer);
    navFinishTimer = null;

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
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
    isAdBlockPolicyDisabled: () => isAdBlockPolicyDisabled,
    isAdActive,
    skipVideoAds: fallbackSkipAd,
    checkAdState,
    dismissEnforcementModal,
    restoreModifiedPlaybackState: restoreFallbackState,
    syncAdBlockStateToMainWorld,
    cleanup: restoreFallbackState,
    teardownKillSwitch
  };

  loadSettings();
})();
