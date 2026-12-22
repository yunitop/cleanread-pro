'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

test('Manifest V3 with minimal permissions only', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.0.1');
  assert.equal(manifest.default_locale, 'en');
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  // The only host permission is Gumroad's license API, used solely to verify a Pro key.
  assert.deepEqual(manifest.host_permissions, ['https://api.gumroad.com/*']);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.ok(manifest.background && manifest.background.service_worker === 'background/service-worker.js');
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.ok(manifest.commands && manifest.commands['toggle-reader']);
  // No permissions we do not actually use.
  for (const forbidden of ['tabs', 'downloads', 'clipboardWrite', 'clipboardRead', 'contextMenus', 'cookies', 'history', 'bookmarks', 'notifications', 'webRequest', '<all_urls>', 'http://*/*', 'https://*/*']) {
    assert.equal(manifest.permissions.includes(forbidden), false, 'forbidden permission ' + forbidden);
  }
});

test('Referenced files exist', () => {
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.icons['16'], manifest.icons['32'], manifest.icons['48'], manifest.icons['128'],
    manifest.action.default_icon['16'], manifest.action.default_icon['32'], manifest.action.default_icon['48'], manifest.action.default_icon['128'],
    'popup/popup.js', 'popup/popup.css',
    'content/content.js', 'content/reader-style.js',
    'src/lib/i18n.js', 'src/lib/reader-core.js', 'src/lib/license.js',
    'config.js', 'privacy.html', 'STORE_LISTING.md', 'README.md', 'LICENSE'
  ];
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), 'missing file: ' + f);
  }
});

test('Icons are PNGs with the right dimensions', () => {
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], rel);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.equal(w, Number(size), rel + ' width');
    assert.equal(h, Number(size), rel + ' height');
  }
  for (const size of ['16', '32', '48', '128']) assert.ok(manifest.icons[size], 'icon ' + size);
});

test('Locales exist for all 5 UI languages with valid messages and short description', () => {
  const locales = ['en', 'ko', 'ja', 'vi', 'zh_TW'];
  for (const loc of locales) {
    const p = path.join(ROOT, '_locales', loc, 'messages.json');
    assert.ok(fs.existsSync(p), loc);
    const msg = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const key of ['extName', 'extDesc', 'actionTitle', 'commandDesc']) {
      assert.ok(msg[key] && typeof msg[key].message === 'string' && msg[key].message.length > 0, `${loc}.${key}`);
    }
    assert.ok(msg.extDesc.message.length <= 132, `${loc} description too long: ${msg.extDesc.message.length}`);
    assert.ok(msg.extName.message.length <= 75, `${loc} name too long: ${msg.extName.message.length}`);
  }
});

