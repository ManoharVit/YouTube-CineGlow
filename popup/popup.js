// Popup: reads/writes settings in chrome.storage.sync.
// The content script listens for storage changes, so updates apply live.

const SLIDER_KEYS = ['opacity', 'blur', 'spread', 'saturation', 'contrast', 'brightness', 'smoothness', 'fadeInDuration', 'videoBrightness', 'videoContrast', 'videoSepia'];

const enabledEl = document.getElementById('enabled');
const adblockEnabledEl = document.getElementById('adblockEnabled');
const audioNormalizerEl = document.getElementById('audioNormalizer');
const audioBoostEl = document.getElementById('audioBoost');
const audioBoostValEl = document.getElementById('audioBoostVal');
const bassBoostEl = document.getElementById('bassBoost');
const bassBoostValEl = document.getElementById('bassBoostVal');
const vocalBoostEl = document.getElementById('vocalBoost');
const vocalBoostValEl = document.getElementById('vocalBoostVal');

const eq60El = document.getElementById('eq60');
const eq60ValEl = document.getElementById('eq60Val');
const eq250El = document.getElementById('eq250');
const eq250ValEl = document.getElementById('eq250Val');
const eq1000El = document.getElementById('eq1000');
const eq1000ValEl = document.getElementById('eq1000Val');
const eq4000El = document.getElementById('eq4000');
const eq4000ValEl = document.getElementById('eq4000Val');
const eq12000El = document.getElementById('eq12000');
const eq12000ValEl = document.getElementById('eq12000Val');

const eqResetEl = document.getElementById('eqReset');
const eqPresetBtns = document.querySelectorAll('.audio-preset-pill');

const EQ_PRESETS = {
  flat:    { eq60: 0,  eq250: 0,  eq1000: 0,  eq4000: 0,  eq12000: 0 },
  bass:    { eq60: 6,  eq250: 4,  eq1000: 0,  eq4000: 0,  eq12000: 0 },
  vocal:   { eq60: -2, eq250: 0,  eq1000: 5,  eq4000: 3,  eq12000: 0 },
  rock:    { eq60: 4,  eq250: 2,  eq1000: -1, eq4000: 3,  eq12000: 4 },
  pop:     { eq60: 2,  eq250: 3,  eq1000: 4,  eq4000: 2,  eq12000: 1 },
  electro: { eq60: 6,  eq250: 3,  eq1000: -1, eq4000: 2,  eq12000: 4 }
};

const GLOW_PRESETS = {
  subtle:   { opacity: 75,  spread: 150, smoothness: 60, blur: 30, saturation: 110, contrast: 100, brightness: 100 },
  balanced: { opacity: 90,  spread: 200, smoothness: 50, blur: 40, saturation: 130, contrast: 110, brightness: 105 },
  vivid:    { opacity: 100, spread: 250, smoothness: 40, blur: 50, saturation: 150, contrast: 120, brightness: 110 }
};
const SCREENX_LOCKED_KEYS = ['opacity', 'spread', 'smoothness', 'blur', 'saturation', 'contrast', 'brightness', 'audioReactive'];
const glowPresetBtns = document.querySelectorAll('.glow-preset-pill');

function syncScreenXLock(isScreenX) {
  const locked = Boolean(isScreenX);
  const glowSec = document.getElementById('glowSection');
  const tuning = document.getElementById('advancedGlowDetails');
  // Preserve manual expansion until the mode changes.
  if (tuning && glowSec?.classList.contains('screenx-locked') !== locked) {
    tuning.open = locked;
  }
  if (glowSec) glowSec.classList.toggle('screenx-locked', locked);
  const classic = document.getElementById('useClassicGlow');
  if (classic) classic.checked = !locked;
  const bassRow = document.getElementById('bassRow');
  if (bassRow) bassRow.hidden = locked;
  if (glowPresetBtns) {
    glowPresetBtns.forEach((btn) => {
      if (!btn) return;
      btn.disabled = locked;
      btn.title = locked ? 'Fixed cinema profile active in ScreenX mode' : '';
    });
  }
  for (const key of SCREENX_LOCKED_KEYS) {
    const el = document.getElementById(key);
    const numEl = document.getElementById(key + '-val');
    if (el) {
      el.disabled = locked;
      el.title = locked ? 'Fixed cinema profile active in ScreenX mode' : '';
    }
    if (numEl) {
      numEl.disabled = locked;
    }
  }
}

let activeManagedPolicies = null;

function applyManagedOverrides(targetSettings) {
  const next = { ...targetSettings };
  if (!activeManagedPolicies || typeof activeManagedPolicies !== 'object') return next;
  if (activeManagedPolicies.DisableAdBlock) {
    next.adblockEnabled = false;
  }
  if (activeManagedPolicies.DisableThirdPartyAPIs) {
    next.sponsorBlockEnabled = false;
    next.returnDislikes = false;
    next.restoreAnnotations = false;
  }
  if (activeManagedPolicies.ForceDefaultQuality) {
    next.preferredQuality = activeManagedPolicies.ForceDefaultQuality;
  }
  return next;
}

function syncManagedControlLocks() {
  const policies = activeManagedPolicies || {};
  if (adblockEnabledEl) {
    adblockEnabledEl.disabled = Boolean(policies.DisableAdBlock);
    adblockEnabledEl.title = policies.DisableAdBlock ? 'Managed by organization policy' : '';
  }
  lockLookupControls();
  if (preferredQualityEl) {
    preferredQualityEl.disabled = Boolean(policies.ForceDefaultQuality);
    preferredQualityEl.title = policies.ForceDefaultQuality ? 'Managed by organization policy' : '';
  }
}

