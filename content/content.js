/*!
 * CleanRead Pro — in-page reader overlay (content script).
 * Injected on demand by the service worker through chrome.scripting.executeScript
 * after the user clicks the toolbar icon (activeTab). Everything is local.
 */
(function () {
  'use strict';
  if (window.__cleanreadInstalled) return;
  window.__cleanreadInstalled = true;

  var I18n = self.CleanReadI18n;
  var Core = self.CleanReadCore;
  var License = self.CleanReadLicense;
  var CFG = self.CR_CONFIG || {};
  if (License && License.configure) License.configure(CFG);

  var HOST_ID = 'cleanread-pro-root';
  var DEFAULT_SETTINGS = { theme: 'light', font: 'sans', fontSize: 18, lineHeight: 1.7, width: 720 };
  var WIDTH_KEYS = { 600: 'widthNarrow', 720: 'widthMedium', 900: 'widthWide' };

  var host = null;
  var shadow = null;
  var overlay = null;
  var isOpen = false;
  var article = null;
  var settings = Object.assign({}, DEFAULT_SETTINGS);
  var langPref = '';
  var currentLang = 'en';
  var license = null;
  var hits = [];
  var hitIndex = -1;
  var searchQuery = '';
  var modalKind = '';
  var isSaved = false;
  var prevOverflow = null;
  var toastTimer = null;
  var lastDownload = null;

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                            */
  /* ------------------------------------------------------------------ */
  function storageGet(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (o) { resolve(o || {}); }); }
      catch (e) { resolve({}); }
    });
  }
  function storageSet(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () { resolve(); }); }
      catch (e) { resolve(); }
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function T(key, vars) { return I18n.t(currentLang, key, vars); }
  function freeLimit() { return (CFG && Number(CFG.FREE_MD_LIMIT)) || 5; }
  function purchaseUrl() { return License.purchaseUrl; }
  function isPro() { return !!(License && License.isPro(license)); }
  function monthKey() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }
  function resolveLang() {
    if (langPref && I18n.MESSAGES[langPref]) return langPref;
    var ui = '';
    try { ui = chrome.i18n.getUILanguage(); } catch (e) { ui = navigator.language || 'en'; }
    return I18n.normalizeLang(ui);
  }

  /* ------------------------------------------------------------------ */
  /*  State                                                              */
  /* ------------------------------------------------------------------ */
  async function loadState() {
    var o = await storageGet(['cr_settings', 'cr_lang', 'cr_license']);
    var s = Object.assign({}, DEFAULT_SETTINGS, o.cr_settings || {});
    if (['light', 'sepia', 'dark'].indexOf(s.theme) === -1) s.theme = 'light';
    if (['sans', 'serif', 'mono'].indexOf(s.font) === -1) s.font = 'sans';
    s.fontSize = Math.min(30, Math.max(14, Number(s.fontSize) || 18));
    s.lineHeight = [1.5, 1.7, 2.0].indexOf(Number(s.lineHeight)) !== -1 ? Number(s.lineHeight) : 1.7;
    s.width = [600, 720, 900].indexOf(Number(s.width)) !== -1 ? Number(s.width) : 720;
    settings = s;
    langPref = o.cr_lang || '';
    license = o.cr_license || null;
    currentLang = resolveLang();
  }

  async function getMdUsage() {
    var o = await storageGet('cr_md_usage');
    var u = o.cr_md_usage;
    if (!u || u.month !== monthKey()) u = { month: monthKey(), count: 0 };
    return { month: u.month, count: Number(u.count) || 0 };
  }

  async function getReadingList() {
    var o = await storageGet('cr_reading_list');
    return Array.isArray(o.cr_reading_list) ? o.cr_reading_list : [];
  }

  function syncDataset() {
    if (!host) return;
    host.dataset.crOpen = isOpen ? '1' : '0';
    host.dataset.crPro = isPro() ? '1' : '0';
    host.dataset.crLang = currentLang;
    host.dataset.crTitle = article ? article.title : '';
    host.dataset.crHits = String(hits.length);
    host.dataset.crHitIndex = String(hitIndex);
    host.dataset.crSaved = isSaved ? '1' : '0';
    host.dataset.crTheme = settings.theme;
    host.dataset.crFont = settings.font;
    host.dataset.crFontSize = String(settings.fontSize);
    host.dataset.crLineHeight = String(settings.lineHeight);
    host.dataset.crWidth = String(settings.width);
    if (lastDownload) host.dataset.crDownload = lastDownload.name;
  }

  async function refreshMdLeftDataset() {
    if (!host) return;
    var usage = await getMdUsage();
    host.dataset.crMdLeft = String(Math.max(0, freeLimit() - usage.count));
  }

  /* ------------------------------------------------------------------ */
  /*  Overlay construction                                               */
  /* ------------------------------------------------------------------ */
  function buildOverlay() {
    overlay.innerHTML = [
      '<div class="cr-topbar" data-cr="topbar">',
      '  <div class="cr-brand"><span class="cr-logo">\u25b8</span><span>CleanRead Pro</span><span class="cr-pro-chip" data-cr="pro-chip">PRO</span></div>',
      '  <div class="cr-topmeta">',
      '    <span class="cr-readtime" data-cr="reading-time"></span>',
      '    <button type="button" class="cr-iconbtn" data-cr-action="close" data-cr-i18n-title="close" title="' + esc(T('close')) + '" aria-label="' + esc(T('close')) + '">\u2715</button>',
      '  </div>',
      '</div>',
      '<div class="cr-toolbar" data-cr="toolbar">',
      '  <div class="cr-group" role="group" data-cr-i18n-title="themeLabel" title="' + esc(T('themeLabel')) + '">',
      '    <span class="cr-group-label" data-cr-i18n="themeLabel"></span>',
      '    <button type="button" class="cr-btn" data-cr-action="theme-light" data-cr-i18n="themeLight"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="theme-sepia" data-cr-i18n="themeSepia"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="theme-dark" data-cr-i18n="themeDark"></button>',
      '  </div>',
      '  <div class="cr-group" role="group" data-cr-i18n-title="fontLabel" title="' + esc(T('fontLabel')) + '">',
      '    <span class="cr-group-label" data-cr-i18n="fontLabel"></span>',
      '    <button type="button" class="cr-btn" data-cr-action="font-sans" data-cr-i18n="fontSans"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="font-serif" data-cr-i18n="fontSerif"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="font-mono" data-cr-i18n="fontMono"></button>',
      '  </div>',
      '  <div class="cr-group" role="group" data-cr-i18n-title="sizeLabel" title="' + esc(T('sizeLabel')) + '">',
      '    <button type="button" class="cr-btn" data-cr-action="size-down" data-cr-i18n-title="sizeDown" data-cr-i18n-aria="sizeDown" title="' + esc(T('sizeDown')) + '" aria-label="' + esc(T('sizeDown')) + '">A\u2212</button>',
      '    <span class="cr-sizeval" data-cr="size-value"></span>',
      '    <button type="button" class="cr-btn" data-cr-action="size-up" data-cr-i18n-title="sizeUp" data-cr-i18n-aria="sizeUp" title="' + esc(T('sizeUp')) + '" aria-label="' + esc(T('sizeUp')) + '">A+</button>',
      '  </div>',
      '  <div class="cr-group">',
      '    <select class="cr-select" data-cr="line-height" data-cr-i18n-title="lineHeightLabel" data-cr-i18n-aria="lineHeightLabel" title="' + esc(T('lineHeightLabel')) + '" aria-label="' + esc(T('lineHeightLabel')) + '">',
      '      <option value="1.5">1.5</option><option value="1.7">1.7</option><option value="2">2.0</option>',
      '    </select>',
      '  </div>',
      '  <div class="cr-group" role="group" data-cr-i18n-title="widthLabel" title="' + esc(T('widthLabel')) + '">',
      '    <button type="button" class="cr-btn" data-cr-action="width-narrow" data-cr-i18n="widthNarrow"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="width-medium" data-cr-i18n="widthMedium"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="width-wide" data-cr-i18n="widthWide"></button>',
      '  </div>',
      '  <div class="cr-group">',
      '    <div class="cr-searchwrap">',
      '      <input type="search" class="cr-search-input" data-cr="search-input" data-cr-i18n-ph="searchPlaceholder" placeholder="' + esc(T('searchPlaceholder')) + '" aria-label="' + esc(T('searchLabel')) + '" autocomplete="off" spellcheck="false">',
      '      <span class="cr-search-count" data-cr="search-count"></span>',
      '      <button type="button" class="cr-iconbtn" data-cr-action="search-prev" data-cr-i18n-title="prevMatch" title="' + esc(T('prevMatch')) + '" aria-label="' + esc(T('prevMatch')) + '">\u2039</button>',
      '      <button type="button" class="cr-iconbtn" data-cr-action="search-next" data-cr-i18n-title="nextMatch" title="' + esc(T('nextMatch')) + '" aria-label="' + esc(T('nextMatch')) + '">\u203a</button>',
      '    </div>',
      '  </div>',
      '  <div class="cr-group">',
      '    <button type="button" class="cr-btn" data-cr-action="copy-text" data-cr-i18n="copyText"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="copy-html" data-cr-i18n="copyHtml"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="export-md" data-cr-i18n="exportMd"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="export-html" data-cr-i18n="exportHtml"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="export-pdf" data-cr-i18n="exportPdf"></button>',
      '    <button type="button" class="cr-btn" data-cr-action="save-list" data-cr="save-btn"></button>',
      '  </div>',
      '</div>',
      '<article class="cr-article" data-cr="article">',
      '  <p class="cr-site" data-cr="site"></p>',
      '  <h1 class="cr-title" data-cr="title"></h1>',
      '  <div class="cr-meta" data-cr="meta"></div>',
      '  <div class="cr-content" data-cr="content"></div>',
      '  <div class="cr-footer" data-cr="footer"></div>',
      '</article>',
      '<div class="cr-toast" data-cr="toast" hidden></div>',
      '<div class="cr-backdrop" data-cr="modal-backdrop" hidden><div class="cr-modal" data-cr="modal" role="dialog" aria-modal="true"></div></div>'
    ].join('\n');

    var siteEl = shadow.querySelector('[data-cr="site"]');
    siteEl.textContent = article.siteName || '';
    siteEl.style.display = article.siteName ? '' : 'none';
    shadow.querySelector('[data-cr="title"]').textContent = article.title;
    shadow.querySelector('[data-cr="content"]').innerHTML = article.contentHtml || '';

    var footer = shadow.querySelector('[data-cr="footer"]');
    footer.innerHTML = '';
    var words = document.createElement('span');
    words.setAttribute('data-cr', 'words');
    footer.appendChild(words);
    if (article.url) {
      var a = document.createElement('a');
      a.href = article.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = article.url;
      footer.appendChild(a);
    }

    refreshLabelsAndMeta();
    applySettings();

    shadow.addEventListener('click', onShadowClick);
    shadow.addEventListener('input', onShadowInput);
    shadow.addEventListener('change', onShadowChange);

    var searchEl = shadow.querySelector('[data-cr="search-input"]');
    searchEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (hits.length) moveHit(ev.shiftKey ? -1 : 1);
      }
    });

    overlay.classList.toggle('is-pro', isPro());
  }

  function refreshLabelsAndMeta() {
    if (!shadow) return;
    var i18nEls = shadow.querySelectorAll('[data-cr-i18n]');
    for (var i = 0; i < i18nEls.length; i++) {
      i18nEls[i].textContent = T(i18nEls[i].getAttribute('data-cr-i18n'));
    }
    var titleEls = shadow.querySelectorAll('[data-cr-i18n-title]');
    for (var j = 0; j < titleEls.length; j++) {
      var tv = T(titleEls[j].getAttribute('data-cr-i18n-title'));
      titleEls[j].setAttribute('title', tv);
    }
    var ariaEls = shadow.querySelectorAll('[data-cr-i18n-aria]');
    for (var k = 0; k < ariaEls.length; k++) {
      ariaEls[k].setAttribute('aria-label', T(ariaEls[k].getAttribute('data-cr-i18n-aria')));
    }
    var phEls = shadow.querySelectorAll('[data-cr-i18n-ph]');
    for (var m = 0; m < phEls.length; m++) {
      phEls[m].setAttribute('placeholder', T(phEls[m].getAttribute('data-cr-i18n-ph')));
    }
    if (!article) return;
    var rt = T('readingTime', { n: article.readingMinutes });
    shadow.querySelector('[data-cr="reading-time"]').textContent = rt;
    var metaEl = shadow.querySelector('[data-cr="meta"]');
    metaEl.innerHTML = '';
    var parts = [];
    if (article.byline) parts.push(article.byline);
    if (article.publishedTime) parts.push(article.publishedTime);
    parts.push(rt);
    if (article.siteName) parts.push(article.siteName);
    for (var p = 0; p < parts.length; p++) {
      var sp = document.createElement('span');
      sp.textContent = parts[p];
      metaEl.appendChild(sp);
    }
    var wordsEl = shadow.querySelector('[data-cr="words"]');
    if (wordsEl) wordsEl.textContent = T('wordCount', { n: article.wordCount });
    updateSaveButton();
    updateSizeValue();
    updateSearchCount();
  }

  function updateSizeValue() {
    if (!shadow) return;
    var el = shadow.querySelector('[data-cr="size-value"]');
    if (el) el.textContent = settings.fontSize + 'px';
  }

  function updateSaveButton() {
    if (!shadow) return;
    var btn = shadow.querySelector('[data-cr="save-btn"]');
    if (!btn) return;
    btn.textContent = T(isSaved ? 'savedToList' : 'saveToList');
    btn.classList.toggle('on', !!isSaved);
  }

  function refreshProUi() {
    if (!overlay) return;
    overlay.classList.toggle('is-pro', isPro());
    updateSaveButton();
    syncDataset();
  }

  function applySettings() {
    if (!overlay) return;
    overlay.dataset.theme = settings.theme;
    overlay.dataset.font = settings.font;
    overlay.style.setProperty('--cr-size', settings.fontSize + 'px');
    overlay.style.setProperty('--cr-lh', String(settings.lineHeight));
    overlay.style.setProperty('--cr-w', settings.width + 'px');

    var active = {
      theme: 'theme-' + settings.theme,
      font: 'font-' + settings.font,
      width: 'width-' + (settings.width === 600 ? 'narrow' : settings.width === 900 ? 'wide' : 'medium')
    };
    var actions = ['theme-light', 'theme-sepia', 'theme-dark', 'font-sans', 'font-serif', 'font-mono', 'width-narrow', 'width-medium', 'width-wide'];
    for (var i = 0; i < actions.length; i++) {
      var btn = shadow.querySelector('[data-cr-action="' + actions[i] + '"]');
      if (!btn) continue;
      var on = actions[i] === active.theme || actions[i] === active.font || actions[i] === active.width;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var sel = shadow.querySelector('[data-cr="line-height"]');
    if (sel) sel.value = settings.lineHeight === 2 ? '2' : String(settings.lineHeight);
    updateSizeValue();
    syncDataset();
  }

  function notifyPopup(what) {
    try {
      chrome.runtime.sendMessage({ type: 'CR_DATA_CHANGED', what: what || '' }, function () { void chrome.runtime.lastError; });
    } catch (e) { /* popup closed */ }
  }

  async function updateSettings(patch) {
    settings = Object.assign({}, settings, patch);
    applySettings();
    await storageSet({ cr_settings: settings });
    notifyPopup('settings');
  }

  /* ------------------------------------------------------------------ */
  /*  Open / close                                                       */
  /* ------------------------------------------------------------------ */
  async function openReader() {
    if (isOpen) return { ok: true, open: true };
    await loadState();

    var stale = document.getElementById(HOST_ID);
    if (stale) stale.remove();

    var html = document.documentElement.outerHTML;
    var extracted = null;
    try {
      extracted = Core.extract(html, { url: location.href, lang: document.documentElement.lang || '' });
    } catch (e) {
      extracted = null;
    }

    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block;width:100vw;height:100vh;';
    var sr = host.attachShadow({ mode: 'open' });
    var styleEl = document.createElement('style');
    styleEl.textContent = self.__CR_STYLE || '';
    sr.appendChild(styleEl);
    shadow = sr;
    overlay = document.createElement('div');
    overlay.className = 'cr-overlay';
    overlay.setAttribute('data-cr', 'overlay');
    sr.appendChild(overlay);

    prevOverflow = document.documentElement.style.getPropertyValue('overflow');
    document.documentElement.style.setProperty('overflow', 'hidden');
    (document.body || document.documentElement).appendChild(host);
    isOpen = true;
    hits = []; hitIndex = -1; searchQuery = '';
    modalKind = '';
    isSaved = false;

    if (!extracted || Core.collapse(extracted.text).length < 60) {
      article = extracted || null;
      buildErrorOnly('errNoArticle');
      syncDataset();
      document.addEventListener('keydown', onDocKeydown, true);
      return { ok: false, error: 'no_article', open: true };
    }

    article = extracted;
    buildOverlay();
    document.addEventListener('keydown', onDocKeydown, true);
    await checkSaved();
    refreshProUi();
    await refreshMdLeftDataset();
    syncDataset();
    return { ok: true, open: true, title: article.title };
  }

  function buildErrorOnly(messageKey) {
    overlay.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'cr-error';
    box.setAttribute('data-cr', 'error');
    box.setAttribute('data-cr-error', messageKey);
    var h2 = document.createElement('h2');
    h2.textContent = T('appName');
    var p = document.createElement('p');
    p.textContent = T(messageKey);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cr-cta';
    btn.setAttribute('data-cr-action', 'close');
    btn.textContent = T('close');
    box.appendChild(h2); box.appendChild(p); box.appendChild(btn);
    overlay.appendChild(box);
    if (host) host.dataset.crError = messageKey;
    shadow.addEventListener('click', onShadowClick);
  }

  function closeReader() {
    document.removeEventListener('keydown', onDocKeydown, true);
    if (host && host.parentNode) host.parentNode.removeChild(host);
    if (prevOverflow === null || prevOverflow === '') document.documentElement.style.removeProperty('overflow');
    else document.documentElement.style.setProperty('overflow', prevOverflow);
    prevOverflow = null;
    host = null; shadow = null; overlay = null;
    isOpen = false; modalKind = ''; article = null;
    hits = []; hitIndex = -1; searchQuery = ''; isSaved = false;
  }

  function onDocKeydown(ev) {
    if (ev.key !== 'Escape') return;
    if (modalKind) {
      ev.preventDefault();
      ev.stopPropagation();
      closeModal();
    } else if (isOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      closeReader();
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Events                                                             */
  /* ------------------------------------------------------------------ */
  function onShadowClick(ev) {
    var path = ev.composedPath ? ev.composedPath() : [ev.target];
    var target = path[0];
    if (!target || !target.closest) return;
    var btn = target.closest('[data-cr-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-cr-action');
    handleAction(action, btn, ev);
  }

  function onShadowInput(ev) {
    var target = ev.target;
    if (target && target.getAttribute && target.getAttribute('data-cr') === 'search-input') {
      runSearch(target.value || '');
    }
  }

  function onShadowChange(ev) {
    var target = ev.target;
    if (target && target.getAttribute && target.getAttribute('data-cr') === 'line-height') {
      var v = parseFloat(target.value);
      if (v) updateSettings({ lineHeight: v });
    }
  }

  function handleAction(action) {
    if (!action) return;
    if (action === 'close') { closeReader(); return; }
    if (action.indexOf('theme-') === 0) { updateSettings({ theme: action.slice(6) }); return; }
    if (action.indexOf('font-') === 0) { updateSettings({ font: action.slice(5) }); return; }
    if (action === 'size-down') { updateSettings({ fontSize: Math.max(14, settings.fontSize - 1) }); return; }
    if (action === 'size-up') { updateSettings({ fontSize: Math.min(30, settings.fontSize + 1) }); return; }
    if (action === 'width-narrow') { updateSettings({ width: 600 }); return; }
    if (action === 'width-medium') { updateSettings({ width: 720 }); return; }
    if (action === 'width-wide') { updateSettings({ width: 900 }); return; }
    if (action === 'search-prev') { moveHit(-1); return; }
    if (action === 'search-next') { moveHit(1); return; }
    if (action === 'copy-text') { copyText(); return; }
    if (action === 'copy-html') { copyHtml(); return; }
    if (action === 'export-md') { onExportMd().catch(function () { toast(T('errGeneric')); }); return; }
    if (action === 'export-html') { onExportHtml(); return; }
    if (action === 'export-pdf') { onExportPdf(); return; }
    if (action === 'save-list') { onSaveList().catch(function () { toast(T('errGeneric')); }); return; }
    if (action === 'confirm-md') { confirmMdDownload().catch(function () { toast(T('errGeneric')); }); return; }
    if (action === 'modal-close') { closeModal(); return; }
    if (action === 'upgrade') { return; }
  }

  /* ------------------------------------------------------------------ */
  /*  Search                                                             */
  /* ------------------------------------------------------------------ */
  function unwrapHits() {
    if (!shadow) return;
    var content = shadow.querySelector('[data-cr="content"]');
    if (!content) { hits = []; hitIndex = -1; return; }
    var marks = content.querySelectorAll('mark.cr-hit');
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var parent = m.parentNode;
      if (!parent) continue;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
    }
    hits = [];
    hitIndex = -1;
  }

  function runSearch(query) {
    if (!shadow) return;
    unwrapHits();
    searchQuery = String(query || '');
    var q = searchQuery.trim();
    var content = shadow.querySelector('[data-cr="content"]');
    if (q && content) {
      var lower = q.toLowerCase();
      var walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, null);
      var textNodes = [];
      var n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.toLowerCase().indexOf(lower) !== -1) textNodes.push(n);
      }
      for (var t = 0; t < textNodes.length; t++) {
        var tn = textNodes[t];
        var text = tn.nodeValue;
        var lowerText = text.toLowerCase();
        var frag = document.createDocumentFragment();
        var pos = 0;
        var idx;
        while ((idx = lowerText.indexOf(lower, pos)) !== -1) {
          if (idx > pos) frag.appendChild(document.createTextNode(text.slice(pos, idx)));
          var mark = document.createElement('mark');
          mark.className = 'cr-hit';
          mark.textContent = text.slice(idx, idx + q.length);
          frag.appendChild(mark);
          hits.push(mark);
          pos = idx + q.length;
        }
        if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
      }
      hitIndex = hits.length ? 0 : -1;
    }
    highlightCurrent();
    updateSearchCount();
    syncDataset();
  }

  function highlightCurrent() {
    if (!shadow) return;
    var all = shadow.querySelectorAll('mark.cr-hit');
    for (var i = 0; i < all.length; i++) all[i].classList.remove('cr-hit-current');
    if (hitIndex >= 0 && hits[hitIndex]) {
      hits[hitIndex].classList.add('cr-hit-current');
      if (hits[hitIndex].scrollIntoView) {
        try { hits[hitIndex].scrollIntoView({ block: 'center' }); } catch (e) { hits[hitIndex].scrollIntoView(); }
      }
    }
    if (host) host.dataset.crHitIndex = String(hitIndex);
  }

  function moveHit(delta) {
    if (!hits.length) return;
    hitIndex = (hitIndex + delta + hits.length) % hits.length;
    highlightCurrent();
    updateSearchCount();
    syncDataset();
  }

  function updateSearchCount() {
    if (!shadow) return;
    var countEl = shadow.querySelector('[data-cr="search-count"]');
    if (!countEl) return;
    if (!searchQuery.trim()) countEl.textContent = '';
    else if (!hits.length) countEl.textContent = T('searchNoResults');
    else countEl.textContent = T('searchCount', { i: hitIndex + 1, n: hits.length });
  }

  /* ------------------------------------------------------------------ */
  /*  Clipboard                                                          */
  /* ------------------------------------------------------------------ */
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  async function copyText() {
    if (!article) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(article.text);
        toast(T('toastCopiedText'));
        return true;
      }
    } catch (e) { /* fall through to legacy */ }
    var ok = legacyCopy(article.text);
    toast(T(ok ? 'toastCopiedText' : 'toastCopyFailed'));
    return ok;
  }

  async function copyHtml() {
    if (!article) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([article.contentHtml], { type: 'text/html' }),
          'text/plain': new Blob([article.text], { type: 'text/plain' })
        })]);
        toast(T('toastCopiedHtml'));
        return true;
      }
    } catch (e) { /* fall through */ }
    var ok = legacyCopy(article.contentHtml);
    toast(T(ok ? 'toastCopiedHtml' : 'toastCopyFailed'));
    return ok;
  }

  /* ------------------------------------------------------------------ */
  /*  Downloads                                                          */
  /* ------------------------------------------------------------------ */
  function downloadBlob(name, content, mime) {
    var blob = new Blob([content], { type: mime + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { a.remove(); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }, 2000);
    lastDownload = { name: name, size: content.length, mime: mime, at: Date.now() };
    if (host) {
      host.dataset.crDownload = name;
      host.dataset.crDownloadCount = String((Number(host.dataset.crDownloadCount) || 0) + 1);
    }
  }

  function downloadMd() {
    var md = Core.buildMarkdown(article, { saved: Core.localIsoDate() });
    var name = Core.slugify(article.title) + '.md';
    downloadBlob(name, md, 'text/markdown');
    toast(T('toastMdDownloaded'));
    return md;
  }

  async function onExportMd() {
    if (isPro()) {
      downloadMd();
      await refreshMdLeftDataset();
      return;
    }
    var usage = await getMdUsage();
    var left = Math.max(0, freeLimit() - usage.count);
    if (left <= 0) { openUpgradeModal('limit'); return; }
    openMdPreviewModal(left);
  }

  async function confirmMdDownload() {
    if (!isPro()) {
      var usage = await getMdUsage();
      if (usage.count >= freeLimit()) { openUpgradeModal('limit'); return; }
      usage.count += 1;
      await storageSet({ cr_md_usage: usage });
    }
    downloadMd();
    closeModal();
    await refreshMdLeftDataset();
    syncDataset();
    notifyPopup('usage');
  }

  function onExportHtml() {
    if (!isPro()) { openUpgradeModal('pro'); return; }
    var html = Core.buildStandaloneHtml(article, { saved: Core.localIsoDate() });
    var name = Core.slugify(article.title) + '.html';
    downloadBlob(name, html, 'text/html');
    toast(T('toastHtmlDownloaded'));
  }

  function onExportPdf() {
    if (!isPro()) { openUpgradeModal('pro'); return; }
    var printHtml = Core.buildPrintHtml(article, { saved: Core.localIsoDate() });
    var frame = document.createElement('iframe');
    frame.setAttribute('data-cr', 'print-frame');
    frame.className = 'cr-print-offscreen';
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);
    var fdoc = frame.contentDocument;
    fdoc.open();
    fdoc.write(printHtml);
    fdoc.close();
    var ts = Date.now();
    if (host) {
      host.dataset.crPrintAt = String(ts);
      host.dataset.crPrintFrame = '1';
    }
    var run = function () {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (e) { /* print dialog unavailable */ }
      toast(T('toastPdfDialog'));
    };
    setTimeout(run, 80);
    return ts;
  }

  async function onSaveList() {
    if (!isPro()) { openUpgradeModal('pro'); return; }
    var list = await getReadingList();
    var url = article.url || location.href;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].url === url) {
        isSaved = true;
        updateSaveButton();
        syncDataset();
        toast(T('toastListExists'));
        return;
      }
    }
    var item = {
      id: 'cr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      title: article.title,
      url: url,
      siteName: article.siteName || '',
      byline: article.byline || '',
      publishedTime: article.publishedTime || '',
      savedAt: new Date().toISOString(),
      tags: [],
      excerpt: article.excerpt || '',
      readingMinutes: article.readingMinutes || 1,
      wordCount: article.wordCount || 0,
      contentHtml: (article.contentHtml || '').slice(0, 300000),
      text: (article.text || '').slice(0, 200000)
    };
    list.unshift(item);
    try {
      await storageSet({ cr_reading_list: list });
    } catch (e) {
      toast(T('errGeneric'));
      return;
    }
    isSaved = true;
    updateSaveButton();
    syncDataset();
    toast(T('toastListSaved'));
    notifyPopup('list');
  }

  async function checkSaved() {
    isSaved = false;
    if (article) {
      var list = await getReadingList();
      var url = article.url || location.href;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].url === url) { isSaved = true; break; }
      }
    }
    updateSaveButton();
  }

  /* ------------------------------------------------------------------ */
  /*  Modals & toast                                                     */
  /* ------------------------------------------------------------------ */
  function openModalHtml(kind, html) {
    modalKind = kind;
    var modal = shadow.querySelector('[data-cr="modal"]');
    modal.innerHTML = html;
    var backdrop = shadow.querySelector('[data-cr="modal-backdrop"]');
    backdrop.hidden = false;
    if (host) host.dataset.crModal = kind;
  }

  function closeModal() {
    modalKind = '';
    if (!shadow) return;
    var modal = shadow.querySelector('[data-cr="modal"]');
    if (modal) modal.innerHTML = '';
    var backdrop = shadow.querySelector('[data-cr="modal-backdrop"]');
    if (backdrop) backdrop.hidden = true;
    if (host) delete host.dataset.crModal;
  }

  function openUpgradeModal(kind) {
    var title = T(kind === 'limit' ? 'freeLimitTitle' : 'proOnlyTitle');
    var body = T(kind === 'limit' ? 'freeLimitBody' : 'proOnlyBody', { limit: freeLimit() });
    openModalHtml(kind, [
      '<h2 class="cr-modal-title">' + esc(title) + '</h2>',
      '<p class="cr-modal-body">' + esc(body) + '</p>',
      '<div class="cr-modal-actions">',
      '  <button type="button" class="cr-ghost" data-cr-action="modal-close">' + esc(T('notNow')) + '</button>',
      '  <a class="cr-cta" data-cr-action="upgrade" data-cr="upgrade-link" href="' + esc(purchaseUrl()) + '" target="_blank" rel="noopener noreferrer">' + esc(T('upgradeCta')) + '</a>',
      '</div>'
    ].join('\n'));
  }

  function openMdPreviewModal(left) {
    var md = Core.buildMarkdown(article, { saved: Core.localIsoDate() });
    openModalHtml('md', [
      '<h2 class="cr-modal-title">' + esc(T('mdPreviewTitle')) + '</h2>',
      '<p class="cr-modal-body" data-cr="md-hint">' + esc(T('mdPreviewFree', { left: left, limit: freeLimit() })) + '</p>',
      '<pre class="cr-md-preview" data-cr="md-preview">' + esc(md) + '</pre>',
      '<div class="cr-modal-actions">',
      '  <button type="button" class="cr-ghost" data-cr-action="modal-close">' + esc(T('notNow')) + '</button>',
      '  <button type="button" class="cr-cta" data-cr-action="confirm-md">' + esc(T('downloadMd')) + '</button>',
      '</div>'
    ].join('\n'));
  }

  function toast(msg) {
    if (!shadow) return;
    var elT = shadow.querySelector('[data-cr="toast"]');
    if (!elT) return;
    elT.textContent = msg;
    elT.hidden = false;
    if (host) host.dataset.crToast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (elT) elT.hidden = true; }, 2600);
  }

  /* ------------------------------------------------------------------ */
  /*  Messages & storage changes                                         */
  /* ------------------------------------------------------------------ */
  function stateSnapshot() {
    return {
      open: isOpen,
      title: article ? article.title : '',
      url: location.href,
      lang: currentLang,
      pro: isPro(),
      saved: isSaved
    };
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'CR_TOGGLE') {
      if (isOpen) { closeReader(); sendResponse({ ok: true, open: false }); return; }
      openReader().then(function (r) { sendResponse(r || { ok: true, open: isOpen }); })
        .catch(function (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
      return true;
    }
    if (msg.type === 'CR_STATE') {
      sendResponse(stateSnapshot());
      return;
    }
    if (msg.type === 'CR_SYNC') {
      if (!isOpen) { sendResponse({ ok: false, open: false }); return; }
      loadState().then(async function () {
        if (overlay) {
          applySettings();
          refreshLabelsAndMeta();
          refreshProUi();
          await refreshMdLeftDataset();
          syncDataset();
        }
        sendResponse({ ok: true, open: true });
      }).catch(function (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
      return true;
    }
    if (msg.type === 'CR_CLOSE') {
      closeReader();
      sendResponse({ ok: true, open: false });
      return;
    }
  });

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (changes.cr_settings && changes.cr_settings.newValue) {
        settings = Object.assign({}, DEFAULT_SETTINGS, changes.cr_settings.newValue);
        if (overlay) applySettings();
      }
      if (changes.cr_lang) {
        langPref = changes.cr_lang.newValue || '';
        currentLang = resolveLang();
        if (overlay) { refreshLabelsAndMeta(); syncDataset(); }
      }
      if (changes.cr_license) {
        license = changes.cr_license.newValue || null;
        if (overlay) refreshProUi();
      }
      if (changes.cr_reading_list && isOpen && article) {
        checkSaved().then(syncDataset);
      }
    });
  }
})();
