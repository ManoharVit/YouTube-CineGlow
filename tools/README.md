# Local development and media

Run `npm run test:local` from the repository root to open YouTube in an isolated profile. [test-local.sh](test-local.sh) removes that profile on exit. Set `PROFILE_DIR` only to keep a dedicated test profile.

## Store assets

- [generate_icons.py](generate_icons.py) renders the 16, 48 and 128 px [extension icons](../icons/README.md). The largest has 16 px transparent padding on each side.
- [generate_marquee.js](generate_marquee.js) uses Puppeteer and Pillow to render both promo tiles from [marquee.html](marquee.html).
- [render_demo_video.js](render_demo_video.js) uses Puppeteer and FFmpeg to combine [the captions](demo_showcase.html), local screenshots and `soundtrack.wav` into a 96-second 1080p video. It writes directly to [store_assets](../store_assets/README.md).
- [generate_soundtrack.py](generate_soundtrack.py) generates the instrumental track. The separate narration tool uses an external service and is unnecessary for the v3.1.0 demo.
