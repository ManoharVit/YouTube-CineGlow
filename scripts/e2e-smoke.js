#!/usr/bin/env node
// scripts/e2e-smoke.js
// Real-Chromium MV3 E2E smoke check exercising CineGlow against the local YouTube SPA fixture.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'test/fixtures/youtube-spa-fixture.html');
const FAILURE_DIR = path.join(REPO_ROOT, 'test-results/e2e-failures');
const EXT_ENTRIES = [
  'manifest.json',
  'managed-schema.json',
  'background',
  'content',
  'popup',
  'shared',
  'icons',
  'rules'
];

function stageExtensionCopy() {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cineglow-e2e-ext-'));
  for (const rel of EXT_ENTRIES) {
    const src = path.join(REPO_ROOT, rel);
    const dest = path.join(stageDir, rel);
    if (fs.existsSync(src)) {
      fs.cpSync(src, dest, { recursive: true });
    }
  }
  return stageDir;
}

function assertTruthy(condition, message) {
  assert.ok(condition, message);
}

async function checkProfessionalEditor(popup, defaults) {
  const waitForSettings = expected => popup.waitForFunction(async values => {
    const stored = await chrome.storage.sync.get(Object.keys(values));
    return Object.entries(values).every(([key, value]) => stored[key] === value);
  }, { timeout: 5000, polling: 50 }, expected);
  await popup.waitForSelector('#screenXMode:checked', { timeout: 5000 });
  assert.equal(await popup.$('.scene-picker, [data-scene], #bassHelp, #screenXLockNote'), null);
  for (const section of ['glowSection', 'videoSection']) {
    const frame = await popup.$eval('#' + section + ' .editor-preview[role="img"]', preview => ({
      interactive: preview.matches('button, [aria-pressed], [tabindex]'),
      image: getComputedStyle(preview.querySelector('.preview-frame')).backgroundImage
    }));
    assert.equal(frame.interactive, false);
    assert.match(frame.image, /preview-sunset\.png/);
  }
  const layout = await popup.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    return {
      width: document.body.offsetWidth,
      rail: rect('.category-nav').width,
      theme: getComputedStyle(document.documentElement).colorScheme,
      previewFirst: rect('#glowSection .editor-preview').bottom <= rect('.mode-bar').top,
      modes: Array.from(document.querySelectorAll('.mode-bar input[type="radio"]'), input => input.id),
      fps: document.querySelector('.mode-bar #fps').value,
      resetAboveAbout: rect('#reset').bottom <= rect('#tab-about').top
    };
  });
  assert.deepEqual(layout, {
    width: 332, rail: 46, theme: 'dark', previewFirst: true,
    modes: ['useClassicGlow', 'screenXMode'], fps: '30', resetAboveAbout: true
  });
  assertTruthy(await popup.$('.app-header .power:has(#enabled) svg'), 'Glow power icon is missing');
  assert.equal(await popup.$eval('#glowSection .panel-heading h2', el => el.textContent), 'Glow');
  assert.equal(await popup.$eval('#glowSection .panel-heading #glowReset', el => el.textContent.trim()), 'Reset');
  assert.equal(await popup.$$eval('details', groups => groups.filter(group => group.open).length), 5);
  assert.equal(await popup.$eval('#glowSection', el => getComputedStyle(el).scrollbarGutter), 'stable');
  await popup.click('#headerAbout');
  await popup.waitForSelector('#aboutSection:not([hidden])', { timeout: 5000 });
  assert.equal(await popup.$eval('#tab-about', tab => tab.getAttribute('aria-selected')), 'true');
  await popup.click('#tab-lighting');
  assert.equal(await popup.$eval('#moreGlowSettings', details => details.open), true);
  assert.equal(await popup.$eval('#moreGlowSettings #bassRow', row => row.getClientRects().length), 0);
  await popup.click('label:has(#useClassicGlow)');
  await popup.waitForSelector('#bassRow', { visible: true, timeout: 5000 });
  assert.equal(await popup.$eval('#advancedGlowDetails', group => group.open), false);
  assert.equal(await popup.$eval('#moreGlowSettings', group => group.open), true);
  assert.equal(await popup.$eval('#audioReactive', input => input.checked && !input.disabled), true);

  assert.equal(await popup.$eval('#opacity', slider => {
    const range = slider.getBoundingClientRect();
    const value = document.getElementById('opacity-val').getBoundingClientRect();
    return range.right <= value.left && range.top < value.bottom && value.top < range.bottom;
  }), true, 'The numeric value must be beside its slider');

  await popup.focus('#opacity-val');
  await popup.keyboard.type('57');
  await popup.keyboard.press('Enter');
  await popup.waitForFunction(() =>
    document.getElementById('opacity').valueAsNumber === 57 &&
    getComputedStyle(document.querySelector('#glowSection .preview-glow'))
      .getPropertyValue('--glow-filter').includes('opacity(57%)'), { timeout: 5000 });

  await popup.click('#audioReactive');
  await popup.click('#tab-video');
  await popup.click('#removeBlackBars');
  await popup.click('#hideScrollbar');
  await checkAudioEditor(popup);
  await popup.click('#tab-tools');
  await popup.click('#adblockEnabled');
  await popup.click('#hideInfoCards');
  await popup.click('#hideEndCards');
  await waitForSettings({
    opacity: 57, screenXMode: false, audioReactive: false,
    removeBlackBars: false, adblockEnabled: false, hideInfoCards: false, hideEndCards: false, hideScrollbar: false
  });

  await popup.click('#reset');
  await popup.waitForSelector('#resetDialog[open]', { timeout: 5000 });
  assert.equal(await popup.$eval('#resetDialogTitle', el => el.textContent), 'Reset all settings?');
  await popup.click('#resetDialog button[value="cancel"]');
  await popup.waitForSelector('#resetDialog:not([open])');
  await waitForSettings({ opacity: 57, hideScrollbar: false, hideEndCards: false });
  await popup.click('#reset');
  await popup.waitForSelector('#resetDialog[open]', { timeout: 5000 });
  await popup.click('#resetDialog button[value="reset"]');
  await waitForSettings({ ...defaults, opacity: 90, fadeInDuration: 0.5, fps: 30, audioBoost: 100, eq60: 0 });
  assert.equal(await popup.$eval('#advancedGlowDetails', group => group.open), true);
  for (const [id, expected] of Object.entries(defaults)) {
    assert.equal(await popup.$eval('#' + id, input => input.checked), expected, 'Reset All: ' + id);
  }
}

