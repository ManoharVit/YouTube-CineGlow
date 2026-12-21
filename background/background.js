// Background service worker for CineGlow Pro
// Author: Giri Manohar Vemula (https://www.linkedin.com/in/manoharv511)

if (typeof importScripts === 'function') {
  try {
    importScripts('/shared/network-backoff.js', '/shared/defaults.js');
  } catch (err) {
    console.error('[Aura] Failed to import network-backoff:', err);
  }
}

const YOUTUBE_MATCHES = ['*://*.youtube.com/*'];
const YOUTUBE_EXCLUDES = [
  '*://studio.youtube.com/*',
  '*://accounts.youtube.com/*',
  '*://consent.youtube.com/*'
];
const GCS_BUCKET_BASE = 'https://storage.googleapis.com/biggest_bucket';

// In-memory cache backed by chrome.storage.session across MV3 SW restarts
let policyState = {
  killSwitchActive: false,
  adBlockPolicyDisabled: false,
  thirdPartyAPIsDisabled: false
};
let hydrationPromise = null;
let hasHydratedPolicyState = false;
const managedChangedKeys = new Set();

function persistPolicyStateToSession() {
  if (!hasHydratedPolicyState) return;
  try {
    if (chrome.storage?.session) {
      chrome.storage.session.set({ auraPolicyState: policyState })?.catch?.(() => {});
    }
  } catch (_) {}
}

async function getPolicyState() {
  if (hasHydratedPolicyState) {
    return policyState;
  }
  if (!hydrationPromise) {
    hydrationPromise = (async () => {
      try {
        if (chrome.storage?.session) {
          const cached = await chrome.storage.session.get('auraPolicyState');
          if (cached?.auraPolicyState) {
            policyState = {
              killSwitchActive: Boolean(managedChangedKeys.has('KillSwitch') ? policyState.killSwitchActive : cached.auraPolicyState.killSwitchActive),
              adBlockPolicyDisabled: Boolean(managedChangedKeys.has('DisableAdBlock') ? policyState.adBlockPolicyDisabled : cached.auraPolicyState.adBlockPolicyDisabled),
              thirdPartyAPIsDisabled: Boolean(managedChangedKeys.has('DisableThirdPartyAPIs') ? policyState.thirdPartyAPIsDisabled : cached.auraPolicyState.thirdPartyAPIsDisabled)
            };
          }
        }
      } catch (_) {}
      await syncPolicies({ skipCodecUpdate: true });
      hasHydratedPolicyState = true;
      persistPolicyStateToSession();
      return policyState;
    })().finally(() => {
      hydrationPromise = null;
    });
  }
  return hydrationPromise;
}

function savePolicyState(nextState) {
  policyState = { ...policyState, ...nextState };
  persistPolicyStateToSession();
}

function setAdblockRulesetEnabled(enable) {
  try {
    const res = chrome.declarativeNetRequest?.updateEnabledRulesets({
      enableRulesetIds: enable ? ['adblock_rules'] : [],
      disableRulesetIds: enable ? [] : ['adblock_rules']
    });
    if (res && typeof res.catch === 'function') {
      res.catch((err) => {
        console.error('[Aura] Failed to update rulesets:', err);
      });
    }
    return res;
  } catch (err) {
    console.error('[Aura] Failed to update rulesets:', err);
    return null;
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && 'adblockEnabled' in changes) {
    const userPref = changes.adblockEnabled.newValue === true;
    return (async () => {
      await getPolicyState();
      const isEnabled = Boolean(userPref) && !policyState.adBlockPolicyDisabled && !policyState.killSwitchActive;
      await setAdblockRulesetEnabled(isEnabled);
    })();
  }

  if (area === 'sync' && ('blockAV1' in changes || 'blockVP9' in changes || 'block60fps' in changes)) {
    updateCodecBlockers();
  }

  if (area === 'managed') {
    if ('DisableThirdPartyAPIs' in changes) {
      managedChangedKeys.add('DisableThirdPartyAPIs');
      savePolicyState({ thirdPartyAPIsDisabled: changes.DisableThirdPartyAPIs.newValue === true });
    }
    if ('KillSwitch' in changes) {
      managedChangedKeys.add('KillSwitch');
      if (changes.KillSwitch.newValue === true) {
        return activateKillSwitch('Managed Policy KillSwitch activated via storage.onChanged');
      }
      return (async () => {
        await getPolicyState();
        let localKilled = false;
        try {
          const local = await chrome.storage?.local?.get('auraKillSwitchActive').catch(() => null);
          localKilled = local?.auraKillSwitchActive === true;
        } catch (_) {}
        if (policyState.killSwitchActive || localKilled) {
          await deactivateKillSwitch();
        }
      })();
    }
    if ('DisableAdBlock' in changes) {
      managedChangedKeys.add('DisableAdBlock');
      const disabled = changes.DisableAdBlock.newValue === true;
      savePolicyState({ adBlockPolicyDisabled: disabled });
      if (disabled || policyState.killSwitchActive) {
        setAdblockRulesetEnabled(false);
      } else {
        return (async () => {
          await getPolicyState();
          if (policyState.adBlockPolicyDisabled || policyState.killSwitchActive) {
            await setAdblockRulesetEnabled(false);
            return;
          }
          try {
            const { adblockEnabled = false } = await chrome.storage.sync.get('adblockEnabled');
            if (adblockEnabled === true && !policyState.adBlockPolicyDisabled && !policyState.killSwitchActive) {
              await setAdblockRulesetEnabled(true);
            }
          } catch (err) {
            console.error('[Aura] Failed to re-enable adblock ruleset:', err);
          }
        })();
      }
    }
  }
});

