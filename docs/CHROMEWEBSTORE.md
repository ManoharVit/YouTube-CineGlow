# Chrome Web Store listing: CineGlow Pro for YouTube

Draft for v3.1.0
Store URL: https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb

## Listing copy

**Extension name**  
CineGlow Pro for YouTube

**Short description**  
Soft ambient lighting, balanced audio with EQ and volume boost, cleaner cinema layouts, and quick playback tools for YouTube.

**Detailed description**

Bring the colours of your video beyond the player.

CineGlow adds ambient lighting around YouTube videos, with audio controls, cinema layouts and playback tools you can adjust while watching.

New installations turn on ScreenX, Ad blocker, Auto-crop, Hide info cards, Hide scrollbar and Hide end screens by default. CineGlow keeps any preferences you’ve already synced.

AMBIENT LIGHTING

• Match the light around the player to the colours in your video.
• Choose Classic glow or four-sided ScreenX lighting.
• Adjust brightness, blur, spread, saturation and smoothness in Classic Mode.
• Control individual edges or choose a lighting preset.
• In Classic mode, let the glow pulse with the bass.

AUDIO CONTROLS

• Reduce differences between quiet dialogue and louder scenes with Volume Normalizer.
• Adjust five equalizer bands or choose an audio preset.
• Boost bass and vocals, or increase playback volume up to 300% with peak limiting.

CINEMA AND VIEWING LAYOUTS

• Dim the surrounding page with Lights Out.
• Hide distractions in Theatre Mode.
• Crop black bars or fill an ultrawide display.
• Adjust brightness, contrast and warm tint.

PLAYBACK TOOLS

• Set a preferred playback speed or video quality.
• Repeat a section with the A–B looper.
• Check playback resolution, frame rate and dropped frames.
• Use Picture-in-Picture, frame snapshots and local recording for content you have permission to capture.

AD BLOCKING AND PAGE CONTROLS

Ad blocker filters requests locally. If an ad still loads, CineGlow tries to hide and mute it, speed it up and use YouTube’s Skip button when available. You may still have to wait for playback to start.

SponsorBlock can skip or fast-forward community-submitted segments. YouTube chapter hints appear as possible sponsor markers.

Hide info cards removes the player’s info button, card teasers and the sidebar’s Description shortcut. You can control end screens separately. You can also hide Shorts and videos carrying YouTube’s AI-content disclosure.

PRIVACY AND OPTIONAL ONLINE SERVICES

Lighting and audio processing happen in your browser. Screenshots and recordings are saved on your computer.

Three optional features contact external services after you approve them.

• SponsorBlock sends the video ID and selected segment categories to sponsor.ajay.app.
• Return Dislikes sends the video ID to returnyoutubedislikeapi.com.
• Restore Annotations uses the video ID to request archived annotations from storage.googleapis.com.

These requests may include unlisted or private video IDs. Each service can be turned off independently. Approvals apply only to this Chrome profile, even after an upgrade.

CineGlow has no developer-run analytics service. Chrome can sync your display, audio and playback preferences when synchronization is enabled.

GETTING STARTED

1. Install CineGlow and open a YouTube video.
2. Click the CineGlow icon in your browser toolbar.
3. Adjust Glow, Video, Audio and Tools to suit your preferences.

Privacy policy
https://github.com/ManoharVit/YouTube-CineGlow/blob/main/PRIVACY.md

Spring stills © Blender Foundation, cloud.blender.org/spring, CC BY 4.0. Shown with CineGlow overlays.
https://creativecommons.org/licenses/by/4.0/

**Category**

Functionality & UI

**Single purpose**

CineGlow customizes YouTube viewing through ambient lighting and related audio, playback, display and player controls.

**Primary language**

English

## Graphics and assets

| Order | Feature | Screenshot (1280 × 800) |
|---|---|---|
| 1 | ScreenX | screenshot_6_screenx_glow |
| 2 | Classic glow and popup | screenshot_1_ambient_lighting |
| 3 | Audio equalizer and normalization | screenshot_7_audio_eq |
| 4 | Speed and playback controls | screenshot_2_playback_settings |
| 5 | Theatre Mode | screenshot_4_theatre_mode |

Use one export per screenshot. Keep Stats, Frame Snap and Auto-Crop in the [extended gallery](../store_assets/README.md).

