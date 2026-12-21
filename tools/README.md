# Local development and media

Run `npm run test:local` from the repository root to open YouTube in an isolated browser profile. [test-local.sh](test-local.sh) removes the profile on exit. Leave `PROFILE_DIR` unset to use a temporary folder.

[generate_icons.py](generate_icons.py) creates the [extension icons](../icons/README.md). [render_demo_video.js](render_demo_video.js) uses Puppeteer and FFmpeg to record the demo. [generate_marquee.js](generate_marquee.js) renders the store banner.

[View the finished assets](../store_assets/README.md)
