#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const puppeteer = require('puppeteer');

async function renderTiles(page) {
  const html = pathToFileURL(path.join(__dirname, 'marquee.html')).href;
  for (const [width, height, name] of [
    [1400, 560, 'marquee_promo_1400x560'],
    [440, 280, 'promo_tile_440x280']
  ]) {
    await page.setViewport({ width, height, deviceScaleFactor: 2 });
    await page.goto(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, img => img.decode()));
    });
    const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    saveTile(png, name, width, height);
  }
}

function saveTile(png, name, width, height) {
  const out = path.join(__dirname, '../store_assets');
  // Supersample and export RGB without an alpha channel.
  execFileSync('python3', ['-c', `
import sys
from PIL import Image
dest, w, h = sys.argv[1:]
image = Image.open(sys.stdin.buffer).convert('RGB').resize((int(w), int(h)), Image.Resampling.LANCZOS)
image.save(dest + '.png', optimize=True)
if w == '1400':
    image.save(dest + '.jpg', quality=97, subsampling=0, optimize=True)
`, path.join(out, name), String(width), String(height)], { input: png });
  console.log('Rendered', name);
}

async function main() {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  try {
    await renderTiles(await browser.newPage());
  } finally {
    await browser.close();
  }
}

module.exports = { renderTiles, saveTile };
if (require.main === module) {
  main().catch(err => { console.error(err); process.exitCode = 1; });
}