- [Store icon](../icons/icon-128.png) · 128 × 128 with 16 pixels of transparent padding on each side
- [Small tile](../store_assets/promo_tile_440x280.png) · 440 × 280
- [Marquee](../store_assets/marquee_promo_1400x560.png) · 1400 × 560
- [Local demo](../store_assets/YouTube_CineGlow_Pro_Demo.mp4) · 1920 × 1080, 30 fps, 96 seconds. Leave the optional video field empty until the replacement has an approved YouTube URL.

## Permission explanations

| Permission | Reason |
|---|---|
| `storage` | Save synced preferences, local service approvals, the annotation cache and local interface state. Read managed browser policies. |
| `declarativeNetRequest` | Apply bundled ad and tracker rules to requests initiated on supported YouTube pages when Ad Blocker is on. |
| `scripting` | Register player codec and frame-rate controls when selected by the user. |
| `alarms` | Check managed browser policies and the emergency disable setting every five minutes. |
| `https://*.youtube.com/*` | Provide lighting, audio, playback and layout controls on supported YouTube pages. |
| `https://sponsor.ajay.app/*` (optional) | Retrieve community segment times using the video ID and selected categories. |
| `https://returnyoutubedislikeapi.com/*` (optional) | Retrieve community dislike statistics using the video ID. |
| `https://storage.googleapis.com/*` (optional) | Retrieve archived XML from the configured Google Cloud Storage bucket using the video ID. |

Content scripts match HTTP and HTTPS YouTube pages, including feeds and Shorts. Studio, accounts and consent subdomains are excluded. The annotation request uses a fixed bucket and validated path on a shared origin. CineGlow captures media from the player without tabCapture.

## Privacy review

Compare Web history with the video-ID lookups and Website content with the local processing of page, audio and video content. Confirm the current dashboard categories and certifications before submission. The extension runs bundled code. Optional services return data. Review the [privacy policy](../PRIVACY.md) alongside the form.

CineGlow does not sell user data, use it for unrelated purposes or assess creditworthiness. Before any repository visibility change, move the policy to a public URL, update all links and verify access while signed out.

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
| 3.1.0 | — | Lower idle rendering and scan activity, quieter defaults, and better player and popup behavior | Unreleased |
| 3.0.1 | — | Ad playback recovery, miniplayer audio and late chapter detection | Unreleased |
| 3.0.0 | 2026-11-28 | Major feature & hardening release: ScreenX Mode (default ON), Dark Cinema styling, live-tinted popup (`Glow \| Video \| Audio \| Tools`) with offline fonts, opt-in Volume Normalizer (`audioNormalizer: false` default) with player volume tracking, SponsorBlock + chapter skipping, A-B Looper HUD, Lights Out 95%, Hide End Screens info-card teasers, opt-in Lock Video Quality (default OFF), opt-in Hide AI Videos (`Testing Phase`), MV3 hardening, refreshed CWS screenshots & 1080p demo video, and 495 tests across 91 suites + eval & Chromium E2E gates | Published / Assets Refreshed |
| 2.4.0 | 2026-11-12 | Added interactive A-B Section Looper, Lights Out focus dimmer (`Shift+D`), recording `AUDIO`/`NO AUDIO` badge, Theater hover-reveal masthead, Brave-grade AdBlock overhaul, CSP-safe black-bar scanner, and local Chrome test launcher | Archived |
| 2.3.0 | 2026-11-11 | Chrome Web Store compliance patch: trademark name alignment to "CineGlow Pro for YouTube", dead downloader code and permissions purged, mute state preservation and replacement element tracking fixes, audio dynamic headroom scaling, and 550ms sync storage throttle | Archived |
| 2.2.0 | 2026-10-20 | Redesigned the settings popup with a quiet card layout; added one-click tab reload button; improved black bar auto-crop; refreshed store screenshots; and added narrated 1080p demo walkthrough | Archived |
| 2.1.2 | 2026-10-17 | Tuned popup sizing for small screens, improved black border detection accuracy, and upgraded the store screenshot gallery | Archived |
| 2.1.0 | 2026-10-15 | Introduced floating player toolbar, audio normalizer, eye-care video night filters, and smart auto-pause | Archived |
| 2.0.0 | 2026-10-09 | Added real-time playback telemetry HUD with frame-timing graph, plus ambient lighting support in Picture-in-Picture | Archived |
| 1.0.0 | 2026-10-05 | Initial release with reactive real-time ambient lighting and custom color controls | Archived |
