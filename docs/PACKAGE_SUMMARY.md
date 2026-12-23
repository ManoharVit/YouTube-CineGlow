# Chrome Web Store Package Summary — CineGlow Pro for YouTube v3.1.0

- Release `3.1.0` (Manifest V3). The archive includes the store repairs.
- [YouTube-CineGlow-v3.1.0.zip](../releases/YouTube-CineGlow-v3.1.0.zip)
- [SHA-256 checksum](../releases/YouTube-CineGlow-v3.1.0.zip.sha256)

---

## 1. Quick Copy-Paste for Chrome Web Store Dashboard

### Extension Identity
| Field | Value | Constraints |
|---|---|---|
| **Extension Name** | `CineGlow Pro for YouTube` | Max 45 chars (Current: 24 chars) |
| **Short Name** | `CineGlow Pro` | Max 12 chars (Current: 12 chars) |
| **Version** | `3.1.0` | Matches `manifest.json` & `package.json` |
| **Category** | `Functionality & UI` | Single primary category |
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
CineGlow customizes YouTube viewing through ambient lighting and related audio, playback, display and player controls.
```

---

## 2. Release notes for v3.1.0

- ScreenX draws only when it needs to update the glow.
- New installs start with ScreenX, Ad blocker and Auto-crop on.
- The popup shows whether CineGlow is active on the current tab.
- Video quality changes apply to the current player. CineGlow restores the previous theme when you leave a watch page.

---

- Online services request their own host permission and local approval in each Chrome profile. Old synced flags cannot grant access.
- Player overlays use system fonts.

## 3. Permission justifications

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

## 4. Store assets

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

## 5. Developer & Publisher Attribution
- **Publisher:** Giri Manohar Vemula
- **Contact:** girimanohar.v@gmail.com
- **Chrome Web Store:** https://chromewebstore.google.com/detail/kfpebocfocjcmkgbgohobgailefaiogj?utm_source=item-share-cb
- **LinkedIn Profile:** https://www.linkedin.com/in/manoharv511
- **GitHub Repository:** https://github.com/ManoharVit/YouTube-CineGlow
- **Privacy Policy:** https://github.com/ManoharVit/YouTube-CineGlow/blob/main/PRIVACY.md