function broadcastKillSwitchToYouTubeTabs(reason) {
  if (!chrome.tabs?.query) return;
  const sentTabs = new Set();
  const sendToTabs = (tabs) => {
    if (!Array.isArray(tabs)) return;
    for (const tab of tabs) {
      if (typeof tab?.id !== 'number' || sentTabs.has(tab.id)) continue;
      sentTabs.add(tab.id);
      try {
        const p = chrome.tabs.sendMessage(tab.id, {
          type: 'AURA_EMERGENCY_KILL_SWITCH',
          reason,
          timestamp: Date.now()
        });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  };

  try {
    const res = chrome.tabs.query({ url: YOUTUBE_MATCHES }, sendToTabs);
    if (res && typeof res.then === 'function') {
      res.then(sendToTabs).catch(() => {});
    }
  } catch (err) {
    console.error('[Aura Emergency] Failed to broadcast kill switch:', err);
  }
}

async function activateKillSwitch(reason = 'Managed Policy KillSwitch activated') {
  if (policyState.killSwitchActive) return;
  savePolicyState({ killSwitchActive: true });
  console.warn(`[Aura Emergency] Kill-switch activated: ${reason}`);

  try {
    await chrome.storage?.local?.set({ auraKillSwitchActive: true });
  } catch (err) {
    console.error('[Aura Emergency] Failed to persist kill switch flag:', err);
  }

  broadcastKillSwitchToYouTubeTabs(reason);

  try {
    const registered = await chrome.scripting?.getRegisteredContentScripts().catch(() => []);
    if (registered?.length > 0) {
      await chrome.scripting.unregisterContentScripts({
        ids: registered.map((s) => s.id)
      }).catch(() => {});
    }
  } catch (err) {
    console.error('[Aura Emergency] Failed to unregister dynamic content scripts:', err);
  }

  try {
    await chrome.declarativeNetRequest?.updateEnabledRulesets({
      disableRulesetIds: ['adblock_rules']
    }).catch(() => {});
  } catch (err) {
    console.error('[Aura Emergency] Failed to disable DNR rulesets:', err);
  }
}

// Chrome tabs.onUpdated only takes 1 argument (callback); filter URL inside callback
if (chrome.tabs?.onUpdated?.addListener) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'loading' && changeInfo.status !== 'complete') return;
    if (tab?.url && !isAllowedYouTubeUrl(tab.url)) return;

    const sendKill = () => {
      try {
        const p = chrome.tabs.sendMessage(tabId, {
          type: 'AURA_EMERGENCY_KILL_SWITCH',
          reason: 'Emergency KillSwitch active on updated tab',
          timestamp: Date.now()
        });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    };

    if (policyState.killSwitchActive) {
      sendKill();
      return;
    }

    if (!hasHydratedPolicyState) {
      return getPolicyState().then((state) => {
        if (state.killSwitchActive) sendKill();
      }).catch(() => {});
    }
  });
}