function updateActiveGlowPresetPill(activeKey) {
  const label = document.getElementById('glowPresetsLabel');
  if (label) label.textContent = activeKey === 'custom' ? 'Custom' : 'Preset';
  glowPresetBtns.forEach((btn) => {
    const isActive = btn.getAttribute('data-preset') === activeKey;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function checkMatchingGlowPreset() {
  const opacityValue = Number(document.getElementById('opacity')?.value);
  const spreadValue = Number(document.getElementById('spread')?.value);
  const smoothnessValue = Number(document.getElementById('smoothness')?.value);
  const blurValue = Number(document.getElementById('blur')?.value);
  const saturationValue = Number(document.getElementById('saturation')?.value);
  const contrastValue = Number(document.getElementById('contrast')?.value);
  const brightnessValue = Number(document.getElementById('brightness')?.value);

  for (const [key, preset] of Object.entries(GLOW_PRESETS)) {
    if (
      preset.opacity === opacityValue &&
      preset.spread === spreadValue &&
      preset.smoothness === smoothnessValue &&
      preset.blur === blurValue &&
      preset.saturation === saturationValue &&
      preset.contrast === contrastValue &&
      preset.brightness === brightnessValue
    ) {
      updateActiveGlowPresetPill(key);
      return;
    }
  }
  updateActiveGlowPresetPill('custom');
}

function updateActivePresetPill(activeKey) {
  const custom = document.getElementById('customEqNote');
  if (custom) custom.hidden = activeKey !== 'custom';
  eqPresetBtns.forEach((btn) => {
    const isActive = btn.getAttribute('data-preset') === activeKey;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function checkMatchingPreset(persist = true) {
  if (!eq60El) return;
  const current = {
    eq60: parseInt(eq60El.value, 10) || 0,
    eq250: parseInt(eq250El.value, 10) || 0,
    eq1000: parseInt(eq1000El.value, 10) || 0,
    eq4000: parseInt(eq4000El.value, 10) || 0,
    eq12000: parseInt(eq12000El.value, 10) || 0
  };
  for (const [key, preset] of Object.entries(EQ_PRESETS)) {
    if (preset.eq60 === current.eq60 &&
        preset.eq250 === current.eq250 &&
        preset.eq1000 === current.eq1000 &&
        preset.eq4000 === current.eq4000 &&
        preset.eq12000 === current.eq12000) {
      updateActivePresetPill(key);
      if (persist) queueSave('eqPreset', key);
      return;
    }
  }
  updateActivePresetPill('custom');
  if (persist) queueSave('eqPreset', 'custom');
}

const qualityEnabledEl = document.getElementById('qualityEnabled');
const statsEnabledEl = document.getElementById('statsEnabled');
const sponsorBlockEnabledEl = document.getElementById('sponsorBlockEnabled');
const sponsorBlockModeEl = document.getElementById('sponsorBlockMode');
const preferredQualityEl = document.getElementById('preferredQuality');
const blockAV1El = document.getElementById('blockAV1');
const blockVP9El = document.getElementById('blockVP9');
const block60fpsEl = document.getElementById('block60fps');
const hideScrollbarEl = document.getElementById('hideScrollbar');
const hideInTheaterEl = document.getElementById('hideInTheater');
const enableInPiPEl = document.getElementById('enableInPiP');
const removeBlackBarsEl = document.getElementById('removeBlackBars');
const audioReactiveEl = document.getElementById('audioReactive');
const screenXModeEl = document.getElementById('screenXMode');
const lightsOutEl = document.getElementById('lightsOut');
const lightsOutOpacityEl = document.getElementById('lightsOutOpacity');
const lightsOutOpacityValEl = document.getElementById('lightsOutOpacityVal');
const abLoopEnabledEl = document.getElementById('abLoopEnabled');
const ultrawideZoomEl = document.getElementById('ultrawideZoom');
const glowTopEl = document.getElementById('glowTop');
const glowRightEl = document.getElementById('glowRight');
const glowBottomEl = document.getElementById('glowBottom');
const glowLeftEl = document.getElementById('glowLeft');
const fpsEl = document.getElementById('fps');
const preferredSpeedEl = document.getElementById('preferredSpeed');
const preferredSpeedValEl = document.getElementById('preferredSpeedVal');
const autoPauseModeEl = document.getElementById('autoPauseMode');
const returnDislikesEl = document.getElementById('returnDislikes');
const hideShortsEl = document.getElementById('hideShorts');
const hideAiVideosEl = document.getElementById('hideAiVideos');
const restoreAnnotationsEl = document.getElementById('restoreAnnotations');
const hideInfoCardsEl = document.getElementById('hideInfoCards');
const hideEndCardsEl = document.getElementById('hideEndCards');
const controlsEl = document.getElementById('controls');
const resetEl = document.getElementById('reset');
const masterStatusTag = document.getElementById('masterStatusTag');

const glowResetEl = document.getElementById('glowReset');
const videoResetEl = document.getElementById('videoReset');
const audioResetEl = document.getElementById('audioReset');
const toolsResetEl = document.getElementById('toolsReset');

const GLOW_KEYS = ['opacity', 'spread', 'smoothness', 'blur', 'saturation', 'contrast', 'brightness', 'fadeInDuration', 'glowTop', 'glowRight', 'glowBottom', 'glowLeft', 'enableInPiP', 'audioReactive', 'screenXMode', 'fps'];
const VIDEO_KEYS = ['qualityEnabled', 'preferredQuality', 'preferredSpeed', 'videoBrightness', 'videoContrast', 'videoSepia', 'removeBlackBars', 'ultrawideZoom', 'lightsOut', 'lightsOutOpacity', 'hideInTheater', 'hideScrollbar', 'blockAV1', 'blockVP9', 'block60fps'];
const AUDIO_KEYS = ['audioNormalizer', 'audioBoost', 'bassBoost', 'vocalBoost', 'eq60', 'eq250', 'eq1000', 'eq4000', 'eq12000', 'eqPreset'];
const TOOLS_KEYS = ['adblockEnabled', 'sponsorBlockEnabled', 'sponsorBlockMode', 'statsEnabled', 'abLoopEnabled', 'autoPauseMode', 'returnDislikes', 'hideShorts', 'hideAiVideos', 'restoreAnnotations', 'hideInfoCards', 'hideEndCards'];

const lookupControls = { sponsorBlockEnabled: sponsorBlockEnabledEl, returnDislikes: returnDislikesEl, restoreAnnotations: restoreAnnotationsEl };
const lookupReasons = {
  sponsorBlockEnabled: 'To find community segments, CineGlow sends each video ID and your selected categories to sponsor.ajay.app.',
  returnDislikes: 'To show community dislike counts, CineGlow sends each video ID to returnyoutubedislikeapi.com.',
  restoreAnnotations: 'To restore archived notes, CineGlow sends the video ID to storage.googleapis.com on cache misses. Up to five entries are kept locally.'
};
const lookupDialog = document.getElementById('lookupConsent');
const lookupStatus = document.getElementById('lookupStatus');
let pendingLookup = null;
let approvingLookup = null;
let lookupRevision = 0;
let lookupRead = 0;
let lookupBusy = 0;
let emergencyStop = false;

function reportLookup(message) {
  if (lookupStatus) lookupStatus.textContent = message;
}

function lookupBlockedByPolicy() {
  return emergencyStop || activeManagedPolicies?.KillSwitch ||
    activeManagedPolicies?.DisableThirdPartyAPIs;
}

function lockLookupControls() {
  const blocked = Boolean(lookupBlockedByPolicy());
  for (const input of Object.values(lookupControls)) {
    if (!input) continue;
    input.disabled = blocked || lookupBusy > 0;
    input.title = blocked ? 'Managed by organization policy' : '';
    if (blocked) input.checked = false;
  }
}

function setServiceSummary(message) {
  for (const summary of document.querySelectorAll('.service-summary')) summary.textContent = message;
}

async function refreshLookupControls() {
  const read = ++lookupRead;
  try {
    const entries = Object.entries(CINEGLOW_LOOKUPS);
    const local = await chrome.storage.local.get(entries.map(([, service]) => service.consentKey));
    const current = await Promise.all(entries.map(async ([key, service]) => [
      key, local[service.consentKey] === true &&
        await chrome.permissions.contains({ origins: [service.origin] })
    ]));
    if (read !== lookupRead) return;
    for (const [key, granted] of current) {
      if (lookupControls[key]) lookupControls[key].checked = granted;
    }
    lockLookupControls();
    const count = current.filter(([, granted]) => granted).length;
    setServiceSummary(lookupBlockedByPolicy() ? 'Managed' :
      count ? `${count} of ${entries.length} on` : 'All off');
  } catch {
    if (read !== lookupRead) return;
    setServiceSummary(lookupBlockedByPolicy() ? 'Managed' : 'Unknown');
    for (const input of Object.values(lookupControls)) {
      if (input) input.disabled = true;
    }
    reportLookup('Could not verify service access. Reopen CineGlow to try again.');
  }
}

function cancelLookup() {
  ++lookupRevision;
  const input = lookupControls[pendingLookup];
  pendingLookup = null;
  if (lookupDialog?.open) lookupDialog.close();
  input?.focus?.();
}

async function revokeLookup(key) {
  const service = CINEGLOW_LOOKUPS[key];
  // Attempt both even if one fails. The worker requires both to allow a request.
  const results = await Promise.allSettled([
    chrome.storage.local.remove(service.consentKey),
    chrome.permissions.remove({ origins: [service.origin] })
  ]);
  if (results.some(result => result.status === 'rejected') ||
      await chrome.permissions.contains({ origins: [service.origin] })) {
    throw new Error('Could not revoke access');
  }
}

async function resetLookups() {
  cancelLookup();
  ++lookupBusy;
  lockLookupControls();
  const results = await Promise.allSettled(Object.keys(CINEGLOW_LOOKUPS).map(revokeLookup));
  --lookupBusy;
  reportLookup(results.some(r => r.status === 'rejected')
    ? 'Some service access could not be removed. Check Chrome’s extension settings.' : '');
  await refreshLookupControls();
}

async function changeLookup(key, enable) {
  if (lookupBusy || (enable && lookupBlockedByPolicy())) return;
  const revision = ++lookupRevision;
  const service = CINEGLOW_LOOKUPS[key];
  ++lookupBusy;
  lockLookupControls();
  reportLookup('');
  try {
    if (!enable) {
      await revokeLookup(key);
      return;
    }
    // Request directly in the Allow button's click, before any other await.
    approvingLookup = key;
    if (!await chrome.permissions.request({ origins: [service.origin] })) {
      reportLookup('Access was declined. The service is off.');
      return;
    }
    const [policy, local, granted] = await Promise.all([
      chrome.storage.managed.get(['DisableThirdPartyAPIs', 'KillSwitch']),
      chrome.storage.local.get('auraKillSwitchActive'),
      chrome.permissions.contains({ origins: [service.origin] })
    ]);
    if (revision !== lookupRevision || lookupBlockedByPolicy() ||
        policy.DisableThirdPartyAPIs || policy.KillSwitch || local.auraKillSwitchActive || !granted) {
      throw new Error('Access changed');
    }
    await chrome.storage.local.set({ [service.consentKey]: true });
    if (revision !== lookupRevision || lookupBlockedByPolicy()) throw new Error('Access changed');
  } catch {
    if (enable) {
      try {
        await revokeLookup(key);
        reportLookup('The service could not be enabled. Try again.');
        return;
      } catch { /* Report incomplete cleanup below. */ }
    }
    reportLookup('Could not confirm removal. Check Chrome’s extension settings.');
  } finally {
    approvingLookup = null;
    --lookupBusy;
    await refreshLookupControls();
    lookupControls[key]?.focus?.();
  }
}

function bindLookupControls() {
  for (const [key, input] of Object.entries(lookupControls)) {
    input?.addEventListener('change', () => {
      const enable = input.checked;
      input.checked = !enable;
      if (lookupBusy || lookupBlockedByPolicy()) return;
      if (!enable) return changeLookup(key, false);
      pendingLookup = key;
      reportLookup('');
      const title = document.getElementById(input.getAttribute('aria-labelledby'));
      document.getElementById('lookupConsentTitle').textContent = 'Enable ' + title.textContent.trim() + '?';
      document.getElementById('lookupConsentDetails').textContent = lookupReasons[key];
      lookupDialog.showModal();
    });
  }
  lookupDialog?.addEventListener('cancel', event => {
    event.preventDefault();
    cancelLookup();
  });
  document.getElementById('lookupCancel')?.addEventListener('click', cancelLookup);
  document.getElementById('lookupAllow')?.addEventListener('click', () => {
    const key = pendingLookup;
    if (!key) return;
    pendingLookup = null;
    lookupDialog.close();
    return changeLookup(key, true);
  });
  chrome.permissions?.onRemoved?.addListener(({ origins = [] }) => {
    const key = pendingLookup || approvingLookup;
    if (key && origins.includes(CINEGLOW_LOOKUPS[key].origin)) cancelLookup();
    void refreshLookupControls();
  });
}

async function save(partial) {
  try {
    await chrome.storage.sync.set(syncOnlySettings(partial));
  } catch (err) {
    console.error('[Aura] Failed to save settings:', err);
  }
}

const pending = {};
let flushTimer = 0;
let lastFlushTime = 0;
const SYNC_THROTTLE_MS = 550;

function flushPendingNow() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = 0;
  }
  const keys = Object.keys(pending);
  if (keys.length === 0) return;
  lastFlushTime = Date.now();
  const batch = { ...pending };
  for (const k of keys) delete pending[k];
  save(batch);
}

function queueSave(key, value) {
  pending[key] = value;
  if (flushTimer) clearTimeout(flushTimer);

  const elapsed = Date.now() - lastFlushTime;
  const delay = elapsed >= SYNC_THROTTLE_MS ? 50 : (SYNC_THROTTLE_MS - elapsed);

  flushTimer = setTimeout(flushPendingNow, delay);
}

let edgeSyncTimer = 0;

function stopEdgeSyncTimer() {
  if (edgeSyncTimer) {
    clearInterval(edgeSyncTimer);
    edgeSyncTimer = 0;
  }
}

function finishEditing() {
  const active = document.activeElement;
  if (active?.type === 'number') active.blur();
  flushPendingNow();
}

window.addEventListener('pagehide', () => {
  finishEditing();
  stopEditorRefresh();
  stopEdgeSyncTimer();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') finishEditing();
});

function cancelPendingWrites(keys) {
  if (!keys) {
    for (const k of Object.keys(pending)) {
      delete pending[k];
    }
  } else {
    for (const k of keys) {
      delete pending[k];
    }
  }
  if (Object.keys(pending).length === 0 && flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = 0;
  }
}

function popupResetDefaults() {
  const freshDefaults = typeof CINEGLOW_FRESH_INSTALL_DEFAULTS === 'undefined'
    ? {} : CINEGLOW_FRESH_INSTALL_DEFAULTS;
  return { ...AURA_DEFAULTS, ...freshDefaults };
}

async function resetSectionKeys(keys) {
  cancelPendingWrites(keys);
  if (keys.includes('sponsorBlockEnabled')) await resetLookups();
  let current = { ...AURA_DEFAULTS };
  try {
    current = { ...AURA_DEFAULTS, ...(await chrome.storage.sync.get(AURA_DEFAULTS)) };
  } catch (err) {
    console.warn('[CineGlow Popup] Error reading current storage during reset:', err);
  }
  const defaults = popupResetDefaults();
  const partial = {};
  for (const k of keys) {
    partial[k] = defaults[k];
  }
  const managedPartial = applyManagedOverrides(partial);
  const merged = applyManagedOverrides({ ...current, ...managedPartial });
  const codecChanged = ['blockAV1', 'blockVP9', 'block60fps'].some((c) => keys.includes(c) && Boolean(current[c]) !== Boolean(merged[c]));
  render(merged);
  if (codecChanged) {
    const codecNote = document.getElementById('codecReloadNote');
    if (codecNote) codecNote.hidden = false;
    updateMasterStatus(enabledEl.checked);
  }
  await save(managedPartial);
}

function formatSpeedDisplay(rate) {
  const speed = Number(rate);
  if (!Number.isFinite(speed) || speed <= 0) return '1.0';
  return speed.toFixed(Math.round(speed * 100) % 10 === 0 ? 1 : 2);
}

let tabStatus = null;
let checkingTabStatus = false;

async function reloadCheckedYouTubeTab() {
  const expected = tabStatus;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!expected?.supported || !isSupportedYouTubeTab(activeTab) ||
      activeTab.id !== expected.id || activeTab.url !== expected.url) return false;
  await chrome.tabs.reload(activeTab.id);
  return true;
}

function isSupportedYouTubeTab(tab) {
  if (!Number.isInteger(tab?.id) || tab.id < 0 || !tab.url) return false;
  try {
    const url = new URL(tab.url);
    const host = url.hostname;
    return ['http:', 'https:'].includes(url.protocol) &&
      (host === 'youtube.com' || host.endsWith('.youtube.com')) &&
      !['studio.youtube.com', 'accounts.youtube.com', 'consent.youtube.com'].includes(host);
  } catch (_) {
    return false;
  }
}

function updateMasterStatus(enabled) {
  if (enabledEl?.disabled) return;
  const active = Boolean(enabled && tabStatus?.active);
  const reloadPending = document.getElementById('codecReloadNote')?.hidden === false;
  if (masterStatusTag) {
    const status = !tabStatus ? 'Checking…' :
      !tabStatus.supported ? 'Open YouTube' :
      !tabStatus.responding || reloadPending ? 'Reload needed' :
      !enabled ? 'Off' : active ? 'Active' : 'Ready';
    if (masterStatusTag.textContent !== status) masterStatusTag.textContent = status;
    masterStatusTag.classList.toggle('disabled', !active);
  }
  for (const id of ['reloadTabBtn', 'codecReloadBtn']) {
    const button = document.getElementById(id);
    if (button) button.disabled = !tabStatus?.supported;
  }
}

function setOutput(key, value) {
  const numInput = document.getElementById(`${key}-val`);
  if (numInput) numInput.value = value;
}

function syncABLoopGuide(isEnabled) {
  const guideEl = document.getElementById('abLoopGuide');
  if (guideEl) guideEl.hidden = !Boolean(isEnabled);
}

const editorRanges = document.querySelectorAll('input[type="range"]');
let editorFrame = 0;

function stopEditorRefresh() {
  if (editorFrame) window.cancelAnimationFrame(editorFrame);
  editorFrame = 0;
}

function scheduleEditorRefresh() {
  if (editorFrame || enabledEl?.disabled || !editorRanges.length || !window.requestAnimationFrame) return;
  editorFrame = window.requestAnimationFrame(() => {
    editorFrame = 0;
    for (const range of editorRanges) {
      const fraction = (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min));
      range.style.setProperty('--fill', (fraction * 100) + '%');
    }

    const value = key => document.getElementById(key).valueAsNumber;
    const picture = `brightness(${value('videoBrightness')}%) contrast(${value('videoContrast')}%) sepia(${value('videoSepia')}%)`;
    const glow = [
      picture, `saturate(${value('saturation')}%)`, `contrast(${value('contrast')}%)`,
      `brightness(${value('brightness')}%)`, `blur(${value('blur') * 0.47}px)`, `opacity(${value('opacity')}%)`
    ];
    const style = controlsEl.style;
    style.setProperty('--picture-filter', picture);
    style.setProperty('--glow-filter', glow.join(' '));
    style.setProperty('--spread', String(1 + (value('spread') - 100) * 0.0043));
    style.setProperty('--smooth-time', (value('smoothness') * 10) + 'ms');
    style.setProperty('--fade-duration', value('fadeInDuration') + 's');
  });
}

function bindEditorPreview() {
  // Presets and resets can move several sliders in one event.
  controlsEl.addEventListener('input', scheduleEditorRefresh);
  controlsEl.addEventListener('click', scheduleEditorRefresh);
}

function bindNumericEditors() {
  for (const range of editorRanges) {
    const field = document.getElementById(range.id + '-val') || document.getElementById(range.id + 'Val');
    if (!field) continue;
    const restore = () => {
      field.value = range === preferredSpeedEl ? formatSpeedDisplay(range.value) : range.value;
    };
    const commit = () => {
      const before = range.value;
      const value = field.valueAsNumber;
      if (!range.disabled && !enabledEl.disabled && Number.isFinite(value)) {
        // Let the native range enforce its own min, max and step, including decimal steps.
        range.value = String(value);
      }
      restore();
      if (range.value === before) return;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    };
    field.addEventListener('focus', () => field.select());
    field.addEventListener('change', commit);
    field.addEventListener('blur', restore);
    field.addEventListener('keydown', event => {
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') commit();
      else restore();
      field.blur();
    });
  }
}

function bindEditorNavigation() {
  const tabs = Array.from(document.querySelectorAll('.nav-pill'));
  const panels = document.querySelectorAll('.section-dropdown');
  const home = document.getElementById('toolsHome');
  const services = document.getElementById('servicesPanel');
  const back = document.getElementById('servicesBack');
  const servicesButton = document.querySelector('[data-services]');
  const toolsPanel = document.getElementById('toolsSection');
  let toolsScrollTop = 0;

  function activateTab(targetId, focus = false) {
    if (home) home.hidden = false;
    if (services) services.hidden = true;
    for (const panel of panels) {
      panel.hidden = panel.id !== targetId;
      if (!panel.hidden) panel.scrollTop = 0;
    }
    for (const tab of tabs) {
      const selected = tab.getAttribute('data-target') === targetId;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
  }

  document.getElementById('headerAbout')?.addEventListener('click', () => activateTab('aboutSection', true));
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(tab.getAttribute('data-target')));
    tab.addEventListener('keydown', event => {
      const target = {
        ArrowUp: (index + tabs.length - 1) % tabs.length,
        ArrowDown: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1
      }[event.key];
      if (!Number.isInteger(target)) return;
      event.preventDefault();
      activateTab(tabs[target].getAttribute('data-target'), true);
    });
  });

  servicesButton?.addEventListener('click', () => {
    toolsScrollTop = toolsPanel.scrollTop;
    home.hidden = true;
    services.hidden = false;
    toolsPanel.scrollTop = 0;
    back.focus();
    void refreshLookupControls();
  });

  function returnFromServices() {
    if (!services || services.hidden) return;
    services.hidden = true;
    home.hidden = false;
    toolsPanel.scrollTop = toolsScrollTop;
    servicesButton.focus({ preventScroll: true });
  }
  back?.addEventListener('click', returnFromServices);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !services || services.hidden || event.defaultPrevented ||
        lookupDialog?.open || resetDialog?.open || event.target.tagName === 'SELECT') return;
    event.preventDefault();
    returnFromServices();
  });
  activateTab('glowSection');
}

