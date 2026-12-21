# Inside the YouTube player

YouTube can switch videos without reloading the page. For a bug that appears on the second video, start with [player-manager.js](player-manager.js) and check which listeners follow the new player.

| Symptom | Start here |
|---|---|
| Glow stalls or the page stays dim | [Rendering](content.js) and [styles](content.css) |
| Audio changes in the miniplayer | [Audio processing](audio-processor.js) |
| Skip or mute persists after an ad | [Ad handling](youtube-ads.js) and [page hooks](main-world.js) |
| A chapter appears late | [SponsorBlock](sponsor-skip.js) |
| A disclosed video stays visible | [Disclosure detection](hide-ai.js) |

Check [manifest.json](../manifest.json) for injection order and execution context.
