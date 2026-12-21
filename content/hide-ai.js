// content/hide-ai.js
// CineGlow Pro for YouTube - Official AI / Synthetic Content Disclosure Filter
// Author: Giri Manohar Vemula (https://www.linkedin.com/in/manoharv511)
(() => {
  'use strict';

  const CARD_SELECTOR = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-compact-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-playlist-video-renderer',
    'yt-lockup-view-model',
    'ytd-reel-item-renderer',
    'ytm-shorts-lockup-view-model',
    'ytm-shorts-lockup-view-model-v2'
  ].join(', ');

  const CARD_BADGE_SELECTOR = [
    'ytd-badge-supported-renderer',
    'yt-badge-view-model',
    'badge-shape',
    '.yt-badge-shape',
    '.badge',
    '.badge-style-type-simple',
    '[class*="badge"]',
    '[class*="disclosure"]',
    // YouTube dedicated AI disclosure badge-style attributes (newer Polymer builds)
    'yt-badge-shape[badge-style="BADGE_STYLE_TYPE_AI_DISCLOSURE"]',
    'ytd-badge-supported-renderer[badge-style="BADGE_STYLE_TYPE_AI_DISCLOSURE"]',
    '[badge-style*="AI_DISCLOSURE"]'
  ].join(', ');

  const WATCH_DISCLOSURE_SELECTOR = [
    'ytd-video-attributes-renderer',
    'ytd-how-this-content-was-made-section-renderer',
    'yt-attribute-view-model',
    'ytd-info-panel-content-renderer',
    '.ytp-disclosure',
    // Newer badge-style attribute on watch page disclosure panels
    '[badge-style*="AI_DISCLOSURE"]'
  ].join(', ');

  const DESCRIPTION_EXPANDER_SELECTOR = [
    'ytd-text-inline-expander',
    '#description-inline-expander',
    '#plain-snippet-text',
    '#attributed-snippet-text'
  ].join(', ');

  const NON_WATCH_DISCLOSURE_CONTAINER_SELECTOR = [
    DESCRIPTION_EXPANDER_SELECTOR,
    CARD_SELECTOR,
    '#related',
    'ytd-watch-next-secondary-results-renderer',
    '#comments',
    'ytd-comments'
  ].join(', ');

  const MAIN_WORLD_FEED_THROTTLE_MS = 2500;

  const HIDDEN_CARD_ATTR = 'data-cineglow-ai-hidden';
  const WATCH_HIDDEN_ATTR = 'cineglow-ai-watch-hidden';
  const OVERLAY_ID = 'cineglow-ai-disclosure-overlay';

  const OFFICIAL_CARD_BADGE_RE = /\b(altered or synthetic content|made with ai|synthetic content|sound or visuals were significantly edited or digitally generated)\b/i;
  const WATCH_DISCLOSURE_TEXT_RE = /\b(how this content was made|altered or synthetic content|made with ai|sound or visuals were significantly edited or digitally generated)\b/i;
  const WATCH_HEADING_RE = /\bhow this content was made\b/i;
  const WATCH_DETAIL_RE = /\b(altered or synthetic content|made with ai|sound or visuals were significantly edited or digitally generated|synthetic media)\b/i;

  const MAX_DISMISSED_IDS = 200;
  const MAX_KNOWN_DISCLOSED_IDS = 500;
  let hideAiEnabled = false;
  let preferenceChanged = false;
  let feedLocation = null;
  const dirtyCards = new Set();
  const cardsByVideoId = new Map();
  let cardDetails = new WeakMap();
  let isKilled = Boolean(typeof window !== 'undefined' && window.CineGlowKilled);
  let currentVideoId = null;
  let disclosedVideoId = null;
  let disclosureReason = null;
  const dismissedVideoIds = new Set();
  const knownDisclosedVideoIds = new Set();

  function rememberDismissedVideo(videoId) {
    if (!videoId) return;
    if (dismissedVideoIds.size >= MAX_DISMISSED_IDS && !dismissedVideoIds.has(videoId)) {
      const oldest = dismissedVideoIds.values().next().value;
      if (oldest !== undefined) dismissedVideoIds.delete(oldest);
    }
    dismissedVideoIds.add(videoId);
  }

  function rememberKnownDisclosedVideo(videoId) {
    if (!videoId || typeof videoId !== 'string') return false;
    if (knownDisclosedVideoIds.has(videoId)) return false;
    if (knownDisclosedVideoIds.size >= MAX_KNOWN_DISCLOSED_IDS) {
      const oldest = knownDisclosedVideoIds.values().next().value;
      knownDisclosedVideoIds.delete(oldest);
      for (const card of cardsByVideoId.get(oldest) || []) applyCardFilter(card);
    }
    knownDisclosedVideoIds.add(videoId);
    for (const card of cardsByVideoId.get(videoId) || []) applyCardFilter(card);
    return true;
  }

  let domObserver = null;
  let scanScheduled = false;
  let watchDirty = false;

  function affectsDisclosure(m) {
    if (isOverlayNode(m.target)) return false;
    const el = m.target.nodeType === 3 ? m.target.parentElement : m.target;
    if (!el || isInsideNonWatchContainer(el)) return false;
    if (el.closest?.(WATCH_DISCLOSURE_SELECTOR)) return true;
    return [...(m.addedNodes || []), ...(m.removedNodes || [])].some(node =>
      !isOverlayNode(node) && !node.matches?.(NON_WATCH_DISCLOSURE_CONTAINER_SELECTOR) &&
      (node.matches?.(WATCH_DISCLOSURE_SELECTOR) || node.querySelector?.(WATCH_DISCLOSURE_SELECTOR)));
  }
  let playGuardVideo = null;
  let mainWorldCheckTimer = null;
  let lastMainWorldCheckAt = 0;

  function isYouTubeContext() {
    if (typeof window === 'undefined' || !window.location) return false;
    const h = (window.location.hostname || '').toLowerCase();
    return h === '' || h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h.endsWith('.youtu.be');
  }

  function getCurrentWatchVideoId() {
    if (typeof window === 'undefined' || !window.location) return null;
    try {
      const url = new URL(window.location.href);
      const v = url.searchParams?.get?.('v');
      if (v) return v;
      const match = (url.pathname || '').match(/^\/(?:live|shorts)\/([a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    } catch (_) {
      return null;
    }
  }

  function clearPlayGuard() {
    if (playGuardVideo) {
      playGuardVideo.removeEventListener('play', onGuardedVideoPlay, true);
      playGuardVideo = null;
    }
  }

  function shouldBlockWatchPlayer() {
    return Boolean(
      !isKilled &&
      !window.CineGlowKilled &&
      hideAiEnabled &&
      currentVideoId &&
      disclosedVideoId === currentVideoId &&
      !dismissedVideoIds.has(currentVideoId)
    );
  }

  function onGuardedVideoPlay(e) {
    if (!shouldBlockWatchPlayer()) {
      clearPlayGuard();
      return;
    }
    const video = e?.target;
    if (video && typeof video.pause === 'function') {
      try { video.pause(); } catch (_) {}
    }
  }

  function removeWatchOverlay() {
    clearPlayGuard();
    document.documentElement?.removeAttribute(WATCH_HIDDEN_ATTR);
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  function isInsideNonWatchContainer(el) {
    if (!el) return false;
    if (typeof el.closest === 'function') {
      return Boolean(el.closest(NON_WATCH_DISCLOSURE_CONTAINER_SELECTOR));
    }
    let curr = el.parentElement || el.parentNode;
    while (curr) {
      const id = (curr.getAttribute?.('id') || curr.id || '').toLowerCase();
      const tag = (curr.tagName || '').toLowerCase();
      if (
        tag === 'ytd-text-inline-expander' ||
        tag === 'ytd-watch-next-secondary-results-renderer' ||
        tag === 'ytd-comments' ||
        tag === 'ytd-rich-item-renderer' ||
        tag === 'ytd-video-renderer' ||
        tag === 'ytd-compact-video-renderer' ||
        tag === 'ytd-grid-video-renderer' ||
        tag === 'ytd-playlist-video-renderer' ||
        tag === 'yt-lockup-view-model' ||
        tag === 'ytd-reel-item-renderer' ||
        tag === 'ytm-shorts-lockup-view-model' ||
        tag === 'ytm-shorts-lockup-view-model-v2' ||
        id === 'description-inline-expander' ||
        id === 'plain-snippet-text' ||
        id === 'attributed-snippet-text' ||
        id === 'related' ||
        id === 'comments'
      ) return true;
      curr = curr.parentElement || curr.parentNode;
    }
    return false;
  }

  function extractVideoIdFromHref(href) {
    if (!href || typeof href !== 'string') return null;
    try {
      const base = (typeof window !== 'undefined' && window.location?.origin) || 'https://www.youtube.com';
      const url = new URL(href, base);
      const v = url.searchParams?.get?.('v');
      if (v) return v;
      const pathMatch = (url.pathname || '').match(/^\/(?:live|shorts|embed)\/([a-zA-Z0-9_-]+)/);
      if (pathMatch) return pathMatch[1];
      if ((url.hostname || '').toLowerCase() === 'youtu.be') {
        const shortMatch = (url.pathname || '').match(/^\/([a-zA-Z0-9_-]+)/);
        if (shortMatch) return shortMatch[1];
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function getCardVideoId(card) {
    if (!card) return null;
    const direct = card.getAttribute?.('data-video-id');
    if (direct) return direct;
    if (typeof card.querySelectorAll !== 'function') return null;
    const links = card.querySelectorAll('a[href]');
    for (const link of links) {
      const vid = extractVideoIdFromHref(link.getAttribute?.('href'));
      if (vid) return vid;
    }
    return null;
  }

  /**
   * Restore all feed cards hidden by official AI disclosure markers.
   */
  function restoreHiddenCards() {
    const root = document.body || document;
    if (!root || typeof root.querySelectorAll !== 'function') return;
    try {
      for (const card of root.querySelectorAll(`[${HIDDEN_CARD_ATTR}]`)) {
        card.removeAttribute(HIDDEN_CARD_ATTR);
      }
    } catch (_) {}
  }

  /**
   * Return true when an official badge or disclosure child reports synthetic content.
   * Deliberately ignores video titles to avoid false positives.
   * @param {Element} card
   * @returns {boolean}
   */
  function hasOfficialBadgeDisclosure(card) {
    if (!card || typeof card.querySelectorAll !== 'function') return false;
    const badges = card.querySelectorAll(CARD_BADGE_SELECTOR);
    for (const badge of badges) {
      // Dedicated badge-style attribute is an instant match (no text parsing needed)
      const badgeStyle = (badge.getAttribute?.('badge-style') || '').trim();
      if (badgeStyle && badgeStyle.includes('AI_DISCLOSURE')) return true;
      const text = (badge.textContent || '').trim();
      if (text && OFFICIAL_CARD_BADGE_RE.test(text)) return true;
      const aria = (badge.getAttribute?.('aria-label') || '').trim();
      if (aria && OFFICIAL_CARD_BADGE_RE.test(aria)) return true;
    }
    return false;
  }

  function applyCardFilter(card) {
    const details = cardDetails.get(card);
    const hide = details?.badge || knownDisclosedVideoIds.has(details?.videoId);
    if (hide && card.getAttribute(HIDDEN_CARD_ATTR) !== 'true') {
      card.setAttribute(HIDDEN_CARD_ATTR, 'true');
    } else if (!hide && card.hasAttribute(HIDDEN_CARD_ATTR)) {
      card.removeAttribute(HIDDEN_CARD_ATTR);
    }
  }

  function unindexCard(card) {
    const videoId = cardDetails.get(card)?.videoId;
    const cards = cardsByVideoId.get(videoId);
    cards?.delete(card);
    if (cards?.size === 0) cardsByVideoId.delete(videoId);
    cardDetails.delete(card);
  }

  function indexCard(card) {
    unindexCard(card);
    const videoId = getCardVideoId(card);
    cardDetails.set(card, { videoId, badge: hasOfficialBadgeDisclosure(card) });
    if (videoId) {
      if (!cardsByVideoId.has(videoId)) cardsByVideoId.set(videoId, new Set());
      cardsByVideoId.get(videoId).add(card);
    }
    applyCardFilter(card);
  }

  function scanFeeds() {
    if (isKilled || window.CineGlowKilled || !hideAiEnabled || !isYouTubeContext()) return;
    cardsByVideoId.clear();
    cardDetails = new WeakMap();
    feedLocation = window.location.href;
    for (const card of (document.body || document).querySelectorAll(CARD_SELECTOR)) indexCard(card);
  }

  function queueChangedCards(mutations) {
    for (const mutation of mutations) {
      const node = mutation.target;
      if (isOverlayNode(node)) continue;
      let card = (node?.nodeType === 3 ? node.parentElement : node)?.closest?.(CARD_SELECTOR);
      while (card) {
        dirtyCards.add(card);
        card = card.parentElement?.closest?.(CARD_SELECTOR);
      }
      for (const added of mutation.addedNodes || []) {
        if (isOverlayNode(added)) continue;
        if (added.matches?.(CARD_SELECTOR)) dirtyCards.add(added);
        for (const child of added.querySelectorAll?.(CARD_SELECTOR) || []) dirtyCards.add(child);
      }
      for (const removed of mutation.removedNodes || []) {
        if (isOverlayNode(removed)) continue;
        if (removed.matches?.(CARD_SELECTOR)) dirtyCards.add(removed);
        for (const child of removed.querySelectorAll?.(CARD_SELECTOR) || []) dirtyCards.add(child);
      }
    }
  }

  /**
   * Detect structured Watch Page official disclosure panels outside free-form description expanders.
   * @returns {string|null}
   */
  function detectWatchDomDisclosure() {
    const root = document.body || document;
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    const nodes = root.querySelectorAll(WATCH_DISCLOSURE_SELECTOR);
    for (const el of nodes) {
      // Never inspect free-form creator descriptions, recommendation cards, or comments
      if (isInsideNonWatchContainer(el)) continue;
      // Dedicated badge-style attribute is an instant match even without text content
      const badgeStyle = (el.getAttribute?.('badge-style') || '').trim();
      if (badgeStyle && badgeStyle.includes('AI_DISCLOSURE')) {
        const label = (el.textContent || el.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim();
        return label ? label.slice(0, 120) : 'Altered or synthetic content';
      }
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const aria = (el.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim();
      const candidate = text || aria;
      if (!candidate) continue;
      const tag = el.tagName?.toLowerCase();
      if (tag === 'ytd-video-attributes-renderer') {
        if (WATCH_HEADING_RE.test(candidate) && WATCH_DETAIL_RE.test(candidate)) {
          return 'Altered or synthetic content';
        }
        continue;
      }
      if (tag === 'ytd-how-this-content-was-made-section-renderer') {
        if (WATCH_DISCLOSURE_TEXT_RE.test(candidate)) {
          return WATCH_DETAIL_RE.test(candidate)
            ? candidate.slice(0, 120)
            : 'How this content was made: Altered or synthetic content';
        }
        continue;
      }
      if (WATCH_DISCLOSURE_TEXT_RE.test(candidate) && candidate.length <= 220) {
        return WATCH_DETAIL_RE.test(candidate)
          ? candidate.slice(0, 120)
          : 'How this content was made: Altered or synthetic content';
      }
    }
    return null;
  }

  function navigateNextOrBack(player) {
    try {
      if (player && typeof player.nextVideo === 'function') {
        const nextBtn = player.querySelector?.('.ytp-next-button');
        const nextHref = nextBtn?.getAttribute?.('href');
        if (nextHref) {
          player.nextVideo();
          return;
        }
      }
      const nextLink = document.querySelector('.ytp-next-button[href]');
      if (nextLink && typeof nextLink.click === 'function') {
        nextLink.click();
        return;
      }
      if (typeof window.history?.back === 'function') {
        window.history.back();
      }
    } catch (_) {}
  }

  function getActivePlayer() {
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

  function getActiveVideo(player) {
    return player?.querySelector?.('video.html5-main-video') ||
      player?.querySelector?.('video') ||
      document.querySelector('video.html5-main-video') ||
      document.querySelector('video');
  }

  function syncWatchBlockingUi() {
    if (!shouldBlockWatchPlayer()) {
      removeWatchOverlay();
      return;
    }

    const player = getActivePlayer();
    const video = getActiveVideo(player);
    if (document.documentElement?.getAttribute?.(WATCH_HIDDEN_ATTR) !== 'true') {
      document.documentElement?.setAttribute(WATCH_HIDDEN_ATTR, 'true');
    }

    if (video) {
      if (playGuardVideo && playGuardVideo !== video) {
        clearPlayGuard();
      }
      if (playGuardVideo !== video) {
        video.addEventListener('play', onGuardedVideoPlay, true);
        playGuardVideo = video;
      }
      if (!video.paused && typeof video.pause === 'function') {
        try { video.pause(); } catch (_) {}
      }
    }

    const host = player || document.body;
    if (!host) return;

    let overlay = document.getElementById(OVERLAY_ID);
    const reasonText = disclosureReason || 'Altered or synthetic content';

    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.className = 'cineglow-ai-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-label', 'AI content disclosure notice');

      const card = document.createElement('div');
      card.className = 'cineglow-ai-card';

      const pill = document.createElement('span');
      pill.className = 'cineglow-ai-pill';
      pill.textContent = 'YouTube Official Disclosure';

      const heading = document.createElement('h2');
      heading.className = 'cineglow-ai-title';
      heading.textContent = 'AI or Synthetic Content Detected';

      const subtitle = document.createElement('p');
      subtitle.className = 'cineglow-ai-reason';
      subtitle.textContent = reasonText;

      const actions = document.createElement('div');
      actions.className = 'cineglow-ai-actions';

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'cineglow-ai-btn cineglow-ai-btn-primary';
      nextBtn.textContent = 'Skip to Next';
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        navigateNextOrBack(getActivePlayer());
      });

      const watchBtn = document.createElement('button');
      watchBtn.type = 'button';
      watchBtn.className = 'cineglow-ai-btn cineglow-ai-btn-secondary';
      watchBtn.textContent = 'Watch Anyway';
      watchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        rememberDismissedVideo(currentVideoId);
        removeWatchOverlay();
        const v = getActiveVideo(getActivePlayer());
        if (v && v.paused && typeof v.play === 'function') {
          try {
            const p = v.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch (_) {}
        }
      });

      actions.appendChild(nextBtn);
      actions.appendChild(watchBtn);
      card.appendChild(pill);
      card.appendChild(heading);
      card.appendChild(subtitle);
      card.appendChild(actions);
      overlay.appendChild(card);
      host.appendChild(overlay);
    } else {
      const subtitle = overlay.querySelector('.cineglow-ai-reason');
      if (subtitle && subtitle.textContent !== reasonText) {
        subtitle.textContent = reasonText;
      }
    }
  }

  function clearMainWorldCheckTimer() {
    if (mainWorldCheckTimer) {
      clearTimeout(mainWorldCheckTimer);
      mainWorldCheckTimer = null;
    }
  }

  function requestMainWorldDisclosureCheck() {
    if (isKilled || window.CineGlowKilled || !hideAiEnabled || !isYouTubeContext()) return;
    lastMainWorldCheckAt = Date.now();
    clearMainWorldCheckTimer();
    if (typeof window.postMessage === 'function') {
      try {
        window.postMessage({ type: 'CINEGLOW_CHECK_AI_DISCLOSURE' }, window.location.origin);
        window.postMessage({ type: 'CINEGLOW_CHECK_FEED_AI_DISCLOSURES' }, window.location.origin);
      } catch (_) {}
    }
  }

  function scheduleMainWorldDisclosureCheck() {
    if (isKilled || window.CineGlowKilled || !hideAiEnabled || !isYouTubeContext()) return;
    const elapsed = Date.now() - lastMainWorldCheckAt;
    if (elapsed >= MAIN_WORLD_FEED_THROTTLE_MS) {
      requestMainWorldDisclosureCheck();
      return;
    }
    if (!mainWorldCheckTimer && typeof setTimeout === 'function') {
      mainWorldCheckTimer = setTimeout(() => {
        mainWorldCheckTimer = null;
        if (!isKilled && !window.CineGlowKilled && hideAiEnabled && isYouTubeContext()) {
          requestMainWorldDisclosureCheck();
        }
      }, MAIN_WORLD_FEED_THROTTLE_MS - elapsed);
      if (typeof mainWorldCheckTimer?.unref === 'function') {
        mainWorldCheckTimer.unref();
      }
    }
  }

  function scanWatchDisclosure() {
    if (isKilled || window.CineGlowKilled || !isYouTubeContext()) return;
    const vid = getCurrentWatchVideoId();
    if (vid !== currentVideoId) {
      currentVideoId = vid;
      disclosedVideoId = null;
      disclosureReason = null;
      removeWatchOverlay();
    }
    if (!hideAiEnabled || !currentVideoId) {
      removeWatchOverlay();
      return;
    }
    const domReason = detectWatchDomDisclosure();
    if (domReason) {
      disclosedVideoId = currentVideoId;
      disclosureReason = domReason;
      rememberKnownDisclosedVideo(currentVideoId);
    }
    syncWatchBlockingUi();
  }

  function runScan() {
    scanScheduled = false;
    if (isKilled || window.CineGlowKilled) return;
    if (!hideAiEnabled) return;
    for (const card of dirtyCards) {
      if (card.isConnected) {
        indexCard(card);
        // Pass the element through the DOM. Its Polymer data is visible only in MAIN.
        card.dispatchEvent(new Event('cineglow:ai-feed-card-changed', { bubbles: true }));
      } else {
        unindexCard(card);
        applyCardFilter(card);
      }
    }
    if (dirtyCards.size || watchDirty) scheduleMainWorldDisclosureCheck();
    dirtyCards.clear();
    if (watchDirty) scanWatchDisclosure();
    watchDirty = false;
  }

  function scheduleScan() {
    if (scanScheduled || isKilled || window.CineGlowKilled || !hideAiEnabled) return;
    scanScheduled = true;
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(runScan);
    } else {
      Promise.resolve().then(runScan);
    }
  }

  function isOverlayNode(node) {
    if (!node) return false;
    const el = node.nodeType === 3 ? (node.parentElement || node.parentNode) : node;
    if (!el) return false;
    if (el.id === OVERLAY_ID) return true;
    return Boolean(typeof el.closest === 'function' && el.closest(`#${OVERLAY_ID}`));
  }

  function isOverlayOnlyMutations(mutations) {
    if (!Array.isArray(mutations) || mutations.length === 0) return false;
    for (const m of mutations) {
      if (isOverlayNode(m?.target)) continue;
      const added = Array.from(m?.addedNodes || []);
      const removed = Array.from(m?.removedNodes || []);
      if (added.length === 0 && removed.length === 0) return false;
      if (!added.every(isOverlayNode) || !removed.every(isOverlayNode)) return false;
    }
    return true;
  }

  function ensureObserver() {
    if (domObserver || isKilled || window.CineGlowKilled || !hideAiEnabled || !isYouTubeContext()) return;
    if (typeof MutationObserver !== 'function') return;
    const target = document.body || document.documentElement;
    if (!target) return;
    domObserver = new MutationObserver((mutations) => {
      if (isOverlayOnlyMutations(mutations)) return;
      queueChangedCards(mutations);
      if (getCurrentWatchVideoId() && mutations.some(affectsDisclosure)) watchDirty = true;
      if (dirtyCards.size || watchDirty) scheduleScan();
    });
    domObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['href', 'data-video-id', 'badge-style', 'aria-label']
    });
  }

  function disconnectObserver() {
    clearMainWorldCheckTimer();
    scanScheduled = false;
    watchDirty = false;
    dirtyCards.clear();
    cardsByVideoId.clear();
    cardDetails = new WeakMap();
    feedLocation = null;
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
  }

  function applyEnabledState(nextEnabled) {
    const enabled = Boolean(nextEnabled);
    if (enabled === hideAiEnabled) return;
    hideAiEnabled = enabled;
    window.postMessage({ type: 'CINEGLOW_SET_HIDE_AI_STATE', enabled }, window.location.origin);
    if (!hideAiEnabled) {
      disconnectObserver();
      restoreHiddenCards();
      removeWatchOverlay();
      return;
    }
    ensureObserver();
    scanFeeds();
    scanWatchDisclosure();
    requestMainWorldDisclosureCheck();
  }

  function handleWindowMessage(event) {
    if (isKilled || window.CineGlowKilled || !hideAiEnabled) return;
    if (!event || event.source !== window || event.origin !== window.location.origin) return;

    if (event.data?.type === 'CINEGLOW_FEED_AI_DISCLOSURES_RESPONSE') {
      const ids = Array.isArray(event.data.videoIds) ? event.data.videoIds : [];
      for (const id of ids) rememberKnownDisclosedVideo(id);
      return;
    }

    if (event.data?.type !== 'CINEGLOW_AI_DISCLOSURE_RESPONSE') return;

    const { videoId, disclosed, reason } = event.data;
    const activeId = getCurrentWatchVideoId();
    if (!videoId || videoId !== activeId) return;

    currentVideoId = activeId;
    if (disclosed) {
      disclosedVideoId = videoId;
      disclosureReason = typeof reason === 'string' && reason.trim()
        ? reason.trim()
        : 'Altered or synthetic content';
      rememberKnownDisclosedVideo(videoId);
      syncWatchBlockingUi();
    } else if (disclosedVideoId === videoId && !detectWatchDomDisclosure()) {
      disclosedVideoId = null;
      disclosureReason = null;
      removeWatchOverlay();
    }
  }

  function handleNavigate(event) {
    if (isKilled || window.CineGlowKilled || !hideAiEnabled) return;
    if (window.location.href !== feedLocation) {
      scanFeeds();
      scanWatchDisclosure();
      requestMainWorldDisclosureCheck();
    } else if (event?.type === 'yt-page-data-updated' || getCurrentWatchVideoId() !== currentVideoId) {
      watchDirty = true;
      scheduleScan();
    } else if (event?.type === 'state-change' && disclosedVideoId) {
      syncWatchBlockingUi();
    }
  }

  function handleStorageChange(changes, area) {
    if (isKilled || window.CineGlowKilled) return;
    if (area === 'managed' && changes?.KillSwitch?.newValue === true) {
      teardownKillSwitch();
      return;
    }
    if (area === 'local' && changes?.auraKillSwitchActive?.newValue === true) {
      teardownKillSwitch();
      return;
    }
    if (area === 'sync' && changes && 'hideAiVideos' in changes) {
      preferenceChanged = true;
      applyEnabledState(Boolean(changes.hideAiVideos.newValue));
    }
  }

  function teardownKillSwitch() {
    if (isKilled) return;
    if (hideAiEnabled) applyEnabledState(false);
    isKilled = true;
    disclosedVideoId = null;
    disclosureReason = null;
    lastMainWorldCheckAt = 0;
    dismissedVideoIds.clear();
    knownDisclosedVideoIds.clear();
    disconnectObserver();
    restoreHiddenCards();
    removeWatchOverlay();

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    window.removeEventListener('message', handleWindowMessage);
    document.removeEventListener('yt-navigate-start', handleNavigate);
    document.removeEventListener('yt-navigate-finish', handleNavigate);
    document.removeEventListener('yt-page-data-updated', handleNavigate);
    window.removeEventListener('popstate', handleNavigate);
    window.CineGlowPlayer?.removeEventListener?.('state-change', handleNavigate);
  }

  function handleRuntimeMessage(message, _sender, sendResponse) {
    if (message?.type === 'AURA_EMERGENCY_KILL_SWITCH') {
      teardownKillSwitch();
      if (typeof sendResponse === 'function') sendResponse({ ok: true });
    }
  }

  async function init() {
    if (isKilled || window.CineGlowKilled || !isYouTubeContext()) return;
    try {
      const [local, managed, stored] = await Promise.all([
        chrome.storage?.local?.get?.(['auraKillSwitchActive']).catch(() => ({})),
        chrome.storage?.managed?.get?.(['KillSwitch']).catch(() => ({})),
        chrome.storage?.sync?.get?.({ hideAiVideos: false }).catch(() => ({}))
      ]);
      if (local?.auraKillSwitchActive || managed?.KillSwitch) {
        teardownKillSwitch();
        return;
      }
      if (!isKilled && !window.CineGlowKilled && !preferenceChanged) {
        applyEnabledState(Boolean(stored?.hideAiVideos));
      }
    } catch (err) {
      console.warn('[CineGlow HideAI] Initialization error:', err);
    }
  }

  if (typeof window !== 'undefined') {
    window.CineGlowHideAi = {
      scanFeeds,
      scanWatchDisclosure,
      applyEnabledState,
      teardownKillSwitch,
      getState: () => ({
        isKilled,
        hideAiEnabled,
        currentVideoId,
        disclosedVideoId,
        disclosureReason,
        dismissedCount: dismissedVideoIds.size
      })
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
  }
  chrome.storage?.onChanged?.addListener(handleStorageChange);
  window.addEventListener('message', handleWindowMessage);
  document.addEventListener('yt-navigate-start', handleNavigate);
  document.addEventListener('yt-navigate-finish', handleNavigate);
  document.addEventListener('yt-page-data-updated', handleNavigate);
  window.addEventListener('popstate', handleNavigate);
  window.addEventListener('cineglow:kill-switch', teardownKillSwitch, { once: true });
  if (window.CineGlowPlayer?.addEventListener) {
    window.CineGlowPlayer.addEventListener('state-change', handleNavigate);
  }

  init();
})();