const resetDialog = document.getElementById('resetDialog');

async function confirmReset(scope, revokesServices = false) {
  if (enabledEl.disabled || !resetDialog || resetDialog.open || lookupDialog?.open) return false;
  if (lookupBusy && !approvingLookup) {
    reportLookup('Wait for the service change to finish before resetting.');
    return false;
  }
  document.getElementById('resetDialogTitle').textContent = 'Reset ' + scope + ' settings?';
  document.getElementById('resetDialogNote').textContent = revokesServices
    ? 'This restores defaults and removes access for all three online services on this profile.'
    : 'Your changes in ' + scope + ' will be replaced with the default values.';
  resetDialog.returnValue = 'cancel';
  resetDialog.showModal();
  await new Promise(resolve => resetDialog.addEventListener('close', resolve, { once: true }));
  return resetDialog.returnValue === 'reset' && !emergencyStop && !enabledEl.disabled;
}

function syncAudioControls(changes) {
  if (changes.audioNormalizer) {
    audioNormalizerEl.checked = changes.audioNormalizer.newValue ?? AURA_DEFAULTS.audioNormalizer;
  }
  let updated = false;
  for (const key of AUDIO_KEYS) {
    if (!changes[key] || key === 'audioNormalizer' || key === 'eqPreset' || Object.hasOwn(pending, key)) continue;
    const range = document.getElementById(key);
    const field = document.getElementById(key + 'Val');
    if (!range || !field || range.matches?.(':active')) continue;
    range.value = changes[key].newValue ?? AURA_DEFAULTS[key];
    // A focused number may be incomplete. Escape or blur reads the updated range.
    if (document.activeElement !== field) field.value = range.value;
    updated = true;
  }
  if (updated) {
    checkMatchingPreset(false);
    scheduleEditorRefresh();
  }
}