async function checkAudioEditor(popup) {
  await popup.click('#tab-audio');
  assert.equal(await popup.$eval('#audioNormalizerTitle', el => getComputedStyle(el).fontSize), '13px');
  assert.equal(await popup.$eval('#audioNormalizerHelp', el => getComputedStyle(el).fontSize), '11.5px');
  await popup.focus('#audioBoostVal');
  await popup.keyboard.type('180');
  await popup.evaluate(() => chrome.storage.sync.set({
    audioNormalizer: true, audioBoost: 150, bassBoost: 4, vocalBoost: 3,
    eq60: -6, eq250: 0, eq1000: 6, eq4000: 2, eq12000: -3
  }));
  await popup.waitForFunction(() => {
    const input = id => document.getElementById(id);
    return input('audioNormalizer').checked && input('audioBoost').value === '150' &&
      input('bassBoostVal').value === '4' && input('vocalBoostVal').value === '3' &&
      input('eq4000Val').value === '2' && input('eq12000Val').value === '-3' &&
      !input('customEqNote').hidden && ['eq60', 'eq250', 'eq1000'].every((id, i) =>
        input(id).style.getPropertyValue('--fill') === ['25%', '50%', '75%'][i]);
  }, { timeout: 5000 });
  assert.equal(await popup.$eval('#audioBoostVal', el => el.value), '180');
  await popup.keyboard.press('Escape');
  assert.equal(await popup.$eval('#audioBoostVal', el => el.value), '150');
  assert.equal(await popup.$eval('.eq-track', el => getComputedStyle(el, '::before').borderTopWidth), '1px');
  // Chromium doesn't expose computed styles for the range track pseudo-element.
  // Resolve its real gradient against the three slider positions on a child probe.
  const stops = await popup.evaluate(() => {
    const track = Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules))
      .find(rule => rule.selectorText?.startsWith('.eq-track ') &&
        rule.selectorText.endsWith('::-webkit-slider-runnable-track'));
    const probe = document.createElement('div');
    probe.style.background = track.style.background;
    document.body.append(probe);
    try {
      return ['eq60', 'eq250', 'eq1000'].map(id => {
        probe.style.setProperty('--fill', document.getElementById(id).style.getPropertyValue('--fill'));
        return getComputedStyle(probe).backgroundImage.match(/\d+%/g);
      });
    } finally {
      probe.remove();
    }
  });
  assert.deepEqual(stops.map(row => row.filter(stop => stop !== '0%' && stop !== '100%')), [
    ['25%', '25%', '50%', '50%'], ['50%', '50%', '50%', '50%'], ['50%', '50%', '75%', '75%']
  ]);
  await popup.evaluate(() => chrome.storage.sync.set({
    eq60: 6, eq250: 4, eq1000: 0, eq4000: 0, eq12000: 0
  }));
  await popup.waitForSelector('.audio-preset-pill[data-preset="bass"][aria-pressed="true"]', { timeout: 5000 });
}

