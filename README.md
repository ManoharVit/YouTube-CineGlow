# CineGlow Pro for YouTube (v3.1.0)

[![Install on Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20CineGlow%20Pro-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb)

CineGlow samples colours from your video. New installs start with ScreenX unless you’ve already synced a different preference.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb)**

There are playback tools too: a 5-band equaliser, opt-in Volume Normalizer, volume/bass/vocal boost, a speed menu, A-B section looper, Stats HUD, screenshots, video recording, ad/sponsor skipping, and clean theatre/focus layouts. Most controls live in the live-tinted popup; the floating player toolbar puts watching actions within reach.

## See it in use

![ScreenX 4-sided reactive ambient lighting around the YouTube player](store_assets/screenshot_6_screenx_glow.png)
*4-sided ScreenX reactive glow blending video edge colours seamlessly onto the watch page.*

| ![Classic glow controls in CineGlow v3.1.0](store_assets/screenshot_1_ambient_lighting.png) | ![Audio equalizer and normalization](store_assets/screenshot_7_audio_eq.png) |
|:---:|:---:|
| Live-tinted `Glow \| Video \| Audio \| Tools` popup (`ScreenX Mode`, presets, edge toggles) | Five-band EQ and Volume Normalizer |

| ![Playback and precision speed settings](store_assets/screenshot_2_playback_settings.png) | ![Playback statistics](store_assets/screenshot_3_stats_overlay.png) |
|:---:|:---:|
| Playback speed and player controls | Real-time FPS, frame-drop, resolution, and codec Stats HUD |

| ![Theatre layout](store_assets/screenshot_4_theatre_mode.png) | ![Letterbox auto-crop](store_assets/screenshot_autocrop_blackbars.png) |
|:---:|:---:|
| Distraction-free theatre framing | Auto-detect and crop letterbox black bars |

