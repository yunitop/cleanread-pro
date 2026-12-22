'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const I18n = require('../src/lib/i18n.js');
const ROOT = path.join(__dirname, '..');

const EN_KEYS = Object.keys(I18n.MESSAGES.en);

test('all 5 languages exist and expose identical key sets', () => {
  assert.deepEqual([...I18n.LANGS].sort(), ['en', 'ja', 'ko', 'vi', 'zh-TW']);
  for (const lang of I18n.LANGS) {
    assert.ok(I18n.MESSAGES[lang], 'missing language ' + lang);
    const keys = Object.keys(I18n.MESSAGES[lang]).sort();
    assert.deepEqual(keys, [...EN_KEYS].sort(), 'key mismatch in ' + lang);
  }
});

test('no empty translations and placeholder variables match English', () => {
  const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const lang of I18n.LANGS) {
    for (const key of EN_KEYS) {
      const val = I18n.MESSAGES[lang][key];
      assert.equal(typeof val, 'string', `${lang}.${key} type`);
      assert.ok(val.trim().length > 0, `${lang}.${key} empty`);
      assert.equal(ph(val), ph(I18n.MESSAGES.en[key]), `placeholder mismatch ${lang}.${key}`);
    }
  }
});

test('every non-English language is actually translated', () => {
  const same = (lang) => EN_KEYS.filter((k) => I18n.MESSAGES[lang][k] === I18n.MESSAGES.en[k]);
  for (const lang of I18n.LANGS) {
    if (lang === 'en') continue;
    const identical = same(lang);
    assert.ok(identical.length <= 14, `${lang} has too many untranslated values: ${identical.join(', ')}`);
    for (const key of ['tagline', 'startReading', 'themeLabel', 'copyText', 'readingListTitle', 'errNoArticle']) {
      assert.notEqual(I18n.MESSAGES[lang][key], I18n.MESSAGES.en[key], `${lang}.${key} should be translated`);
    }
  }
});

test('normalizeLang maps browser locales to supported languages', () => {
  assert.equal(I18n.normalizeLang('ko-KR'), 'ko');
  assert.equal(I18n.normalizeLang('ko'), 'ko');
  assert.equal(I18n.normalizeLang('ja-JP'), 'ja');
  assert.equal(I18n.normalizeLang('vi-VN'), 'vi');
  assert.equal(I18n.normalizeLang('zh-TW'), 'zh-TW');
  assert.equal(I18n.normalizeLang('zh_TW'), 'zh-TW');
  assert.equal(I18n.normalizeLang('zh-Hant-TW'), 'zh-TW');
  assert.equal(I18n.normalizeLang('zh-CN'), 'zh-TW');
  assert.equal(I18n.normalizeLang('fr-FR'), 'en');
  assert.equal(I18n.normalizeLang(''), 'en');
  assert.equal(I18n.normalizeLang(null), 'en');
});

test('t() interpolates variables, falls back to English and then to the key', () => {
  assert.equal(I18n.t('en', 'readingTime', { n: 3 }), '3 min read');
  assert.equal(I18n.t('ko', 'readingTime', { n: 3 }), '약 3분 읽기');
  assert.equal(I18n.t('vi', 'searchCount', { i: 1, n: 4 }), '1/4');
  assert.equal(I18n.t('xx', 'close'), 'Close');
  assert.equal(I18n.t('en', 'nonexistent.key'), 'nonexistent.key');
  assert.equal(I18n.t('ko', 'freeMdLeft', { left: 2, limit: 5 }), '이번 달 Markdown 저장 2/5회 남음');
  assert.equal(I18n.has('en', 'close'), true);
  assert.equal(I18n.has('en', 'nope'), false);
});

test('every i18n key referenced in popup.html, popup.js and content.js exists', () => {
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(ROOT, 'popup/popup.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(ROOT, 'content/content.js'), 'utf8');
  const keys = new Set();

  const collect = (src, re) => {
    let m;
    while ((m = re.exec(src))) keys.add(m[1]);
  };
  collect(popupHtml, /data-i18n="([A-Za-z0-9_]+)"/g);
  collect(popupHtml, /data-i18n-ph="([A-Za-z0-9_]+)"/g);
  collect(popupHtml, /data-i18n-title="([A-Za-z0-9_]+)"/g);
  collect(contentJs, /data-cr-i18n="([A-Za-z0-9_]+)"/g);
  collect(contentJs, /data-cr-i18n-ph="([A-Za-z0-9_]+)"/g);
  collect(contentJs, /data-cr-i18n-title="([A-Za-z0-9_]+)"/g);
  collect(contentJs, /data-cr-i18n-aria="([A-Za-z0-9_]+)"/g);
  collect(popupJs, /\bT\('([A-Za-z0-9_]+)'/g);
  collect(contentJs, /\bT\('([A-Za-z0-9_]+)'/g);

  // Keys passed through variables at runtime.
  for (const k of ['errGeneric', 'errNoArticle', 'errRestricted', 'freeLimitTitle', 'freeLimitBody', 'proOnlyTitle', 'proOnlyBody',
    'invalidKey', 'networkError', 'notConfigured', 'refundedError', 'activeOnPage', 'opening', 'startReading', 'untitled']) {
    keys.add(k);
  }
  assert.ok(keys.size > 30, 'expected many referenced keys, got ' + keys.size);
  for (const k of keys) {
    assert.ok(I18n.has('en', k), 'missing i18n key: ' + k);
    for (const lang of I18n.LANGS) assert.ok(I18n.has(lang, k), `missing ${lang}.${k}`);
  }
});

test('each language has a native label in LANG_LABELS', () => {
  for (const lang of I18n.LANGS) {
    assert.ok(I18n.LANG_LABELS[lang] && I18n.LANG_LABELS[lang].length > 0, lang);
  }
  assert.equal(I18n.LANG_LABELS['zh-TW'], '繁體中文');
});