async function checkInfoCards(page, sw) {
  await page.waitForSelector('html[cineglow-hide-info-cards="true"][cineglow-hide-endcards="true"]', { timeout: 5000 });
  await page.$eval('#movie_player', player => {
    for (const name of ['ytp-cards-teaser', 'ytp-cards-button', 'ytp-cards-button-icon', 'ytp-ce-element']) {
      const item = document.createElement(name === 'ytp-cards-button' ? 'button' : 'div');
      item.className = name;
      item.dataset.smokeCard = name;
      player.append(item);
    }
    // Exercise the rail wrapper and preserve the other actions and ordinary description.
    const rail = document.createElement('div');
    rail.dataset.smokeRail = '';
    const shortcut = document.createElement('div');
    shortcut.className = 'ytSideRailViewModelButton';
    const description = document.createElement('button');
    description.setAttribute('aria-label', 'Description');
    shortcut.append(description);
    const comments = document.createElement('button');
    comments.className = 'ytSideRailViewModelButton';
    comments.setAttribute('aria-label', 'Comments');
    rail.append(shortcut, comments, description.cloneNode());
    player.after(rail);
  });
  const railVisibility = () => page.$$eval('[data-smoke-rail] > *', items =>
    items.map(item => getComputedStyle(item).display !== 'none'));
  const visibility = () => page.$$eval('[data-smoke-card]', cards =>
    cards.map(card => getComputedStyle(card).display !== 'none'));
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('[data-smoke-card="ytp-ce-element"]')).display === 'none',
  { timeout: 5000 });
  assert.deepEqual(await visibility(), [false, false, false, false]);
  assert.deepEqual(await railVisibility(), [false, true, true]);
  for (const hidden of [false, true]) {
    await sw.evaluate(value => chrome.storage.sync.set({ hideInfoCards: value }), hidden);
    await page.waitForFunction(value =>
      document.documentElement.hasAttribute('cineglow-hide-info-cards') === value,
    { timeout: 5000 }, hidden);
    assert.deepEqual(await visibility(), [!hidden, !hidden, !hidden, false]);
    assert.deepEqual(await railVisibility(), [!hidden, true, true]);
  }
  await page.$$eval('[data-smoke-card], [data-smoke-rail]', items => items.forEach(item => item.remove()));
}

