const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(REPO_ROOT, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const ZIP_PATH = path.join(REPO_ROOT, 'releases', `YouTube-CineGlow-v${manifest.version}.zip`);

const APPROVED_PERMISSIONS = [
  'alarms',
  'declarativeNetRequest',
  'scripting',
  'storage'
];

const APPROVED_HOST_PERMISSIONS = ['https://*.youtube.com/*'];
const OPTIONAL_HOST_PERMISSIONS = [
  'https://returnyoutubedislikeapi.com/*',
  'https://sponsor.ajay.app/*',
  'https://storage.googleapis.com/*'
];

function collectReferencedManifestFiles(m) {
  const files = new Set();
  if (m.background?.service_worker) files.add(m.background.service_worker);
  if (m.storage?.managed_schema) files.add(m.storage.managed_schema);
  if (m.action?.default_popup) files.add(m.action.default_popup);
  for (const iconPath of Object.values(m.action?.default_icon || {})) files.add(iconPath);
  for (const iconPath of Object.values(m.icons || {})) files.add(iconPath);
  for (const cs of m.content_scripts || []) {
    for (const js of cs.js || []) files.add(js);
    for (const css of cs.css || []) files.add(css);
  }
  for (const res of m.declarative_net_request?.rule_resources || []) {
    if (res.path) files.add(res.path);
  }
  for (const war of m.web_accessible_resources || []) {
    for (const r of war.resources || []) {
      if (!r.includes('*')) files.add(r);
    }
  }
  return Array.from(files);
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length >= 24, `PNG too small: ${filePath}`);
  assert.strictEqual(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `Invalid PNG signature: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe('Manifest & Packaging QA Checks (MAN-01 through MAN-06)', () => {
  test('MAN-01: manifest.json is MV3, valid semver, and fits Chrome Web Store metadata limits', () => {
    assert.strictEqual(manifest.manifest_version, 3);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    assert.equal(manifest.version_name, `${manifest.version} Pro`);
    const lock = require('../package-lock.json');
    assert.equal(require('../package.json').version, manifest.version);
    assert.equal(lock.version, manifest.version);
    assert.equal(lock.packages[''].version, manifest.version);
    const popup = fs.readFileSync(path.join(REPO_ROOT, manifest.action.default_popup), 'utf8');
    assert.ok(popup.includes(`<span class="header-version-pill">v${manifest.version}</span>`));
    assert.ok(manifest.name && manifest.name.length <= 75, 'name must fit Web Store 75-char limit');
    assert.ok(manifest.description && manifest.description.length <= 132, 'description must fit Web Store 132-char limit');
  });

  test('MAN-02: every file referenced in manifest.json exists on disk and in the release zip', () => {
    const referenced = collectReferencedManifestFiles(manifest);
    assert.ok(referenced.length > 0);
    for (const rel of referenced) {
      assert.ok(fs.existsSync(path.join(REPO_ROOT, rel)), `Missing referenced file on disk: ${rel}`);
    }
    assert.ok(fs.existsSync(ZIP_PATH), `Release zip missing: ${path.basename(ZIP_PATH)}`);
    const packed = execFileSync('unzip', ['-p', ZIP_PATH, 'manifest.json']);
    assert.deepStrictEqual(packed, fs.readFileSync(MANIFEST_PATH));
    const zipEntries = new Set(
      execFileSync('unzip', ['-Z1', ZIP_PATH], { encoding: 'utf8' })
        .split(/\r?\n/)
        .filter(Boolean)
    );
    for (const rel of referenced) {
      assert.ok(zipEntries.has(rel), `Missing referenced file inside release zip: ${rel}`);
    }
  });

  test('MAN-03: permissions and host_permissions strictly match approved allowlists', () => {
    assert.deepStrictEqual([...(manifest.permissions || [])].sort(), [...APPROVED_PERMISSIONS].sort());
    assert.deepStrictEqual(manifest.host_permissions, APPROVED_HOST_PERMISSIONS);
    assert.deepStrictEqual([...manifest.optional_host_permissions].sort(), [...OPTIONAL_HOST_PERMISSIONS].sort());
  });

  test('MAN-04: production scripts and HTML contain no dynamic code execution or remote scripts', () => {
    const dirs = ['background', 'content', 'popup', 'shared'];
    const dynamicEvalRe = new RegExp('\\beval\\s*\\(');
    const dynamicFnRe = new RegExp('\\bnew\\s+Func' + 'tion\\s*\\(');
    const remoteScriptRe = /<script[^>]+src\s*=\s*["']https?:\/\//i;

    for (const d of dirs) {
      for (const file of walkFiles(path.join(REPO_ROOT, d), ['.js', '.html'])) {
        const rel = path.relative(REPO_ROOT, file);
        const src = fs.readFileSync(file, 'utf8');
        if (file.endsWith('.js')) {
          assert.strictEqual(dynamicEvalRe.test(src), false, `Disallowed eval() in ${rel}`);
          assert.strictEqual(dynamicFnRe.test(src), false, `Disallowed dynamic Function constructor in ${rel}`);
        } else {
          assert.strictEqual(remoteScriptRe.test(src), false, `Remote script tag in ${rel}`);
        }
      }
    }
  });

  test('MAN-05: release zip excludes source maps, .env files, test fixtures, node_modules, and .DS_Store', () => {
    assert.ok(fs.existsSync(ZIP_PATH), `Release zip missing: ${path.basename(ZIP_PATH)}`);
    const zipEntries = execFileSync('unzip', ['-Z1', ZIP_PATH], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);

    assert.deepStrictEqual(
      zipEntries.filter(name => path.posix.basename(name) === 'README.md'),
      ['README.md']
    );

    const forbiddenPatterns = [
      /\.map$/i,
      /(^|\/)\.env(\.|$)/i,
      /\.DS_Store$/,
      /^test\//,
      /^node_modules\//,
      /^\.git\//,
      /^tools\//
    ];

    for (const entry of zipEntries) {
      for (const rx of forbiddenPatterns) {
        assert.strictEqual(rx.test(entry), false, `Forbidden entry in release zip: ${entry}`);
      }
    }
  });

  test('MAN-06: icons exist at 16, 32, 48, and 128 px with matching PNG dimensions', () => {
    for (const size of ['16', '32', '48', '128']) {
      const rel = manifest.icons?.[size];
      assert.ok(rel, `manifest.icons missing ${size}px entry`);
      const actionRel = manifest.action?.default_icon?.[size];
      assert.strictEqual(actionRel, rel, `manifest.action.default_icon[${size}] should match manifest.icons[${size}]`);
      const dims = readPngDimensions(path.join(REPO_ROOT, rel));
      assert.strictEqual(dims.width, Number(size), `${rel} width must be ${size}px`);
      assert.strictEqual(dims.height, Number(size), `${rel} height must be ${size}px`);
    }
  });
});

test('CWS-T23 every lookup maps one-to-one to an optional origin', () => {
  const { CINEGLOW_LOOKUPS } = require('../shared/defaults');
  const services = Object.values(CINEGLOW_LOOKUPS);
  assert.deepEqual(services.map(s => s.origin).sort(), [...OPTIONAL_HOST_PERMISSIONS].sort());
  assert.deepEqual(services.map(s => s.origin).sort(), [...manifest.optional_host_permissions].sort());
  assert.equal(new Set(services.map(s => s.consentKey)).size, services.length);
  assert.ok(services.every(s => !manifest.host_permissions.includes(s.origin)));
});

const readText = rel => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('CWS-T24 the store draft matches fresh settings and chapter marker behavior', () => {
  const fresh = new Function(readText('shared/defaults.js') + '\nreturn CINEGLOW_FRESH_INSTALL_DEFAULTS;')();
  const listing = readText('docs/CHROMEWEBSTORE.md').split('## Graphics')[0];
  assert.equal(fresh.screenXMode, true);
  assert.equal(fresh.adblockEnabled, true);
  assert.equal(fresh.removeBlackBars, true);
  assert.equal(fresh.hideInfoCards, true);
  assert.equal(fresh.hideScrollbar, true);
  assert.equal(fresh.hideEndCards, true);
  assert.ok(listing.includes(manifest.description));
  assert.match(listing, /new install[^.]*ScreenX[^.]*Ad blocker[^.]*Auto-crop[^.]*Hide info cards[^.]*Hide scrollbar[^.]*Hide end screens[^.]*default/i);
  assert.match(listing, /keeps[^.]*synced/i);
  assert.match(listing, /Classic mode[^.]*bass/i);
  assert.match(listing, /chapter hints[^.]*marker/i);
  assert.match(listing, /Functionality & UI/);
  assert.doesNotMatch(listing, /chapter skipping|instant skip|safely amplify|prevents sudden loudness/i);
  for (const host of manifest.optional_host_permissions) assert.ok(listing.includes(new URL(host).hostname));
});

test('Professional Editor uses the original wide sunset as its only preview image', () => {
  const sunset = path.join(REPO_ROOT, 'popup/preview-sunset.png');
  assert.deepEqual(readPngDimensions(sunset), { width: 380, height: 142 });
  const css = readText('popup/popup.css');
  assert.match(css, /preview-sunset\.png/);
  assert.doesNotMatch(css, /preview-(?:lake|night)\.png/);
});

// Read JPEG segment lengths up to the first baseline, extended, or progressive frame.
function jpegSize(file) {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.readUInt16BE(0), 0xffd8, file);
  for (let offset = 2; offset + 9 < bytes.length;) {
    const marker = bytes.readUInt16BE(offset);
    if ([0xffc0, 0xffc1, 0xffc2].includes(marker)) {
      return [bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5)];
    }
    if (marker === 0xffda) break;
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  assert.fail('Missing JPEG frame: ' + file);
}

test('CWS-T25 screenshots, promo exports and icon artwork have store dimensions', () => {
  const assets = path.join(REPO_ROOT, 'store_assets');
  for (const file of ['1_ambient_lighting', '2_playback_settings', '3_stats_overlay', '4_theatre_mode',
    '5_frame_snap', '6_screenx_glow', '7_audio_eq', 'autocrop_blackbars']) {
    const base = path.join(assets, 'screenshot_' + file);
    assert.deepEqual(readPngDimensions(base + '.png'), { width: 1280, height: 800 });
    assert.deepEqual(jpegSize(base + '.jpg'), [1280, 800]);
  }
  assert.deepEqual(readPngDimensions(path.join(assets, 'promo_tile_440x280.png')), { width: 440, height: 280 });
  assert.deepEqual(readPngDimensions(path.join(assets, 'marquee_promo_1400x560.png')), { width: 1400, height: 560 });
  assert.deepEqual(jpegSize(path.join(assets, 'marquee_promo_1400x560.jpg')), [1400, 560]);

  // generate_icons.py writes one unfiltered RGBA IDAT chunk.
  const icon = fs.readFileSync(path.join(REPO_ROOT, manifest.icons[128]));
  assert.equal(icon[25], 6, 'Store icon must be RGBA');
  const start = icon.indexOf('IDAT');
  assert.ok(start >= 4);
  const pixels = require('node:zlib').inflateSync(icon.subarray(start + 4, start + 4 + icon.readUInt32BE(start - 4)));
  const stride = 128 * 4 + 1;
  assert.equal(pixels.length, stride * 128);
  const xValues = new Set(), yValues = new Set();
  for (let y = 0; y < 128; y++) {
    assert.equal(pixels[y * stride], 0);
    for (let x = 0; x < 128; x++) {
      if (!pixels[y * stride + 4 * x + 4]) continue;
      xValues.add(x);
      yValues.add(y);
    }
  }
  for (const axis of [xValues, yValues]) {
    assert.deepEqual([Math.min(...axis), Math.max(...axis)], [16, 111]);
  }
});

test('CWS-T26 the mapped release README has no missing local links', () => {
  const builder = readText('scripts/package-release.py');
  assert.match(builder, /files\["README\.md"\]\s*=\s*files\.pop\("docs\/RELEASE_README\.md"\)/);
  const readme = readText('docs/RELEASE_README.md');
  assert.ok(readme.includes(manifest.version));
  assert.ok(readme.includes('PRIVACY.md'));
  assert.ok(readme.includes('Load unpacked'));
  for (const [, target] of readme.matchAll(/\]\(([^)]+)\)/g)) {
    if (!target.startsWith('https://')) assert.equal(target, 'LICENSE');
  }
});

test('CWS-T27 active marketing sources avoid outdated releases and absolute claims', () => {
  for (const name of ['marquee.html', 'demo_showcase.html', 'generate_narration.py']) {
    const copy = readText('tools/' + name);
    assert.doesNotMatch(copy, /v3\.0\.[01]|zero (?:lag|latency|background CPU)|instant skip/i, name);
    assert.doesNotMatch(copy, /16[×x][^.\n]*(?:chapters|video ads)|(?:493|495) (?:automated|QA|tests)/i, name);
  }
  assert.doesNotMatch(readText('tools/render_demo_video.js'), /soundtrack_with_narration\.wav/);
});