async function deactivateKillSwitch(options = {}) {
  savePolicyState({ killSwitchActive: false });
  console.info('[Aura Emergency] Kill-switch deactivated by managed policy');

  try {
    await chrome.storage?.local?.set({ auraKillSwitchActive: false });
  } catch (_) {}

  if (!options.skipCodecUpdate) {
    updateCodecBlockers();
  }
  try {
    const { adblockEnabled = false } = await chrome.storage.sync.get('adblockEnabled');
    if (adblockEnabled === true && !policyState.adBlockPolicyDisabled && !policyState.killSwitchActive) {
      await setAdblockRulesetEnabled(true);
    }
  } catch (_) {}
}

async function syncPolicies(options = {}) {
  let localKilled = false;
  try {
    const local = await chrome.storage?.local?.get('auraKillSwitchActive').catch(() => null);
    localKilled = local?.auraKillSwitchActive === true;
  } catch (_) {}

  if (chrome.storage?.managed) {
    try {
      const managed = await chrome.storage.managed
        .get(['KillSwitch', 'DisableAdBlock', 'DisableThirdPartyAPIs'])
        .catch(() => null);

      if (managed) {
        const nextUpdates = {};
        if (!managedChangedKeys.has('DisableAdBlock')) {
          nextUpdates.adBlockPolicyDisabled = managed.DisableAdBlock === true;
        }
        if (!managedChangedKeys.has('DisableThirdPartyAPIs')) {
          nextUpdates.thirdPartyAPIsDisabled = managed.DisableThirdPartyAPIs === true;
        }
        if (Object.keys(nextUpdates).length > 0) {
          savePolicyState(nextUpdates);
        }

        if (policyState.adBlockPolicyDisabled) {
          await setAdblockRulesetEnabled(false);
        }
        const effectiveManagedKill = managedChangedKeys.has('KillSwitch')
          ? policyState.killSwitchActive
          : managed.KillSwitch === true;

        if (effectiveManagedKill) {
          await activateKillSwitch('Managed Policy KillSwitch active');
          return true;
        }
        if (managed.KillSwitch === false && (policyState.killSwitchActive || localKilled)) {
          await deactivateKillSwitch(options);
          return false;
        }
      }
    } catch (err) {
      console.error('[Aura] Failed to query managed storage:', err);
    }
  }

  if (localKilled) {
    await activateKillSwitch('Persisted KillSwitch state active');
    return true;
  }
  if (!managedChangedKeys.has('KillSwitch')) {
    savePolicyState({ killSwitchActive: false });
  }
  return false;
}

let isUpdatingCodecBlockers = false;
let pendingCodecUpdate = false;

async function updateCodecBlockers() {
  const state = await getPolicyState();
  if (state.killSwitchActive) return;

  if (isUpdatingCodecBlockers) {
    pendingCodecUpdate = true;
    return;
  }
  isUpdatingCodecBlockers = true;
  pendingCodecUpdate = false;

  try {
    const settings = await chrome.storage.sync.get(['blockAV1', 'blockVP9', 'block60fps']);
    const scriptsToRegister = [];

    if (settings.blockAV1) {
      scriptsToRegister.push({
        id: 'block-av1',
        matches: YOUTUBE_MATCHES,
        excludeMatches: YOUTUBE_EXCLUDES,
        js: ['content/block-av1.js'],
        runAt: 'document_start',
        world: 'MAIN'
      });
    }
    if (settings.blockVP9) {
      scriptsToRegister.push({
        id: 'block-vp9',
        matches: YOUTUBE_MATCHES,
        excludeMatches: YOUTUBE_EXCLUDES,
        js: ['content/block-vp9.js'],
        runAt: 'document_start',
        world: 'MAIN'
      });
    }
    if (settings.block60fps) {
      scriptsToRegister.push({
        id: 'block-60fps',
        matches: YOUTUBE_MATCHES,
        excludeMatches: YOUTUBE_EXCLUDES,
        js: ['content/block-60fps.js'],
        runAt: 'document_start',
        world: 'MAIN'
      });
    }

    const registered = await chrome.scripting.getRegisteredContentScripts().catch(() => []);
    const targetIds = ['block-av1', 'block-vp9', 'block-60fps'];
    const registeredIds = registered.map((s) => s.id).filter((id) => targetIds.includes(id));
    if (registeredIds.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: registeredIds }).catch(() => {});
    }
    if (scriptsToRegister.length > 0 && !policyState.killSwitchActive) {
      await chrome.scripting.registerContentScripts(scriptsToRegister);
    }
  } catch (err) {
    console.error('[Aura] Failed to register codec blockers:', err);
  } finally {
    isUpdatingCodecBlockers = false;
    if (pendingCodecUpdate) {
      updateCodecBlockers();
    }
  }
}