[Spring stills](https://studio.blender.org/projects/spring/pages/about/) © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Shown with CineGlow overlays.

## What's new in version 3.1.0

- Ad Blocker starts off on fresh profiles. Upgrades keep saved ad-blocking preferences. SponsorBlock, Return Dislikes and Restore Annotations each need approval on this profile, including after an upgrade.
- New profiles hide the scrollbar, info cards and end screens by default. Auto-Crop is on, and Clean Theater is off. Bass-reactive glow is on in Classic mode.
- CineGlow restores mute and playback speed after consecutive ads and respects ad-blocking preferences and managed policies.
- Audio stays connected when you move a video into or out of YouTube’s miniplayer.
- SponsorBlock detects chapters that load late and ignores timestamps from the previous video.

## What's new in version 3.0.0

Everything shipped after tag `v2.4.0` (`2026-11-12`) is part of **3.0.0**:

- **ScreenX Mode (default ON) & Dark Cinema theme:** 4-sided frame edge extrusion (`640×360` canvas, calibrated `16px` blur, outermost perimeter band sampling, and multi-stop radial mask) paired with automatic watch-page Dark Cinema styling and readable translucent header/filter chips, playlist panels, and owner/action controls even on YouTube Light Theme.
- **Live-tinted `Glow | Video | Audio | Tools` popup & offline UI fonts:** Unified ambient top strip with sticky underline tabs, neutral monochrome fallback when idle, live 4-edge frame color tinting across controls and `Active Edges` via a `willReadFrequently` offscreen sampler, bundled offline `.woff2` fonts (`Bricolage Grotesque` & `Noto Emoji` in `icons/fonts/`, plus `Noto Emoji` on YouTube overlays), updated `tablist`/`tabpanel` semantics, numeric control inputs, inline A-B Looper shortcut guide, and unified CSS design tokens.
- **Opt-In Volume Normalizer (`audioNormalizer: false` default) & audio/speed updates:** Configured gentler dynamics compression (`-18 dB` threshold, `24 dB` knee, `4:1` ratio, `5 ms` attack, `+3.5 dB` makeup gain) with pre/post `video.volume` compensation and `volumechange` tracking so YouTube's volume bar scales smoothly when enabled, alongside lazy `AudioContext` DSP initialization (preserving multi-channel audio when idle), DSP-bypass kill-switch, speed-button event isolation, double-click/badge `1.0×` reset, and SPA navigation/ad-transition rate persistence.
- **SponsorBlock & chapter skipping (`sponsorBlockEnabled`, default ON):** Auto-skips or fast-forwards (`16×`) sponsored, self-promo, and interaction segments (with native YouTube chapter fallback), timeline markers, and one-click Undo.
- **Opt-in `Hide AI Videos` (`hideAiVideos`, off by default):** Filters feed and sidebar cards via YouTube's official synthetic/altered-content badges and MAIN-world Polymer `.data` / `ytInitialData` disclosures (sparing normal video titles) and pauses disclosed watch-page videos with **Skip to Next** and **Watch Anyway** controls (`content/hide-ai.js`, `content/main-world.js`).
- **End Screens, Shorts, Dislikes & AdBlock refinements:** **Hide End Screens** (`hideEndCards`, default ON) now also suppresses `.ytp-cards-teaser` and `.ytp-cards-button` overlays inside the player while AdBlock leaves creator info cards intact when end-screen hiding is off and removes anti-adblock enforcement backdrop scrims; **Hide Shorts** (`content/hide-shorts.js`) adds a `MutationObserver`-backed DOM fallback that un-hides recycled regular cards and scopes click interception to exact `/shorts` routes; **Return Dislikes** (`content/return-dislikes.js`) keys counts to the active video ID across recycled Shorts slide nodes.
- **Overlay-tolerant `Auto-Crop Black Bars`, A-B Looper & Lights Out refinements:** Crops via `clipPath` inset, tolerates corner watermarks and bottom subtitles inside black bars, prevents 4-edge miniature crops, releases within 2 frames when active content returns, locks unfocused secondary-monitor playback in ~6s, and hardens stalled load / `canplay` autoplay recovery while keeping `Fill Ultrawide Screen` (`scale(1.34)`) and fullscreen rendering unclipped; A-B Looper adds a precision loop boundary timer, `"Set Point A first ([)"` toast, and Shadow DOM `pointer-events: none` host scoping; Lights Out raises default dimming to `95%` with zero-opacity click-through protection.
- **Core reliability, MV3 hardening & expanded test suite:** `manifest.json` `exclude_matches` for `studio`/`accounts`/`consent` YouTube subdomains and updated host permissions (`sponsor.ajay.app`, `storage.googleapis.com`), Shadow DOM stats HUD styling (`stats-overlay.js`), centralized MV3 message authorization (`authorizeApiMessage`), annotation video ID format validation, serialized annotation LRU cache eviction, `AbortSignal`-aware network backoff (`shared/network-backoff.js`), URL-parsed `fetch` interception, `WeakSet` cycle guards, identity-checked `main-world.js` teardown, on-demand `captureStream(0)` recording, hardened helper scripts, and `495` automated tests across `91` suites (`npm test`).

## What's new in version 2.4.0

- **Interactive A-B Section Looper (`content/ab-loop.js`):** Loop any video segment (`[` Set A, `]` Set B, `\` Toggle, `Esc` or `Backspace` Clear) via an on-player Shadow DOM HUD and timeline progress bar range overlay.
- **Cinema Lights Out Dimmer (`content/lights-out.js`):** Dims surrounding watch-page UI (`Shift+D`, configurable dimming slider, and smart hover-to-reveal).
- **Recording audio-track indicator:** Live recording HUD badge displays `AUDIO` or `NO AUDIO` alongside the active format and frame rate.
- **Theater Mode hover-to-reveal header:** Auto-hides the top YouTube masthead in Clean Theater Mode with smooth hover and search-focus reveal.
- **Brave-grade AdBlock overhaul & CSP-safe black-bar scanner:** Deep player payload pruning, `fetch`/`XHR` ad-break neutralization, instant skip-button resolution, updated DNR rules, and removal of the Blob worker in `content/blackbar.js` for strict YouTube CSP compliance.
- **Local Chrome test launcher:** Added `tools/test-local.sh` (`npm run test:local`) to launch Chrome with the unpacked extension in an isolated temporary profile.

## What's new in version 2.3.0

- **Store policy compliance:** Renamed to "CineGlow Pro for YouTube" and removed unused permissions and legacy downloader methods.
- **Refined ad playback controller:** Preserves user-initiated mute settings and binds unmuting strictly to modified video elements during SPA transitions.
- **Dynamic audio headroom protection:** Scales input gain smoothly under heavy EQ and bass boost across all volume levels to prevent digital distortion.
- **Sync storage write throttling:** Implemented a 550ms throttle to prevent quota exhaustion when rapidly dragging sliders.

## What's new in version 2.2.0

- **Calm, uncluttered popup:** Settings are now grouped into clean, compact cards with clearer toggles, making it much easier to find what you want without scrolling through a long list of sliders.
- **One-click reload button:** Added a refresh button right in the popup header to instantly sync the active YouTube tab when changing major settings.
- **Smarter black bar auto-crop:** Cinematic movies and trailers with black letterbox borders now crop cleanly, using your entire display without awkward stutter.
- **Tuned audio boosters:** Bass boost and vocal clarity filters have smoother headroom protection, avoiding distortion on laptop speakers or headphones.
- **High-res visual gallery & video walkthrough:** Refreshed all store screenshots to full clarity and added a narrated 1080p demo video.

## What you can change

### Ambient lighting

The **Glow** tab runs lighting in either **ScreenX Mode** (an optional `640×360` 4-sided edge extension using a tuned cinema profile) or **Classic Mode** (`128×72` canvas with `Subtle`, `Balanced`, `Vivid`, and `Custom` presets).

**Active Edges**, **Fade-In**, **PiP Glow**, and **Refresh Rate** (`15 / 30 / 60 fps`) remain active in ScreenX Mode. Turn off ScreenX Mode to unlock Classic presets, Intensity, Spread, Smoothness, Blur Radius, Saturation, Contrast, Brightness, and Bass-Reactive Glow.

### Video and layout

- **Lock Video Quality** (opt-in; `Resolution` set to `1080p` by default, or `720p` / `1440p` / `4K` / `Max`) and **Default Playback Speed** (`0.1×`–`2×`, clickable/double-click `1.0×` reset, up to `10×` from the floating menu).
- **Auto-Crop Black Bars** detects and trims dark letterbox/pillarbox borders cleanly (on by default). **Fill Ultrawide Screen** zooms 21:9 videos (`1.34×`) inside the player container.
- **Clean Theater Mode** hides the YouTube masthead (hover at the top edge to reveal) and recommendations around the centred player.
- **Hide Scrollbar** hides the watch page and sidebar scrollbars by default. You can still scroll.
- **Lights Out Mode** dims the surrounding watch-page UI (`Shift+D`, `95%` default dimming with hover reveal).
- **Picture Filters** adjust **Brightness**, **Contrast**, and **Warm Tint** (sepia).
- **Codec Blockers** (**Block AV1**, **Block VP9**, **Block 60fps**) ask YouTube to avoid AV1, VP9, or high-frame-rate streams (blocking both AV1 and VP9 caps YouTube resolution at 1080p).

Cropping and zooming can cut off part of the image. Turn them off when you want to see the full frame.

### Audio

The audio controls work through the browser's Web Audio API:

- **Volume Normalizer** (opt-in, off by default) uses soft dynamics compression (`-18 dB`, `4:1`, `+3.5 dB` makeup gain) with player-volume tracking to smooth loud/quiet passages while keeping YouTube's volume bar responsive. It changes audio dynamics; it is not a fixed-gain loudness match between videos.

If one page retains 16 separate video elements with audio processing, additional elements use native audio without EQ, normalization, boost or bass-reactive glow until a slot frees up or you reload. Playing another video on an existing element does not use another slot.
- **Volume Boost** goes from `100%` to `300%` of the normal level.
- **Bass Boost** adds up to `15 dB` through an `80 Hz` low-shelf filter.
- **Vocal Clarity** adds up to `12 dB` around `2.5 kHz`.
- **5-Band Equalizer** covers `60 Hz`, `250 Hz`, `1 kHz`, `4 kHz`, and `12 kHz`, with `±12 dB` per band.
- **Presets** include **Flat**, **Bass**, **Vocal**, **Rock**, **Pop**, and **EDM**. Manual changes appear as custom.

A limiter follows the volume boost to help control peaks. Start with a small boost and adjust by ear.

### Player tools

The floating toolbar adds picture-in-picture, screenshots, recording, and speed controls. Screenshots save the current video frame as a PNG at its source resolution.

The recorder captures the video image and available video audio (showing `AUDIO` or `NO AUDIO` in the HUD), rather than the whole tab or desktop. It offers MKV, WebM, and MP4 preferences at 30 or 60 fps. The current implementation scales recordings to fit within 1920×1080 and falls back to a supported format when necessary. Use the format badge, options button, or right-click menu to change recording settings.

The speed menu has slow-motion, precision, and turbo ranges, plus quick buttons for 0.25×, 0.5×, 1×, 1.5×, 2×, and 5× (double-click the speed button to reset to `1.0×`).

### Playback statistics

The draggable stats panel shows display and video frame rates, dropped frames, glow update rate, video dimensions, codecs, and a frame-timing graph. It also labels colour depth and SDR/HDR formats using the metadata available from YouTube. Those labels describe the stream information; they do not certify the display's HDR output.

### Tools & playback utilities

- **Auto-Pause** pauses playback when leaving the tab or switching apps (`Off` | `On tab switch` | `On app switch`).
- **A-B Looper** repeats any segment (`[` Set A, `]` Set B, `\` Toggle, `Esc` or `Backspace` Clear) with a timeline overlay, on-player HUD, and an inline **Keyboard Shortcuts & Controls** guide in the popup when enabled.
- **Stats HUD** toggles the draggable real-time playback and glow telemetry panel.
- **Return Dislikes** fetches community dislike counts on watch pages and Shorts when enabled.
- **Hide Shorts** removes Shorts shelves, feeds, and sidebar entries, and redirects `/shorts/<id>` links to `/watch`.
- **Hide AI Videos** (opt-in) hides feed cards carrying YouTube's official AI/synthetic-content disclosure badges and pauses disclosed watch-page videos with **Skip to Next** and **Watch Anyway** actions.
- **Hide Info Cards** hides the player’s info button, card teasers and the sidebar’s Description shortcut by default.
- **Hide End Screens** hides end-card overlays by default. You can turn it off independently of Hide Info Cards.
- **Restore Annotations** (opt-in) restores archived notes, speech bubbles, and spotlights where available.
- **Ad Blocker** (opt-in) mutes detected ads and requests a skip when YouTube supports it. Eligible prerolls can run at 4× for up to 20 seconds total per watch page. If an ad or countdown continues, select YouTube’s highlighted Skip button when available. CineGlow also prunes ad payloads, dismisses enforcement backdrops and applies bundled network rules (`rules/adblock.json`).
- **SponsorBlock** (opt-in) skips or fast-forwards community segments at 16× with Undo support. Chapter hints only show a “Possible sponsor” marker.

YouTube changes its player and page layout regularly, so features that depend on those elements may need updates.

## Install

### Chrome Web Store (recommended)

Install the signed release directly in Chrome, Edge, Brave, or any Chromium browser:

- **[CineGlow Pro for YouTube — Chrome Web Store](https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb)**

### Install locally (development)

1. Clone the repository:

   ```bash
   git clone https://github.com/ManoharVit/YouTube-CineGlow.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the cloned folder.
4. Open a YouTube video, then click the CineGlow toolbar icon to adjust the settings.

The manifest declares Chrome 111 as the minimum version. Individual media and recording features also depend on the browser's API and codec support.

## Verify & package

1. Run `npm run lint`.
2. Run `npm run package` with Git and Python 3.7+ to build `YouTube-CineGlow-v3.1.0.zip` from tracked working files, including [the offline guide](docs/RELEASE_README.md) as README.md. Existing archives are preserved.
3. Run `npm run verify:package` to compare every archived file with the checkout. For a new release, independently verify the SHA-256 and record it in the adjacent `.zip.sha256` file.
4. Run `npm test`, `npm run eval:hide-ai`, `npm run check:size` and `npm run test:e2e`.
5. Use `npm run test:local` to launch the unpacked extension in an isolated Chrome profile.

### Dev & store asset tooling (`tools/`)

Offline Python and Node utilities in `tools/` generate extension icons and Chrome Web Store demo assets without bundling Python or FFmpeg into the extension runtime:

- `tools/generate_icons.py` — Zero-dependency Python stdlib PNG icon generator (`icons/icon-{16,48,128}.png`).
- `tools/generate_soundtrack.py` — Python + NumPy procedural synthesizer for the 96s `48 kHz` 16-bit stereo PCM soundtrack (`tools/soundtrack.wav`) with peak limiting.
- `tools/generate_narration.py` — Python Gemini TTS CLI (`gemini-3.8-flash-tts`) orchestrator with SHA-256 disk caching, HTTP 429 retry/backoff handling, and FFmpeg multi-track audio ducking/mixing (`tools/soundtrack_with_narration.wav`).
- `tools/render_demo_video.js` & `tools/generate_marquee.js` — Puppeteer + FFmpeg renderers for the `1920×1080` demo video (`store_assets/YouTube_CineGlow_Pro_Demo.mp4`) and `1400×560` marquee promo banner.

## Settings and privacy

Preferences are saved through `chrome.storage.sync`, so Chrome can sync them across your signed-in devices when sync is enabled (and enterprise policies in `managed-schema.json` can override them via `chrome.storage.managed`). Archived annotations and local UI/kill-switch state are stored in `chrome.storage.local`. Screenshots and recordings are saved on your computer.

Glow and audio run in the browser. Player overlays use system fonts and the popup uses bundled fonts. SponsorBlock (`sponsor.ajay.app`), Return Dislikes (`returnyoutubedislikeapi.com`) and Restore Annotations (`storage.googleapis.com`) receive the video ID only when you approve that service. This can include unlisted or private videos. SponsorBlock also receives segment categories. Turn off a service in Tools to revoke access. [Read the privacy policy](PRIVACY.md).

## How the glow works

1. `drawImage()` copies the current video frame onto the sampling canvas (`640×360` in ScreenX Mode, `128×72` in Classic Mode).
2. In ScreenX Mode, edge strips are extended outward across all 4 sides; in Classic Mode, frames blend according to the smoothness setting. A separate small `willReadFrequently` offscreen canvas samples edge colours for live popup tinting without stalling the main canvas.
3. CSS scales, blurs, and masks the canvas behind the transparent page layers (`z-index: -1`).
4. Playback state and page visibility determine when the loop runs cleanly without interfering with fullscreen or background tabs.

## Project layout

```text
manifest.json              Extension permissions, MV3 config, and script registration
managed-schema.json        Chrome Enterprise managed storage policy schema
background/background.js   Messages, DNR rules, codec registration, policy sync, API lookups
content/
  player-manager.js        Player discovery, navigation, and playback state
  content.js + content.css Glow/ScreenX rendering, dark cinema theme, popup edge sampling
  blackbar.js              Overlay-tolerant black-border detection and clipPath auto-crop
  ab-loop.js               Interactive A-B section looper & Shadow DOM HUD
  lights-out.js            Lights Out focus dimmer (Shift+D)
  sponsor-skip.js          SponsorBlock community segments and chapter hints
  stats-overlay.js         Playback statistics and frame-timing HUD (Shadow DOM CSS; legacy stats-overlay.css)
  audio-processor.js       Compression, volume, EQ, and frequency analysis
  pip-button.js            Picture-in-picture control
  screenshot-button.js     PNG frame capture
  record-button.js         Video-element recording and format selection
  speed-button.js          Playback-speed menu and presets
  smart-pause.js           Tab/window-based pause behaviour
  youtube-ads.js           Ad detection and skip-button handling
  youtube-quality.js       Preferred-resolution selection
  annotations.js + .css    Archived annotation display
  hide-ai.js               Opt-in official AI/synthetic-content disclosure filter
  hide-endcards.js         End-screen and info-card overlay removal
  hide-shorts.js           Shorts shelf and feed removal
  return-dislikes.js       Dislike-count display (watch pages & Shorts)
  block-av1.js             Dynamic MAIN-world AV1 blocker
  block-vp9.js             Dynamic MAIN-world VP9 blocker
  block-60fps.js           Dynamic MAIN-world >30 fps stream blocker
  main-world.js            Page-context hooks, load/autoplay recovery, AI disclosure & player stats
icons/                     Extension icons and bundled offline UI/Noto Emoji .woff2 fonts (icons/fonts/)
popup/                     Live-tinted Glow | Video | Audio | Tools settings popup UI
shared/                    Shared defaults (defaults.js) and retry/backoff helpers (network-backoff.js)
rules/adblock.json         Bundled ad and tracker request rules
enterprise/                Enterprise MDM policy profiles and rollout runbooks
scripts/                   Lint, bundle-size, Hide-AI eval, and Chromium E2E smoke scripts
test/                      Node-based unit, eval, and enterprise coexistence test suite
tools/
  generate_icons.py        Python stdlib PNG icon generator (16/48/128 px)
  generate_soundtrack.py   Python + NumPy 96s stereo PCM soundtrack synthesizer
  generate_narration.py    Python + Gemini TTS + FFmpeg narration/ducking mixer
  render_demo_video.js     Puppeteer + FFmpeg 1080p demo renderer (demo_showcase.html)
  generate_marquee.js      Puppeteer marquee promo renderer (marquee.html)
  stress-resource-network.js  Resource soak and network backoff stress harness
  test-local.sh            Isolated Chrome unpacked-extension launcher
store_assets/              Store screenshots and promotional images
```

For implementation details and the settings reference, see [DOCUMENTATION.md](DOCUMENTATION.md).

## Author and licence

Giri Manohar Vemula · [GitHub](https://github.com/ManoharVit) · [LinkedIn](https://www.linkedin.com/in/manoharv511)

[MIT licence](LICENSE), © 2026 Giri Manohar Vemula.
