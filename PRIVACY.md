# CineGlow Pro for YouTube privacy policy

This policy covers versions 3.0.0, 3.0.1 and 3.1.0. Check the version in the CineGlow popup. Giri Manohar Vemula develops CineGlow.

## What happens on your device

CineGlow reads the YouTube page and player to provide lighting, playback controls, filters and layout options. It samples video frames in memory for ambient lighting and processes playback audio in your browser. Hide AI Videos reads YouTube’s disclosure badges and player metadata. The ad blocker uses bundled network rules and local player checks.

If you take a screenshot or record a clip, CineGlow saves a file to your computer. The recorder captures the video element and available playback audio. In 3.1.0, pausing the recording leaves YouTube playing and excludes that interval from the clip. It does not record your desktop or use your microphone. Uninstalling CineGlow leaves these files on your computer. You can delete them yourself.

CineGlow does not maintain a browsing-history log or use developer-run analytics, advertising SDKs or telemetry servers. It does not sell user data, use it for advertising or use it to assess creditworthiness.

## Optional online services

In **3.1.0**, each service starts off until you approve it in Tools and Chrome grants access to its website. Approval applies to the current Chrome profile. It does not sync between devices. Upgrading from either earlier version requires a new choice even if the old preference was on.

In **3.0.0 and 3.0.1**, SponsorBlock was on by default. Return Dislikes and Restore Annotations were off by default. Saved or synced preferences could change those defaults. You can switch them off under Tools.

| Service | Recipient | Information sent and purpose |
|---|---|---|
| SponsorBlock | sponsor.ajay.app | The video ID and selected categories to find community-submitted segment times |
| Return Dislikes | returnyoutubedislikeapi.com | The video ID to retrieve community ratings |
| Restore Annotations | storage.googleapis.com | The video ID in the archive path to retrieve annotation XML when no cached copy is available |

The ID may identify an unlisted or private video. These services see the requested ID and connection information such as your IP address. They control their own retention practices. CineGlow does not send them your Google account credentials, authentication tokens or video files.

Earlier versions may request the Noto Emoji stylesheet from fonts.googleapis.com on supported YouTube pages. Version 3.1.0 uses system fonts for player text and draws the speed symbols locally without contacting a font service. The popup uses bundled fonts.

## Settings, storage and removal

Chrome can sync your display, audio, playback and SponsorBlock mode and category preferences across signed-in devices when sync is enabled. YouTube may save a quality selection made through its player. Your organisation can restrict features through managed Chrome policies.

CineGlow stores local interface state, emergency disable settings and, in 3.1.0, service approvals in extension storage on this profile. Restore Annotations caches up to five recent annotation entries keyed by video ID. Earlier versions can keep cached entries after the feature is disabled. In 3.1.0 turning off Restore Annotations clears its cache.

In 3.1.0 turn off a service under Tools to withdraw approval and remove its optional host permission. Reset Tools or Reset All withdraws all three approvals. These changes stop future requests. They cannot recall information a service has already received. Uninstalling the extension removes its local extension storage.

## Limited Use

CineGlow’s use and transfer of user data comply with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Contact

Giri Manohar Vemula · [girimanohar.v@gmail.com](mailto:girimanohar.v@gmail.com) · [Source and support](https://github.com/ManoharVit/YouTube-CineGlow)
