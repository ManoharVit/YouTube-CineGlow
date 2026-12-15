# Chrome Web Store listing: CineGlow Pro for YouTube

Updated: November 28, 2026  
Store URL: https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb

## Listing copy

**Extension name**  
CineGlow Pro for YouTube

**Short description**  
Soft ambient lighting, balanced audio with EQ and volume boost, cleaner cinema layouts, and quick playback tools for YouTube.

**Detailed description**

Turn your YouTube sessions into a comfortable, theater-like experience.

CineGlow wraps your video player in a soft, responsive ambient glow that matches the colors on screen in real time — using 4-sided **ScreenX Mode** (default ON) or classic customizable edge lighting. It softens the harsh contrast between your bright monitor and a dark room, cutting down on eye fatigue while making movies, music videos, and gaming streams feel more immersive.

Beyond lighting, CineGlow brings together the everyday controls you usually have to hunt down in separate extensions: an optional Volume Normalizer that prevents sudden loudness jumps while respecting your YouTube volume bar, a 5-band graphic equalizer, an A-B Section Looper, SponsorBlock & chapter skipping, a clean floating speed dial, one-click frame snapshots, and distraction-free theater & Lights Out modes.

---

AMBIENT LIGHTING THAT FITS YOUR ROOM

• ScreenX Mode (Default ON): 4-sided full-frame glow extension synced to your video in real time.  
• Classic Mode & Presets: Switch ScreenX off to unlock Subtle, Balanced, Vivid, and Custom presets plus blur, spread, smoothness, saturation, contrast, brightness, and fade-in controls.  
• Independent Edge Controls: Turn glow on or off for top, bottom, left, or right sides.  
• Audio-Reactive Mode: Pulse lighting intensity subtly with bass energy in music videos and concerts.  
• PiP Glow: Keep the ambient mood running on the watch page while watching in Picture-in-Picture.

SOUND CONTROLS THAT ACTUALLY WORK

• Volume Normalizer (Opt-In): Smoothly evens out quiet dialogue and loud effects while tracking YouTube's volume bar.  
• Volume Boost: Safely amplify quiet speakers up to 300% with peak-limiting protection.  
• Bass & Vocal Boosters: Add warmth with an 80 Hz low-shelf bass boost or lift speech clarity around 2.5 kHz.  
• 5-Band Graphic Equalizer: Fine-tune 60 Hz, 250 Hz, 1 kHz, 4 kHz, and 12 kHz (±12 dB), or pick curated presets (Flat, Bass, Vocal, Rock, Pop, EDM).

CLEANER VIDEO & CINEMA LAYOUTS

• Framing & Focus: Auto-Crop Black Bars expands widescreen movies cleanly, Fill Ultrawide Screen zooms 21:9 videos, Clean Theater Mode auto-hides the header, and Lights Out dims surrounding UI (Shift+D).  
• Picture Filters: Tweak video Brightness, Contrast, or add a soothing Warm Tint before sleep.  
• Lock Video Quality & Speed: Opt-in quality locking (720p, 1080p, 1440p, 4K, or Max) plus Default Playback Speed (0.1×–2.0×) and Codec Blockers (AV1, VP9, 30fps cap).

HANDY PLAYER TOOLS & STREAMING COMFORT

• Floating Player Toolbar: Quick access to Picture-in-Picture, PNG Frame Snapshots, local video recording (MKV/WebM/MP4 with audio track status), and a 0.1×–10× Speed Menu.  
• A-B Section Looper: Repeat any segment with `[` Set A, `]` Set B, `\` Toggle, `Esc`/`Backspace` Clear, timeline range markers, and on-player HUD.  
• Ad Blocker & SponsorBlock skip ads and community-reported sponsor segments. Chapter hints only add markers.
• Real-Time Stats HUD: Draggable telemetry overlay showing FPS, dropped frames, resolution, bitrate, codec/color info, and frame timing.  
• Optional Page Controls: Auto-Pause on tab/app switch, Return Dislikes, Hide Shorts, Hide AI Videos *(Testing Phase)*, Hide End Screens, and Restore Annotations.

PRIVACY FIRST & BUILT TO STAY QUIET

• No account required, no analytics trackers, and no developer-run telemetry servers.  
• Preferences sync across signed-in Chrome browsers via standard `chrome.storage.sync`.  
• Sleeps cleanly when paused or backgrounded to minimize CPU and battery usage.

HOW TO GET STARTED

1. Install CineGlow and open any YouTube video.  
2. Click the CineGlow icon in your toolbar to open your controls.  
3. Customize Glow, Video, Audio, and Tools settings directly for your setup.

SOURCE CODE

https://github.com/ManoharVit/YouTube-CineGlow

**Category**  
Photos

**Single purpose**  
Customise YouTube viewing with ambient lighting and related playback, audio, display, and player controls.

**Primary language**  
English

## Graphics and assets

| Asset | Current file dimensions | File |
|---|---|---|
| Store icon | 128×128 | `icons/icon-128.png` |
| Medium icon | 48×48 | `icons/icon-48.png` |
| Action/UI icon | 32×32 | `icons/icon-32.png` |
| Toolbar icon | 16×16 | `icons/icon-16.png` |
| Ambient lighting screenshot | 1280×800 | `store_assets/screenshot_1_ambient_lighting.png` |
| Playback settings screenshot | 1280×800 | `store_assets/screenshot_2_playback_settings.png` |
| Stats screenshot | 1280×800 | `store_assets/screenshot_3_stats_overlay.png` |
| Theatre screenshot | 1280×800 | `store_assets/screenshot_4_theatre_mode.png` |
| 4K snap, SponsorBlock & ultrawide fill screenshot | 1280×800 | `store_assets/screenshot_5_frame_snap.png` |
| ScreenX 4-sided glow screenshot | 1280×800 | `store_assets/screenshot_6_screenx_glow.png` |
| Auto-crop screenshot | 1280×800 | `store_assets/screenshot_autocrop_blackbars.png` |
| Demo video (`1080p30`, H.264/AAC) | 1920×1080 | `store_assets/YouTube_CineGlow_Pro_Demo.mp4` |
| Small promo tile | 440×280 | `store_assets/promo_tile_440x280.png` |
| Marquee promo | 1400×560 | `store_assets/marquee_promo_1400x560.png` |

*(Chrome Web Store allows up to 5 screenshots per listing; pick 5 of the 7 `1280×800` screenshots above—recommended: `screenshot_1`, `screenshot_6`, `screenshot_5`, `screenshot_2`, and `screenshot_3`—with matching `.jpg` 24-bit exports alongside each `.png`.)*

## Permission explanations

This table matches the permissions in `manifest.json` for v3.0.1.

| Permission or host | Type | Use |
|---|---|---|
| `storage` | Permission | Save user preferences via Chrome Sync, cache archived annotation XML and local UI/kill-switch state in local storage, and read enterprise MDM policies from `storage.managed`. |
| `declarativeNetRequest` | Permission | Apply bundled ad/tracker blocking rules without inspecting or logging request bodies. |
| `scripting` | Permission | Register dynamic MAIN-world scripts when users opt into AV1, VP9, or 60fps stream blockers. |
| `alarms` | Permission | Run MV3-compliant non-persistent service worker scheduling without persistent background timers. |
| `https://*.youtube.com/*` | Host permission | Inject ambient glow rendering, Web Audio DSP, layout controls, and the floating player toolbar on YouTube pages (excluding `studio`, `accounts`, and `consent` subdomains). |
| `https://sponsor.ajay.app/*` | Host permission | Fetch SponsorBlock segment timestamps for videos when SponsorBlock is enabled (overridable via enterprise policy). |
| `https://returnyoutubedislikeapi.com/*` | Host permission | Optional opt-in feature: retrieve community like/dislike statistics when Return Dislikes is enabled. |
| `https://storage.googleapis.com/*` | Host permission | Optional opt-in feature: retrieve archived annotation XML when Restore Annotations is enabled. |

