# Popup fonts

[popup.css](../../popup/popup.css) loads Bricolage Grotesque and three Noto Emoji subsets from this directory. If a symbol disappears, check that the matching font file loads in the popup.

Player text uses system fonts. The speed indicator uses local SVG outlines from [Noto Emoji](https://fonts.google.com/noto/specimen/Noto%2BEmoji) (weight 400, [SIL Open Font License 1.1](https://github.com/google/fonts/blob/main/ofl/notoemoji/OFL.txt)). [speed-button.js](../../content/speed-button.js) draws the turtle below 1×, the lightning bolt from 1× through 2× and the rocket above 2×. No font request leaves the browser. See the [privacy policy](../../PRIVACY.md).
