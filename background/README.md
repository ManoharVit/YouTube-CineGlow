# Service worker

[background.js](background.js) loads the [shared settings and retry logic](../shared/README.md), applies managed policies and handles requests from YouTube tabs.

For a setting that changed after an upgrade, start at `initializeInstallPreferences`. For a failed lookup, check `isAuthorizedSender` and `requireOptIn` before inspecting the network request.