// --- LRU Annotations Cache ---
const MAX_ANNOTATION_CACHE_ENTRIES = 5;
let annotationCacheQueue = Promise.resolve();

function enqueueAnnotationCacheOp(fn) {
  const next = annotationCacheQueue.then(fn, fn);
  annotationCacheQueue = next.catch(() => {});
  return next;
}

function getCachedAnnotation(cacheKey) {
  return enqueueAnnotationCacheOp(async () => {
    try {
      if (!chrome.storage?.local) return null;
      const data = await chrome.storage.local.get([cacheKey, 'ar_cache_keys']);
      if (data?.[cacheKey]) {
        const keys = Array.isArray(data.ar_cache_keys)
          ? data.ar_cache_keys.filter((k) => k !== cacheKey)
          : [];
        keys.push(cacheKey);
        await chrome.storage.local.set({ ar_cache_keys: keys }).catch(() => {});
        return data[cacheKey];
      }
    } catch (_) {}
    return null;
  });
}

function setCachedAnnotation(cacheKey, xml) {
  return enqueueAnnotationCacheOp(async () => {
    try {
      if (!chrome.storage?.local) return;
      const data = await chrome.storage.local.get('ar_cache_keys');
      let keys = Array.isArray(data?.ar_cache_keys)
        ? data.ar_cache_keys.filter((k) => k !== cacheKey)
        : null;

      if (!keys) {
        const allLocal = await chrome.storage.local.get(null).catch(() => ({}));
        keys = Object.keys(allLocal).filter(
          (k) => k.startsWith('ar_') && k !== 'ar_cache_keys' && k !== cacheKey
        );
      }
      keys.push(cacheKey);

      const keysToRemove = [];
      while (keys.length > MAX_ANNOTATION_CACHE_ENTRIES) {
        const oldestKey = keys.shift();
        if (oldestKey && oldestKey !== cacheKey) {
          keysToRemove.push(oldestKey);
        }
      }

      if (keysToRemove.length > 0) {
        await chrome.storage.local.remove(keysToRemove).catch(() => {});
      }
      await chrome.storage.local.set({ [cacheKey]: xml, ar_cache_keys: keys });
    } catch (err) {
      console.error('[Aura] Failed to cache annotation:', err);
    }
  });
}

const MAX_XML_BYTES = 1_000_000;

function limitedBytes(stream) {
  let size = 0;
  return stream.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > MAX_XML_BYTES) throw new Error('Annotations too large');
      controller.enqueue(chunk);
    }
  }));
}

async function readPossiblyGzippedText(resp) {
  if (!resp.body) return '';
  let bytes = new Uint8Array(await new Response(limitedBytes(resp.body)).arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const xml = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = await new Response(limitedBytes(xml)).arrayBuffer();
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Invalid annotation UTF-8');
  }
}

const LOOKUP_KEYS = {
  FETCH_SPONSOR_BLOCK: 'sponsorBlockEnabled',
  FETCH_DISLIKES: 'returnDislikes',
  FETCH_ANNOTATIONS: 'restoreAnnotations'
};

async function requireOptIn(type) {
  const key = LOOKUP_KEYS[type];
  const [prefs, managed, local] = await Promise.all([
    chrome.storage.sync.get(key),
    chrome.storage.managed?.get(['DisableThirdPartyAPIs', 'KillSwitch']),
    chrome.storage.local?.get('auraKillSwitchActive')
  ]);
  if (prefs?.[key] !== true || managed?.DisableThirdPartyAPIs || managed?.KillSwitch ||
      local?.auraKillSwitchActive || policyState.killSwitchActive || policyState.thirdPartyAPIsDisabled) {
    throw new Error('Lookup disabled');
  }
}

async function fetchLookup(type, url, options) {
  const beforeAttempt = () => requireOptIn(type);
  if (typeof fetchWithBackoff === 'function') {
    return fetchWithBackoff(url, options, { beforeAttempt });
  }
  await beforeAttempt();
  return fetch(url, options);
}

async function authorizeApiMessage(sendResponse, type) {
  const state = await getPolicyState();
  if (state.killSwitchActive) {
    sendResponse({
      success: false,
      error: 'Extension disabled by emergency kill-switch',
      killed: true
    });
    return null;
  }
  if (state.thirdPartyAPIsDisabled) {
    sendResponse({
      success: false,
      error: 'Blocked by enterprise policy'
    });
    return null;
  }
  await requireOptIn(type);
  return state;
}

