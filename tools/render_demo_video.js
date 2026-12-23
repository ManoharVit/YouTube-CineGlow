#!/usr/bin/env node
/**
 * Local, captioned 1080p product demo. Requires Puppeteer, FFmpeg and the
 * instrumental soundtrack. No speech service or network assets are used.
 * Giri Manohar Vemula • https://github.com/ManoharVit
 */
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const puppeteer = require('puppeteer');

const OUTPUT_VIDEO = path.resolve(__dirname, '../store_assets/YouTube_CineGlow_Pro_Demo.mp4');
const FPS = 30;

async function renderCaptions(page, directory) {
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(pathToFileURL(path.join(__dirname, 'demo_showcase.html')).href, { waitUntil: 'load' });
  const durations = await page.evaluate(() => window.cues.map(cue => cue[0]));
  for (let i = 0; i < durations.length; i++) {
    await page.evaluate(index => window.showCue(index), i);
    await page.screenshot({ path: path.join(directory, i + '.png') });
  }
  return durations;
}

function encodeDemo(directory, durations) {
  if (!durations.length || durations.some(d => !Number.isInteger(d) || d < 1) ||
      durations.reduce((sum, d) => sum + d, 0) !== 96) {
    throw new Error('Expected whole-second captions totalling 96 seconds');
  }

  // Render every caption exactly once. FFmpeg holds it for its cue, then
  // dissolves into the next. Padding covers the overlap without losing time.
  const inputs = [];
  const filters = [];
  const dissolve = 0.4;
  let elapsed = 0;
  for (let i = 0; i < durations.length; i++) {
    const duration = durations[i] + (i + 1 === durations.length ? 0 : dissolve);
    inputs.push('-framerate', String(FPS), '-loop', '1', '-t', String(duration),
      '-i', path.join(directory, i + '.png'));
    filters.push(`[${i}:v]format=yuv444p[frame${i}]`);
    if (i > 0) {
      const prev = i === 1 ? 'frame0' : 'join' + (i - 1);
      filters.push(`[${prev}][frame${i}]xfade=transition=fade:duration=${dissolve}:offset=${elapsed}[join${i}]`);
    }
    elapsed += durations[i];
  }
  filters.push(`[join${durations.length - 1}]fade=in:d=0.35,fade=out:st=95.3:d=0.7,format=yuv420p[video]`);

  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', ...inputs,
    '-i', path.join(__dirname, 'soundtrack.wav'),
    '-filter_complex_threads', '3', '-filter_complex', filters.join(';'),
    '-map', '[video]', '-map', durations.length + ':a',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-threads', '4',
    '-r', String(FPS), '-c:a', 'aac', '-b:a', '256k',
    '-t', '96', '-movflags', '+faststart', OUTPUT_VIDEO
  ], { stdio: 'inherit' });
  console.log('Saved', OUTPUT_VIDEO);
}

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cineglow-captions-'));
  try {
    const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH });
    let durations;
    try {
      durations = await renderCaptions(await browser.newPage(), directory);
    } finally {
      await browser.close();
    }
    encodeDemo(directory, durations);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

module.exports = { renderCaptions, encodeDemo };
if (require.main === module) {
  main().catch(err => { console.error(err); process.exitCode = 1; });
}