async function checkLightsOutRail(page) {
  await page.waitForSelector('html.aura-watch-page', { timeout: 5000 });
  const states = await page.$eval('#movie_player', player => {
    // This fixture has no media source. Exercise the CSS states lights-out.js sets on play.
    const root = document.documentElement;
    const active = 'aura-lights-out-active';
    const zero = 'aura-lights-out-zero';
    const opacity = '--cineglow-dim-opacity';
    const previous = [root.classList.contains(active), root.classList.contains(zero), root.style.getPropertyValue(opacity)];
    const focus = document.activeElement;
    const rail = document.createElement('yt-side-rail-view-model');
    const comments = document.createElement('button');
    comments.className = 'ytSideRailViewModelButton';
    comments.textContent = 'Comments';
    comments.style.pointerEvents = 'auto';
    const standalone = comments.cloneNode(true);
    standalone.textContent = 'Ask';
    rail.append(comments);
    player.after(rail, standalone);

    const read = el => {
      // Finish only opacity transitions on this probe, without waiting for a wall clock.
      for (const animation of el.getAnimations()) {
        if (animation.transitionProperty === 'opacity') animation.finish();
      }
      const style = getComputedStyle(el);
      return [Number(style.opacity), style.pointerEvents];
    };
    const controls = () => [player, player.querySelector('video'), player.querySelector('.ytp-next-button')].map(read);
    try {
      const before = controls();
      root.classList.add(active);
      root.classList.remove(zero);
      root.style.setProperty(opacity, '0.05');
      const dimmed = [rail, comments, standalone].map(el => read(el)[0]);
      root.classList.add(zero);
      root.style.setProperty(opacity, '0');
      const blackedOut = [rail, comments, standalone].map(read);
      const during = controls();
      comments.focus({ preventScroll: true });
      const focused = read(rail)[0];
      comments.blur();
      root.classList.remove(active, zero);
      const restored = [rail, comments, standalone].map(read);
      return { before, dimmed, blackedOut, during, focused, restored };
    } finally {
      rail.remove();
      standalone.remove();
      root.classList.toggle(active, previous[0]);
      root.classList.toggle(zero, previous[1]);
      root.style.setProperty(opacity, previous[2]);
      focus?.focus({ preventScroll: true });
    }
  });
  assert.deepEqual(states.dimmed, [0.05, 1, 0.05], 'Dim the rail once and cover standalone buttons');
  assert.deepEqual(states.blackedOut, [[0, 'none'], [1, 'none'], [0, 'none']]);
  assert.deepEqual(states.during, states.before, 'Keep the player, video and transport controls unchanged');
  assert.equal(states.focused, 1, 'Keyboard focus reveals the rail');
  assert.deepEqual(states.restored, [[1, 'auto'], [1, 'auto'], [1, 'auto']]);
}

