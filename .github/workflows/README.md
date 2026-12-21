# GitHub Actions

[PR QA Gate](pr.yml) runs on pushes to `main` and pull requests targeting it. It runs lint, the Node.js suite, disclosure evaluation, size checks, a dependency audit and a Chromium smoke test.

[Nightly Chromium](nightly.yml) runs at 04:00 UTC and accepts manual runs. It installs Chrome for Testing before the browser checks.

For a browser failure, look for the screenshot artifact in the run. Reproduce it locally with `npm run test:e2e` from the repository root.
