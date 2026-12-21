# Network rules

[adblock.json](adblock.json) defines Chrome’s `adblock_rules` request filters. The [manifest](../manifest.json) starts the ruleset disabled. The [service worker](../background/background.js) switches it on or off.

Check the initiator domain and resource type when investigating a blocked request. For the Skip button and ad audio, see [youtube-ads.js](../content/youtube-ads.js).