function render(settings) {
  if (enabledEl) enabledEl.checked = settings.enabled;
  updateMasterStatus(settings.enabled);
  if (adblockEnabledEl) adblockEnabledEl.checked = settings.adblockEnabled;
  if (sponsorBlockModeEl) sponsorBlockModeEl.value = settings.sponsorBlockMode || 'skip';
  if (autoPauseModeEl) autoPauseModeEl.value = settings.autoPauseMode || 'off';
  if (hideShortsEl) hideShortsEl.checked = Boolean(settings.hideShorts);
  if (hideAiVideosEl) hideAiVideosEl.checked = Boolean(settings.hideAiVideos);
  if (hideInfoCardsEl) hideInfoCardsEl.checked = Boolean(settings.hideInfoCards);
  if (hideEndCardsEl) hideEndCardsEl.checked = Boolean(settings.hideEndCards);
  if (preferredSpeedEl) {
    const spd = settings.preferredSpeed ?? 1.0;
    preferredSpeedEl.value = Math.min(Math.max(spd, 0.1), 2.0);
    if (preferredSpeedValEl) preferredSpeedValEl.value = formatSpeedDisplay(preferredSpeedEl.value);
  }
  audioNormalizerEl.checked = settings.audioNormalizer;
  audioBoostEl.value = settings.audioBoost;
  audioBoostValEl.value = audioBoostEl.value;
  if (bassBoostEl) {
    bassBoostEl.value = settings.bassBoost || 0;
    bassBoostValEl.value = bassBoostEl.value;
  }
  if (vocalBoostEl) {
    vocalBoostEl.value = settings.vocalBoost || 0;
    vocalBoostValEl.value = vocalBoostEl.value;
  }
  if (eq60El) {
    eq60El.value = settings.eq60 || 0;
    eq60ValEl.value = eq60El.value;
  }
  if (eq250El) {
    eq250El.value = settings.eq250 || 0;
    eq250ValEl.value = eq250El.value;
  }
  if (eq1000El) {
    eq1000El.value = settings.eq1000 || 0;
    eq1000ValEl.value = eq1000El.value;
  }
  if (eq4000El) {
    eq4000El.value = settings.eq4000 || 0;
    eq4000ValEl.value = eq4000El.value;
  }
  if (eq12000El) {
    eq12000El.value = settings.eq12000 || 0;
    eq12000ValEl.value = eq12000El.value;
  }
  checkMatchingPreset(false);
  qualityEnabledEl.checked = settings.qualityEnabled;
  statsEnabledEl.checked = settings.statsEnabled;
  preferredQualityEl.value = settings.preferredQuality;
  blockAV1El.checked = settings.blockAV1;
  blockVP9El.checked = settings.blockVP9;
  block60fpsEl.checked = settings.block60fps;
  hideScrollbarEl.checked = settings.hideScrollbar;
  hideInTheaterEl.checked = settings.hideInTheater;
  enableInPiPEl.checked = settings.enableInPiP;
  removeBlackBarsEl.checked = settings.removeBlackBars;
  audioReactiveEl.checked = settings.audioReactive;
  if (screenXModeEl) screenXModeEl.checked = Boolean(settings.screenXMode);
  syncScreenXLock(Boolean(settings.screenXMode));
  lightsOutEl.checked = settings.lightsOut;
  if (lightsOutOpacityEl) {
    lightsOutOpacityEl.value = settings.lightsOutOpacity ?? 95;
    if (lightsOutOpacityValEl) lightsOutOpacityValEl.value = lightsOutOpacityEl.value;
  }
  if (abLoopEnabledEl) abLoopEnabledEl.checked = Boolean(settings.abLoopEnabled);
  syncABLoopGuide(Boolean(settings.abLoopEnabled));
  ultrawideZoomEl.checked = settings.ultrawideZoom;
  glowTopEl.classList.toggle('active', settings.glowTop);
  glowRightEl.classList.toggle('active', settings.glowRight);
  glowBottomEl.classList.toggle('active', settings.glowBottom);
  glowLeftEl.classList.toggle('active', settings.glowLeft);
  glowTopEl.setAttribute('aria-pressed', settings.glowTop ? 'true' : 'false');
  glowRightEl.setAttribute('aria-pressed', settings.glowRight ? 'true' : 'false');
  glowBottomEl.setAttribute('aria-pressed', settings.glowBottom ? 'true' : 'false');
  glowLeftEl.setAttribute('aria-pressed', settings.glowLeft ? 'true' : 'false');

  controlsEl.classList.toggle('disabled', !settings.enabled);
  for (const key of SLIDER_KEYS) {
    const el = document.getElementById(key);
    if (el) el.value = settings[key];
    setOutput(key, settings[key]);
  }
  if (fpsEl) fpsEl.value = String(settings.fps);
  checkMatchingGlowPreset();
  scheduleEditorRefresh();
}

