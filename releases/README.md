# Release archives

[Download v3.1.0](YouTube-CineGlow-v3.1.0.zip) · [SHA-256](YouTube-CineGlow-v3.1.0.zip.sha256) · [Changelog](../docs/CHANGELOG.md)

Save both files in the same folder. On macOS, open Terminal in that folder and run the following command.

```sh
shasum -a 256 -c YouTube-CineGlow-v3.1.0.zip.sha256
```

Look for `OK` before extracting the ZIP. For a source comparison, run `npm run verify:package` from the repository root.

Only v3.0.1 and v3.1.0 have checksum files here. The v3.0.0 checksum recorded in the [rollout guides](../enterprise/README.md) does not match the archived ZIP.

The v3.1.0 ZIP includes [the offline guide](../docs/RELEASE_README.md) as README.md.
