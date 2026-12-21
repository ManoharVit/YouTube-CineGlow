# Local YouTube page

The [Chromium test](../../scripts/e2e-smoke.js) serves [youtube-spa-fixture.html](youtube-spa-fixture.html) in place of live YouTube. It exercises the watch page, feed and Shorts without loading a real video.

When changing a card’s `data-testid`, update its selector in the smoke test and run `npm run test:e2e` from the root.