function renderDeactivatedBanner() {
  stopEdgeSyncTimer();
  stopEditorRefresh();
  if (resetDialog?.open) resetDialog.close('cancel');
  const headerAbout = document.getElementById('headerAbout');
  if (headerAbout) headerAbout.disabled = true;
  const controls = document.getElementById('controls');
  if (controls) {
    controls.style.display = 'none';
  }
  if (enabledEl) {
    enabledEl.checked = false;
    enabledEl.disabled = true;
  }
  let banner = document.getElementById('cineglow-killswitch-banner');
  if (!banner && typeof document !== 'undefined') {
    banner = document.createElement('div');
    banner.id = 'cineglow-killswitch-banner';
    banner.className = 'cineglow-deactivated-banner';
    banner.setAttribute('role', 'alert');
    banner.textContent = 'CineGlow Pro Disabled: Deactivated by enterprise policy or emergency kill-switch';
    const header = document.querySelector('.app-header');
    if (header?.parentNode) {
      header.parentNode.insertBefore(banner, header.nextSibling);
    } else if (document.body) {
      document.body.appendChild(banner);
    }
  }
  const masterTag = document.getElementById('masterStatusTag');
  if (masterTag) {
    masterTag.textContent = 'Disabled';
    masterTag.classList.add('disabled');
  }
}

function relativeLuminance(r, g, b) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function liftForContrast(rgb, minLuma = 0.56) {
  const [r, g, b] = rgb;
  const luma = relativeLuminance(r, g, b);
  if (luma >= minLuma) return [r, g, b];
  if (luma < 0.015) return [248, 250, 252];

  // Scale channels proportionally first so hue & saturation stay true on dark scenes
  const scale = minLuma / luma;
  const sr = r * scale;
  const sg = g * scale;
  const sb = b * scale;
  const maxChan = Math.max(sr, sg, sb);
  if (maxChan <= 255) {
    return [Math.round(sr), Math.round(sg), Math.round(sb)];
  }
  const clip = 255 / maxChan;
  let cr = sr * clip;
  let cg = sg * clip;
  let cb = sb * clip;
  const clippedLuma = relativeLuminance(cr, cg, cb);
  if (clippedLuma < minLuma) {
    const k = (minLuma - clippedLuma) / Math.max(0.01, 1 - clippedLuma);
    cr += (255 - cr) * k;
    cg += (255 - cg) * k;
    cb += (255 - cb) * k;
  }
  return [
    Math.min(255, Math.round(cr)),
    Math.min(255, Math.round(cg)),
    Math.min(255, Math.round(cb))
  ];
}

