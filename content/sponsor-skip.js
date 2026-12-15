// content/sponsor-skip.js
// CineGlow Pro for YouTube - Creator Branded Content & Sponsor Segment Skipping Engine
// Author: Giri Manohar Vemula (https://www.linkedin.com/in/manoharv511)

(() => {
  'use strict';

  if (typeof window !== 'undefined' && window.CineGlowKilled) return;

  const DEFAULT_CATEGORIES = Object.freeze(['sponsor', 'selfpromo', 'interaction']);
  const SPONSOR_NOTICE_CLASS = 'cineglow-sponsor-notice';
  const SPONSOR_MARKERS_CLASS = 'cineglow-sponsor-markers';
  const SPONSOR_MARKER_CLASS = 'cineglow-sponsor-marker';

  let settings = {
    sponsorBlockEnabled: true,
    sponsorBlockMode: 'skip', // 'skip' | 'fastforward'
    sponsorBlockCategories: ['sponsor', 'selfpromo', 'interaction'],
    sponsorBlockNotice: true
  };

  let isKilled = false;
  let isThirdPartyDisabled = false;
  let currentVideoId = null;
  let activeVideo = null;
  let activePlayer = null;
  let segments = [];
  const segmentCache = new Map();
  let chapterObserver = null;
  let chapterRoot = null;
  const unskippedSegments = new Set();
  let abortController = null;
  let segmentRequest = 0;
  let activeNoticeEl = null;
  let noticeDismissTimer = null;
  let nextSegmentTimer = 0;
  let isFastForwarding = false;
  let currentFastForwardSegment = null;
  let preFastForwardSpeed = 1.0;
  let preFastForwardMuted = false;
  let markerContainer = null;

  function isContextValid() {
    try {
      if (typeof chrome === 'undefined') return true;
      if (!chrome.runtime || !chrome.runtime.id) return false;
      if (typeof chrome.runtime.getManifest === 'function') {
        return Boolean(chrome.runtime.getManifest());
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function checkContextOrTeardown() {
    if (!isContextValid()) {
      try { teardownKillSwitch(); } catch (_) {}
      return false;
    }
    return true;
  }

  function safeSendMessage(msg, callback) {
    if (!isContextValid()) {
      if (typeof callback === 'function') callback(null);
      return;
    }
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
        chrome.runtime.sendMessage(msg, (response) => {
          try {
            if (chrome.runtime?.lastError) {
              if (typeof callback === 'function') callback(null);
            } else if (typeof callback === 'function') {
              callback(response);
            }
          } catch (_) {
            if (typeof callback === 'function') callback(null);
          }
        });
        return;
      }
    } catch (_) {}
    if (typeof callback === 'function') callback(null);
  }

  function formatTime(seconds) {
    if (seconds == null || isNaN(seconds)) return '0:00';
    const s = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  function formatCategory(cat) {
    switch (cat) {
      case 'sponsor': return 'Sponsor';
      case 'selfpromo': return 'Self-Promo';
      case 'interaction': return 'Interaction';
      case 'intro': return 'Intro';
      case 'outro': return 'Outro';
      case 'preview': return 'Preview';
      case 'filler': return 'Filler';
      default: return 'Sponsorship';
    }
  }

  function getCategoryColor(cat) {
    switch (cat) {
      case 'sponsor': return '#00d26a';
      case 'selfpromo': return '#f5a623';
      case 'interaction': return '#9b59b6';
      case 'intro': return '#3498db';
      case 'outro': return '#00b4d8';
      default: return '#00f0ff';
    }
  }

  function getVideoId() {
    if (typeof window === 'undefined') return null;
    const urlParams = new URLSearchParams(window.location.search);
    const v = urlParams.get('v');
    if (v) return v;

    if (window.location.pathname.startsWith('/shorts/')) {
      const parts = window.location.pathname.split('/shorts/');
      if (parts[1]) return parts[1].split('/')[0].split('?')[0];
    }
    if (window.location.pathname.startsWith('/live/')) {
      const parts = window.location.pathname.split('/live/');
      if (parts[1]) return parts[1].split('/')[0].split('?')[0];
    }
    if (window.location.pathname.startsWith('/embed/')) {
      const parts = window.location.pathname.split('/embed/');
      if (parts[1]) return parts[1].split('/')[0].split('?')[0];
    }

    const miniLink = document.querySelector('.ytp-miniplayer a.ytp-title-link[href*="v="], ytd-miniplayer a[href*="v="]');
    if (miniLink) {
      try {
        const u = new URL(miniLink.getAttribute('href'), window.location.origin);
        const mv = u.searchParams.get('v');
        if (mv) return mv;
      } catch (_) {}
    }

    return window.CineGlowPlayer?.videoId || null;
  }

  function getActivePlayerElement() {
    const path = window.location?.pathname || '';
    if (path.startsWith('/shorts/')) {
      const shortsPlayer = document.querySelector('#shorts-player');
      if (shortsPlayer) return shortsPlayer;
    }
    const moviePlayer = document.getElementById('movie_player');
    if (moviePlayer && !moviePlayer.closest?.('[hidden]')) {
      return moviePlayer;
    }
    return activePlayer || document.querySelector('#shorts-player, .html5-video-player') || moviePlayer;
  }

  function findPlayerVideo(player) {
    return player?.querySelector?.('video.html5-main-video') || player?.querySelector?.('video') ||
      document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  function isAdActive() {
    try {
      const playerEl = getActivePlayerElement();
      return Boolean(playerEl && (playerEl.classList.contains('ad-showing') || playerEl.classList.contains('ad-interrupting')));
    } catch (_) {
      return false;
    }
  }

  function clearNextSegmentTimer() {
    if (nextSegmentTimer) {
      clearTimeout(nextSegmentTimer);
      nextSegmentTimer = 0;
    }
  }

  // Event-driven boundary scheduler: 0% CPU between sponsor segments
  let trackedVideoId = getVideoId() || null;
  let lastObservedPlaybackTime = 0;
  let maxObservedPlaybackTime = 0;
  let programmaticSeek = null;
  let lastNoticedSkip = { id: null, at: 0 };
  const skipRetryState = new Map();
  let lastUserScrubInputAt = 0;
  let scrubListenersAttached = false;

  const SCRUB_TIMELINE_SELECTOR = '.ytp-progress-bar, .ytp-progress-bar-container, .ytp-scrubber-container, .ytp-scrubber-button';
  const SCRUB_KEY_CODES = new Set([
    'ArrowLeft', 'ArrowRight', 'KeyJ', 'KeyL', 'Home', 'End',
    'Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'
  ]);

  function resetVideoTracking(initialTime = 0) {
    const safeTime = Number.isFinite(initialTime) ? initialTime : 0;
    lastObservedPlaybackTime = safeTime;
    maxObservedPlaybackTime = 0;
    programmaticSeek = null;
    lastNoticedSkip = { id: null, at: 0 };
  }

  function syncTrackedVideoId(initialTime = 0) {
    const vid = getVideoId() || null;
    if (vid !== trackedVideoId) {
      clearNextSegmentTimer();
      if (isFastForwarding) cleanupPlaybackModifications(activeVideo);
      trackedVideoId = vid;
      resetVideoTracking(initialTime);
      skipRetryState.clear();
    }
  }

  function onUserScrubPointerDown(e) {
    if (isKilled) return;
    if (e?.target?.closest?.(SCRUB_TIMELINE_SELECTOR)) {
      lastUserScrubInputAt = Date.now();
    }
  }

  function onUserScrubKeyDown(e) {
    if (isKilled || !e) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target;
    const tag = (target?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    if (SCRUB_KEY_CODES.has(e.code)) {
      lastUserScrubInputAt = Date.now();
    }
  }

  function ensureUserScrubListeners() {
    if (scrubListenersAttached || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    scrubListenersAttached = true;
    document.addEventListener('pointerdown', onUserScrubPointerDown, { capture: true, passive: true });
    document.addEventListener('mousedown', onUserScrubPointerDown, { capture: true, passive: true });
    document.addEventListener('keydown', onUserScrubKeyDown, { capture: true, passive: true });
  }

  function hasRecentUserScrub() {
    return (Date.now() - lastUserScrubInputAt) < 2500;
  }

  function isElementActuallyVisible(el) {
    if (!el) return false;
    if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const style = window.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
          return false;
        }
      } catch (_) {}
    }
    if (typeof el.getClientRects === 'function') {
      try {
        const rects = el.getClientRects();
        if (rects && rects.length === 0) return false;
      } catch (_) {}
    }
    if (typeof el.getBoundingClientRect === 'function') {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
      } catch (_) {}
    }
    return true;
  }

  function isLiveStream(video) {
    if (!video || !isFinite(video.duration)) return true;

    const playerRoot = video.closest?.('#movie_player, #shorts-player, .html5-video-player')
      || document.querySelector('#movie_player, #shorts-player, .html5-video-player');
    const candidates = [];
    const seen = new Set();

    const collect = (node) => {
      if (node && !seen.has(node)) {
        seen.add(node);
        candidates.push(node);
      }
    };

    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.ytp-live, .ytp-live-badge').forEach(collect);
    }
    const single = document.querySelector('.ytp-live, .ytp-live-badge');
    collect(single);

    for (const el of candidates) {
      if (playerRoot) {
        const ownerPlayer = el.closest?.('#movie_player, #shorts-player, .html5-video-player');
        if (ownerPlayer && ownerPlayer !== playerRoot) continue;
      }
      // YouTube keeps a static <button class="ytp-live-badge"> inside .ytp-time-display on all VODs
      if (el.classList?.contains('ytp-live-badge')) {
        const timeDisplay = el.closest?.('.ytp-time-display');
        if (timeDisplay && !timeDisplay.classList?.contains('ytp-live')) continue;
      }
      if (isElementActuallyVisible(el)) return true;
    }
    return false;
  }

  function hasUsableMedia(video) {
    return video && !video.error && video.readyState !== 0;
  }

  function scheduleNextSegmentCheck() {
    clearNextSegmentTimer();
    if (isKilled || !settings.sponsorBlockEnabled || !segments.length || getVideoId() !== currentVideoId) return;

    const video = activeVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!hasUsableMedia(video) || video.paused || video.ended || !isFinite(video.duration)) return;

    const activeCategories = settings.sponsorBlockCategories?.length > 0
      ? settings.sponsorBlockCategories
      : DEFAULT_CATEGORIES;

    const nowTime = video.currentTime;
    const rate = Math.max(0.1, video.playbackRate || 1);
    let nextBoundarySec = Infinity;

    for (const seg of segments) {
      if (seg.source === 'chapter') continue;
      if (!activeCategories.includes(seg.category) || unskippedSegments.has(seg.id)) continue;
      if (nowTime < seg.start) {
        nextBoundarySec = Math.min(nextBoundarySec, seg.start - nowTime);
        break; // segments are sorted by start ascending
      }
      if (nowTime >= seg.start && nowTime < seg.end) {
        nextBoundarySec = Math.min(nextBoundarySec, Math.max(0.02, seg.end - nowTime));
        break;
      }
    }

    if (Number.isFinite(nextBoundarySec)) {
      const delayMs = Math.max(15, Math.min(30_000, (nextBoundarySec / rate) * 1000));
      nextSegmentTimer = setTimeout(() => {
        nextSegmentTimer = 0;
        checkSegmentState();
      }, delayMs);
      if (typeof nextSegmentTimer?.unref === 'function') nextSegmentTimer.unref();
    }
  }

  async function loadSettings() {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown()) return;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage) {
        const [local, managed, stored] = await Promise.all([
          chrome.storage.local?.get(['auraKillSwitchActive']).catch(() => ({})),
          chrome.storage.managed?.get(['DisableThirdPartyAPIs', 'KillSwitch']).catch(() => ({})),
          chrome.storage.sync?.get([
            'sponsorBlockEnabled',
            'sponsorBlockMode',
            'sponsorBlockCategories',
            'sponsorBlockNotice'
          ]).catch(() => ({}))
        ]);

        if (local?.auraKillSwitchActive || managed?.KillSwitch) {
          teardownKillSwitch();
          return;
        }
        if (managed?.DisableThirdPartyAPIs) {
          isThirdPartyDisabled = true;
        }

        if (stored.sponsorBlockEnabled !== undefined) {
          settings.sponsorBlockEnabled = Boolean(stored.sponsorBlockEnabled);
        } else if (typeof AURA_DEFAULTS !== 'undefined' && AURA_DEFAULTS.sponsorBlockEnabled !== undefined) {
          settings.sponsorBlockEnabled = Boolean(AURA_DEFAULTS.sponsorBlockEnabled);
        }

        if (stored.sponsorBlockMode) {
          settings.sponsorBlockMode = stored.sponsorBlockMode;
        } else if (typeof AURA_DEFAULTS !== 'undefined' && AURA_DEFAULTS.sponsorBlockMode) {
          settings.sponsorBlockMode = AURA_DEFAULTS.sponsorBlockMode;
        }

        if (Array.isArray(stored.sponsorBlockCategories)) {
          settings.sponsorBlockCategories = stored.sponsorBlockCategories;
        } else if (typeof AURA_DEFAULTS !== 'undefined' && Array.isArray(AURA_DEFAULTS.sponsorBlockCategories)) {
          settings.sponsorBlockCategories = AURA_DEFAULTS.sponsorBlockCategories;
        }

        if (stored.sponsorBlockNotice !== undefined) {
          settings.sponsorBlockNotice = Boolean(stored.sponsorBlockNotice);
        }
      }
    } catch (_) {}

    if (!settings.sponsorBlockEnabled) {
      stopChapterWatch();
      clearNextSegmentTimer();
      cleanupPlaybackModifications();
      removeMarkers();
      dismissNotice();
    } else {
      updateForCurrentVideo();
    }
  }

  const handleStorageChange = (changes, area) => {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown()) return;
    if (area === 'managed') {
      if (changes.KillSwitch?.newValue === true) {
        teardownKillSwitch();
        return;
      }
      if ('DisableThirdPartyAPIs' in changes) {
        isThirdPartyDisabled = changes.DisableThirdPartyAPIs.newValue === true;
        updateForCurrentVideo();
      }
    }
    if (area === 'local' && changes.auraKillSwitchActive?.newValue === true) {
      teardownKillSwitch();
      return;
    }
    if (area === 'sync') {
      let changed = false;
      if ('sponsorBlockEnabled' in changes) {
        settings.sponsorBlockEnabled = Boolean(changes.sponsorBlockEnabled.newValue);
        changed = true;
      }
      if ('sponsorBlockMode' in changes) {
        const oldMode = settings.sponsorBlockMode;
        settings.sponsorBlockMode = changes.sponsorBlockMode.newValue;
        if (oldMode === 'fastforward' && settings.sponsorBlockMode !== 'fastforward') {
          cleanupPlaybackModifications();
        }
        changed = true;
      }
      let categoriesChanged = false;
      if ('sponsorBlockCategories' in changes && Array.isArray(changes.sponsorBlockCategories.newValue)) {
        const nextCats = changes.sponsorBlockCategories.newValue;
        categoriesChanged = JSON.stringify(nextCats) !== JSON.stringify(settings.sponsorBlockCategories);
        settings.sponsorBlockCategories = nextCats;
        changed = true;
      }
      if ('sponsorBlockNotice' in changes) {
        settings.sponsorBlockNotice = Boolean(changes.sponsorBlockNotice.newValue);
      }
      if (changed) {
        if (!settings.sponsorBlockEnabled) {
          stopChapterWatch();
          segmentRequest++;
          abortController?.abort();
          segments = [];
          programmaticSeek = null;
          clearNextSegmentTimer();
          cleanupPlaybackModifications();
          removeMarkers();
          dismissNotice();
        } else if (categoriesChanged || 'sponsorBlockEnabled' in changes) {
          updateForCurrentVideo(true);
        } else {
          renderMarkers();
          checkSegmentState();
        }
      }
    }
  };
  chrome.storage?.onChanged?.addListener(handleStorageChange);

  const SPONSOR_KEYWORDS = /\b(sponsors?|sponsored|sponsorships?|our sponsor|a word from our sponsor|thanks to our sponsor|(?:brand|paid|official|channel|sponsor(?:ed)?)\s+partners?|ad\s*breaks?|(?:brand|channel|self|video|paid)\s+promo(?:tion)?s?|brand\s*deals?|paid\s*promotions?|merch\s*plug|merch(?:andise)?\s+(?:plug|drop|store|link|haul|shoutout|discount)|patreon\s*(?:shoutouts?|supporters?|backers?|tiers?|plug)|support\s+(?:us\s+)?on\s+patreon)\b/i;
  const SPONSOR_EXCLUSION_KEYWORDS = /\b(no\s+sponsor(?:s|ed)?|non[-\s]*sponsored|not\s+(?:a\s+)?sponsor(?:s|ed)?|without\s+sponsor(?:s|ed)?|unsponsored|how\s+to\s+get\s+sponsors?|merch\s+store\s+tour|(?:pawn|chess)\s+promotions?|(?:sports?|league|division|relegation)\s+promotions?|promotion\s+(?:race|battle|playoffs?|relegation)|unboxings?|unboxing|patreon\s+(?:q\s*&?\s*a|qa|questions?(?:\s+and\s+answers?)?))\b/i;

  function isSponsorTitle(title) {
    if (!title || typeof title !== 'string') return false;
    const trimmed = title.trim();
    if (!trimmed) return false;
    if (SPONSOR_EXCLUSION_KEYWORDS.test(trimmed)) return false;
    return SPONSOR_KEYWORDS.test(trimmed);
  }

  function detectChaptersFromDOM() {
    if (typeof document === 'undefined') return [];
    const detected = [];
    const root = getActivePlayerElement() || document.body || document;
    const video = activeVideo || findPlayerVideo(root);

    function calcFallbackEnd(start, nextStart) {
      if (typeof nextStart === 'number' && !isNaN(nextStart) && nextStart > start) {
        return nextStart;
      }
      const dur = (video && typeof video.duration === 'number' && isFinite(video.duration)) ? video.duration : (start + 20);
      return Math.min(start + 20, dur);
    }

    try {
      const player = getActivePlayerElement();
      if (player && typeof player.getChapters === 'function') {
        const chs = player.getChapters();
        if (Array.isArray(chs)) {
          for (let i = 0; i < chs.length; i++) {
            const ch = chs[i];
            if (ch?.title && isSponsorTitle(ch.title)) {
              const start = Number(ch.time ?? ch.start_time ?? 0);
              let nextStart = null;
              for (let j = i + 1; j < chs.length; j++) {
                const ns = Number(chs[j]?.time ?? chs[j]?.start_time ?? NaN);
                if (!isNaN(ns) && ns > start) {
                  nextStart = ns;
                  break;
                }
              }
              const end = Number(ch.end_time || (ch.duration ? start + ch.duration : calcFallbackEnd(start, nextStart)));
              if (end > start) {
                detected.push({
                  id: `chapter_${start}_${end}`,
                  start,
                  end,
                  category: 'sponsor',
                  actionType: 'skip',
                  title: ch.title,
                  source: 'chapter'
                });
              }
            }
          }
        }
      }
    } catch (_) {}

    try {
      const chapterMarkers = root.querySelectorAll('.ytp-chapter-container, .ytp-chapter-marker');
      for (let i = 0; i < chapterMarkers.length; i++) {
        const cm = chapterMarkers[i];
        const title = cm.getAttribute('title') || cm.getAttribute('aria-label') || '';
        const rawStart = cm.dataset?.start ?? cm.getAttribute('data-start');
        if (rawStart == null || rawStart === '') continue;
        const start = parseFloat(rawStart);
        if (isNaN(start)) continue;
        if (isSponsorTitle(title)) {
          let nextStart = null;
          for (let j = i + 1; j < chapterMarkers.length; j++) {
            const nextCm = chapterMarkers[j];
            const parsedNext = parseFloat(nextCm.dataset?.start ?? nextCm.getAttribute('data-start') ?? '');
            if (!isNaN(parsedNext) && parsedNext > start) {
              nextStart = parsedNext;
              break;
            }
          }
          const explicitEnd = cm.dataset?.end || cm.getAttribute('data-end');
          const end = explicitEnd ? parseFloat(explicitEnd) : calcFallbackEnd(start, nextStart);
          if (end > start && !detected.some((d) => Math.abs(d.start - start) < 3)) {
            detected.push({
              id: `chapter_dom_${start}_${end}`,
              start,
              end,
              category: 'sponsor',
              actionType: 'skip',
              title,
              source: 'chapter'
            });
          }
        }
      }
    } catch (_) {}

    try {
      const macroSelector = 'ytd-macro-markers-list-item-renderer, #macro-markers ytd-macro-markers-list-item-renderer';
      let macroMarkers = root.querySelectorAll(macroSelector);
      if (!macroMarkers.length) {
        const panelRoot = chapterPanel() || document.querySelector('ytd-engagement-panel-section-list-renderer');
        const owner = panelRoot?.closest('ytd-watch-flexy, ytd-watch-grid')?.getAttribute('video-id');
        if (owner && owner !== getVideoId()) return detected;
        macroMarkers = (panelRoot || document).querySelectorAll(macroSelector);
      }
      for (let i = 0; i < macroMarkers.length; i++) {
        const item = macroMarkers[i];
        const titleEl = item.querySelector('#title, .macro-markers-title, h3.macro-markers');
        const timeEl = item.querySelector('#time, .macro-markers-time');
        const title = titleEl ? titleEl.textContent.trim() : '';
        if (isSponsorTitle(title) && timeEl) {
          const start = parseTimeString(timeEl.textContent.trim());
          if (start != null) {
            let nextStart = null;
            for (let j = i + 1; j < macroMarkers.length; j++) {
              const nextTimeEl = macroMarkers[j].querySelector('#time, .macro-markers-time');
              if (nextTimeEl) {
                const parsed = parseTimeString(nextTimeEl.textContent.trim());
                if (parsed != null && parsed > start) {
                  nextStart = parsed;
                  break;
                }
              }
            }
            const end = calcFallbackEnd(start, nextStart);
            if (!detected.some((d) => Math.abs(d.start - start) < 3) && end > start) {
              detected.push({
                id: `chapter_macro_${start}`,
                start,
                end,
                category: 'sponsor',
                actionType: 'skip',
                title,
                source: 'chapter'
              });
            }
          }
        }
      }
    } catch (_) {}

    return detected;
  }

  function parseTimeString(str) {
    if (!str) return null;
    const match = str.match(/(\d+):(\d+)(?::(\d+))?/);
    if (!match) return null;
    if (match[3] != null) {
      return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    }
    return Number(match[1]) * 60 + Number(match[2]);
  }

  async function fetchSegments(videoId) {
    if (isKilled || window.CineGlowKilled) return [];
    if (!checkContextOrTeardown() || !videoId) return [];

    const cats = (settings.sponsorBlockCategories?.length > 0)
      ? settings.sponsorBlockCategories
      : DEFAULT_CATEGORIES;
    const cacheKey = `${videoId}:${[...cats].sort().join(',')}`;

    if (segmentCache.has(cacheKey)) {
      return mergeChapters(segmentCache.get(cacheKey));
    }

    if (abortController) {
      abortController.abort();
    }
    abortController = new AbortController();
    const signal = abortController.signal;

    let apiSegments = [];
    let apiFetchSucceeded = false;

    if (!isThirdPartyDisabled) {
      try {
        const responseData = await new Promise((resolve) => {
          safeSendMessage({ type: 'FETCH_SPONSOR_BLOCK', videoId, categories: cats }, (resp) => {
            if (resp?.killed) {
              isKilled = true;
              resolve('KILLED');
            } else if (resp?.success && Array.isArray(resp.segments)) {
              resolve(resp.segments);
            } else if (resp && (resp.error === 'Blocked by enterprise policy' || resp.status === 403)) {
              isThirdPartyDisabled = true;
              resolve('BLOCKED');
            } else {
              resolve(null);
            }
          });
        });

        if (responseData === 'KILLED') {
          return [];
        } else if (responseData === 'BLOCKED') {
          apiSegments = [];
        } else if (Array.isArray(responseData)) {
          apiSegments = responseData;
          apiFetchSucceeded = true;
        } else if (!isKilled && !signal.aborted && !isThirdPartyDisabled) {
          const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(JSON.stringify(cats))}`;
          const fetchFn = (typeof fetchWithBackoff === 'function') ? fetchWithBackoff : fetch;
          if (typeof fetchFn === 'function') {
            const resp = await fetchFn(url, { signal, cache: 'no-cache' }).catch(() => null);
            if (resp?.ok) {
              apiFetchSucceeded = true;
              const data = await resp.json().catch(() => []);
              if (Array.isArray(data)) apiSegments = data;
            }
          }
        }
      } catch (_) {}
    }

    if (signal.aborted || isKilled) return [];

    const normalized = [];
    for (const item of apiSegments) {
      if (item && Array.isArray(item.segment) && item.segment.length >= 2) {
        const start = Math.max(0, Number(item.segment[0]) || 0);
        const end = Math.max(start, Number(item.segment[1]) || 0);
        if (end > start) {
          normalized.push({
            id: item.UUID || `${videoId}_${start}_${end}`,
            start,
            end,
            category: item.category || 'sponsor',
            actionType: item.actionType || 'skip',
            source: 'sponsorblock'
          });
        }
      }
    }

    // Cache community data only. The chapter panel can arrive or change later.
    if (apiFetchSucceeded) {
      segmentCache.set(cacheKey, normalized);
      if (segmentCache.size > 50) {
        const oldestKey = segmentCache.keys().next().value;
        segmentCache.delete(oldestKey);
      }
    }
    return mergeChapters(normalized);
  }

  function mergeChapters(existing) {
    const normalized = existing.filter(s => s.source !== 'chapter');
    const chapters = detectChaptersFromDOM();
    for (const ch of chapters) {
      const overlaps = normalized.some((s) =>
        (ch.start >= s.start && ch.start <= s.end) ||
        (ch.end >= s.start && ch.end <= s.end) ||
        (s.start >= ch.start && s.start <= ch.end) ||
        Math.abs(s.start - ch.start) < 5
      );
      if (!overlaps) {
        normalized.push(ch);
      }
    }

    return normalized.sort((a, b) => a.start - b.start);
  }

  function stopChapterWatch() {
    chapterObserver?.disconnect();
    chapterObserver = null;
    chapterRoot = null;
  }

  function chapterPanel() {
    return document.getElementById('panels') || document.getElementById('macro-markers');
  }

  function syncChapterPanel(rescan = false) {
    if (isKilled || window.CineGlowKilled || !settings.sponsorBlockEnabled ||
        !currentVideoId || getVideoId() !== currentVideoId || window.location.pathname !== '/watch') {
      return stopChapterWatch();
    }

    if (rescan) segments = mergeChapters(segments);
    const panel = chapterPanel();
    const root = panel || getActivePlayerElement()?.closest('ytd-watch-flexy, ytd-watch-grid');
    if (root === chapterRoot) return;
    stopChapterWatch();
    if (!root || typeof MutationObserver !== 'function') return;

    chapterRoot = root;
    const row = 'ytd-macro-markers-list-item-renderer';
    const observer = new MutationObserver(records => {
      if (observer !== chapterObserver) return;
      // Before the panel mounts, only check for its ID. Never scan the watch tree.
      if (!panel) {
        if (!chapterPanel()) return;
      } else if (!records.some(({ target, addedNodes, removedNodes }) =>
        target.closest?.(row) || target.parentElement?.closest(row) ||
        [...addedNodes, ...removedNodes].some(n => n.matches?.(row) || n.querySelector?.(row))
      )) return;
      if (getVideoId() !== currentVideoId) return;
      syncChapterPanel(true);
      renderMarkers();
    });
    chapterObserver = observer;
    observer.observe(root, { childList: true, subtree: true, characterData: !!panel });
  }

  function renderMarkers() {
    if (isKilled || !settings.sponsorBlockEnabled) {
      removeMarkers();
      return;
    }
    if (!checkContextOrTeardown()) return;
    if (isAdActive()) {
      removeMarkers();
      return;
    }

    const player = getActivePlayerElement();
    const video = activeVideo || findPlayerVideo(player);
    if (!video || !player) return;

    const progressBar = player.querySelector('.ytp-progress-bar, .ytp-progress-bar-container') ||
                        document.querySelector('.ytp-progress-bar, .ytp-progress-bar-container');
    if (!progressBar) return;

    const duration = video.duration;
    if (!duration || isNaN(duration) || duration <= 0 || !isFinite(duration)) return;

    removeMarkers();
    if (!segments || segments.length === 0) return;

    const activeCategories = settings.sponsorBlockCategories?.length > 0
      ? settings.sponsorBlockCategories
      : DEFAULT_CATEGORIES;

    markerContainer = document.createElement('div');
    markerContainer.className = SPONSOR_MARKERS_CLASS;

    for (const seg of segments) {
      if (!activeCategories.includes(seg.category)) continue;
      const startPct = (seg.start / duration) * 100;
      const widthPct = Math.max(0.4, ((seg.end - seg.start) / duration) * 100);
      if (startPct >= 0 && startPct <= 100) {
        const marker = document.createElement('div');
        marker.className = SPONSOR_MARKER_CLASS;
        marker.dataset.category = seg.category;
        marker.dataset.start = String(seg.start);
        marker.dataset.end = String(seg.end);
        const label = seg.source === 'chapter' ? 'Possible sponsor' : formatCategory(seg.category);
        marker.title = `${label} (${formatTime(seg.start)} - ${formatTime(seg.end)})`;
        marker.style.left = `${startPct}%`;
        marker.style.width = `${Math.min(100 - startPct, widthPct)}%`;
        marker.style.backgroundColor = getCategoryColor(seg.category);
        marker.style.boxShadow = `0 0 4px ${getCategoryColor(seg.category)}`;
        markerContainer.appendChild(marker);
      }
    }

    progressBar.appendChild(markerContainer);
  }

  function removeMarkers() {
    if (markerContainer) {
      markerContainer.remove();
      markerContainer = null;
    }
    document.querySelectorAll(`.${SPONSOR_MARKERS_CLASS}`).forEach((el) => el.remove());
  }

  function showNotice(segment, onUndo) {
    if (isKilled || !settings.sponsorBlockNotice) return;
    if (!checkContextOrTeardown()) return;
    dismissNotice();

    const player = activePlayer || document.querySelector('#movie_player, .html5-video-player');
    if (!player) return;

    const isFF = settings.sponsorBlockMode === 'fastforward';
    const actionLabel = isFF ? 'Fast-forwarding' : 'Skipped';
    const messageText = `${actionLabel} ${formatCategory(segment.category)} (${formatTime(segment.start)} - ${formatTime(segment.end)})`;

    // Styled by .cineglow-sponsor-notice & .cineglow-sponsor-undo in content.css
    const notice = document.createElement('div');
    notice.className = SPONSOR_NOTICE_CLASS;
    notice.setAttribute('role', 'status');
    notice.setAttribute('data-notice-text', messageText);

    const color = getCategoryColor(segment.category);
    const badge = document.createElement('span');
    badge.style.cssText = `display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};box-shadow:0 0 6px ${color};`;

    const text = document.createElement('span');
    text.textContent = messageText;

    const undoBtn = document.createElement('button');
    undoBtn.className = 'cineglow-sponsor-undo';
    undoBtn.type = 'button';
    undoBtn.textContent = 'Undo';
    undoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissNotice();
      if (typeof onUndo === 'function') {
        onUndo();
      }
    });

    notice.appendChild(badge);
    notice.appendChild(text);
    notice.appendChild(undoBtn);

    player.appendChild(notice);
    activeNoticeEl = notice;

    if (noticeDismissTimer) {
      clearTimeout(noticeDismissTimer);
    }
    noticeDismissTimer = setTimeout(() => {
      dismissNotice();
    }, 4000);
    if (typeof noticeDismissTimer?.unref === 'function') noticeDismissTimer.unref();
  }

  function dismissNotice() {
    if (noticeDismissTimer) {
      clearTimeout(noticeDismissTimer);
      noticeDismissTimer = null;
    }
    if (activeNoticeEl) {
      activeNoticeEl.remove();
      activeNoticeEl = null;
    }
    document.querySelectorAll(`.${SPONSOR_NOTICE_CLASS}`).forEach((el) => el.remove());
  }

  function checkSegmentState() {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown() || !settings.sponsorBlockEnabled) return;
    if (!segments || segments.length === 0) return;

    ensureUserScrubListeners();
    syncTrackedVideoId(0);
    if (trackedVideoId !== currentVideoId) return;

    const player = getActivePlayerElement();
    const domVideo = findPlayerVideo(player);
    const isRealDomDetached = Boolean(
      domVideo && activeVideo && domVideo !== activeVideo &&
      typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' &&
      activeVideo.isConnected === false
    );
    if (isRealDomDetached) {
      attachVideo(domVideo);
    }
    const video = activeVideo || domVideo;
    if (!hasUsableMedia(video)) return;

    if (isLiveStream(video)) return;

    if (!isFastForwarding && typeof video.removeAttribute === 'function') {
      video.removeAttribute('data-cineglow-sponsor-ff');
    }

    if (video.seeking || video.paused || video.ended || isAdActive()) return;

    const currentTime = video.currentTime;
    lastObservedPlaybackTime = currentTime;
    if (currentTime > maxObservedPlaybackTime) {
      maxObservedPlaybackTime = currentTime;
    }

    const activeCategories = settings.sponsorBlockCategories?.length > 0
      ? settings.sponsorBlockCategories
      : DEFAULT_CATEGORIES;

    const abState = window.CineGlowABLoop?.getState?.();
    const hasActiveLoop = Boolean(abState?.isLooping && abState.pointA !== null && abState.pointB !== null);

    let matchedSegment = null;
    const nowMs = Date.now();
    for (const seg of segments) {
      if (seg.source === 'chapter') continue;
      if (!activeCategories.includes(seg.category)) continue;
      if (unskippedSegments.has(seg.id)) continue;
      if (hasActiveLoop && abState.pointA < seg.end && abState.pointB > seg.start) continue;
      const retryMeta = skipRetryState.get(seg.id);
      if (retryMeta && retryMeta.cooldownUntil > nowMs) continue;
      const matchEnd = (seg.end - seg.start) > 0.2 ? (seg.end - 0.15) : seg.end;
      if (currentTime >= seg.start && currentTime < matchEnd) {
        matchedSegment = seg;
        break;
      }
    }

    if (matchedSegment) {
      if (settings.sponsorBlockMode === 'skip') {
        const matchEnd = (matchedSegment.end - matchedSegment.start) > 0.2 ? (matchedSegment.end - 0.15) : matchedSegment.end;
        const targetTime = Math.min(video.duration || Infinity, matchedSegment.end);
        programmaticSeek = {
          mode: 'skip',
          segmentId: matchedSegment.id,
          target: targetTime,
          expiresAt: Date.now() + 2500
        };
        video.currentTime = targetTime;
        const afterSeek = video.currentTime;
        const now = Date.now();
        if (afterSeek < matchEnd && Math.abs(afterSeek - targetTime) > 0.25) {
          const prev = skipRetryState.get(matchedSegment.id);
          const withinWindow = prev && (now - prev.lastAt) < 2000;
          const nextCount = withinWindow ? (prev.count + 1) : 1;
          skipRetryState.set(matchedSegment.id, {
            count: nextCount,
            lastAt: now,
            cooldownUntil: nextCount >= 3 ? (now + 5000) : 0
          });
        } else {
          skipRetryState.delete(matchedSegment.id);
        }
        lastObservedPlaybackTime = afterSeek;
        if (afterSeek > maxObservedPlaybackTime) {
          maxObservedPlaybackTime = afterSeek;
        }
        if (lastNoticedSkip.id !== matchedSegment.id || (now - lastNoticedSkip.at) > 1500) {
          lastNoticedSkip = { id: matchedSegment.id, at: now };
          showNotice(matchedSegment, () => undoSkip(matchedSegment));
        }
      } else if (settings.sponsorBlockMode === 'fastforward') {
        if (typeof video.setAttribute === 'function') {
          video.setAttribute('data-cineglow-sponsor-ff', 'true');
        }
        if (!isFastForwarding) {
          isFastForwarding = true;
          currentFastForwardSegment = matchedSegment;
          if (video.playbackRate > 0 && video.playbackRate <= 5.0) {
            preFastForwardSpeed = video.playbackRate;
          }
          preFastForwardMuted = video.muted;
          video.muted = true;
          try { video.playbackRate = 16.0; } catch (_) {}
          showNotice(matchedSegment, () => undoSkip(matchedSegment));
        } else {
          if (currentFastForwardSegment && currentFastForwardSegment.id !== matchedSegment.id) {
            currentFastForwardSegment = matchedSegment;
            showNotice(matchedSegment, () => undoSkip(matchedSegment));
          }
          if (video.playbackRate !== 16.0) {
            try { video.playbackRate = 16.0; } catch (_) {}
          }
          if (!video.muted) {
            video.muted = true;
          }
        }
      }
    } else if (isFastForwarding) {
      cleanupPlaybackModifications(video);
    }

    scheduleNextSegmentCheck();
  }

  function cleanupPlaybackModifications(targetVideo) {
    const video = targetVideo || activeVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (video && typeof video.removeAttribute === 'function') {
      video.removeAttribute('data-cineglow-sponsor-ff');
    }
    if (isFastForwarding) {
      isFastForwarding = false;
      currentFastForwardSegment = null;
      if (video) {
        if (!preFastForwardMuted && video.muted) {
          video.muted = false;
        }
        if (video.playbackRate === 16.0) {
          const restoreSpeed = (typeof window.CineGlowSpeed?.preferredSpeed === 'number')
            ? window.CineGlowSpeed.preferredSpeed
            : (preFastForwardSpeed || 1.0);
          try { video.playbackRate = restoreSpeed; } catch (_) {}
          try { video.defaultPlaybackRate = restoreSpeed; } catch (_) {}
        }
      }
    }
  }

  function undoSkip(segment) {
    if (!segment || !settings.sponsorBlockEnabled || getVideoId() !== currentVideoId) return;
    unskippedSegments.add(segment.id);
    if (lastNoticedSkip.id === segment.id) {
      lastNoticedSkip = { id: null, at: 0 };
    }
    const video = activeVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (video) {
      if (typeof video.removeAttribute === 'function') {
        video.removeAttribute('data-cineglow-sponsor-ff');
      }
      cleanupPlaybackModifications(video);
      programmaticSeek = {
        mode: 'undo',
        segmentId: segment.id,
        target: segment.start,
        expiresAt: Date.now() + 2500
      };
      video.currentTime = segment.start;
      lastObservedPlaybackTime = segment.start;
    }
    scheduleNextSegmentCheck();
  }

  function onVideoSeeked() {
    if (isKilled || !settings.sponsorBlockEnabled || !segments?.length) return;
    const video = activeVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!hasUsableMedia(video)) return;

    ensureUserScrubListeners();
    syncTrackedVideoId(0);
    if (trackedVideoId !== currentVideoId) return;

    const cur = video.currentTime;
    const abSeek = window.CineGlowAbLoopSeekTarget;
    if (abSeek && Date.now() < abSeek.expiresAt && Math.abs(cur - abSeek.target) <= 1.5) {
      lastObservedPlaybackTime = cur;
      if (cur > maxObservedPlaybackTime) maxObservedPlaybackTime = cur;
      scheduleNextSegmentCheck();
      return;
    }

    const userScrubbed = hasRecentUserScrub();

    if (programmaticSeek && Date.now() < programmaticSeek.expiresAt) {
      const seekMeta = programmaticSeek;
      if (Math.abs(cur - seekMeta.target) <= 1.5) {
        programmaticSeek = null;
        lastObservedPlaybackTime = cur;
        if (cur > maxObservedPlaybackTime) maxObservedPlaybackTime = cur;
        checkSegmentState();
        return;
      }
      if (seekMeta.mode === 'skip' && !userScrubbed && cur < seekMeta.target - 0.5) {
        programmaticSeek = null;
        lastObservedPlaybackTime = cur;
        checkSegmentState();
        return;
      }
    }

    let addedToUnskipped = false;
    for (const seg of segments) {
      if (seg.source === 'chapter') continue;
      const segSpan = seg.end - seg.start;
      const inSegment = cur >= seg.start && (segSpan > 0.1 ? cur < (seg.end - 0.05) : cur <= seg.end);
      if (!inSegment) continue;

      const isOpeningAutoSeek = !userScrubbed &&
        cur <= 1.0 &&
        seg.start <= 0.5 &&
        maxObservedPlaybackTime <= Math.max(1.5, Math.min(seg.end - 0.2, 2.0));

      const resyncTolerance = isFastForwarding ? Math.max(1.5, (video.playbackRate || 1) * 0.4) : 1.25;
      const isInPlacePlayerResync = !userScrubbed &&
        Math.abs(cur - lastObservedPlaybackTime) <= resyncTolerance &&
        lastObservedPlaybackTime >= seg.start &&
        lastObservedPlaybackTime <= seg.end;

      if (isOpeningAutoSeek || isInPlacePlayerResync) {
        continue;
      }

      if (!unskippedSegments.has(seg.id)) {
        unskippedSegments.add(seg.id);
        addedToUnskipped = true;
      }
      if (isFastForwarding && currentFastForwardSegment?.id === seg.id) {
        if (typeof video.removeAttribute === 'function') {
          video.removeAttribute('data-cineglow-sponsor-ff');
        }
        cleanupPlaybackModifications(video);
      }
    }

    lastObservedPlaybackTime = cur;
    if (cur > maxObservedPlaybackTime) maxObservedPlaybackTime = cur;

    if (!addedToUnskipped) {
      checkSegmentState();
    } else {
      scheduleNextSegmentCheck();
    }
  }

  function onMetadataOrDurationChange(event) {
    if (event.type === 'loadedmetadata') syncChapterPanel(true);
    renderMarkers();
    checkSegmentState();
  }

  function onPlayOrCanPlay() {
    checkSegmentState();
    scheduleNextSegmentCheck();
  }

  function onVideoRateChange() {
    if (!isFastForwarding && activeVideo && typeof activeVideo.removeAttribute === 'function') {
      activeVideo.removeAttribute('data-cineglow-sponsor-ff');
    }
    if (isFastForwarding && settings.sponsorBlockMode === 'fastforward') {
      checkSegmentState();
    } else {
      scheduleNextSegmentCheck();
    }
  }

  function onMediaReset() {
    clearNextSegmentTimer();
    programmaticSeek = null;
    cleanupPlaybackModifications(activeVideo);
    if (activeNoticeEl) dismissNotice();
  }

  function attachVideo(video) {
    if (activeVideo === video) return;
    ensureUserScrubListeners();
    if (activeVideo) {
      clearNextSegmentTimer();
      if (typeof activeVideo.removeAttribute === 'function') {
        activeVideo.removeAttribute('data-cineglow-sponsor-ff');
      }
      cleanupPlaybackModifications(activeVideo);
      activeVideo.removeEventListener('timeupdate', checkSegmentState);
      activeVideo.removeEventListener('seeked', onVideoSeeked);
      activeVideo.removeEventListener('ratechange', onVideoRateChange);
      activeVideo.removeEventListener('durationchange', onMetadataOrDurationChange);
      activeVideo.removeEventListener('loadedmetadata', onMetadataOrDurationChange);
      activeVideo.removeEventListener('canplay', onPlayOrCanPlay);
      activeVideo.removeEventListener('play', onPlayOrCanPlay);
      activeVideo.removeEventListener('playing', onPlayOrCanPlay);
      activeVideo.removeEventListener('pause', clearNextSegmentTimer);
      activeVideo.removeEventListener('ended', clearNextSegmentTimer);
      activeVideo.removeEventListener('error', onMediaReset);
      activeVideo.removeEventListener('emptied', onMediaReset);
    }
    activeVideo = video;
    resetVideoTracking(video?.currentTime || 0);
    if (activeVideo) {
      activeVideo.addEventListener('timeupdate', checkSegmentState, { passive: true });
      activeVideo.addEventListener('seeked', onVideoSeeked, { passive: true });
      activeVideo.addEventListener('ratechange', onVideoRateChange, { passive: true });
      activeVideo.addEventListener('durationchange', onMetadataOrDurationChange, { passive: true });
      activeVideo.addEventListener('loadedmetadata', onMetadataOrDurationChange, { passive: true });
      activeVideo.addEventListener('canplay', onPlayOrCanPlay, { passive: true });
      activeVideo.addEventListener('play', onPlayOrCanPlay, { passive: true });
      activeVideo.addEventListener('playing', onPlayOrCanPlay, { passive: true });
      activeVideo.addEventListener('pause', clearNextSegmentTimer, { passive: true });
      activeVideo.addEventListener('ended', clearNextSegmentTimer, { passive: true });
      activeVideo.addEventListener('error', onMediaReset, { passive: true });
      activeVideo.addEventListener('emptied', onMediaReset, { passive: true });
      if (!activeVideo.paused && !activeVideo.ended) {
        scheduleNextSegmentCheck();
      }
    }
  }

  async function updateForCurrentVideo(refresh = false) {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown()) return;
    const vId = getVideoId();

    const player = getActivePlayerElement();
    const video = findPlayerVideo(player);

    activePlayer = player;
    if (video) {
      attachVideo(video);
    }

    if (!settings.sponsorBlockEnabled) {
      stopChapterWatch();
      clearNextSegmentTimer();
      removeMarkers();
      dismissNotice();
      return;
    }

    const changedVideo = vId !== currentVideoId;
    if (changedVideo || refresh === true) {
      stopChapterWatch();
      const request = ++segmentRequest;
      abortController?.abort();
      currentVideoId = vId;
      segments = [];
      if (changedVideo) unskippedSegments.clear();
      skipRetryState.clear();
      clearNextSegmentTimer();
      cleanupPlaybackModifications();
      removeMarkers();
      dismissNotice();

      if (vId) {
        const segs = await fetchSegments(vId);
        if (!isKilled && settings.sponsorBlockEnabled && request === segmentRequest &&
            currentVideoId === vId && getVideoId() === vId) {
          segments = segs;
          syncChapterPanel();
          renderMarkers();
          checkSegmentState();
        }
      }
    } else {
      if (refresh?.type) syncChapterPanel(true);
      renderMarkers();
      checkSegmentState();
    }
  }

  const onPlayerStateChange = (e) => {
    if (e.detail?.video) {
      attachVideo(e.detail.video);
    }
    updateForCurrentVideo();
  };

  if (window.CineGlowPlayer) {
    window.CineGlowPlayer.addEventListener('state-change', onPlayerStateChange);
    if (window.CineGlowPlayer.video) {
      attachVideo(window.CineGlowPlayer.video);
    }
  }

  document.addEventListener('yt-page-data-updated', updateForCurrentVideo, { passive: true });
  document.addEventListener('yt-navigate-finish', updateForCurrentVideo, { passive: true });
  window.addEventListener('popstate', updateForCurrentVideo, { passive: true });

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    stopChapterWatch();
    settings.sponsorBlockEnabled = false;
    window.CineGlowKilled = true;

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    window.CineGlowPlayer?.removeEventListener?.('state-change', onPlayerStateChange);
    document.removeEventListener('yt-page-data-updated', updateForCurrentVideo);
    document.removeEventListener('yt-navigate-finish', updateForCurrentVideo);
    window.removeEventListener('popstate', updateForCurrentVideo);
    if (scrubListenersAttached && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('pointerdown', onUserScrubPointerDown, true);
      document.removeEventListener('mousedown', onUserScrubPointerDown, true);
      document.removeEventListener('keydown', onUserScrubKeyDown, true);
      scrubListenersAttached = false;
    }

    clearNextSegmentTimer();
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    if (activeVideo) {
      activeVideo.removeEventListener('timeupdate', checkSegmentState);
      activeVideo.removeEventListener('seeked', onVideoSeeked);
      activeVideo.removeEventListener('ratechange', onVideoRateChange);
      activeVideo.removeEventListener('durationchange', onMetadataOrDurationChange);
      activeVideo.removeEventListener('loadedmetadata', onMetadataOrDurationChange);
      activeVideo.removeEventListener('canplay', onPlayOrCanPlay);
      activeVideo.removeEventListener('play', onPlayOrCanPlay);
      activeVideo.removeEventListener('playing', onPlayOrCanPlay);
      activeVideo.removeEventListener('pause', clearNextSegmentTimer);
      activeVideo.removeEventListener('ended', clearNextSegmentTimer);
      activeVideo.removeEventListener('error', onMediaReset);
      activeVideo.removeEventListener('emptied', onMediaReset);
      cleanupPlaybackModifications(activeVideo);
      activeVideo = null;
    }
    skipRetryState.clear();
    removeMarkers();
    dismissNotice();
    segments = [];
    segmentCache.clear();
    unskippedSegments.clear();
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
          sendResponse({ success: true, script: 'sponsor-skip.js' });
        }
      }
    });
  }

  window.addEventListener('cineglow:kill-switch', () => {
    teardownKillSwitch();
  }, { once: true });

  window.CineGlowSponsorBlock = {
    settings,
    getVideoId,
    getSegments: () => segments,
    setSegments: (newSegs) => {
      segments = Array.isArray(newSegs) ? newSegs : [];
      scheduleNextSegmentCheck();
    },
    fetchSegments,
    detectChaptersFromDOM,
    isSponsorTitle,
    isAdActive,
    renderMarkers,
    removeMarkers,
    showNotice,
    dismissNotice,
    checkSegmentState,
    undoSkip,
    onVideoSeeked,
    getUnskippedSegments: () => unskippedSegments,
    cleanupPlaybackModifications,
    teardownKillSwitch,
    isKilled: () => isKilled,
    isThirdPartyDisabled: () => isThirdPartyDisabled,
    isContextValid,
    updateForCurrentVideo
  };

  loadSettings();
})();
