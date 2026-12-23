'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CINEGLOW_LOOKUPS } = require('../shared/defaults');
const { setupEnterpriseHarness } = require('./helpers/enterprise-e2e-harness');
const { allowLookup } = require('./helpers/lookup-fixtures');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const keys = Object.keys(CINEGLOW_LOOKUPS);
const settle = () => new Promise(resolve => setImmediate(resolve));

async function popup(t, { granted = [], sync = {} } = {}) {
  const { window, document, chrome, elements } = setupEnterpriseHarness();
  await chrome.storage.sync.set(sync);
  for (const key of granted) await allowLookup(chrome, key);

  // Exercise the actual popup handlers and the IDs and ARIA bindings in the shipped HTML.
  const html = read('popup/popup.html');
  for (const [, tag, attrs, id, text] of html.matchAll(/<(\w+)([^>]*\bid="([^"]+)"[^>]*)>([^<]*)/g)) {
    const el = document.createElement(tag);
    for (const [, name, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) el.setAttribute(name, value);
    el.textContent = text.trim();
    el.focus = () => { document.activeElement = el; };
    elements.set('#' + id, el);
  }
  const get = id => document.getElementById(id);
  const reset = get('resetDialog');
  reset.showModal = () => { reset.open = true; };
  reset.close = value => {
    assert.equal(reset.open, true);
    reset.open = false;
    reset.returnValue = value;
    reset.dispatchEvent(new Event('close'));
  };
  const dialog = get('lookupConsent');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const requests = [];
  const request = chrome.permissions.request.bind(chrome.permissions);
  chrome.permissions.request = arg => {
    requests.push(arg.origins);
    return request(arg);
  };

  new Function('window', 'document', 'chrome',
    read('shared/defaults.js') + '\n' + read('popup/popup.js'))(window, document, chrome);
  t.after(() => window.dispatchEvent(new Event('pagehide')));
  await settle();

  function change(key) {
    const input = get(key);
    assert.equal(input.disabled, false, key);
    input.checked = !input.checked;
    input.dispatchEvent(new Event('change'));
  }
  function expectOff() {
    assert.equal(chrome.permissions._origins.size, 0);
    for (const key of keys) {
      assert.equal(get(key).checked, false, key);
      assert.notEqual(chrome.storage.local._data[CINEGLOW_LOOKUPS[key].consentKey], true);
    }
  }
  return { chrome, get, change, dialog, requests, expectOff, document };
}

test('CWS-T07 declining optional host access leaves the selected service off', async t => {
  const { get, change, dialog, requests, expectOff } = await popup(t);
  change('sponsorBlockEnabled');
  assert.equal(dialog.open, true);
  assert.deepEqual(requests, []);
  get('lookupAllow').click();
  assert.deepEqual(requests, [['https://sponsor.ajay.app/*']]);
  await settle();
  expectOff();
  assert.match(get('lookupStatus').textContent, /declined/i);
});

test('CWS-T14 service switches and confirmation name the recipient and data', async t => {
  const { get, change, dialog } = await popup(t);
  for (const key of keys) {
    const input = get(key);
    const description = get(input.getAttribute('aria-describedby')).textContent;
    const host = new URL(CINEGLOW_LOOKUPS[key].origin).hostname;
    change(key);
    assert.equal(dialog.open, true);
    const dialogText = dialog.getAttribute('aria-describedby').split(' ').map(id => get(id).textContent).join(' ');
    for (const copy of [description, dialogText]) {
      assert.ok(copy.includes(host), host);
      assert.match(copy, /video ID/i);
      if (key === 'sponsorBlockEnabled') assert.match(copy, /categories/i);
    }
    assert.match(dialogText, /unlisted or private/i);
    assert.ok(get(dialog.getAttribute('aria-labelledby')).textContent.includes(get(input.getAttribute('aria-labelledby')).textContent));
    get('lookupCancel').click();
  }
});

test('CWS-T15 Cancel and Escape preserve permissions, preferences and focus', async t => {
  const { chrome, get, change, dialog, requests, expectOff, document } = await popup(t, { sync: { returnDislikes: true } });
  for (const cancel of [() => get('lookupCancel').click(), () => dialog.dispatchEvent(new Event('cancel'))]) {
    change('returnDislikes');
    assert.equal(dialog.open, true);
    cancel();
    assert.equal(dialog.open, false);
    assert.equal(document.activeElement, get('returnDislikes'));
    get('lookupAllow').click();
    await settle();
    expectOff();
    assert.equal(chrome.storage.sync._data.returnDislikes, true);
  }
  assert.deepEqual(requests, []);
});

test('CWS-T16 failed local storage rolls back an approved host and reports failure', async t => {
  const { chrome, get, change, requests, expectOff } = await popup(t);
  chrome.permissions._allow = true;
  let writes = 0;
  chrome.storage.local.set = async () => { writes++; throw new Error('quota'); };
  change('restoreAnnotations');
  get('lookupAllow').click();
  await settle();
  assert.deepEqual(requests, [['https://storage.googleapis.com/*']]);
  assert.equal(writes, 1);
  assert.ok(get('lookupStatus').textContent.length);
  expectOff();
});

test('CWS-T17 managed policy locks every service and cancels pending approval', async t => {
  const { chrome, get, change, dialog, requests } = await popup(t, { granted: ['returnDislikes'] });
  assert.equal(get('returnDislikes').checked, true);
  change('sponsorBlockEnabled');
  await chrome.storage.managed.adminPush({ DisableThirdPartyAPIs: true });
  await settle();
  assert.equal(dialog.open, false);
  get('lookupAllow').click();
  for (const key of keys) {
    assert.equal(get(key).checked, false);
    assert.equal(get(key).disabled, true);
  }
  assert.deepEqual(requests, []);
});

test('CWS-T18 Reset Tools revokes all service access and leaves glow untouched', async t => {
  const { chrome, get, change, expectOff } = await popup(t, { sync: { opacity: 32 } });
  chrome.permissions._allow = true;
  for (const key of keys) {
    change(key);
    get('lookupAllow').click();
    await settle();
    assert.equal(get(key).checked, true);
    assert.equal(chrome.storage.local._data[CINEGLOW_LOOKUPS[key].consentKey], true);
  }
  get('toolsReset').click();
  get('resetDialog').close('reset');
  await settle();
  expectOff();
  assert.equal(chrome.storage.sync._data.opacity, 32);
  for (const key of keys) assert.ok(!Object.hasOwn(chrome.storage.sync._data, key));
});

test('CWS-T19 Reset All and host removal both prevent late approval from re-enabling access', async t => {
  const { chrome, get, change, expectOff } = await popup(t, {
    sync: { opacity: 25 }, granted: ['sponsorBlockEnabled', 'restoreAnnotations']
  });
  const deferred = Promise.withResolvers();
  chrome.permissions.request = async ({ origins }) => {
    await deferred.promise;
    chrome.permissions._origins.add(origins[0]);
    return true;
  };
  change('returnDislikes');
  get('lookupAllow').click();
  assert.equal(get('returnDislikes').disabled, true);
  get('reset').click();
  get('resetDialog').close('reset');
  await settle();
  deferred.resolve();
  await settle();
  expectOff();
  assert.equal(chrome.storage.sync._data.opacity, 90);
  assert.equal(get('returnDislikes').disabled, false);

  // Chrome can revoke the origin after Allow but before the consent write completes.
  const pendingWrite = Promise.withResolvers();
  const set = chrome.storage.local.set;
  let started = false;
  chrome.storage.local.set = async data => {
    started = true;
    await pendingWrite.promise;
    return set(data);
  };
  change('returnDislikes');
  get('lookupAllow').click();
  await settle();
  assert.equal(started, true);
  await chrome.permissions.remove({ origins: [CINEGLOW_LOOKUPS.returnDislikes.origin] });
  pendingWrite.resolve();
  await settle();
  expectOff();
});