const EXCLUDED_YT_HOSTS = new Set([
  'studio.youtube.com',
  'accounts.youtube.com',
  'consent.youtube.com'
]);
const ALLOWED_SPONSOR_CATEGORIES = new Set([
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'music_offtopic',
  'filler'
]);
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{8,24}$/;
const STRICT_YT_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const FETCH_TIMEOUT_MS = 10000;

function isAllowedYouTubeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const isYt = host === 'youtube.com' || host.endsWith('.youtube.com');
    return isYt && !EXCLUDED_YT_HOSTS.has(host);
  } catch (_) {
    return false;
  }
}

function isAuthorizedSender(sender) {
  if (!sender || typeof sender !== 'object') return false;
  if (sender.id && typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  if (sender.tab?.url && !isAllowedYouTubeUrl(sender.tab.url)) {
    return false;
  }
  if (sender.url && !sender.url.startsWith('chrome-extension://') && !isAllowedYouTubeUrl(sender.url)) {
    return false;
  }
  return true;
}

function createFetchSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(FETCH_TIMEOUT_MS);
  }
  return undefined;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;
  if (!isAuthorizedSender(sender)) return false;

  // Immediate synchronous guard for emergency kill-switch
  if (policyState.killSwitchActive) {
    sendResponse({
      success: false,
      error: 'Extension disabled by emergency kill-switch',
      killed: true
    });
    return false;
  }

  if (message.type === 'FETCH_SPONSOR_BLOCK') {
    (async () => {
      try {
        if (!(await authorizeApiMessage(sendResponse, message.type))) return;
        const videoId = message.videoId;
        if (!videoId || typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId)) {
          sendResponse({ success: false, error: 'Invalid video ID' });
          return;
        }
        const filteredCategories = Array.isArray(message.categories)
          ? message.categories.filter((c) => typeof c === 'string' && ALLOWED_SPONSOR_CATEGORIES.has(c)).slice(0, 8)
          : [];
        const categories = filteredCategories.length > 0
          ? filteredCategories
          : ['sponsor', 'selfpromo', 'interaction'];
        const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(JSON.stringify(categories))}`;
        const signal = createFetchSignal();
        const fetchOpts = signal ? { cache: 'no-cache', signal } : { cache: 'no-cache' };
        const resp = await fetchLookup(message.type, url, fetchOpts);
        if (resp.status === 404) {
          sendResponse({ success: true, segments: [] });
          return;
        }
        if (!resp.ok) {
          sendResponse({ success: false, status: resp.status });
          return;
        }
        const data = await resp.json();
        sendResponse({ success: true, segments: Array.isArray(data) ? data : [] });
      } catch (err) {
        sendResponse({ success: false, error: err?.message || 'Unexpected background error' });
      }
    })();
    return true;
  }

  if (message.type === 'FETCH_DISLIKES') {
    (async () => {
      try {
        if (!(await authorizeApiMessage(sendResponse, message.type))) return;
        const videoId = message.videoId;
        if (!videoId || typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId)) {
          sendResponse({ success: false, error: 'Invalid video ID' });
          return;
        }
        const signal = createFetchSignal();
        const fetchOpts = signal ? { cache: 'no-cache', signal } : { cache: 'no-cache' };
        const resp = await fetchLookup(message.type, `https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`, fetchOpts);
        if (!resp.ok) {
          sendResponse({ success: false, status: resp.status });
          return;
        }
        const data = await resp.json();
        sendResponse({ success: true, data });
      } catch (err) {
        sendResponse({ success: false, error: err?.message || 'Unexpected background error' });
      }
    })();
    return true;
  }

  if (message.type === 'FETCH_ANNOTATIONS') {
    (async () => {
      try {
        if (!(await authorizeApiMessage(sendResponse, message.type))) return;
        const videoId = message.videoId;
        if (!videoId || typeof videoId !== 'string' || !STRICT_YT_VIDEO_ID_RE.test(videoId)) {
          sendResponse({ success: false, error: 'Invalid video ID' });
          return;
        }
        const cacheKey = `ar_${videoId}`;
        const cachedXml = await getCachedAnnotation(cacheKey);
        if (typeof cachedXml === 'string' && cachedXml &&
            new TextEncoder().encode(cachedXml).length <= MAX_XML_BYTES) {
          await requireOptIn(message.type);
          sendResponse({ success: true, xml: cachedXml, cached: true });
          return;
        }

        const dir = videoId[0] === '-' ? '-/ar-' : videoId[0];
        const url = `${GCS_BUCKET_BASE}/annotations/${dir}/${videoId.substring(0, 3)}/${videoId}.xml.gz`;

        const signal = createFetchSignal();
        const resp = await fetchLookup(message.type, url, { signal });
        if (!resp.ok) {
          sendResponse({ success: false, status: resp.status });
          return;
        }

        const xml = await readPossiblyGzippedText(resp);
        await requireOptIn(message.type);
        if (xml) {
          await setCachedAnnotation(cacheKey, xml);
        }
        sendResponse({ success: true, xml, cached: false });
      } catch (err) {
        sendResponse({ success: false, error: err?.message || 'Unexpected background error' });
      }
    })();
    return true;
  }

  return false;
});

async function ensurePolicySyncAlarm() {
  if (!chrome.alarms) return;
  try {
    if (typeof chrome.alarms.get === 'function') {
      const existing = await new Promise((resolve) => {
        let settled = false;
        const done = (val) => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        };
        try {
          const maybePromise = chrome.alarms.get('AURA_KILL_SWITCH_SYNC', done);
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(done, () => done(null));
          }
        } catch (_) {
          done(null);
        }
      });
      if (!existing) {
        chrome.alarms.create('AURA_KILL_SWITCH_SYNC', { periodInMinutes: 5 });
      }
      return;
    }
    chrome.alarms.create('AURA_KILL_SWITCH_SYNC', { periodInMinutes: 5 });
  } catch (_) {}
}

async function applyStoredAdblockAndCodecs() {
  try {
    if (policyState.killSwitchActive) return;
    const { adblockEnabled = false } = await chrome.storage.sync.get('adblockEnabled');
    const shouldEnable = adblockEnabled === true && !policyState.adBlockPolicyDisabled && !policyState.killSwitchActive;
    await setAdblockRulesetEnabled(shouldEnable);
    await updateCodecBlockers();
  } catch (err) {
    await setAdblockRulesetEnabled(false);
    console.error('[Aura] Failed to sync startup settings:', err);
  }
}

if (chrome.alarms) {
  ensurePolicySyncAlarm();
  chrome.alarms.onAlarm?.addListener((alarm) => {
    if (alarm?.name === 'AURA_KILL_SWITCH_SYNC') {
      syncPolicies().catch(() => {});
    }
  });
}

async function initializeInstallPreferences(reason) {
  if (reason !== 'install' && reason !== 'update') return;
  if (typeof CINEGLOW_FRESH_INSTALL_DEFAULTS === 'undefined') return;
  const defaults = CINEGLOW_FRESH_INSTALL_DEFAULTS;
  const stored = await chrome.storage.sync.get([...Object.keys(defaults), ...CINEGLOW_CUSTOM_GLOW_KEYS]);
  const missing = {};
  if (reason === 'install') {
    for (const [key, value] of Object.entries(defaults)) {
      if (stored[key] === undefined) missing[key] = value;
    }
  } else if (stored.screenXMode === undefined && CINEGLOW_CUSTOM_GLOW_KEYS.some(key =>
    Number.isFinite(stored[key]) && stored[key] !== AURA_DEFAULTS[key]
  )) {
    // An implicit ScreenX profile must not mask saved Classic tuning.
    missing.screenXMode = false;
  }
  if (Object.keys(missing).length) await chrome.storage.sync.set(missing);
}

chrome.runtime.onInstalled?.addListener(async ({ reason } = {}) => {
  try {
    await initializeInstallPreferences(reason);
  } catch (err) {
    console.error('[Aura] Failed to initialize install preferences:', err);
  }
  try {
    await ensurePolicySyncAlarm();
    const killed = await syncPolicies();
    hasHydratedPolicyState = true;
    persistPolicyStateToSession();
    if (!killed) {
      await applyStoredAdblockAndCodecs();
    }
  } catch (err) {
    console.error('[Aura] onInstalled initialization failed:', err);
  }
});

chrome.runtime.onStartup?.addListener(async () => {
  try {
    await ensurePolicySyncAlarm();
    const killed = await syncPolicies();
    hasHydratedPolicyState = true;
    persistPolicyStateToSession();
    if (!killed) {
      await applyStoredAdblockAndCodecs();
    }
  } catch (err) {
    console.error('[Aura] onStartup initialization failed:', err);
  }
});

getPolicyState();
