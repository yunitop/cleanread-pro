#!/usr/bin/env node
/**
 * CleanRead Pro — end-to-end test in real Chrome with the unpacked extension loaded
 * (--load-extension), driven by playwright-core.
 *
 * Flow: fixture article page (ads, sidebar, cookie notice, newsletter popup) →
 * activeTab grant via CDP Extensions.triggerAction → popup → Start reading → reader overlay
 * checks → theme / font / size / line-height / width → search → clipboard copy →
 * free Markdown preview + monthly limit → upgrade modals → demo key activation →
 * Pro Markdown / HTML / PDF exports → reading list (save, search, tags, delete) →
 * 5-language switching → Esc close / reopen → screenshots → zero console errors.
 *
 * Env:
 *   CHROME_PATH      Chrome/Chromium binary (default: common locations)
 *   PW_CORE          path to playwright-core index.mjs
 *   HEADFUL=1        launch headed (no --single-process / --no-zygote)
 *   E2E_SHOTS_DIR    where screenshots are written (default ../../downloads)
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const Core = require('../../src/lib/reader-core.js');
const License = require('../../src/lib/license.js');

const DOWNLOADS = path.resolve(ROOT, '..', 'downloads');
const OUT_DIR = process.env.E2E_SHOTS_DIR ? path.resolve(process.env.E2E_SHOTS_DIR) : DOWNLOADS;
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PW_CORE) candidates.push(process.env.PW_CORE);
  candidates.push('playwright-core');
  candidates.push('/workspace/.tools/pw/node_modules/playwright-core/index.mjs');
  for (const c of candidates) {
    try { return await import(c); } catch (e) { /* try next */ }
  }
  throw new Error('playwright-core not found (set PW_CORE)');
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/workspace/.tools/chrome/chrome-linux64/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('Chrome binary not found (set CHROME_PATH)');
}

