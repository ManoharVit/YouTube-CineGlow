# Tests

Run `npm test` from the root for the Node.js suite, including the enterprise stress tests. For a packaging change, start with `node --test test/manifest-and-packaging.test.js`.

Use `npm run test:e2e` to load CineGlow in Chromium against the [local fixture](fixtures/README.md). This checks navigation and popup behaviour. It cannot confirm how a live ad responds to Skip.

[Disclosure cases](eval/README.md) · [Test helpers](helpers/README.md)