The manifest does not request `tabCapture`. Recording captures the video element stream locally in the browser and triggers standard local file downloads.

## Data use

The extension handles synced preferences, optional video-ID lookups (SponsorBlock, Return Dislikes, Restore Annotations), an annotation/kill-switch local cache, and user-initiated local screenshot/clip downloads.

The project's data-use declarations are:

- Data is not sold to third parties.
- Data is not used for purposes unrelated to the extension's functionality.
- Data is not used for creditworthiness or lending purposes.

## Privacy policy and distribution

**Privacy policy URL:** https://github.com/ManoharVit/YouTube-CineGlow/blob/main/PRIVACY.md  
**Visibility:** Public  
**Regions:** All regions

## Developer details

**Publisher:** Giri Manohar Vemula  
**Contact:** girimanohar.v@gmail.com  
**Chrome Web Store:** https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb  
**Source and support:** https://github.com/ManoharVit/YouTube-CineGlow  
**LinkedIn:** https://www.linkedin.com/in/manoharv511

## Project version history

| Version | Date | Changes | Listing status |
|---|---|---|---|
| 3.0.1 | — | Ad playback recovery, miniplayer audio and late chapter detection | Unreleased |
| 3.0.0 | 2026-11-28 | Major feature & hardening release: ScreenX Mode (default ON), Dark Cinema styling, live-tinted popup (`Glow \| Video \| Audio \| Tools`) with offline fonts, opt-in Volume Normalizer (`audioNormalizer: false` default) with player volume tracking, SponsorBlock + chapter skipping, A-B Looper HUD, Lights Out 95%, Hide End Screens info-card teasers, opt-in Lock Video Quality (default OFF), opt-in Hide AI Videos (`Testing Phase`), MV3 hardening, refreshed CWS screenshots & 1080p demo video, and 495 tests across 91 suites + eval & Chromium E2E gates | Published / Assets Refreshed |
| 2.4.0 | 2026-11-12 | Added interactive A-B Section Looper, Lights Out focus dimmer (`Shift+D`), recording `AUDIO`/`NO AUDIO` badge, Theater hover-reveal masthead, Brave-grade AdBlock overhaul, CSP-safe black-bar scanner, and local Chrome test launcher | Archived |
| 2.3.0 | 2026-11-11 | Chrome Web Store compliance patch: trademark name alignment to "CineGlow Pro for YouTube", dead downloader code and permissions purged, mute state preservation and replacement element tracking fixes, audio dynamic headroom scaling, and 550ms sync storage throttle | Archived |
| 2.2.0 | 2026-10-20 | Redesigned the settings popup with a quiet card layout; added one-click tab reload button; improved black bar auto-crop; refreshed store screenshots; and added narrated 1080p demo walkthrough | Archived |
| 2.1.2 | 2026-10-17 | Tuned popup sizing for small screens, improved black border detection accuracy, and upgraded the store screenshot gallery | Archived |
| 2.1.0 | 2026-10-15 | Introduced floating player toolbar, audio normalizer, eye-care video night filters, and smart auto-pause | Archived |
| 2.0.0 | 2026-10-09 | Added real-time playback telemetry HUD with frame-timing graph, plus ambient lighting support in Picture-in-Picture | Archived |
| 1.0.0 | 2026-10-05 | Initial release with reactive real-time ambient lighting and custom color controls | Archived |