function applyEdgeTheme(payload) {
  const rootStyle = document.documentElement?.style;
  if (!rootStyle?.setProperty) return;

  const fallback = () => {
    rootStyle.setProperty('--accent-ui', '#f8fafc');
    rootStyle.setProperty('--accent-brand', '#e2e8f0');
    rootStyle.setProperty('--accent-thumb', '#0b0c10');
    rootStyle.setProperty('--accent-ring', '#f8fafc');
    rootStyle.setProperty('--accent-tint', 'rgba(248, 250, 252, 0.08)');
    rootStyle.setProperty('--glow-top', 'rgba(255, 255, 255, 0.05)');
    rootStyle.setProperty('--glow-right', 'rgba(255, 255, 255, 0.03)');
    rootStyle.setProperty('--glow-bottom', 'rgba(255, 255, 255, 0.02)');
    rootStyle.setProperty('--glow-left', 'rgba(255, 255, 255, 0.04)');
    rootStyle.setProperty('--edge-top', '#f8fafc');
    rootStyle.setProperty('--edge-right', '#f8fafc');
    rootStyle.setProperty('--edge-bottom', '#f8fafc');
    rootStyle.setProperty('--edge-left', '#f8fafc');
  };

  if (!payload?.active || !payload.colors) {
    fallback();
    return;
  }

  const edges = ['top', 'right', 'bottom', 'left'];
  let bestRgb = null;
  let bestScore = -1;

  for (const edge of edges) {
    const rgb = payload.colors[edge];
    if (!Array.isArray(rgb) || rgb.length !== 3) continue;
    const [r, g, b] = rgb;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    const luma = relativeLuminance(r, g, b);
    // Favor vivid, non-black frame edges for panel UI accent
    const score = chroma * 1.4 + luma * 120;
    if ((luma > 0.12 || chroma > 18) && score > bestScore) {
      bestScore = score;
      bestRgb = rgb;
    }
    rootStyle.setProperty(`--glow-${edge}`, `rgba(${r}, ${g}, ${b}, ${luma > 0.08 ? '0.26' : '0.05'})`);
    const [er, eg, eb] = liftForContrast(rgb, 0.56);
    rootStyle.setProperty(`--edge-${edge}`, `rgb(${er}, ${eg}, ${eb})`);
  }

  // If entire sampled frame is dark/neutral-dim or inactive, revert to crisp monochrome
  if (!bestRgb) {
    fallback();
    return;
  }

  const [ur, ug, ub] = liftForContrast(bestRgb, 0.58);
  const bestChroma = Math.max(...bestRgb) - Math.min(...bestRgb);
  if (bestChroma >= 22) {
    // Rich chromatic frame: vivid track + crisp white thumb for unmistakable ON state
    const [br, bg, bb] = liftForContrast(bestRgb, 0.34);
    rootStyle.setProperty('--accent-brand', `rgb(${br}, ${bg}, ${bb})`);
    rootStyle.setProperty('--accent-thumb', '#ffffff');
  } else {
    // Achromatic bright frame: crisp light track + dark thumb
    rootStyle.setProperty('--accent-brand', '#e2e8f0');
    rootStyle.setProperty('--accent-thumb', '#0b0c10');
  }
  rootStyle.setProperty('--accent-ui', `rgb(${ur}, ${ug}, ${ub})`);
  rootStyle.setProperty('--accent-ring', `rgb(${ur}, ${ug}, ${ub})`);
  rootStyle.setProperty('--accent-tint', `rgba(${ur}, ${ug}, ${ub}, 0.14)`);
}

function syncLiveEdgeColors() {
  if (checkingTabStatus || enabledEl?.disabled) return;
  checkingTabStatus = true;
  function finish(tab, response = null) {
    checkingTabStatus = false;
    if (enabledEl?.disabled) return;
    tabStatus = {
      id: tab?.id,
      url: tab?.url,
      supported: isSupportedYouTubeTab(tab),
      responding: typeof response?.active === 'boolean',
      active: response?.active === true
    };
    updateMasterStatus(enabledEl?.checked);
    applyEdgeTheme(response);
  }
  if (typeof chrome === 'undefined' || !chrome.tabs?.query || !chrome.tabs?.sendMessage) {
    finish(null);
    return;
  }
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = chrome.runtime?.lastError ? null : tabs?.[0];
      if (!isSupportedYouTubeTab(tab)) return finish(null);
      try {
        chrome.tabs.sendMessage(tab.id, { type: 'AURA_GET_EDGE_COLORS' }, (response) => {
          finish(tab, chrome.runtime?.lastError ? null : response);
        });
      } catch (_) {
        finish(tab);
      }
    });
  } catch (_) {
    finish(null);
  }
}