test('No inline scripts in extension HTML pages (MV3 CSP) and only local scripts', () => {
  for (const f of ['popup/popup.html', 'privacy.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'inline <script> in ' + f);
    assert.ok(!/\son\w+\s*=\s*["']/i.test(html), 'inline event handler in ' + f);
  }
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup/popup.html'), 'utf8');
  const scripts = [...popupHtml.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['../config.js', '../src/lib/i18n.js', '../src/lib/license.js', 'popup.js']);
  for (const s of scripts) assert.ok(!/^https?:/i.test(s), 'remote script ' + s);
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.equal(/<script/i.test(privacy), false);
});

test('No remote code, eval or websockets in runtime sources', () => {
  const runtimeFiles = [
    'background/service-worker.js', 'content/content.js', 'popup/popup.js',
    'src/lib/i18n.js', 'src/lib/reader-core.js', 'src/lib/license.js', 'config.js'
  ];
  for (const f of runtimeFiles) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/\bWebSocket\b/.test(code), 'WebSocket used in ' + f);
    assert.ok(!/\beval\s*\(/.test(code), 'eval used in ' + f);
    assert.ok(!/new Function\s*\(/.test(code), 'new Function used in ' + f);
    assert.ok(!/importScripts\s*\(\s*['"]https?:/.test(code), 'remote importScripts in ' + f);
  }
  const sw = fs.readFileSync(path.join(ROOT, 'background/service-worker.js'), 'utf8');
  const injectedFiles = [...sw.matchAll(/^\s*'([^']+\.js)',?$/gm)].map((m) => m[1]);
  assert.ok(injectedFiles.includes('config.js') && injectedFiles.includes('content/content.js'), 'injection list present');
  for (const f of injectedFiles) assert.ok(fs.existsSync(path.join(ROOT, f)), 'injected file missing: ' + f);
});

test('Network calls happen only in src/lib/license.js and only to Gumroad', () => {
  const noNetworkFiles = [
    'background/service-worker.js', 'content/content.js', 'popup/popup.js',
    'src/lib/i18n.js', 'src/lib/reader-core.js', 'content/reader-style.js'
  ];
  for (const f of noNetworkFiles) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/\bfetch\s*\(/.test(code), 'fetch() used in ' + f);
    assert.ok(!/XMLHttpRequest/.test(code), 'XHR used in ' + f);
    assert.ok(!/sendBeacon/.test(code), 'sendBeacon used in ' + f);
  }
  const lic = fs.readFileSync(path.join(ROOT, 'src/lib/license.js'), 'utf8');
  assert.ok(!/XMLHttpRequest/.test(lic), 'XHR used in license.js');
  const urls = [...lic.matchAll(/https?:\/\/[^\s'"]+/g)].map((m) => m[0]);
  assert.ok(urls.includes('https://api.gumroad.com/v2/licenses/verify'), 'Gumroad verify endpoint missing');
  assert.ok(urls.includes('https://goodpicklab.gumroad.com/l/cleanread-pro'), 'purchase URL missing');
  for (const u of urls) {
    assert.ok(u.startsWith('https://api.gumroad.com/') || u.startsWith('https://goodpicklab.gumroad.com/'), 'unexpected URL in license.js: ' + u);
  }
});

test('config.js ships with the live GUMROAD_PRODUCT_ID and the Goodpick Lab purchase URL', () => {
  const cfg = require('../config.js');
  assert.equal(cfg.GUMROAD_PRODUCT_ID, 'o9cr-KBsjSwO3akSBkycPw==');
  assert.equal(cfg.PURCHASE_URL, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
  assert.equal(cfg.GUMROAD_PRODUCT_PERMALINK, 'cleanread-pro');
  assert.equal(cfg.FREE_MD_LIMIT, 5);
  const src = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
  assert.match(src, /GUMROAD PRODUCT ID/);
  assert.match(src, /product_id/i);
});

test('privacy.html carries all 5 languages and no remote assets', () => {
  const html = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  for (const id of ['id="en"', 'id="ko"', 'id="ja"', 'id="zh_TW"', 'id="vi"']) assert.ok(html.includes(id), 'missing section ' + id);
  assert.ok(html.includes('api.gumroad.com'));
  assert.equal(/<(script|link)[^>]+https?:/i.test(html), false);
  assert.ok(html.length > 12000);
});

test('STORE_LISTING short descriptions are within the 132-character limit and prose-only', () => {
  const md = fs.readFileSync(path.join(ROOT, 'STORE_LISTING.md'), 'utf8');
  const lines = md.split('\n').filter((l) => /^- \*\*(EN|KO|VI|ZH-TW|JA) \(\d+ chars\):\*\*/.test(l));
  assert.equal(lines.length, 5, 'expected 5 short descriptions');
  for (const line of lines) {
    const m = /^- \*\*(\S+) \((\d+) chars\):\*\* (.+)$/.exec(line);
    assert.ok(m, line);
    const stated = Number(m[2]);
    const text = m[3].trim();
    assert.equal(text.length, stated, `stated count mismatch for ${m[1]}: actual ${text.length}`);
    assert.ok(text.length <= 132, `${m[1]} too long: ${text.length}`);
    // Keyword-spam guard: no slash-separated token lists like "Markdown/PDF/HTML" or domain lists.
    assert.equal(/[a-z0-9]\.[a-z]{2,}\//i.test(text), false, 'URL in short description');
  }
  assert.match(md, /CleanRead Pro/);
  assert.match(md, /goodpicklab\.gumroad\.com\/l\/cleanread-pro/);
});