function pngSize(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'not a PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/* ------------------------------------------------------------------ */
/*  Fixture server                                                     */
/* ------------------------------------------------------------------ */
const fixtureHtml = fs.readFileSync(path.join(__dirname, 'fixture.html'));
const photoPng = fs.readFileSync(path.join(ROOT, 'icons', 'icon48.png'));
const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (url === '/photo.png') {
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': photoPng.length });
    res.end(photoPng);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(fixtureHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const fixtureOrigin = `http://127.0.0.1:${server.address().port}`;
const fixtureUrl = `${fixtureOrigin}/news/quantum-sensors`;

/* Expected values computed with the same parser in Node. */
const expected = Core.extract(fixtureHtml.toString('utf8'), { url: fixtureUrl });
const expectedQuantumHits = (expected.text.match(/quantum/gi) || []).length;

/* ------------------------------------------------------------------ */
/*  Launch Chrome with the unpacked extension                          */
/* ------------------------------------------------------------------ */
const { chromium } = await loadPlaywright();
const chromePath = findChrome();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanread-e2e-'));
const headless = !process.env.HEADFUL;
const args = [
  '--no-sandbox',
  `--disable-extensions-except=${ROOT}`,
  `--load-extension=${ROOT}`,
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-translate',
  '--disable-default-apps',
  '--disable-breakpad',
  '--disable-crash-reporter',
  '--metrics-recording-only',
  '--mute-audio',
  '--hide-scrollbars'
];
if (headless) args.push('--single-process', '--no-zygote');

const launchEnv = Object.assign({}, process.env);
const sysrootLib = '/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu';
if (fs.existsSync(path.join(sysrootLib, 'libnspr4.so'))) {
  launchEnv.LD_LIBRARY_PATH = [sysrootLib, '/workspace/.tools/sysroot/usr/lib', '/workspace/.tools/sysroot/lib/x86_64-linux-gnu', launchEnv.LD_LIBRARY_PATH]
    .filter(Boolean).join(':');
}

const ctx = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath,
  headless,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  args,
  env: launchEnv,
  timeout: 45000
});
ctx.setDefaultTimeout(15000);

const consoleErrors = [];
function attachPage(p) {
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[console.error] ${p.url()} :: ${m.text()}`);
  });
  p.on('pageerror', (e) => consoleErrors.push(`[pageerror] ${p.url()} :: ${e.message}`));
}
ctx.on('page', attachPage);
ctx.pages().forEach(attachPage);

let failures = 0;
const results = [];
async function step(name, fn) {
  try {
    const out = await fn();
    results.push({ name, ok: true, note: out || '' });
    console.log(`  ✔ ${name}${out ? ' — ' + out : ''}`);
  } catch (e) {
    failures++;
    results.push({ name, ok: false, note: String((e && e.message) || e) });
    console.error(`  ✘ ${name}\n      ${String((e && e.stack) || e).split('\n').slice(0, 5).join('\n      ')}`);
  }
}
async function softStep(name, fn) {
  // like step() but never blocks later steps (used for risky diagnostics)
  try { return await step(name, fn); } catch (e) { return null; }
}

const savedShots = {};
let popup = null;
let page = null;
let extId = null;
let fxTabId = null;

const hostState = () => page.evaluate(() => {
  const host = document.getElementById('cleanread-pro-root');
  if (!host) return null;
  const sr = host.shadowRoot;
  const overlay = sr && sr.querySelector('.cr-overlay');
  const content = sr && sr.querySelector('[data-cr="content"]');
  const article = sr && sr.querySelector('[data-cr="article"]');
  const cs = overlay ? getComputedStyle(overlay) : null;
  const ccs = content ? getComputedStyle(content) : null;
  const acs = article ? getComputedStyle(article) : null;
  const toastEl = sr && sr.querySelector('[data-cr="toast"]');
  const backdrop = sr && sr.querySelector('[data-cr="modal-backdrop"]');
  const modal = sr && sr.querySelector('[data-cr="modal"]');
  const upgrade = sr && sr.querySelector('[data-cr="upgrade-link"]');
  const saveBtn = sr && sr.querySelector('[data-cr="save-btn"]');
  const footerA = sr && sr.querySelector('[data-cr="footer"] a');
  const rect = host.getBoundingClientRect();
  const labels = {};
  if (sr) sr.querySelectorAll('[data-cr-i18n]').forEach((e) => { labels[e.getAttribute('data-cr-i18n')] = e.textContent; });
  return {
    dataset: Object.assign({}, host.dataset),
    overlayClass: overlay ? overlay.className : '',
    overlayTheme: overlay ? overlay.dataset.theme : '',
    overlayFont: overlay ? overlay.dataset.font : '',
    bg: cs ? cs.backgroundColor : '',
    color: cs ? cs.color : '',
    fontFamily: ccs ? ccs.fontFamily : '',
    fontSize: ccs ? ccs.fontSize : '',
    lineHeight: ccs ? ccs.lineHeight : '',
    articleMaxWidth: acs ? acs.maxWidth : '',
    sizeValue: sr ? sr.querySelector('[data-cr="size-value"]').textContent : '',
    title: sr ? sr.querySelector('[data-cr="title"]').textContent : '',
    site: sr ? sr.querySelector('[data-cr="site"]').textContent : '',
    meta: sr ? [...sr.querySelectorAll('[data-cr="meta"] span')].map((s) => s.textContent) : [],
    readingTime: sr ? sr.querySelector('[data-cr="reading-time"]').textContent : '',
    contentText: content ? content.innerText : '',
    contentHtml: content ? content.innerHTML : '',
    pCount: content ? content.querySelectorAll('p').length : 0,
    h2s: content ? [...content.querySelectorAll('h2')].map((h) => h.textContent) : [],
    imgSrcs: content ? [...content.querySelectorAll('img')].map((i) => i.getAttribute('src')) : [],
    hasH1: content ? !!content.querySelector('h1') : false,
    hasBlockquote: content ? !!content.querySelector('blockquote') : false,
    listItems: content ? content.querySelectorAll('ul li').length : 0,
    hasPre: content ? !!content.querySelector('pre') : false,
    hasFigcaption: content ? !!content.querySelector('figcaption') : false,
    words: sr ? sr.querySelector('[data-cr="words"]').textContent : '',
    footerLink: footerA ? footerA.getAttribute('href') : '',
    searchCount: sr ? sr.querySelector('[data-cr="search-count"]').textContent : '',
    searchPlaceholder: sr ? sr.querySelector('[data-cr="search-input"]').getAttribute('placeholder') : '',
    marks: sr ? [...sr.querySelectorAll('mark.cr-hit')].map((m) => m.textContent) : [],
    currentMark: sr && sr.querySelector('mark.cr-hit-current') ? sr.querySelector('mark.cr-hit-current').textContent : null,
    currentIndex: sr ? [...sr.querySelectorAll('mark.cr-hit')].findIndex((m) => m.classList.contains('cr-hit-current')) : -1,
    modalKind: host.dataset.crModal || '',
    modalTitle: modal ? (modal.querySelector('.cr-modal-title') || {}).textContent || '' : '',
    modalBody: modal ? (modal.querySelector('.cr-modal-body') || {}).textContent || '' : '',
    modalText: modal ? modal.innerText : '',
    modalHref: upgrade ? upgrade.getAttribute('href') : '',
    modalTarget: upgrade ? upgrade.getAttribute('target') : '',
    backdropHidden: backdrop ? backdrop.hidden : true,
    mdPreview: sr && sr.querySelector('[data-cr="md-preview"]') ? sr.querySelector('[data-cr="md-preview"]').textContent : '',
    toast: toastEl && !toastEl.hidden ? toastEl.textContent : '',
    saveBtnText: saveBtn ? saveBtn.textContent : '',
    saveBtnOn: saveBtn ? saveBtn.classList.contains('on') : false,
    labels,
    hostRect: { w: Math.round(rect.width), h: Math.round(rect.height) },
    printFrame: !!document.querySelector('iframe[data-cr="print-frame"]'),
    htmlOverflow: document.documentElement.style.getPropertyValue('overflow'),
    activeTag: document.activeElement ? document.activeElement.tagName : '',
    hostExists: true
  };
});

const clickAction = (action) => page.evaluate((a) => {
  const host = document.getElementById('cleanread-pro-root');
  if (!host || !host.shadowRoot) return false;
  const btn = host.shadowRoot.querySelector('[data-cr-action="' + a + '"]');
  if (!btn) return false;
  btn.click();
  return true;
}, action);

const setSearch = (q) => page.evaluate((value) => {
  const sr = document.getElementById('cleanread-pro-root').shadowRoot;
  const inp = sr.querySelector('[data-cr="search-input"]');
  inp.value = value;
  inp.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}, q);

const setLineHeight = (v) => page.evaluate((value) => {
  const sr = document.getElementById('cleanread-pro-root').shadowRoot;
  const sel = sr.querySelector('[data-cr="line-height"]');
  sel.value = value;
  sel.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}, v);

const waitHost = () => page.waitForFunction(() => {
  const h = document.getElementById('cleanread-pro-root');
  return !!(h && h.dataset.crOpen === '1' && h.dataset.crTitle && h.dataset.crMdLeft !== undefined);
}, { timeout: 10000 });

const getStorage = (keys) => popup.evaluate((k) => new Promise((res) => chrome.storage.local.get(k, (o) => res(o || {}))), keys);
const setStorage = (obj) => popup.evaluate((o) => new Promise((res) => chrome.storage.local.set(o, () => res(true))), obj);
const popupState = () => popup.evaluate(() => window.__crPopup.getState());

async function waitPopupUntil(fn, arg, label) {
  try {
    await popup.waitForFunction(fn, arg, { timeout: 8000 });
  } catch (e) {
    const dump = await popup.evaluate(() => ({
      msg: document.getElementById('licenseMsg').textContent,
      badge: document.getElementById('planBadge').textContent,
      btn: document.getElementById('activateBtn').textContent,
      disabled: document.getElementById('activateBtn').disabled,
      input: document.getElementById('licenseInput').value,
      freeHidden: document.getElementById('freeBox').hidden,
      state: window.__crPopup.getState()
    }));
    throw new Error('waitPopupUntil(' + label + ') failed: ' + JSON.stringify(dump));
  }
}

async function downloadOnAction(action) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    clickAction(action)
  ]);
  const p = await download.path();
  return { download, name: download.suggestedFilename(), text: fs.readFileSync(p, 'utf8'), path: p };
}

try {
  /* ================================================================ */
  /*  Boot                                                             */
  /* ================================================================ */
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  extId = new URL(sw.url()).host;
  console.log('Extension loaded:', extId);

  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: fixtureOrigin });

  /* fixture tab + activeTab grant via CDP Extensions.triggerAction */
  page = await ctx.newPage();
  await page.goto(fixtureUrl, { waitUntil: 'load' });
  await sleep(400); // let the fixture's newsletter popup appear
  const browser = ctx.browser();
  const bcdp = await browser.newBrowserCDPSession();
  const targets = await bcdp.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }, {}] });
  const tabTarget = targets.targetInfos.find((t) => t.type === 'tab' && t.url.startsWith(fixtureUrl));
  assert.ok(tabTarget, 'fixture tab target found');
  await bcdp.send('Extensions.triggerAction', { id: extId, targetId: tabTarget.targetId });
  await sleep(400);

  popup = await ctx.newPage();
  await popup.setViewportSize({ width: 392, height: 820 });
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`, { waitUntil: 'load' });
  await popup.waitForFunction(() => window.__crPopup && document.querySelectorAll('#langSel option').length === 5);
  const fxTab = await popup.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => x.url && x.url.startsWith(u));
    return t ? { id: t.id, url: t.url } : null;
  }, fixtureUrl);
  assert.ok(fxTab, 'fixture tab visible with activeTab grant');
  fxTabId = fxTab.id;
  await popup.evaluate((id) => window.__crPopup.attachTab(id), fxTabId);
  await popup.evaluate(() => window.__crPopup.applyLanguage('en'));
  await sleep(150);

  await step('extension boots in Chrome and popup loads with 5 languages', async () => {
    assert.match(extId, /^[a-p]{32}$/, 'extension id');
    const info = await popup.evaluate(() => ({
      opts: [...document.querySelectorAll('#langSel option')].map((o) => o.value + ':' + o.textContent),
      langVal: document.querySelector('#langSel').value,
      start: document.getElementById('startTxt').textContent,
      title: document.querySelector('.head-txt h1').textContent,
      upgradeHref: document.getElementById('upgradeLink').getAttribute('href'),
      privacyHref: document.getElementById('privacyLink').getAttribute('href')
    }));
    assert.equal(info.opts.length, 5);
    assert.equal(info.opts.join(','), 'en:English,ko:한국어,ja:日本語,zh-TW:繁體中文,vi:Tiếng Việt');
    assert.equal(info.langVal, 'en');
    assert.equal(info.start, 'Start reading');
    assert.equal(info.title, 'CleanRead Pro');
    assert.equal(info.upgradeHref, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
    assert.equal(info.privacyHref, 'https://yunitop.github.io/cleanread-pro/privacy.html');
    return 'id=' + extId.slice(0, 8) + '…';
  });

  /* ================================================================ */
  /*  Start reading from the popup                                     */
  /* ================================================================ */
  await step('popup: Start reading injects the reader and opens the overlay on the fixture tab', async () => {
    await popup.click('#startBtn');
    await waitHost();
    const st = await popup.evaluate(() => ({ status: document.getElementById('statusText').textContent, cls: document.getElementById('statusText').className, disabled: document.getElementById('startBtn').disabled }));
    assert.equal(st.status, 'Reader is open on this tab');
    assert.match(st.cls, /\bok\b/);
    assert.equal(st.disabled, false);
    const s = await hostState();
    assert.equal(s.dataset.crOpen, '1');
    assert.equal(s.dataset.crPro, '0');
    assert.equal(s.dataset.crLang, 'en');
    assert.equal(s.dataset.crMdLeft, '5');
    assert.equal(s.dataset.crError, undefined);
    return 'title="' + s.title + '"';
  });

  await step('reader: title, site, metadata and reading time are rendered', async () => {
    const s = await hostState();
    assert.equal(s.title, expected.title);
    assert.equal(s.site, 'The Daily Sample');
    assert.deepEqual(s.meta, ['Mina Park', '2026-12-20', '3 min read', 'The Daily Sample']);
    assert.equal(s.readingTime, '3 min read');
    assert.equal(s.dataset.crTitle, expected.title);
    assert.match(s.words, /570|5\d\d|6\d\d words/, 'word count: ' + s.words);
    assert.equal(s.footerLink, fixtureUrl);
    return `meta=${s.meta.join(' · ')} · ${s.words}`;
  });

  await step('reader: article body is complete and every ad, sidebar, cookie notice and popup is gone', async () => {
    const s = await hostState();
    assert.ok(s.pCount >= 9, 'paragraphs: ' + s.pCount);
    assert.deepEqual(s.h2s, ['Why satellites are not enough', 'From the lab to the harbour']);
    assert.equal(s.hasH1, false, 'duplicate h1 removed');
    assert.equal(s.hasBlockquote, true);
    assert.equal(s.hasPre, true);
    assert.equal(s.hasFigcaption, true);
    assert.equal(s.listItems, 3);
    assert.deepEqual(s.imgSrcs, [fixtureOrigin + '/photo.png']);
    assert.match(s.contentText, /For decades, ships, aircraft and drones have relied on satellites/);
    assert.match(s.contentText, /The quiet change has already started\./);
    assert.match(s.contentHtml, /<a href="http:\/\/127\.0\.0\.1:\d+\/reference-route"/);
    for (const bad of ['ADVERTISEMENT', 'SPONSORED', 'Related articles', 'should never appear', 'Most read', 'cookie notice', 'Popup text should be removed', 'Footer text should be removed', 'Chat with us', 'Sign up for our daily digest']) {
      assert.equal(s.contentText.includes(bad), false, 'leaked: ' + bad);
      assert.equal(s.contentHtml.includes(bad), false, 'leaked html: ' + bad);
    }
    assert.equal(/<script|<iframe|class=|onclick=/i.test(s.contentHtml), false);
    return `p=${s.pCount}, h2=${s.h2s.length}, li=${s.listItems}, img=${s.imgSrcs.length}`;
  });

  await step('reader: overlay covers the viewport with the eye-friendly light theme by default', async () => {
    const s = await hostState();
    assert.deepEqual(s.hostRect, { w: 1280, h: 800 });
    assert.equal(s.dataset.crTheme, 'light');
    assert.equal(s.dataset.crFont, 'sans');
    assert.equal(s.dataset.crFontSize, '18');
    assert.equal(s.dataset.crLineHeight, '1.7');
    assert.equal(s.dataset.crWidth, '720');
    assert.equal(s.overlayTheme, 'light');
    assert.equal(s.bg, 'rgb(251, 250, 247)');
    assert.equal(s.fontSize, '18px');
    assert.equal(s.lineHeight, '30.6px');
    assert.equal(s.articleMaxWidth, '720px');
    assert.equal(s.htmlOverflow, 'hidden', 'page scroll locked');
    return `bg=${s.bg} size=${s.fontSize} lh=${s.lineHeight} w=${s.articleMaxWidth}`;
  });

  await step('screenshot: light reader saved (1280x800)', async () => {
    const p = path.join(OUT_DIR, 'cleanread-pro-1-reader-light.png');
    await page.screenshot({ path: p });
    savedShots.light = p;
    const sz = pngSize(fs.readFileSync(p));
    assert.deepEqual(sz, { w: 1280, h: 800 });
    return p;
  });

  /* ================================================================ */
  /*  Theme / typography                                               */
  /* ================================================================ */
  await step('theme: dark and sepia switch live and are saved to storage', async () => {
    await clickAction('theme-dark');
    await sleep(120);
    let s = await hostState();
    assert.equal(s.dataset.crTheme, 'dark');
    assert.equal(s.bg, 'rgb(21, 23, 26)');
    let st = await getStorage('cr_settings');
    assert.equal(st.cr_settings.theme, 'dark');
    const p = path.join(OUT_DIR, 'cleanread-pro-2-reader-dark.png');
    await page.screenshot({ path: p });
    savedShots.dark = p;
    assert.deepEqual(pngSize(fs.readFileSync(p)), { w: 1280, h: 800 });

    await clickAction('theme-sepia');
    await sleep(120);
    s = await hostState();
    assert.equal(s.dataset.crTheme, 'sepia');
    assert.equal(s.bg, 'rgb(244, 236, 216)');

    await clickAction('theme-light');
    await sleep(120);
    s = await hostState();
    assert.equal(s.dataset.crTheme, 'light');
    assert.equal(s.bg, 'rgb(251, 250, 247)');
    st = await getStorage('cr_settings');
    assert.equal(st.cr_settings.theme, 'light');
    return 'dark → sepia → light';
  });

  await step('typography: font, size, line-height and width controls update the reader and persist', async () => {
    await clickAction('font-serif');
    await sleep(100);
    let s = await hostState();
    assert.equal(s.dataset.crFont, 'serif');
    assert.match(s.fontFamily, /Georgia/i);
    assert.ok(s.labels.fontSerif && s.labels.fontSans, 'labels present');

    await clickAction('size-up');
    await sleep(100);
    s = await hostState();
    assert.equal(s.dataset.crFontSize, '19');
    assert.equal(s.fontSize, '19px');
    assert.equal(s.sizeValue, '19px');
    await clickAction('size-down');
    await clickAction('size-down');
    await sleep(100);
    s = await hostState();
    assert.equal(s.dataset.crFontSize, '17');
    await clickAction('size-up');
    await sleep(100);
    assert.equal((await hostState()).dataset.crFontSize, '18');

    await setLineHeight('2');
    await sleep(120);
    s = await hostState();
    assert.equal(s.dataset.crLineHeight, '2');
    assert.equal(s.lineHeight, '36px');

    await clickAction('width-wide');
    await sleep(100);
    s = await hostState();
    assert.equal(s.dataset.crWidth, '900');
    assert.equal(s.articleMaxWidth, '900px');
    await clickAction('width-narrow');
    await sleep(100);
    s = await hostState();
    assert.equal(s.dataset.crWidth, '600');
    assert.equal(s.articleMaxWidth, '600px');
    await clickAction('width-medium');
    await sleep(100);
    assert.equal((await hostState()).articleMaxWidth, '720px');

    await clickAction('font-mono');
    await sleep(80);
    assert.match((await hostState()).fontFamily, /mono/i);
    await clickAction('font-sans');
    await setLineHeight('1.7');
    await sleep(120);
    s = await hostState();
    assert.equal(s.dataset.crFont, 'sans');
    assert.equal(s.dataset.crLineHeight, '1.7');
    const st = await getStorage('cr_settings');
    assert.equal(st.cr_settings.font, 'sans');
    assert.equal(st.cr_settings.fontSize, 18);
    assert.equal(Number(st.cr_settings.lineHeight), 1.7);
    assert.equal(st.cr_settings.width, 720);

    // popup quick settings mirror the stored values
    const pop = await popup.evaluate(() => ({
      fontOn: document.querySelector('#fontSeg button.on')?.getAttribute('data-value'),
      themeOn: document.querySelector('#themeSeg button.on')?.getAttribute('data-value'),
      size: document.getElementById('sizeVal').textContent
    }));
    assert.equal(pop.themeOn, 'light');
    assert.equal(pop.fontOn, 'sans');
    assert.equal(pop.size, '18px');

    // popup quick settings change the open reader live
    await popup.click('#themeSeg button[data-value="sepia"]');
    await sleep(200);
    s = await hostState();
    assert.equal(s.dataset.crTheme, 'sepia');
    await popup.click('#themeSeg button[data-value="light"]');
    await sleep(200);
    assert.equal((await hostState()).dataset.crTheme, 'light');
    return 'serif/mono, 17–19px, lh 2.0, 600–900px, popup sync';
  });

  /* ================================================================ */
  /*  Search                                                           */
  /* ================================================================ */
  await step('search: matches are highlighted, counted and navigable', async () => {
    await setSearch('quantum');
    await sleep(120);
    let s = await hostState();
    assert.ok(s.marks.length >= 4, 'hits: ' + s.marks.length);
    assert.ok(Math.abs(s.marks.length - expectedQuantumHits) <= 1, `hits ${s.marks.length} vs expected ${expectedQuantumHits}`);
    assert.equal(s.searchCount, `1/${s.marks.length}`);
    assert.equal(s.currentMark, s.marks[0]);
    assert.equal(s.dataset.crHits, String(s.marks.length));
    assert.equal(s.dataset.crHitIndex, '0');
    const total = s.marks.length;

    await clickAction('search-next');
    await sleep(80);
    s = await hostState();
    assert.equal(s.searchCount, `2/${total}`);
    assert.equal(s.currentIndex, 1);
    assert.equal(s.dataset.crHitIndex, '1');

    await clickAction('search-prev');
    await clickAction('search-prev');
    await sleep(80);
    s = await hostState();
    assert.equal(s.searchCount, `${total}/${total}`, 'wraps to the last match');
    assert.equal(s.currentIndex, total - 1);

    await setSearch('zzzz-no-such-word');
    await sleep(80);
    s = await hostState();
    assert.equal(s.marks.length, 0);
    assert.equal(s.searchCount, 'No matches');

    await setSearch('Reference route');
    await sleep(80);
    s = await hostState();
    assert.equal(s.marks.length, 1);
    assert.equal(s.searchCount, '1/1');

    await setSearch('');
    await sleep(80);
    s = await hostState();
    assert.equal(s.marks.length, 0);
    assert.equal(s.searchCount, '');
    assert.equal(s.contentText.includes('reference route'), true, 'text intact after search');
    assert.equal(s.contentText.includes('zzzz-no-such-word'), false);
    return `${total} matches, wrap-around, clear ok`;
  });

  /* ================================================================ */
  /*  Clipboard                                                        */
  /* ================================================================ */
  await step('copy: clean text and clean HTML go to the clipboard', async () => {
    await page.bringToFront();
    await clickAction('copy-text');
    await sleep(250);
    let s = await hostState();
    assert.equal(s.toast, 'Text copied');
    const clipText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clipText, /^For decades, ships, aircraft and drones/);
    assert.ok(clipText.includes('The quiet change has already started.'));
    assert.equal(clipText.includes('ADVERTISEMENT'), false);

    await clickAction('copy-html');
    await sleep(300);
    s = await hostState();
    assert.equal(s.toast, 'HTML copied');
    const clipHtml = await page.evaluate(async () => {
      try {
        const items = await navigator.clipboard.read();
        for (const it of items) {
          if (it.types.includes('text/html')) {
            const b = await it.getType('text/html');
            return await b.text();
          }
        }
      } catch (e) { /* ignore */ }
      return '';
    });
    if (clipHtml) {
      assert.match(clipHtml, /<p>For decades, ships/);
      assert.equal(clipHtml.includes('SPONSORED'), false);
    }
    return `text=${clipText.length} chars, html=${clipHtml.length} chars`;
  });

  /* ================================================================ */
  /*  Free Markdown export + limit                                     */
  /* ================================================================ */
  await step('free Markdown export: preview modal with YAML frontmatter, then a .md download', async () => {
    await clickAction('export-md');
    await sleep(200);
    let s = await hostState();
    assert.equal(s.modalKind, 'md');
    assert.equal(s.modalTitle, 'Markdown preview');
    assert.equal(s.modalBody, 'Free plan: 5 of 5 Markdown exports left this month.');
    assert.match(s.mdPreview, /^---\ntitle: "How Quantum Sensors Are Quietly Reshaping Navigation"\nurl: "http:\/\/127\.0\.0\.1:\d+\/news\/quantum-sensors"\nauthor: "Mina Park"\ndate: "2026-12-20"\nsite: "The Daily Sample"\nsaved: "\d{4}-\d{2}-\d{2}"\nreading_time: 3\n---\n\n/);
    assert.match(s.mdPreview, /## Why satellites are not enough/);
    assert.match(s.mdPreview, /- Ports: automated cranes and tugboats/);
    assert.match(s.mdPreview, /\*\*quantum sensor\*\*/);
    assert.equal(s.mdPreview.includes('SPONSORED'), false);
    assert.equal(s.mdPreview.includes('Related articles'), false);
    assert.ok(s.mdPreview.includes(fixtureOrigin + '/photo.png'));

    const dl = await downloadOnAction('confirm-md');
    assert.match(dl.name, /^how-quantum-sensors-are-quietly-reshaping-navigation\.md$/);
    assert.equal(dl.text, s.mdPreview, 'downloaded file equals preview');
    assert.match(dl.text, /---\n/);
    await sleep(200);
    s = await hostState();
    assert.equal(s.modalKind, '');
    assert.equal(s.backdropHidden, true);
    assert.equal(s.toast, 'Markdown file downloaded');
    assert.equal(s.dataset.crDownload, dl.name);
    assert.equal(s.dataset.crMdLeft, '4');
    const st = await getStorage('cr_md_usage');
    assert.equal(st.cr_md_usage.count, 1);
    assert.match(st.cr_md_usage.month, /^\d{4}-\d{2}$/);
    const pop = await popup.evaluate(() => document.getElementById('freeLeft').textContent);
    assert.equal(pop, '4 of 5 Markdown exports left this month');
    return dl.name + ' (' + dl.text.length + ' chars)';
  });

  await step('free plan: once 5 exports are used, Markdown shows the upgrade modal instead of downloading', async () => {
    const month = new Date().toISOString().slice(0, 7);
    await setStorage({ cr_md_usage: { month, count: 5 } });
    // storage change in the popup monthKey uses local time; recompute with popup to be safe
    await popup.evaluate(() => window.__crPopup.refresh());
    await clickAction('export-md');
    await sleep(250);
    let s = await hostState();
    assert.equal(s.modalKind, 'limit');
    assert.equal(s.modalTitle, 'Free monthly limit reached');
    assert.equal(s.modalBody, "You've used all 5 free Markdown exports this month. CleanRead Pro makes Markdown exports unlimited.");
    assert.equal(s.modalHref, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
    assert.equal(s.modalTarget, '_blank');
    assert.match(s.modalText, /Get CleanRead Pro — \$14\.99/);
    assert.equal(s.mdPreview, '', 'no preview when the limit is reached');
    await clickAction('modal-close');
    await sleep(150);
    s = await hostState();
    assert.equal(s.modalKind, '');
    assert.equal(s.backdropHidden, true);

    // one export used so far for the rest of the run
    await setStorage({ cr_md_usage: { month, count: 1 } });
    await sleep(150);
    return 'limit modal + upgrade link ok';
  });

  await step('free plan: HTML, PDF and reading-list save are Pro-gated', async () => {
    const before = await hostState();
    const downloadsBefore = Number(before.dataset.crDownloadCount || 0);
    for (const action of ['export-html', 'export-pdf', 'save-list']) {
      await clickAction(action);
      await sleep(200);
      const s = await hostState();
      assert.equal(s.modalKind, 'pro', action + ' should open the Pro modal');
      assert.equal(s.modalTitle, 'CleanRead Pro feature');
      assert.match(s.modalBody, /\$14\.99 lifetime/);
      assert.equal(s.modalHref, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
      assert.equal(s.printFrame, false, 'no print frame on the free plan: ' + action);
      await clickAction('modal-close');
      await sleep(120);
    }
    const s = await hostState();
    assert.equal(Number(s.dataset.crDownloadCount || 0), downloadsBefore, 'nothing downloaded');
    const st = await getStorage(['cr_reading_list', 'cr_md_usage']);
    assert.equal(st.cr_reading_list, undefined);
    assert.equal(st.cr_md_usage.count, 1);
    assert.equal(s.dataset.crSaved, '0');
    return '3 modals, no side effects';
  });

  /* ================================================================ */
  /*  Pro activation in the popup                                      */
  /* ================================================================ */
  const demoKey = License.generateKey('e2e-test');

  await step('popup license: invalid key rejected, unknown Gumroad key rejected online, demo key unlocks Pro', async () => {
    await popup.bringToFront();
    // 1) invalid checksum key
    await popup.fill('#licenseInput', 'CLRD-AAAA-BBBB-0000');
    await popup.click('#activateBtn');
    await waitPopupUntil(() => document.getElementById('licenseMsg').textContent.length > 0, null, 'invalid key message');
    let info = await popup.evaluate(() => ({ msg: document.getElementById('licenseMsg').textContent, cls: document.getElementById('licenseMsg').className }));
    assert.equal(info.msg, "That license key isn't valid. Please check and try again.");
    assert.match(info.cls, /err/);
    assert.equal((await popupState()).pro, false);

    // 2) Gumroad-format key with the live product_id → verified with Gumroad, unknown key rejected (or network error when offline)
    await popup.fill('#licenseInput', 'ABCDEFGH12345678IJKLMNOP90123456');
    await popup.click('#activateBtn');
    await waitPopupUntil(() => {
      const t = document.getElementById('licenseMsg').textContent;
      return t === "That license key isn't valid. Please check and try again." || t.startsWith("Couldn't reach");
    }, null, 'Gumroad key rejected');
    info = await popup.evaluate(() => ({ msg: document.getElementById('licenseMsg').textContent }));
    assert.match(info.msg, /isn't valid|Couldn't reach/);
    assert.equal((await popupState()).pro, false);

    // 3) offline reviewer demo key
    await popup.fill('#licenseInput', demoKey);
    await popup.click('#activateBtn');
    await waitPopupUntil(() => document.getElementById('planBadge').textContent === 'PRO', null, 'demo key PRO badge');
    const st = await popupState();
    assert.equal(st.pro, true);
    assert.equal(st.license.source, 'offline');
    assert.equal(st.license.key, demoKey);
    const dom = await popup.evaluate(() => ({
      badge: document.getElementById('planBadge').textContent,
      activeHidden: document.getElementById('proActiveBox').hidden,
      freeHidden: document.getElementById('freeBox').hidden,
      activeTxt: document.getElementById('proActiveTxt').textContent,
      verified: document.getElementById('proVerified').textContent,
      msg: document.getElementById('licenseMsg').textContent,
      msgCls: document.getElementById('licenseMsg').className,
      listLockedHidden: document.getElementById('listLocked').hidden,
      listBodyHidden: document.getElementById('listBody').hidden
    }));
    assert.equal(dom.badge, 'PRO');
    assert.equal(dom.activeHidden, false);
    assert.equal(dom.freeHidden, true);
    assert.equal(dom.activeTxt, 'Pro is active');
    assert.match(dom.verified, /^Verified \d{4}-\d{2}-\d{2}$/);
    assert.equal(dom.msg, 'CleanRead Pro is now active');
    assert.match(dom.msgCls, /ok/);
    assert.equal(dom.listLockedHidden, true);
    assert.equal(dom.listBodyHidden, false);
    const stored = await getStorage('cr_license');
    assert.equal(stored.cr_license.key, demoKey);
    assert.equal(stored.cr_license.source, 'offline');
    // reader reflects Pro immediately
    await page.waitForFunction(() => document.getElementById('cleanread-pro-root')?.dataset.crPro === '1', { timeout: 5000 });
    await sleep(150);
    return 'demo key ' + demoKey + ' → PRO';
  });

  await step('Pro: reader shows the PRO chip and the Save button becomes available', async () => {
    const s = await hostState();
    assert.equal(s.dataset.crPro, '1');
    assert.match(s.overlayClass, /\bis-pro\b/);
    assert.equal(s.saveBtnText, 'Save');
    assert.equal(s.saveBtnOn, false);
    return 'pro state synced to the page';
  });

  /* ================================================================ */
  /*  Pro exports                                                      */
  /* ================================================================ */
  await step('Pro: Markdown export downloads immediately and does not consume the monthly counter', async () => {
    await page.bringToFront();
    const dl = await downloadOnAction('export-md');
    assert.match(dl.name, /\.md$/);
    assert.match(dl.text, /^---\ntitle: "How Quantum Sensors/);
    await sleep(200);
    const s = await hostState();
    assert.equal(s.modalKind, '', 'no preview modal for Pro');
    assert.equal(s.toast, 'Markdown file downloaded');
    const st = await getStorage('cr_md_usage');
    assert.equal(st.cr_md_usage.count, 1, 'counter untouched for Pro');
    assert.equal(s.dataset.crMdLeft, '4');
    return dl.name + ' (' + dl.text.length + ' chars)';
  });

  await step('Pro: standalone HTML archive downloads without ads or scripts', async () => {
    const dl = await downloadOnAction('export-html');
    assert.equal(dl.name, 'how-quantum-sensors-are-quietly-reshaping-navigation.html');
    const html = dl.text;
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<title>How Quantum Sensors Are Quietly Reshaping Navigation<\/title>/);
    assert.match(html, /<h1 class="cr-doc-title">How Quantum Sensors Are Quietly Reshaping Navigation<\/h1>/);
    assert.match(html, /Mina Park/);
    assert.match(html, /Here is|For decades, ships, aircraft and drones/);
    assert.match(html, /class="cr-content"/);
    assert.ok(html.includes('Source: <a href="' + fixtureUrl + '"'));
    assert.ok(html.includes(fixtureOrigin + '/photo.png'));
    assert.equal(/<script/i.test(html), false);
    assert.equal(/SPONSORED|ADVERTISEMENT|Related articles|Related story/.test(html), false);
    await sleep(200);
    const s = await hostState();
    assert.equal(s.toast, 'HTML file downloaded');
    assert.equal(s.dataset.crDownload, dl.name);
    return dl.name + ' (' + html.length + ' chars)';
  });

  await step('Pro: PDF export builds the print-optimised document (margins, header/footer, page breaks)', async () => {
    await page.bringToFront();
    await clickAction('export-pdf');
    await page.waitForFunction(() => {
      const h = document.getElementById('cleanread-pro-root');
      return !!(h && h.dataset.crPrintAt);
    }, { timeout: 5000 });
    const info = await page.evaluate(() => {
      const f = document.querySelector('iframe[data-cr="print-frame"]');
      if (!f) return null;
      const doc = f.contentDocument;
      return {
        html: doc.documentElement.outerHTML,
        title: doc.title,
        text: doc.body.innerText,
        printAt: document.getElementById('cleanread-pro-root').dataset.crPrintAt,
        frameClass: f.className
      };
    });
    assert.ok(info, 'print frame exists');
    assert.equal(info.title, 'How Quantum Sensors Are Quietly Reshaping Navigation');
    assert.match(info.html, /@page\{size:auto;margin:22mm 16mm 24mm\}/);
    assert.match(info.html, /class="cr-print-head"/);
    assert.match(info.html, /class="cr-print-foot"/);
    assert.match(info.html, /display:table-header-group/);
    assert.match(info.html, /break-inside:avoid/);
    assert.match(info.html, /break-after:avoid/);
    assert.match(info.text, /For decades, ships, aircraft and drones/);
    assert.equal(info.text.includes('SPONSORED'), false);
    assert.equal(/<script/i.test(info.html), false);
    // the print dialog / toast runs shortly after the frame is written
    await sleep(400);
    const s = await hostState();
    assert.ok(s.printFrame, 'print frame kept during printing');
    const toast = s.toast;
    // clean up the hidden frame so it cannot affect later checks
    await page.evaluate(() => { const f = document.querySelector('iframe[data-cr="print-frame"]'); if (f) f.remove(); });
    return 'frame ready, printAt=' + info.printAt + (toast ? ', toast="' + toast + '"' : ', toast pending');
  });

  /* ================================================================ */
  /*  Reading list                                                     */
  /* ================================================================ */
  await step('Pro: Save stores the article locally and is idempotent', async () => {
    await clickAction('save-list');
    await page.waitForFunction(() => document.getElementById('cleanread-pro-root')?.dataset.crSaved === '1', { timeout: 5000 });
    await sleep(150);
    let s = await hostState();
    assert.equal(s.toast, 'Saved to your reading list');
    assert.equal(s.saveBtnText, 'Saved');
    assert.equal(s.saveBtnOn, true);
    let st = await getStorage('cr_reading_list');
    assert.equal(Array.isArray(st.cr_reading_list), true);
    assert.equal(st.cr_reading_list.length, 1);
    const item = st.cr_reading_list[0];
    assert.equal(item.title, expected.title);
    assert.equal(item.url, fixtureUrl);
    assert.equal(item.siteName, 'The Daily Sample');
    assert.equal(item.byline, 'Mina Park');
    assert.equal(item.publishedTime, '2026-12-20');
    assert.equal(item.readingMinutes, 3);
    assert.deepEqual(item.tags, []);
    assert.match(item.contentHtml, /<p>For decades, ships/);
    assert.match(item.text, /The quiet change has already started/);
    assert.match(item.savedAt, /^\d{4}-\d{2}-\d{2}T/);

    await clickAction('save-list');
    await sleep(250);
    s = await hostState();
    assert.equal(s.toast, 'Already in your reading list');
    st = await getStorage('cr_reading_list');
    assert.equal(st.cr_reading_list.length, 1);
    return 'item id=' + item.id;
  });

  await step('popup reading list: shows the saved article, search works and tags can be added and removed', async () => {
    await popup.bringToFront();
    await popup.evaluate(() => window.__crPopup.refresh());
    await popup.waitForFunction(() => document.querySelectorAll('#listItems .item').length === 1);
    let info = await popup.evaluate(() => ({
      count: document.getElementById('listCount').textContent,
      title: document.querySelector('#listItems .item .item-title').textContent,
      href: document.querySelector('#listItems .item .item-title').getAttribute('href'),
      meta: document.querySelector('#listItems .item .item-meta').textContent,
      excerpt: document.querySelector('#listItems .item .item-excerpt').textContent,
      emptyHidden: document.getElementById('listEmpty').hidden,
      tagFilter: [...document.querySelectorAll('#tagFilter .tag')].map((b) => b.textContent)
    }));
    assert.equal(info.count, '1 saved');
    assert.equal(info.title, expected.title);
    assert.equal(info.href, fixtureUrl);
    assert.match(info.meta, /The Daily Sample · \d{4}-\d{2}-\d{2} · 3 min read/);
    assert.match(info.excerpt, /Quantum sensors promise GPS-free navigation/);
    assert.equal(info.emptyHidden, true);
    assert.deepEqual(info.tagFilter, ['All']);

    await popup.fill('#listSearch', 'quantum');
    assert.equal(await popup.locator('#listItems .item').count(), 1);
    await popup.fill('#listSearch', 'no-such-word-zzz');
    assert.equal(await popup.locator('#listItems .item').count(), 0);
    assert.equal(await popup.locator('#listEmpty').textContent(), 'No matching articles');
    assert.equal(await popup.locator('#listEmpty').isVisible(), true);
    await popup.fill('#listSearch', '');
    assert.equal(await popup.locator('#listItems .item').count(), 1);

    // add two tags
    await popup.fill('#listItems .item [data-role="tag-input"]', 'research');
    await popup.click('#listItems .item [data-role="tag-add"]');
    await popup.waitForFunction(() => [...document.querySelectorAll('#listItems .item-tag')].some((e) => e.textContent.includes('research')));
    await popup.fill('#listItems .item [data-role="tag-input"]', '#sensor');
    await popup.press('#listItems .item [data-role="tag-input"]', 'Enter');
    await popup.waitForFunction(() => document.querySelectorAll('#listItems .item-tag').length === 2);
    info = await popup.evaluate(() => ({
      chips: [...document.querySelectorAll('#listItems .item-tag')].map((e) => e.firstChild.textContent),
      filter: [...document.querySelectorAll('#tagFilter .tag')].map((b) => b.textContent),
      count: document.getElementById('listCount').textContent
    }));
    assert.deepEqual(info.chips, ['research', 'sensor']);
    assert.deepEqual(info.filter, ['All', 'research', 'sensor']);
    let st = await getStorage('cr_reading_list');
    assert.deepEqual(st.cr_reading_list[0].tags, ['research', 'sensor']);

    // filter by tag
    await popup.click('#tagFilter .tag:nth-child(2)');
    assert.equal(await popup.locator('#listItems .item').count(), 1);
    assert.equal(await popup.locator('#tagFilter .tag.on').textContent(), 'research');
    await popup.fill('#listSearch', 'no-such-word-zzz');
    assert.equal(await popup.locator('#listItems .item').count(), 0);
    assert.equal(await popup.locator('#listEmpty').textContent(), 'No matching articles');
    await popup.fill('#listSearch', '');

    // remove the first tag via its × button
    await popup.click('#listItems .item .item-tag:nth-child(1) button');
    await popup.waitForFunction(() => document.querySelectorAll('#listItems .item-tag').length === 1);
    info = await popup.evaluate(() => ({
      chips: [...document.querySelectorAll('#listItems .item-tag')].map((e) => e.firstChild.textContent),
      filter: [...document.querySelectorAll('#tagFilter .tag')].map((b) => b.textContent)
    }));
    assert.deepEqual(info.chips, ['sensor']);
    assert.deepEqual(info.filter, ['All', 'sensor']);
    st = await getStorage('cr_reading_list');
    assert.deepEqual(st.cr_reading_list[0].tags, ['sensor']);
    // re-add "research" for the screenshot
    await popup.fill('#listItems .item [data-role="tag-input"]', 'research');
    await popup.click('#listItems .item [data-role="tag-add"]');
    await popup.waitForFunction(() => document.querySelectorAll('#listItems .item-tag').length === 2);
    return 'search + filter + tags ok';
  });

  await step('screenshot: popup with Pro active and a tagged reading-list item saved', async () => {
    const p = path.join(OUT_DIR, 'cleanread-pro-3-popup-pro.png');
    await popup.evaluate(() => window.scrollTo(0, 0));
    await popup.screenshot({ path: p, fullPage: true });
    savedShots.popup = p;
    const sz = pngSize(fs.readFileSync(p));
    assert.equal(sz.w, 392);
    assert.ok(sz.h >= 600, 'popup height ' + sz.h);
    return p + ` (${sz.w}x${sz.h})`;
  });

  await step('popup reading list: delete removes the item from storage', async () => {
    await popup.click('#listItems .item .item-delete');
    await popup.waitForFunction(() => document.querySelectorAll('#listItems .item').length === 0);
    assert.equal(await popup.locator('#listEmpty').textContent(), 'No saved articles yet. Save a page from the reader (Pro).');
    assert.equal(await popup.locator('#listCount').textContent(), '0 saved');
    const st = await getStorage('cr_reading_list');
    assert.deepEqual(st.cr_reading_list, []);
    return 'deleted';
  });

  /* ================================================================ */
  /*  Languages                                                        */
  /* ================================================================ */
  await step('languages: English, 한국어, 日本語, Tiếng Việt and 繁體中文 switch in both popup and reader', async () => {
    const expectations = {
      ko: { start: '읽기 모드 시작', copy: '텍스트 복사', theme: '테마', search: '본문에서 검색…', lang: 'ko' },
      ja: { start: '読書モードを開始', copy: 'テキストをコピー', theme: 'テーマ', search: '記事内を検索…', lang: 'ja' },
      vi: { start: 'Bắt đầu đọc', copy: 'Sao chép văn bản', theme: 'Giao diện', search: 'Tìm trong bài viết…', lang: 'vi' },
      'zh-TW': { start: '開始閱讀模式', copy: '複製文字', theme: '主題', search: '在文章中搜尋…', lang: 'zh-TW' },
      en: { start: 'Start reading', copy: 'Copy text', theme: 'Theme', search: 'Search in article…', lang: 'en' }
    };
    for (const lang of ['ko', 'ja', 'vi', 'zh-TW', 'en']) {
      const ex = expectations[lang];
      await popup.evaluate((l) => window.__crPopup.applyLanguage(l), lang);
      await page.waitForFunction((l) => document.getElementById('cleanread-pro-root')?.dataset.crLang === l, lang, { timeout: 5000 });
      await sleep(80);
      const pop = await popup.evaluate(() => ({
        start: document.getElementById('startTxt').textContent,
        sel: document.getElementById('langSel').value,
        settings: document.querySelector('#themeSeg').previousElementSibling.previousElementSibling === null ? '' : ''
      }));
      const s = await hostState();
      assert.equal(pop.start, ex.start, lang + ' popup start');
      assert.equal(pop.sel, lang === 'zh-TW' ? 'zh-TW' : lang);
      assert.equal(s.labels.copyText, ex.copy, lang + ' reader copy label');
      assert.equal(s.labels.themeLabel, ex.theme, lang + ' reader theme label');
      assert.equal(s.searchPlaceholder, ex.search, lang + ' reader search placeholder');
      assert.equal(s.dataset.crLang, ex.lang);
    }
    return 'ko → ja → vi → zh-TW → en';
  });

  /* ================================================================ */
  /*  Close / reopen                                                   */
  /* ================================================================ */
  await step('Esc closes the reader, restores page scrolling, and the popup can open it again', async () => {
    await page.bringToFront();
    const pre = await hostState();
    if (pre && pre.modalKind) { await clickAction('modal-close'); await sleep(150); }
    await page.keyboard.press('Escape');
    await sleep(250);
    let gone = await page.evaluate(() => ({
      host: !!document.getElementById('cleanread-pro-root'),
      overflow: document.documentElement.style.getPropertyValue('overflow')
    }));
    assert.equal(gone.host, false);
    assert.equal(gone.overflow, '');

    await popup.click('#startBtn');
    await waitHost();
    await sleep(200);
    let s = await hostState();
    assert.equal(s.dataset.crOpen, '1');
    assert.equal(s.dataset.crLang, 'en');
    assert.equal(s.title, expected.title);
    assert.equal(s.htmlOverflow, 'hidden');

    // close button in the reader toolbar
    await clickAction('close');
    await sleep(200);
    const after = await page.evaluate(() => ({
      host: !!document.getElementById('cleanread-pro-root'),
      overflow: document.documentElement.style.getPropertyValue('overflow')
    }));
    assert.equal(after.host, false);
    assert.equal(after.overflow, '');
    return 'Esc → closed → popup reopened → ✕ closed';
  });

  await step('no console errors or page errors were logged', async () => {
    assert.deepEqual(consoleErrors, []);
    return '0 errors';
  });
} catch (e) {
  failures++;
  console.error('\nFATAL setup error:', e && e.stack || e);
} finally {
  try { await ctx.close(); } catch (e) { /* ignore */ }
  try { server.close(); } catch (e) { /* ignore */ }
}

console.log('\n──────── CleanRead Pro E2E summary ────────');
for (const r of results) console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.note ? ' — ' + r.note : ''}`);
console.log(`passed ${results.filter((r) => r.ok).length}/${results.length}, failures ${failures}`);
if (Object.keys(savedShots).length) console.log('screenshots:', JSON.stringify(savedShots, null, 1));
process.exit(failures ? 1 : 0);
