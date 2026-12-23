(() => {
  'use strict';

  const defaultHideInfoCards = globalThis.AURA_DEFAULTS?.hideInfoCards ?? true;
  // Wait for saved preferences before attaching the end-screen observer.
  let enabled = false;
  let infoCardsHidden = false;
  let isKilled = false;
  let currentVideoId = null;
  let userRevealed = false;
  let programmaticClick = false;
  let mutationObserver = null;
  let currentPlayer = null;

  function syncDocumentAttr() {
    const root = document.documentElement;
    if (!root) return;
    const active = !isKilled && !window.CineGlowKilled;
    setHiddenAttribute(root, 'cineglow-hide-endcards', active && enabled && !userRevealed);
    setHiddenAttribute(root, 'cineglow-hide-info-cards', active && infoCardsHidden);
  }

  function setHiddenAttribute(root, name, hidden) {
    if (hidden) {
      if (root.getAttribute(name) !== 'true') root.setAttribute(name, 'true');
    } else if (root.hasAttribute(name)) {
      root.removeAttribute(name);
    }
  }

  function restoreHiddenOverlays(player) {
    player?.querySelectorAll('.ytp-ce-element').forEach((el) => {
      if (el.style.display === 'none') el.style.display = '';
    });
  }

  async function loadSettings() {
    if (isKilled || window.CineGlowKilled) return;
    try {
      const [local, managed, stored] = await Promise.all([
        chrome.storage?.local?.get(['auraKillSwitchActive']).catch(() => ({})),
        chrome.storage?.managed?.get(['KillSwitch']).catch(() => ({})),
        chrome.storage?.sync?.get(['hideEndCards', 'hideInfoCards']).catch(() => ({}))
      ]);
      if (isKilled || window.CineGlowKilled) return;
      if (local?.auraKillSwitchActive || managed?.KillSwitch) {
        teardownKillSwitch();
        return;
      }
      enabled = stored?.hideEndCards ?? globalThis.AURA_DEFAULTS?.hideEndCards ?? true;
      infoCardsHidden = stored?.hideInfoCards ?? defaultHideInfoCards;
      syncDocumentAttr();
      if (enabled) {
        const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
        if (player) {
          setupPlayer(player);
        } else {
          checkAndHide();
        }
      } else {
        const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
        teardown();
        restoreHiddenOverlays(player);
      }
    } catch (err) {
      console.warn('[CineGlow HideEndCards] Could not load settings:', err);
    }
  }

  const handleStorageChange = (changes, area) => {
    if (isKilled || window.CineGlowKilled) return;
    if (area === 'managed' && changes.KillSwitch?.newValue === true) {
      teardownKillSwitch();
      return;
    }
    if (area === 'local' && changes.auraKillSwitchActive?.newValue === true) {
      teardownKillSwitch();
      return;
    }
    if (area === 'sync' && 'hideInfoCards' in changes) {
      infoCardsHidden = changes.hideInfoCards.newValue ?? defaultHideInfoCards;
      syncDocumentAttr();
    }
    if (area === 'sync' && 'hideEndCards' in changes) {
      enabled = changes.hideEndCards.newValue ?? globalThis.AURA_DEFAULTS?.hideEndCards ?? true;
      if (enabled) {
        userRevealed = false;
        syncDocumentAttr();
        const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
        if (player) {
          setupPlayer(player);
        } else {
          checkAndHide();
        }
      } else {
        const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
        syncDocumentAttr();
        teardown();
        restoreHiddenOverlays(player);
      }
    }
  };
  chrome.storage?.onChanged?.addListener(handleStorageChange);

  function checkAndHide() {
    if (isKilled || window.CineGlowKilled || !enabled || userRevealed) return;
    const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
    if (!player) return;

    syncDocumentAttr();

    const hideBtn = player.querySelector('.ytp-ce-hide-button-container button');
    if (hideBtn) {
      const isPressed = hideBtn.getAttribute('aria-pressed') === 'true';
      if (!isPressed) {
        try {
          programmaticClick = true;
          hideBtn.click();
        } catch (_) {
        } finally {
          const t = setTimeout(() => {
            programmaticClick = false;
          }, 150);
          if (typeof t?.unref === 'function') t.unref();
        }
        return;
      }
    }

    const ceElements = player.querySelectorAll('.ytp-ce-element');
    if (ceElements.length > 0 && !player.querySelector('.ytp-ce-hide-button-container')) {
      for (const el of ceElements) {
        if (el.style.display !== 'none') {
          el.style.display = 'none';
        }
      }
    }
  }

  function setupPlayer(player) {
    if (!player) return;
    if (currentPlayer === player && mutationObserver) return;
    teardown();

    currentPlayer = player;
    currentPlayer.addEventListener('click', onPlayerClick, true);

    let mutationQueued = false;
    mutationObserver = new MutationObserver(() => {
      if (mutationQueued) return;
      mutationQueued = true;
      queueMicrotask(() => {
        mutationQueued = false;
        checkAndHide();
      });
    });
    mutationObserver.observe(currentPlayer, {
      childList: true,
      subtree: true
    });

    checkAndHide();
  }

  function onPlayerClick(e) {
    if (programmaticClick) return;
    const btn = e.target.closest?.('.ytp-ce-hide-button-container button');
    if (!btn) return;

    const wasPressed = btn.getAttribute('aria-pressed') === 'true';
    if (wasPressed) {
      userRevealed = true;
      syncDocumentAttr();
      restoreHiddenOverlays(currentPlayer);
    } else {
      userRevealed = false;
      syncDocumentAttr();
    }
  }

  function teardown() {
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (currentPlayer) {
      currentPlayer.removeEventListener('click', onPlayerClick, true);
      currentPlayer = null;
    }
  }

  function onPlayerState(e) {
    if (isKilled || window.CineGlowKilled) return;
    const pm = e ? e.detail : window.CineGlowPlayer;
    if (!pm) return;

    if (!pm.isWatchPage) {
      teardown();
      currentVideoId = null;
      userRevealed = false;
      syncDocumentAttr();
      return;
    }

    if (pm.videoId !== currentVideoId) {
      currentVideoId = pm.videoId;
      userRevealed = false;
      syncDocumentAttr();
    }

    if (enabled && pm.player) {
      setupPlayer(pm.player);
    } else if (enabled) {
      checkAndHide();
    }
  }

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    enabled = false;
    window.CineGlowKilled = true;
    syncDocumentAttr();

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    window.CineGlowPlayer?.removeEventListener?.('state-change', onPlayerState);

    const player = currentPlayer || document.querySelector('#movie_player, .html5-video-player');
    teardown();
    restoreHiddenOverlays(player);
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
          sendResponse({ success: true, script: 'hide-endcards.js' });
        }
      }
    });
  }

  window.addEventListener('cineglow:kill-switch', () => {
    teardownKillSwitch();
  }, { once: true });

  window.CineGlowEndCardsTeardown = teardownKillSwitch;

  if (window.CineGlowPlayer) {
    window.CineGlowPlayer.addEventListener('state-change', onPlayerState);
    if (window.CineGlowPlayer.isWatchPage && window.CineGlowPlayer.player) {
      onPlayerState({ detail: window.CineGlowPlayer });
    }
  }

  loadSettings();
})();
