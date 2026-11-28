# Chrome Web Store Package Summary — CineGlow Pro for YouTube v3.0.0

**Release Version:** `3.0.0`  
**Manifest Version:** `3` (Manifest V3 compliant)  
**Package Archive:** [`YouTube-CineGlow-v3.0.0.zip`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/YouTube-CineGlow-v3.0.0.zip)  
**Package Size:** `389.6 KB` (398,937 bytes)  
**File Count:** 53 entries (46 files, 7 directories)  
**SHA-256 Checksum:** `5318e34971c984cf179efb409b41b4334d285657644fb202e449edea127753dc`  
**Last Updated:** November 29, 2026  

---

## 1. Quick Copy-Paste for Chrome Web Store Dashboard

### Extension Identity
| Field | Value | Constraints |
|---|---|---|
| **Extension Name** | `CineGlow Pro for YouTube` | Max 45 chars (Current: 24 chars) |
| **Short Name** | `CineGlow Pro` | Max 12 chars (Current: 12 chars) |
| **Version** | `3.0.0` | Matches `manifest.json` & `package.json` |
| **Category** | `Photos` / `Accessibility` | Single primary category |
| **Primary Language** | `English` | |

### Short Description / Summary (125 characters, limit 132)
```text
Soft ambient lighting, balanced audio with EQ and volume boost, cleaner cinema layouts, and quick playback tools for YouTube.
```

### Manifest Description (125 characters, limit 132)
```text
Soft ambient lighting, balanced audio with EQ and volume boost, cleaner cinema layouts, and quick playback tools for YouTube.
```

### Single Purpose Declaration
```text
Customise YouTube viewing with ambient lighting and related playback, audio, display, and player controls.
```

---

## 2. Release Notes / "What's New in v3.0.0" (for Reviewers & Users)

```text
Version 3.0.0:
• ScreenX Mode (Default ON) & Dark Cinema Watch Theme: 4-sided frame edge extrusion (640×360 canvas, calibrated 16px blur, outermost perimeter sampling, multi-stop radial mask) paired with readable translucent controls even on YouTube Light Theme.
• Live-Tinted Popup & Offline Fonts: Unified Glow | Video | Audio | Tools tab interface using bundled offline .woff2 fonts (Bricolage Grotesque & Noto Emoji) and a willReadFrequently offscreen edge color sampler.
• Opt-In Volume Normalizer & Audio/Speed Hardening: Opt-in (false default) player-volume-compensated dynamics normalizer (-18 dB / 4:1 / +3.5 dB makeup) with lazy AudioContext initialization, double-click 1.0x speed reset, and SPA/ad speed persistence.
• SponsorBlock & Chapter Skipping (Default ON) + Opt-In Hide AI Videos: Client-side sponsor/promo skipping alongside opt-in hiding of YouTube-disclosed synthetic content across Home/Search/Shorts feeds and Watch pages.
• Video Tab Organization & Opt-In Lock Video Quality: Framing & Focus, Picture Filters, Playback & Quality (opt-in Lock Video Quality default OFF + Resolution), and Codec Blockers.
• End Screens, Shorts, Auto-Crop, A-B Looper & MV3 Hardening: Info-card teaser suppression (.ytp-cards-teaser / .ytp-cards-button), MutationObserver-backed Shorts filtering, overlay-tolerant Auto-Crop Black Bars, centralized MV3 message authorization, and AbortSignal-aware network backoff.
```

---

## 3. Permissions Justifications (CWS Submission Form)

