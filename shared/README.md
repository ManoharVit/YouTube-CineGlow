# Settings and network retries

[defaults.js](defaults.js) separates the base settings from fresh-install choices. For example, the install override selects Classic glow when no saved mode exists. Check [install handling](../background/background.js) before changing an upgrade default.

[network-backoff.js](network-backoff.js) spaces out retries for responses such as HTTP 429 and 503. See the [retry tests](../test/network-backoff-and-killswitch.test.js).
