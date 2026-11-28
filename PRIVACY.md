# Privacy policy: CineGlow Pro for YouTube

Last updated: November 28, 2026

CineGlow Pro for YouTube is developed by Giri Manohar Vemula. This policy describes the extension's storage, media processing, and external network requests.

## Information saved by the extension

CineGlow saves your preferences — including lighting levels, audio settings, quality preferences, playback speed, SponsorBlock options, and tool toggles — through `chrome.storage.sync`. Chrome may sync these values across your signed-in devices when sync is enabled; they are not restricted to storage on one computer. When deployed in a managed Chrome Enterprise environment, administrator policies declared in `managed-schema.json` may override selected preferences via `chrome.storage.managed`.

If you enable **Restore Annotations**, downloaded annotation XML is cached in `chrome.storage.local` keyed by YouTube video ID. Local UI and emergency kill-switch state (such as `auraKillSwitchActive`) is also stored in `chrome.storage.local`. When **Lock Video Quality** (or an enterprise quality policy) is active, the selected quality is also written to YouTube's `yt-player-quality` local-storage entry.

CineGlow does not maintain a browsing-history log or add analytics, advertising SDKs, or a developer-run telemetry service.

## Video, audio, and local media processing

Ambient lighting (**ScreenX Mode** and **Classic Mode**) samples video frames into an in-memory canvas. Audio controls process playback audio through Web Audio nodes locally in the browser. **Hide AI Videos** inspects YouTube's official on-page disclosure badges and player disclosure metadata locally in your browser without sending video data externally.

When you choose to take a screenshot or record a clip, CineGlow creates a media file saved locally to your computer. The recorder captures the video element and available audio; it does not record the desktop or request the microphone. Media downloads are separate from Chrome's settings sync.

Ad blocking uses bundled Chrome `declarativeNetRequest` rules and local DOM/player checks without logging request bodies.

## External network requests

Three features request data from services outside YouTube when enabled:

| Feature | Service | Default | Information included | Use |
|---|---|---|---|---|
| **SponsorBlock** | `sponsor.ajay.app` | Enabled (`true`) | Public video ID (or hash/lookup query) | Retrieve community-submitted sponsor, self-promo, and interaction segment timestamps |
| **Return Dislikes** | `returnyoutubedislikeapi.com` | Disabled (`false`) | The public video ID in the request URL | Retrieve community like/dislike statistics |
| **Restore Annotations** | `storage.googleapis.com` | Disabled (`false`) | The public video ID in the archive path | Retrieve archived annotation XML; a cached copy is reused when available |

In addition, YouTube watch-page overlays load the `Noto Emoji` stylesheet from `fonts.googleapis.com` (while the extension popup loads bundled offline `.woff2` fonts from `icons/fonts/`).

Requests do not include account credentials, authentication tokens, or a user profile. As with any HTTPS request, the receiving service can see standard connection metadata such as your IP address and the requested video ID.

## Your choices

You can turn **SponsorBlock**, **Return Dislikes**, **Restore Annotations**, and all other features on or off at any time in the extension popup. Preferences remain in Chrome's storage, and the annotation cache remains in local extension storage, until you change them or uninstall the extension. Downloaded screenshots and recordings remain as files on your computer and can be deleted separately.

## Contact

Giri Manohar Vemula

- Email: girimanohar.v@gmail.com
- LinkedIn: [manoharv511](https://www.linkedin.com/in/manoharv511)
- Source and support: [YouTube CineGlow](https://github.com/ManoharVit/YouTube-CineGlow)
