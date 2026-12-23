'use strict';

const { CINEGLOW_LOOKUPS } = require('../../shared/defaults');

// Seed only the named service, as if confirmed in this profile's popup.
async function allowLookup(chrome, key) {
  const { consentKey, origin } = CINEGLOW_LOOKUPS[key];
  chrome.permissions._origins.add(origin);
  await chrome.storage.local.set({ [consentKey]: true });
}

module.exports = { allowLookup };