async function runSmoke() {
  const fixtureHtml = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const stageDir = stageExtensionCopy();
  const launchArgs = [];
  if (process.env.CI || process.platform === 'linux') {
    launchArgs.push('--no-sandbox', '--disable-setuid-sandbox');
  }

  const browser = await puppeteer.launch({
    headless: 'new',
    enableExtensions: true,
    protocolTimeout: 15000,
    args: launchArgs
  });

  const pageErrors = [];
  let page = null;

  try {
    const extId = await browser.installExtension(stageDir);
    assertTruthy(extId, 'Extension ID must be assigned when installing unpacked extension');

    const swTarget = await browser.waitForTarget(
      (target) => target.type() === 'service_worker' && target.url().includes(extId),
      { timeout: 10000 }
    );
    const sw = await swTarget.worker();

    // Verify the installer before the popup can write or reset any settings.
    const defaults = {
      adblockEnabled: true, hideInTheater: false, hideScrollbar: true,
      removeBlackBars: true, hideInfoCards: true, hideEndCards: true,
      audioReactive: true, screenXMode: true
    };
    await sw.evaluate(async expected => {
      const keys = Object.keys(expected);
      const until = Date.now() + 4000;
      while (Date.now() < until) {
        const settings = await chrome.storage.sync.get(keys);
        if (keys.every(key => settings[key] === expected[key])) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Fresh installation did not initialize the expected defaults');
    }, defaults);

    // 1. Verify popup opens and toggle works without runtime errors
    const popupPage = await browser.newPage();
    popupPage.on('pageerror', (err) => pageErrors.push(`popup: ${err.message}`));
    await popupPage.goto(`chrome-extension://${extId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
      timeout: 10000
    });
    const hasHideAiToggle = await popupPage.$('#hideAiVideos');
    assertTruthy(hasHideAiToggle, 'Popup must render #hideAiVideos toggle');
    const help = await popupPage.$eval('#adblockEnabled', input =>
      input.getAttribute('aria-describedby') === 'adblockHelp' &&
      document.getElementById('adblockHelp')?.textContent);
    assert.match(help, /blocks ads before playback where possible/i);
    assert.match(help, /hides and mutes remaining ads/i);
    assert.doesNotMatch(help, /still use Skip|while you wait/i);
    await popupPage.waitForFunction(() => Boolean(window.CineGlowPopup));
    for (const [id, host] of [
      ['sponsorBlockEnabled', 'sponsor.ajay.app'],
      ['returnDislikes', 'returnyoutubedislikeapi.com'],
      ['restoreAnnotations', 'storage.googleapis.com']
    ]) {
      const state = await popupPage.$eval('#' + id, input => ({
        enabled: input.checked,
        help: input.getAttribute('aria-describedby')?.split(/\s+/)
          .map(id => document.getElementById(id)?.textContent).join(' ')
      }));
      assert.equal(state.enabled, false);
      assert.ok(state.help?.includes(host), id + ' must disclose its recipient');
      assert.match(state.help, /video ID/i);
    }
    assert.equal(await sw.evaluate(async () => {
      const grants = await chrome.storage.local.get(null);
      const origins = chrome.runtime.getManifest().optional_host_permissions;
      return Object.keys(grants).some(k => k.startsWith('lookupV1_') && grants[k] === true) ||
        (await chrome.permissions.getAll()).origins.some(origin => origins.includes(origin));
    }), false, 'No external grant may be inferred on installation');
    await checkProfessionalEditor(popupPage, defaults);
    await popupPage.close();

    await sw.evaluate(() => chrome.storage.sync.set({ hideAiVideos: true }));

    // 2. Load local YouTube SPA fixture offline at https://www.youtube.com origin
    page = await browser.newPage();
    page.on('pageerror', (err) => pageErrors.push(`watch: ${err.message}`));
    const fontRequests = [];
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(new URL(req.url()).hostname)) {
        fontRequests.push(req.url());
      }
      if (req.url().startsWith('https://www.youtube.com/')) {
        req.respond({ status: 200, contentType: 'text/html', body: fixtureHtml });
      } else {
        req.respond({ status: 200, contentType: 'text/css', body: '' });
      }
    });

    await page.goto('https://www.youtube.com/watch?v=clean000001', {
      waitUntil: 'domcontentloaded',
      timeout: 10000
    });

    // Wait for isolated-world HideAI scan to mark disclosed feed cards
    await page.waitForSelector('[data-testid="card-disclosed-badge"][data-cineglow-ai-hidden="true"]', {
      timeout: 8000
    });

    const initialState = await page.evaluate(() => ({
      badgeHidden: document.querySelector('[data-testid="card-disclosed-badge"]')?.getAttribute('data-cineglow-ai-hidden'),
      textHidden: document.querySelector('[data-testid="card-disclosed-text"]')?.getAttribute('data-cineglow-ai-hidden'),
      cleanHidden: document.querySelector('[data-testid="card-tutorial-clean"]')?.hasAttribute('data-cineglow-ai-hidden'),
      watchHidden: document.documentElement.hasAttribute('cineglow-ai-watch-hidden'),
      overlayPresent: Boolean(document.getElementById('cineglow-ai-disclosure-overlay'))
    }));

    assert.deepEqual(fontRequests, [], 'Isolated watch fixture must not request Google Fonts');
    assert.strictEqual(initialState.badgeHidden, 'true', 'AI_DISCLOSURE badge card must be hidden');
    assert.strictEqual(initialState.textHidden, 'true', 'Official text badge card must be hidden');
    assert.strictEqual(initialState.cleanHidden, false, 'Clean AI tutorial card must NOT be hidden');
    assert.strictEqual(initialState.watchHidden, false, 'Clean watch video must NOT false-positive from expander prose or feed cards');
    assert.strictEqual(initialState.overlayPresent, false, 'Clean watch video must NOT mount blocking overlay');

    await checkInfoCards(page, sw);
    await checkLightsOutRail(page);
    await page.waitForSelector('html.aura-adblock', { timeout: 8000 });
    await page.waitForSelector('#aura-ambient-canvas', { timeout: 8000 });
    await page.$eval('#movie_player', player => {
      player.querySelector('video').muted = false;
      const card = document.createElement('div');
      card.className = 'ytp-ad-skip-button-slot';
      const button = document.createElement('button');
      button.className = 'ytp-skip-ad-button';
      button.textContent = 'Skip';
      // Native controls can opt back in to pointer events within an overlay.
      button.style.pointerEvents = 'auto';
      button.style.visibility = 'visible';
      card.append(button);
      const adLayer = document.createElement('div');
      adLayer.className = 'video-ads ytp-ad-module';
      adLayer.append(card);
      player.append(adLayer);
      const stale = document.createElement('div');
      stale.hidden = true;
      stale.id = 'stale-player-page';
      stale.appendChild(document.createElement('div')).className = 'html5-video-player ad-showing';
      document.body.append(stale);
    });

    const snapshot = () => page.$eval('#movie_player', player => {
      const video = player.querySelector('video');
      const button = player.querySelector('.video-ads button');
      const skipStyle = getComputedStyle(button);
      button.focus({ preventScroll: true });
      const focusable = document.activeElement === button;
      button.blur();
      const cover = getComputedStyle(player, '::after');
      return {
        opacity: getComputedStyle(video).opacity,
        muted: video.muted,
        skipHasLayout: button.getClientRects().length > 0,
        skipVisibility: skipStyle.visibility,
        skipOpacity: skipStyle.opacity,
        skipPointer: skipStyle.pointerEvents,
        skipFocusable: focusable,
        waiting: cover.content.includes('Waiting for video…') && cover.display !== 'none',
        blocksInput: cover.content !== 'none' && cover.pointerEvents !== 'none',
        glow: getComputedStyle(document.getElementById('aura-ambient-canvas')).visibility,
        nextVisible: player.querySelector('.ytp-next-button').getClientRects().length > 0
      };
    });
    const normal = {
      opacity: '1', muted: false, skipHasLayout: true, skipVisibility: 'visible',
      skipOpacity: '1', skipPointer: 'auto', skipFocusable: true, waiting: false,
      blocksInput: false, glow: 'visible', nextVisible: true
    };
    const ad = {
      ...normal, opacity: '0', muted: true, skipVisibility: 'hidden', skipOpacity: '0',
      skipPointer: 'none', skipFocusable: false, glow: 'hidden'
    };
    assert.deepEqual(await snapshot(), normal, 'a hidden player must not suppress the active video');
    await page.$eval('#movie_player', p => p.classList.add('ad-showing'));
    assert.deepEqual(await snapshot(), ad, 'hide the ad and Skip without a waiting screen');
    await page.$eval('.ytp-ad-skip-button-slot', slot => { slot.style.display = 'none'; });
    assert.deepEqual(await snapshot(), { ...ad, skipHasLayout: false }, 'respect a native Skip placeholder');
    await page.$eval('.ytp-ad-skip-button-slot', slot => { slot.style.display = ''; });
    assert.deepEqual(await snapshot(), ad, 'ready Skip is measurable but hidden from the viewer');
    await page.$eval('#movie_player', p => {
      p.classList.replace('ad-showing', 'ad-interrupting');
      const card = p.querySelector('.ytp-ad-skip-button-slot');
      card.className = 'ytp-video-interstitial-buttoned-centered-layout';
      const countdown = card.appendChild(document.createElement('span'));
      countdown.className = 'ytp-timed-pie-countdown';
      countdown.textContent = '5';
    });
    assert.deepEqual(await snapshot(), ad, 'keep Skip hidden during the countdown');
    assert.deepEqual(await page.$eval('.ytp-timed-pie-countdown', timer => ({
      visibility: getComputedStyle(timer).visibility,
      measurable: timer.getBoundingClientRect().width > 0
    })), { visibility: 'hidden', measurable: true });

    for (const attr of ['aria-disabled', 'disabled']) {
      await page.$eval('.ytp-skip-ad-button', (b, name) => b.setAttribute(name, 'true'), attr);
      assert.deepEqual(await snapshot(), ad, attr);
      await page.$eval('.ytp-skip-ad-button', (b, name) => b.removeAttribute(name), attr);
    }
    for (const enabled of [false, true]) {
      await sw.evaluate(value => chrome.storage.sync.set({ adblockEnabled: value }), enabled);
      await page.waitForFunction(value => document.documentElement.classList.contains('aura-adblock') === value,
        { timeout: 8000 }, enabled);
      assert.deepEqual(await snapshot(), enabled ? ad : normal, 'mid-ad toggle ' + enabled);
    }
    await page.$eval('#movie_player', p => p.classList.remove('ad-interrupting'));
    assert.deepEqual(await snapshot(), normal, 'end of ad');
    await page.evaluate(() => {
      document.querySelector('#movie_player .video-ads').remove();
      document.getElementById('stale-player-page').remove();
    });

    // 3. SPA navigate to MAIN-world disclosed video (flexy.data)
    await page.evaluate(() => {
      window.fixtureNavigate('/watch?v=aiWatch0001', { disclosed: true });
    });

    await page.waitForSelector('html[cineglow-ai-watch-hidden="true"]', { timeout: 8000 });
    await page.waitForSelector('#cineglow-ai-disclosure-overlay', { timeout: 8000 });

    // Confirm event loop remains responsive (no MutationObserver infinite loop) & Watch Anyway works
    await page.click('#cineglow-ai-disclosure-overlay .cineglow-ai-btn-secondary');
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute('cineglow-ai-watch-hidden') &&
        !document.getElementById('cineglow-ai-disclosure-overlay'),
      { timeout: 5000 }
    );

    // 4. SPA navigate to DOM structured disclosure panel video
    await page.evaluate(() => {
      window.fixtureNavigate('/watch?v=domWatch002', { domPanel: true });
    });
    await page.waitForSelector('#cineglow-ai-disclosure-overlay', { timeout: 8000 });

    // Navigate back cleanly
    await page.evaluate(() => {
      window.fixtureNavigate('/watch?v=clean000003', { disclosed: false });
    });
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute('cineglow-ai-watch-hidden'),
      { timeout: 5000 }
    );

    // 5. Append dynamic Shorts card (MutationObserver infinite scroll)
    await page.evaluate(() => {
      const feed = document.querySelector('.feed');
      const shortCard = document.createElement('ytm-shorts-lockup-view-model');
      shortCard.setAttribute('data-testid', 'card-shorts-disclosed');
      const link = document.createElement('a');
      link.setAttribute('href', '/shorts/aiShort0099');
      link.textContent = 'AI Short';
      const badge = document.createElement('yt-badge-shape');
      badge.setAttribute('badge-style', 'BADGE_STYLE_TYPE_AI_DISCLOSURE');
      shortCard.appendChild(link);
      shortCard.appendChild(badge);
      feed.appendChild(shortCard);
    });
    await page.waitForSelector('[data-testid="card-shorts-disclosed"][data-cineglow-ai-hidden="true"]', {
      timeout: 5000
    });

    assert.deepStrictEqual(pageErrors, [], `Unexpected Chromium page errors: ${pageErrors.join('; ')}`);
    console.log('Chromium E2E smoke test PASSED (popup + MV3 content/main-world + Hide AI watch/feed/Shorts SPA transitions).');
  } catch (err) {
    if (page) {
      try {
        fs.mkdirSync(FAILURE_DIR, { recursive: true });
        await page.screenshot({ path: path.join(FAILURE_DIR, 'e2e-smoke-failure.png') });
      } catch (_) {}
    }
    throw err;
  } finally {
    await browser.close();
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

runSmoke().catch((err) => {
  console.error('FAILED Chromium E2E smoke test:', err);
  process.exit(1);
});