async function init() {
  let settings = { ...AURA_DEFAULTS };
  try {
    if (chrome.storage?.managed) {
      activeManagedPolicies = await chrome.storage.managed.get(null).catch(() => null);
    }
  } catch (_) {}

  let isKillSwitchActive = false;
  let localData = {};
  try {
    if (chrome.storage?.local) {
      localData = await chrome.storage.local.get(['auraKillSwitchActive']).catch(() => ({}));
      if (localData?.auraKillSwitchActive === true) {
        isKillSwitchActive = true;
      }
    }
    if (activeManagedPolicies && (activeManagedPolicies.KillSwitch === true || activeManagedPolicies.killSwitch === true)) {
      isKillSwitchActive = true;
    }
  } catch (_) {}

  if (isKillSwitchActive) {
    renderDeactivatedBanner();
    return;
  }

  try {
    settings = { ...AURA_DEFAULTS, ...(await chrome.storage.sync.get(AURA_DEFAULTS)) };
  } catch (err) {
    console.error('[Aura] Failed to load settings:', err);
  }

  settings = applyManagedOverrides(settings);
  syncManagedControlLocks();
  render(settings);
  bindEditorPreview();
  bindNumericEditors();
  bindEditorNavigation();
  bindLookupControls();
  void refreshLookupControls();

  try {
    const versionPill = document.querySelector('.header-version-pill');
    const manifest = chrome.runtime?.getManifest?.();
    if (versionPill && manifest?.version) {
      versionPill.textContent = `v${manifest.version}`;
    }
  } catch (_) {}

  syncLiveEdgeColors();
  stopEdgeSyncTimer();
  edgeSyncTimer = setInterval(syncLiveEdgeColors, 550);
  if (typeof edgeSyncTimer?.unref === 'function') edgeSyncTimer.unref();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.enabled && enabledEl) {
        enabledEl.checked = Boolean(changes.enabled.newValue ?? AURA_DEFAULTS.enabled);
        controlsEl.classList.toggle('disabled', !enabledEl.checked);
        updateMasterStatus(enabledEl.checked);
      }
      syncAudioControls(changes);
      const freshInstallControls = {
        adblockEnabled: adblockEnabledEl,
        hideInTheater: hideInTheaterEl,
        hideScrollbar: hideScrollbarEl,
        removeBlackBars: removeBlackBarsEl,
        hideInfoCards: hideInfoCardsEl,
        hideEndCards: hideEndCardsEl,
        audioReactive: audioReactiveEl
      };
      for (const [key, control] of Object.entries(freshInstallControls)) {
        if (!control || !changes[key]) continue;
        control.checked = Boolean(applyManagedOverrides({
          [key]: changes[key].newValue ?? AURA_DEFAULTS[key]
        })[key]);
      }
      if (changes.screenXMode && screenXModeEl) {
        screenXModeEl.checked = Boolean(changes.screenXMode.newValue ?? AURA_DEFAULTS.screenXMode);
        syncScreenXLock(screenXModeEl.checked);
      }
      if (changes.lightsOut && lightsOutEl) {
        lightsOutEl.checked = Boolean(changes.lightsOut.newValue);
      }
      if (changes.lightsOutOpacity && lightsOutOpacityEl && document.activeElement !== lightsOutOpacityEl) {
        const op = Number(changes.lightsOutOpacity.newValue) || 95;
        lightsOutOpacityEl.value = op;
        if (lightsOutOpacityValEl && document.activeElement !== lightsOutOpacityValEl) {
          lightsOutOpacityValEl.value = lightsOutOpacityEl.value;
        }
      }
      if (changes.qualityEnabled && qualityEnabledEl) {
        qualityEnabledEl.checked = Boolean(changes.qualityEnabled.newValue);
      }
      if (changes.preferredQuality && preferredQualityEl && !activeManagedPolicies?.ForceDefaultQuality) {
        preferredQualityEl.value = changes.preferredQuality.newValue;
      }
      if (changes.blockAV1 && blockAV1El) blockAV1El.checked = Boolean(changes.blockAV1.newValue);
      if (changes.blockVP9 && blockVP9El) blockVP9El.checked = Boolean(changes.blockVP9.newValue);
      if (changes.block60fps && block60fpsEl) block60fpsEl.checked = Boolean(changes.block60fps.newValue);
      if (changes.statsEnabled && statsEnabledEl) {
        statsEnabledEl.checked = Boolean(changes.statsEnabled.newValue);
      }
      if (changes.abLoopEnabled && abLoopEnabledEl) {
        abLoopEnabledEl.checked = Boolean(changes.abLoopEnabled.newValue);
        syncABLoopGuide(Boolean(changes.abLoopEnabled.newValue));
      }
      if (changes.preferredSpeed && preferredSpeedEl && document.activeElement !== preferredSpeedEl) {
        const spd = Number(changes.preferredSpeed.newValue) || 1.0;
        preferredSpeedEl.value = Math.min(Math.max(spd, 0.1), 2.0);
        if (preferredSpeedValEl && document.activeElement !== preferredSpeedValEl) {
          preferredSpeedValEl.value = formatSpeedDisplay(preferredSpeedEl.value);
        }
      }
      if (changes.preferredSpeed || changes.lightsOutOpacity) scheduleEditorRefresh();
    }
    if (area === 'local' && changes.auraKillSwitchActive?.newValue === true) {
      emergencyStop = true;
      cancelLookup();
      renderDeactivatedBanner();
      return;
    }
    if (area === 'local' && Object.values(CINEGLOW_LOOKUPS).some(s => changes[s.consentKey])) {
      void refreshLookupControls();
    }
    if (area === 'managed') {
      activeManagedPolicies = activeManagedPolicies || {};
      for (const [k, { newValue }] of Object.entries(changes)) {
        activeManagedPolicies[k] = newValue;
      }
      if (changes.KillSwitch?.newValue === true) {
        emergencyStop = true;
        cancelLookup();
        renderDeactivatedBanner();
        return;
      }
      syncManagedControlLocks();
      if (changes.DisableAdBlock?.newValue === true && adblockEnabledEl) {
        adblockEnabledEl.checked = false;
      }
      if (changes.DisableThirdPartyAPIs) {
        cancelLookup();
        void refreshLookupControls();
      }
      if (changes.ForceDefaultQuality?.newValue && preferredQualityEl) {
        preferredQualityEl.value = changes.ForceDefaultQuality.newValue;
      }
    }
  });

  enabledEl.addEventListener('change', async () => {
    updateMasterStatus(enabledEl.checked);
    controlsEl.classList.toggle('disabled', !enabledEl.checked);
    await save({ enabled: enabledEl.checked });
  });

  glowPresetBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const presetKey = btn.getAttribute('data-preset');
      const preset = GLOW_PRESETS[presetKey];
      if (!preset) return;

      cancelPendingWrites(Object.keys(preset));
      for (const [k, v] of Object.entries(preset)) {
        const slider = document.getElementById(k);
        if (slider) slider.value = v;
        setOutput(k, v);
      }
      updateActiveGlowPresetPill(presetKey);
      await save(preset);
    });
  });

  glowResetEl?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (await confirmReset('Glow')) await resetSectionKeys(GLOW_KEYS);
  });

  videoResetEl?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (await confirmReset('Video')) await resetSectionKeys(VIDEO_KEYS);
  });

  audioResetEl?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (await confirmReset('Audio')) await resetSectionKeys(AUDIO_KEYS);
  });

  toolsResetEl?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (await confirmReset('Tools', true)) await resetSectionKeys(TOOLS_KEYS);
  });

  const reloadTabBtn = document.getElementById('reloadTabBtn');
  const codecReloadNoteEl = document.getElementById('codecReloadNote');
  const codecReloadBtnEl = document.getElementById('codecReloadBtn');

  async function triggerActiveTabReload(btn, hideNoteEl) {
    try {
      if (await reloadCheckedYouTubeTab()) {
        const origText = btn.textContent;
        btn.textContent = 'Reloaded!';
        const timer = setTimeout(() => {
          btn.textContent = origText;
          if (hideNoteEl) hideNoteEl.hidden = true;
          syncLiveEdgeColors();
        }, 1200);
        if (typeof timer?.unref === 'function') timer.unref();
      } else {
        syncLiveEdgeColors();
      }
    } catch (_) {}
  }

  reloadTabBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerActiveTabReload(reloadTabBtn, null);
  });

  codecReloadBtnEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerActiveTabReload(codecReloadBtnEl, codecReloadNoteEl);
  });

  audioNormalizerEl.addEventListener('change', () => save({ audioNormalizer: audioNormalizerEl.checked }));

  audioBoostEl.addEventListener('input', () => {
    audioBoostValEl.value = audioBoostEl.value;
    queueSave('audioBoost', parseInt(audioBoostEl.value, 10));
  });
  audioBoostEl.addEventListener('change', async () => {
    cancelPendingWrites(['audioBoost']);
    await save({ audioBoost: parseInt(audioBoostEl.value, 10) });
  });

  if (bassBoostEl) {
    bassBoostEl.addEventListener('input', () => {
      bassBoostValEl.value = bassBoostEl.value;
      queueSave('bassBoost', parseInt(bassBoostEl.value, 10));
    });
    bassBoostEl.addEventListener('change', async () => {
      cancelPendingWrites(['bassBoost']);
      await save({ bassBoost: parseInt(bassBoostEl.value, 10) });
    });
  }

  if (vocalBoostEl) {
    vocalBoostEl.addEventListener('input', () => {
      vocalBoostValEl.value = vocalBoostEl.value;
      queueSave('vocalBoost', parseInt(vocalBoostEl.value, 10));
    });
    vocalBoostEl.addEventListener('change', async () => {
      cancelPendingWrites(['vocalBoost']);
      await save({ vocalBoost: parseInt(vocalBoostEl.value, 10) });
    });
  }

  const eqSliders = [
    { el: eq60El, valEl: eq60ValEl, key: 'eq60' },
    { el: eq250El, valEl: eq250ValEl, key: 'eq250' },
    { el: eq1000El, valEl: eq1000ValEl, key: 'eq1000' },
    { el: eq4000El, valEl: eq4000ValEl, key: 'eq4000' },
    { el: eq12000El, valEl: eq12000ValEl, key: 'eq12000' }
  ];

  eqSliders.forEach(({ el, valEl, key }) => {
    if (!el) return;
    el.addEventListener('input', () => {
      valEl.value = el.value;
      queueSave(key, parseInt(el.value, 10));
      checkMatchingPreset();
    });
    el.addEventListener('change', async () => {
      cancelPendingWrites([key]);
      await save({ [key]: parseInt(el.value, 10) });
      checkMatchingPreset();
    });
  });

  eqPresetBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const presetKey = btn.getAttribute('data-preset');
      const preset = EQ_PRESETS[presetKey];
      if (!preset) return;

      cancelPendingWrites(['eq60', 'eq250', 'eq1000', 'eq4000', 'eq12000', 'eqPreset']);
      eqSliders.forEach(({ el, valEl, key }) => {
        if (el && preset[key] !== undefined) {
          el.value = preset[key];
          valEl.value = el.value;
        }
      });

      updateActivePresetPill(presetKey);
      await save({ ...preset, eqPreset: presetKey });
    });
  });

  eqResetEl?.addEventListener('click', async () => {
    cancelPendingWrites(['eq60', 'eq250', 'eq1000', 'eq4000', 'eq12000', 'eqPreset']);
    const flat = EQ_PRESETS.flat;
    eqSliders.forEach(({ el, valEl, key }) => {
      if (el) {
        el.value = flat[key];
        valEl.value = el.value;
      }
    });
    updateActivePresetPill('flat');
    await save({ ...flat, eqPreset: 'flat' });
  });

  adblockEnabledEl.addEventListener('change', () => save({ adblockEnabled: adblockEnabledEl.checked }));
  sponsorBlockModeEl?.addEventListener('change', () => save({ sponsorBlockMode: sponsorBlockModeEl.value }));
  qualityEnabledEl.addEventListener('change', () => save({ qualityEnabled: qualityEnabledEl.checked }));
  statsEnabledEl.addEventListener('change', () => save({ statsEnabled: statsEnabledEl.checked }));
  autoPauseModeEl?.addEventListener('change', () => save({ autoPauseMode: autoPauseModeEl.value }));
  hideShortsEl?.addEventListener('change', () => save({ hideShorts: hideShortsEl.checked }));
  hideAiVideosEl?.addEventListener('change', () => save({ hideAiVideos: hideAiVideosEl.checked }));
  hideInfoCardsEl?.addEventListener('change', () => save({ hideInfoCards: hideInfoCardsEl.checked }));
  hideEndCardsEl?.addEventListener('change', () => save({ hideEndCards: hideEndCardsEl.checked }));
  preferredQualityEl.addEventListener('change', () => save({ preferredQuality: preferredQualityEl.value }));
  const showCodecReloadPrompt = () => {
    if (codecReloadNoteEl) codecReloadNoteEl.hidden = false;
    updateMasterStatus(enabledEl.checked);
  };
  blockAV1El.addEventListener('change', () => {
    showCodecReloadPrompt();
    save({ blockAV1: blockAV1El.checked });
  });
  blockVP9El.addEventListener('change', () => {
    showCodecReloadPrompt();
    save({ blockVP9: blockVP9El.checked });
  });
  hideInTheaterEl.addEventListener('change', () => save({ hideInTheater: hideInTheaterEl.checked }));
  hideScrollbarEl.addEventListener('change', () => save({ hideScrollbar: hideScrollbarEl.checked }));
  enableInPiPEl.addEventListener('change', () => save({ enableInPiP: enableInPiPEl.checked }));
  removeBlackBarsEl.addEventListener('change', () => save({ removeBlackBars: removeBlackBarsEl.checked }));
  block60fpsEl.addEventListener('change', () => {
    showCodecReloadPrompt();
    save({ block60fps: block60fpsEl.checked });
  });
  audioReactiveEl.addEventListener('change', () => save({ audioReactive: audioReactiveEl.checked }));
  function selectGlowProfile(useScreenX) {
    if (!screenXModeEl) return;
    screenXModeEl.checked = useScreenX;
    syncScreenXLock(useScreenX);
    save({ screenXMode: useScreenX });
  }
  screenXModeEl?.addEventListener('change', () => selectGlowProfile(screenXModeEl.checked));
  document.getElementById('useClassicGlow')?.addEventListener('change', () => selectGlowProfile(false));
  lightsOutEl.addEventListener('change', () => save({ lightsOut: lightsOutEl.checked }));

  if (lightsOutOpacityEl) {
    lightsOutOpacityEl.addEventListener('input', () => {
      const val = Number(lightsOutOpacityEl.value);
      if (lightsOutOpacityValEl) lightsOutOpacityValEl.value = lightsOutOpacityEl.value;
      queueSave('lightsOutOpacity', val);
    });
    lightsOutOpacityEl.addEventListener('change', async () => {
      cancelPendingWrites(['lightsOutOpacity']);
      await save({ lightsOutOpacity: Number(lightsOutOpacityEl.value) });
    });
  }

  abLoopEnabledEl?.addEventListener('change', () => {
    syncABLoopGuide(abLoopEnabledEl.checked);
    save({ abLoopEnabled: abLoopEnabledEl.checked });
  });
  ultrawideZoomEl.addEventListener('change', () => save({ ultrawideZoom: ultrawideZoomEl.checked }));

  for (const dir of ['Top', 'Right', 'Bottom', 'Left']) {
    const el = document.getElementById('glow' + dir);
    el.addEventListener('click', async () => {
      const active = !el.classList.contains('active');
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
      await save({ ['glow' + dir]: active });
    });
  }

  for (const key of SLIDER_KEYS) {
    const el = document.getElementById(key);
    if (!el) continue;

    el.addEventListener('input', () => {
      const value = Number(el.value);
      setOutput(key, value);
      queueSave(key, value);
      checkMatchingGlowPreset();
    });

    el.addEventListener('change', async () => {
      const value = Number(el.value);
      cancelPendingWrites([key]);
      setOutput(key, value);
      checkMatchingGlowPreset();
      await save({ [key]: value });
    });
  }

  if (preferredSpeedEl) {
    preferredSpeedEl.addEventListener('input', () => {
      const val = parseFloat(preferredSpeedEl.value);
      if (preferredSpeedValEl) preferredSpeedValEl.value = formatSpeedDisplay(val);
      queueSave('preferredSpeed', val);
    });
    preferredSpeedEl.addEventListener('change', async () => {
      cancelPendingWrites(['preferredSpeed']);
      await save({ preferredSpeed: parseFloat(preferredSpeedEl.value) });
    });
    const resetPlaybackSpeed = async () => {
      cancelPendingWrites(['preferredSpeed']);
      preferredSpeedEl.value = '1.0';
      if (preferredSpeedValEl) preferredSpeedValEl.value = formatSpeedDisplay(1.0);
      scheduleEditorRefresh();
      await save({ preferredSpeed: 1.0 });
    };
    preferredSpeedEl.addEventListener('dblclick', resetPlaybackSpeed);
    document.getElementById('resetPlaybackSpeed')?.addEventListener('click', resetPlaybackSpeed);
  }

  fpsEl?.addEventListener('change', () => save({ fps: Number(fpsEl.value) }));

  resetEl?.addEventListener('click', async () => {
    if (!(await confirmReset('all', true))) return;
    cancelPendingWrites();
    await resetLookups();
    const syncDefaults = applyManagedOverrides(popupResetDefaults());
    render(syncDefaults);
    await save(syncDefaults);
  });

  document.querySelectorAll('a[href^="http"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (chrome.tabs?.create) {
        chrome.tabs.create({ url: a.href });
      } else {
        window.open(a.href, '_blank', 'noopener,noreferrer');
      }
    });
  });
}

if (typeof window !== 'undefined') {
  window.CineGlowPopup = {
    pending,
    queueSave,
    cancelPendingWrites,
    resetSectionKeys,
    refreshLookupControls,
    resetLookups
  };
}

init();