| Permission / Host | Type | Justification to Enter in Developer Dashboard |
|---|---|---|
| `storage` | Permission | Required to save user display settings, audio equalizer presets, and audio/playback preferences via `chrome.storage.sync`, plus local annotation XML caching and enterprise kill-switch state in `chrome.storage.local`. |
| `declarativeNetRequest` | Permission | Required to apply high-efficiency bundled network rules for tracker blocking without inspecting request payloads. |
| `scripting` | Permission | Required to register dynamic MAIN-world scripts for user-selected video codec preferences (AV1, VP9) and 60 FPS stream limits. |
| `alarms` | Permission | Required to schedule non-persistent background tasks and periodic state sync in full compliance with MV3 service worker lifecycle. |
| `https://*.youtube.com/*` | Host Permission | Required to inject the ambient glow rendering canvas, audio processor graph, and player control toolbar into YouTube watch pages. Enforces pure HTTPS transport. |
| `https://returnyoutubedislikeapi.com/*` | Host Permission | Optional feature: fetches public community dislike counts from the official Return YouTube Dislike API when enabled by the user (subject to enterprise policy override). |
| `https://sponsor.ajay.app/*` | Host Permission | Optional feature: queries SponsorBlock community segments for creator promotions and sponsor segments when enabled by the user (subject to enterprise policy override). |
| `https://storage.googleapis.com/*` | Host Permission | Optional feature: fetches archived community annotation XML files from path-style GCS bucket origin when Restore Annotations is enabled (subject to enterprise policy override). |

---

## 4. Store Assets Checklist

| Asset Type | Required Dimensions | Recommended Size | Project File Path |
|---|---|---|---|
| **Store Icon** | 128 × 128 px (PNG) | < 50 KB | [`icons/icon-128.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/icons/icon-128.png) |
| **Small Promo Tile** | 440 × 280 px (PNG) | < 500 KB | [`store_assets/promo_tile_440x280.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/promo_tile_440x280.png) (24.3 KB) |
| **Marquee Promo Tile** | 1400 × 560 px (PNG) | 1.5 – 2.5 MB | [`store_assets/marquee_promo_1400x560.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/marquee_promo_1400x560.png) (2.24 MB) |
| **Screenshot 1: Ambient Glow & Popup** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_1_ambient_lighting.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_1_ambient_lighting.png) (719 KB PNG / 255 KB JPG) |
| **Screenshot 2: Playback Settings** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_2_playback_settings.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_2_playback_settings.png) (1.43 MB PNG / 205 KB JPG) |
| **Screenshot 3: Quality Stats HUD** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_3_stats_overlay.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_3_stats_overlay.png) (1.32 MB PNG / 173 KB JPG) |
| **Screenshot 4: Clean Theater Mode** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_4_theatre_mode.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_4_theatre_mode.png) (1.06 MB PNG / 129 KB JPG) |
| **Screenshot 5: 4K Snap, SponsorBlock & Ultrawide** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_5_frame_snap.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_5_frame_snap.png) (1.09 MB PNG / 381 KB JPG) |
| **Screenshot 6: ScreenX 4-Sided Glow** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_6_screenx_glow.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_6_screenx_glow.png) (1003 KB PNG / 307 KB JPG) |
| **Alternate: Crop Black Bars** | 1280 × 800 px (PNG/JPG) | < 2.0 MB | [`store_assets/screenshot_autocrop_blackbars.png`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/screenshot_autocrop_blackbars.png) (1.20 MB PNG / 184 KB JPG) |
| **Demonstration Video** | 1920 × 1080 px (MP4, 96s, 4.59 Mbps) | < 100 MB | [`store_assets/YouTube_CineGlow_Pro_Demo.mp4`](file:///Users/girimanoharv/Downloads/Misc/CineGlow/store_assets/YouTube_CineGlow_Pro_Demo.mp4) (52.51 MB) |

---

## 5. Developer & Publisher Attribution
- **Publisher:** Giri Manohar Vemula
- **Contact:** girimanohar.v@gmail.com
- **Chrome Web Store:** https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb
- **LinkedIn Profile:** https://www.linkedin.com/in/manoharv511
- **GitHub Repository:** https://github.com/ManoharVit/YouTube-CineGlow
- **Privacy Policy:** https://github.com/ManoharVit/YouTube-CineGlow/blob/main/PRIVACY.md
