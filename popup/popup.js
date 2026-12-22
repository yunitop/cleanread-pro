/* CleanRead Pro — popup controller (settings, Pro license, reading list). */
(function () {
  'use strict';

  var I18n = window.CleanReadI18n;
  var License = window.CleanReadLicense;
  var CFG = window.CR_CONFIG || {};
  License.configure(CFG);

  var DEFAULT_SETTINGS = { theme: 'light', font: 'sans', fontSize: 18, lineHeight: 1.7, width: 720 };

  function $(id) { return document.getElementById(id); }
  function monthKey() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }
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
  function storageRemove(key) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.remove(key, function () { resolve(); }); }
      catch (e) { resolve(); }
    });
  }

  var state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    langPref: '',
    lang: 'en',
    license: null,
    usage: { month: monthKey(), count: 0 },
    list: [],
    listSearch: '',
    tagFilter: '',
    tabId: null,
    status: '',
    statusKind: '',
    licenseMsg: '',
    licenseMsgKind: '',
    activating: false
  };

  function freeLimit() { return Number(License.freeMdLimit) || 5; }
  function T(key, vars) { return I18n.t(state.lang, key, vars); }
  function resolveLang() {
    if (state.langPref && I18n.MESSAGES[state.langPref]) return state.langPref;
    var ui = '';
    try { ui = chrome.i18n.getUILanguage(); } catch (e) { ui = navigator.language || 'en'; }
    return I18n.normalizeLang(ui);
  }
  function isPro() { return License.isPro(state.license); }
  function sanitizeSettings(s) {
    s = Object.assign({}, DEFAULT_SETTINGS, s || {});
    if (['light', 'sepia', 'dark'].indexOf(s.theme) === -1) s.theme = 'light';
    if (['sans', 'serif', 'mono'].indexOf(s.font) === -1) s.font = 'sans';
    s.fontSize = Math.min(30, Math.max(14, Number(s.fontSize) || 18));
    s.lineHeight = [1.5, 1.7, 2.0].indexOf(Number(s.lineHeight)) !== -1 ? Number(s.lineHeight) : 1.7;
    s.width = [600, 720, 900].indexOf(Number(s.width)) !== -1 ? Number(s.width) : 720;
    return s;
  }
  function usageLeft() {
    var u = state.usage && state.usage.month === monthKey() ? state.usage : { month: monthKey(), count: 0 };
    return Math.max(0, freeLimit() - (Number(u.count) || 0));
  }

  /* ------------------------------------------------------------------ */
  /*  i18n + render                                                      */
  /* ------------------------------------------------------------------ */
  function applyI18n() {
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) els[i].textContent = T(els[i].getAttribute('data-i18n'));
    var phs = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < phs.length; j++) phs[j].setAttribute('placeholder', T(phs[j].getAttribute('data-i18n-ph')));
    var tts = document.querySelectorAll('[data-i18n-title]');
    for (var k = 0; k < tts.length; k++) {
      var tv = T(tts[k].getAttribute('data-i18n-title'));
      tts[k].setAttribute('title', tv);
      tts[k].setAttribute('aria-label', tv);
    }
    var sel = $('langSel');
    if (sel) {
      for (var o = 0; o < sel.options.length; o++) {
        var code = sel.options[o].value;
        if (I18n.LANG_LABELS[code]) sel.options[o].textContent = I18n.LANG_LABELS[code];
      }
      sel.value = state.lang;
      sel.setAttribute('aria-label', T('languageLabel'));
    }
  }

  function renderSettings() {
    var sets = [
      ['themeSeg', 'theme'], ['fontSeg', 'font']
    ];
    for (var i = 0; i < sets.length; i++) {
      var box = $(sets[i][0]);
      if (!box) continue;
      var btns = box.querySelectorAll('button');
      for (var b = 0; b < btns.length; b++) {
        var on = btns[b].getAttribute('data-value') === state.settings[sets[i][1]];
        btns[b].classList.toggle('on', on);
        btns[b].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    $('sizeVal').textContent = state.settings.fontSize + 'px';
  }

  function renderStatus() {
    var st = $('statusText');
    st.textContent = state.status || '';
    st.className = 'status' + (state.statusKind ? ' ' + state.statusKind : '');
    $('startTxt').textContent = state.status === T('opening') ? T('opening') : T('startReading');
  }

  function renderPro() {
    var pro = isPro();
    var badge = $('planBadge');
    badge.textContent = pro ? T('proBadge') : T('freePlan');
    badge.classList.toggle('pro', pro);
    $('proActiveBox').hidden = !pro;
    $('freeBox').hidden = pro;
    if (pro) {
      $('proActiveTxt').textContent = T('proActive');
      var when = state.license && state.license.verifiedAt ? String(state.license.verifiedAt).slice(0, 10) : '';
      $('proVerified').textContent = when ? T('proVerified', { date: when }) : '';
    } else {
      $('freeLeft').textContent = T('freeMdLeft', { left: usageLeft(), limit: freeLimit() });
    }
    var msg = $('licenseMsg');
    msg.textContent = state.licenseMsg || '';
    msg.className = 'msg' + (state.licenseMsgKind ? ' ' + state.licenseMsgKind : '');
    $('activateBtn').textContent = state.activating ? T('activating') : T('activate');
    $('activateBtn').disabled = !!state.activating;
    var url = License.purchaseUrl;
    $('upgradeLink').href = url;
    $('upgradeLink').hidden = pro;
    $('listUnlock').href = url;
    renderReadingList();
  }

  function filteredList() {
    var q = state.listSearch.trim().toLowerCase();
    var tag = state.tagFilter;
    var out = [];
    for (var i = 0; i < state.list.length; i++) {
      var it = state.list[i];
      if (!it) continue;
      if (tag && (!Array.isArray(it.tags) || it.tags.indexOf(tag) === -1)) continue;
      if (q) {
        var hay = [it.title, it.url, it.siteName, it.byline, it.excerpt, (it.tags || []).join(' '), String(it.text || '').slice(0, 4000)].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      out.push(it);
    }
    return out;
  }

  function renderTagFilter() {
    var box = $('tagFilter');
    box.innerHTML = '';
    var tags = [];
    for (var i = 0; i < state.list.length; i++) {
      var t = state.list[i] && state.list[i].tags;
      if (!Array.isArray(t)) continue;
      for (var j = 0; j < t.length; j++) if (t[j] && tags.indexOf(t[j]) === -1) tags.push(t[j]);
    }
    if (state.tagFilter && tags.indexOf(state.tagFilter) === -1) state.tagFilter = '';
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'tag' + (state.tagFilter ? '' : ' on');
    all.textContent = T('allTags');
    all.addEventListener('click', function () { state.tagFilter = ''; renderTagFilter(); renderItems(); });
    box.appendChild(all);
    for (var k = 0; k < tags.length; k++) {
      (function (tg) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'tag' + (state.tagFilter === tg ? ' on' : '');
        b.textContent = tg;
        b.addEventListener('click', function () { state.tagFilter = tg; renderTagFilter(); renderItems(); });
        box.appendChild(b);
      })(tags[k]);
    }
  }

  function renderItems() {
    var ul = $('listItems');
    ul.innerHTML = '';
    var items = filteredList();
    var emptyEl = $('listEmpty');
    if (!state.list.length) {
      emptyEl.textContent = T('readingListEmpty');
      emptyEl.hidden = false;
    } else if (!items.length) {
      emptyEl.textContent = T('noResults');
      emptyEl.hidden = false;
    } else {
      emptyEl.hidden = true;
    }
    for (var i = 0; i < items.length; i++) ul.appendChild(buildItem(items[i]));
  }

  function buildItem(item) {
    var li = document.createElement('li');
    li.className = 'item';
    li.setAttribute('data-id', item.id || '');

    var a = document.createElement('a');
    a.className = 'item-title';
    a.href = item.url || '#';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = item.title || T('untitled');
    li.appendChild(a);

    var metaParts = [];
    if (item.siteName) metaParts.push(item.siteName);
    if (item.savedAt) metaParts.push(String(item.savedAt).slice(0, 10));
    if (item.readingMinutes) metaParts.push(T('readingTime', { n: item.readingMinutes }));
    var meta = document.createElement('div');
    meta.className = 'item-meta';
    meta.textContent = metaParts.join(' \u00b7 ');
    li.appendChild(meta);

    if (item.excerpt) {
      var ex = document.createElement('p');
      ex.className = 'item-excerpt';
      ex.textContent = item.excerpt;
      li.appendChild(ex);
    }

    var tagsRow = document.createElement('div');
    tagsRow.className = 'item-tags';
    var tags = Array.isArray(item.tags) ? item.tags : [];
    for (var t = 0; t < tags.length; t++) {
      (function (tg) {
        var chip = document.createElement('span');
        chip.className = 'item-tag';
        chip.textContent = tg;
        var x = document.createElement('button');
        x.type = 'button';
        x.setAttribute('aria-label', T('deleteItem'));
        x.textContent = '\u00d7';
        x.addEventListener('click', function () { removeTag(item.id, tg); });
        chip.appendChild(x);
        tagsRow.appendChild(chip);
      })(tags[t]);
    }
    var tagInput = document.createElement('input');
    tagInput.className = 'item-taginput';
    tagInput.type = 'text';
    tagInput.placeholder = T('tagPlaceholder');
    tagInput.setAttribute('data-role', 'tag-input');
    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'item-tagadd';
    addBtn.textContent = T('addTag');
    addBtn.setAttribute('data-role', 'tag-add');
    addBtn.addEventListener('click', function () {
      var v = tagInput.value;
      tagInput.value = '';
      addTag(item.id, v);
    });
    tagInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        var v = tagInput.value;
        tagInput.value = '';
        addTag(item.id, v);
      }
    });
    tagsRow.appendChild(tagInput);
    tagsRow.appendChild(addBtn);
    li.appendChild(tagsRow);

    var actions = document.createElement('div');
    actions.className = 'item-actions';
    var openA = document.createElement('a');
    openA.className = 'link';
    openA.href = item.url || '#';
    openA.target = '_blank';
    openA.rel = 'noopener noreferrer';
    openA.textContent = T('openOriginal');
    actions.appendChild(openA);
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'item-delete';
    del.textContent = T('deleteItem');
    del.addEventListener('click', function () { deleteItem(item.id); });
    actions.appendChild(del);
    li.appendChild(actions);

    return li;
  }

  function renderReadingList() {
    var pro = isPro();
    $('listLocked').hidden = pro;
    $('listBody').hidden = !pro;
    $('listCount').textContent = pro ? T('savedCount', { n: state.list.length }) : '';
    if (!pro) return;
    renderTagFilter();
    renderItems();
  }

  function render() {
    applyI18n();
    renderSettings();
    renderStatus();
    renderPro();
  }

  function notifyTab() {
    if (state.tabId == null) return;
    try {
      chrome.tabs.sendMessage(state.tabId, { type: 'CR_SYNC' }, function () { void chrome.runtime.lastError; });
    } catch (e) { /* reader not open on that tab */ }
  }

  /* ------------------------------------------------------------------ */
  /*  Settings                                                           */
  /* ------------------------------------------------------------------ */
  async function updateSetting(key, value) {
    var patch = {};
    patch[key] = value;
    state.settings = sanitizeSettings(Object.assign({}, state.settings, patch));
    render();
    await storageSet({ cr_settings: state.settings });
    notifyTab();
  }

  /* ------------------------------------------------------------------ */
  /*  Reader launch                                                      */
  /* ------------------------------------------------------------------ */
  function sendToTab(tabId, msg) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.tabs.sendMessage(tabId, msg, function (res) {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(res);
        });
      } catch (e) { reject(e); }
    });
  }
  function sendToWorker(msg) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(res);
        });
      } catch (e) { reject(e); }
    });
  }

  async function detectTab() {
    try {
      var tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (state.tabId == null && tabs && tabs[0] && tabs[0].id != null) {
        state.tabId = tabs[0].id;
      }
      if (state.tabId != null) await pingState();
    } catch (e) { /* ignore */ }
  }

  async function pingState() {
    if (state.tabId == null) return;
    try {
      var st = await sendToTab(state.tabId, { type: 'CR_STATE' });
      if (st && st.open) {
        state.status = T('activeOnPage');
        state.statusKind = 'ok';
        renderStatus();
      }
    } catch (e) { /* no content script on this tab yet */ }
  }

  function mapOpenError(err) {
    var s = String(err || '');
    if (/no_article/i.test(s)) return 'errNoArticle';
    if (/Cannot access|chrome:\/\/|extensions gallery|webstore|Cannot be scripted|Error page|denied|not allowed/i.test(s)) return 'errRestricted';
    return 'errGeneric';
  }

  async function startReading() {
    if (state.tabId == null) await detectTab();
    if (state.tabId == null) {
      state.status = T('errGeneric');
      state.statusKind = 'err';
      renderStatus();
      return false;
    }
    state.status = T('opening');
    state.statusKind = '';
    renderStatus();
    $('startBtn').disabled = true;
    try {
      var res = await sendToWorker({ type: 'CR_OPEN', tabId: state.tabId });
      if (res && res.ok && res.result && res.result.open) {
        state.status = res.result.ok === false ? T('errNoArticle') : T('activeOnPage');
        state.statusKind = res.result.ok === false ? 'err' : 'ok';
      } else if (res && res.ok === false) {
        var key = mapOpenError(res.error);
        state.status = T(key);
        state.statusKind = 'err';
      } else {
        state.status = T('errGeneric');
        state.statusKind = 'err';
      }
    } catch (e) {
      state.status = T(mapOpenError(e && e.message));
      state.statusKind = 'err';
    }
    $('startBtn').disabled = false;
    renderStatus();
    return state.statusKind === 'ok';
  }

  /* ------------------------------------------------------------------ */
  /*  License                                                            */
  /* ------------------------------------------------------------------ */
  function licenseErrorKey(error) {
    if (error === 'not_configured') return 'notConfigured';
    if (error === 'network') return 'networkError';
    if (error === 'refunded') return 'refundedError';
    return 'invalidKey';
  }

  async function activateLicense(rawKey) {
    var key = String(rawKey == null ? $('licenseInput').value : rawKey).trim();
    if (!key) {
      state.licenseMsg = T('invalidKey');
      state.licenseMsgKind = 'err';
      renderPro();
      return { ok: false, error: 'invalid' };
    }
    state.activating = true;
    state.licenseMsg = '';
    state.licenseMsgKind = '';
    renderPro();
    var res;
    try {
      res = await License.verifyLicense(key);
    } catch (e) {
      res = { ok: false, error: 'network', message: String(e && e.message || e) };
    }
    state.activating = false;
    if (res && res.ok) {
      var lic = License.licenseFromVerification(res);
      state.license = lic;
      await storageSet({ cr_license: lic });
      state.licenseMsg = T('toastProActivated');
      state.licenseMsgKind = 'ok';
      $('licenseInput').value = '';
      renderPro();
      notifyTab();
      return { ok: true, license: lic };
    }
    state.licenseMsg = T(licenseErrorKey(res && res.error));
    state.licenseMsgKind = 'err';
    renderPro();
    return { ok: false, error: res && res.error };
  }

  async function removeLicense() {
    state.license = null;
    await storageRemove('cr_license');
    state.licenseMsg = T('toastProRemoved');
    state.licenseMsgKind = 'ok';
    renderPro();
    notifyTab();
  }

  /* ------------------------------------------------------------------ */
  /*  Reading list                                                       */
  /* ------------------------------------------------------------------ */
  async function saveList(list) {
    state.list = list;
    renderReadingList();
    await storageSet({ cr_reading_list: list });
  }

  function cleanTag(raw) {
    var t = String(raw == null ? '' : raw).trim().replace(/^#+/, '').replace(/\s+/g, ' ');
    return t.slice(0, 24);
  }

  async function addTag(itemId, raw) {
    var tag = cleanTag(raw);
    if (!tag) return false;
    var list = state.list.map(function (it) { return it ? Object.assign({}, it) : it; });
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === itemId) {
        var tags = Array.isArray(list[i].tags) ? list[i].tags.slice() : [];
        if (tags.indexOf(tag) === -1) tags.push(tag);
        list[i].tags = tags;
        await saveList(list);
        return true;
      }
    }
    return false;
  }

  async function removeTag(itemId, tag) {
    var list = state.list.map(function (it) { return it ? Object.assign({}, it) : it; });
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === itemId && Array.isArray(list[i].tags)) {
        list[i].tags = list[i].tags.filter(function (t) { return t !== tag; });
      }
    }
    await saveList(list);
  }

  async function deleteItem(itemId) {
    var list = state.list.filter(function (it) { return it && it.id !== itemId; });
    await saveList(list);
  }

  /* ------------------------------------------------------------------ */
  /*  Events & storage                                                   */
  /* ------------------------------------------------------------------ */
  function wire() {
    $('startBtn').addEventListener('click', function () { startReading(); });
    $('themeSeg').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-value]');
      if (b) updateSetting('theme', b.getAttribute('data-value'));
    });
    $('fontSeg').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-value]');
      if (b) updateSetting('font', b.getAttribute('data-value'));
    });
    $('sizeDown').addEventListener('click', function () { updateSetting('fontSize', Math.max(14, state.settings.fontSize - 1)); });
    $('sizeUp').addEventListener('click', function () { updateSetting('fontSize', Math.min(30, state.settings.fontSize + 1)); });
    $('activateBtn').addEventListener('click', function () { activateLicense(); });
    $('licenseInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); activateLicense(); }
    });
    $('removeLicense').addEventListener('click', function () { removeLicense(); });
    $('langSel').addEventListener('change', function (ev) {
      var lang = I18n.normalizeLang(ev.target.value);
      state.langPref = lang;
      state.lang = lang;
      render();
      storageSet({ cr_lang: lang });
      notifyTab();
    });
    $('listSearch').addEventListener('input', function (ev) {
      state.listSearch = ev.target.value || '';
      renderItems();
    });
  }

  function storageChanged(changes, area) {
    if (area !== 'local') return;
    if (changes.cr_settings && changes.cr_settings.newValue) state.settings = sanitizeSettings(changes.cr_settings.newValue);
    if (changes.cr_license) state.license = changes.cr_license.newValue || null;
    if (changes.cr_md_usage && changes.cr_md_usage.newValue) state.usage = changes.cr_md_usage.newValue;
    if (changes.cr_reading_list) state.list = Array.isArray(changes.cr_reading_list.newValue) ? changes.cr_reading_list.newValue : [];
    if (changes.cr_lang) {
      state.langPref = changes.cr_lang.newValue || '';
      state.lang = resolveLang();
    }
    render();
  }

  async function refreshAll() {
    var o = await storageGet(['cr_settings', 'cr_lang', 'cr_license', 'cr_md_usage', 'cr_reading_list']);
    state.settings = sanitizeSettings(o.cr_settings);
    state.langPref = o.cr_lang || '';
    state.lang = resolveLang();
    state.license = o.cr_license || null;
    state.usage = (o.cr_md_usage && o.cr_md_usage.month === monthKey()) ? o.cr_md_usage : { month: monthKey(), count: 0 };
    state.list = Array.isArray(o.cr_reading_list) ? o.cr_reading_list : [];
    render();
  }

  async function init() {
    var sel = $('langSel');
    for (var i = 0; i < I18n.LANGS.length; i++) {
      var opt = document.createElement('option');
      opt.value = I18n.LANGS[i];
      opt.textContent = I18n.LANG_LABELS[I18n.LANGS[i]];
      sel.appendChild(opt);
    }
    wire();
    if (chrome.storage && chrome.storage.onChanged) chrome.storage.onChanged.addListener(storageChanged);
    if (chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(function (msg) {
        if (msg && msg.type === 'CR_DATA_CHANGED') refreshAll();
      });
    }
    await refreshAll();
    await detectTab();
  }

  window.__crPopup = {
    getState: function () {
      return {
        settings: state.settings,
        lang: state.lang,
        langPref: state.langPref,
        license: state.license,
        pro: isPro(),
        list: state.list,
        usage: state.usage,
        tabId: state.tabId,
        status: state.status,
        statusKind: state.statusKind,
        freeLeft: usageLeft()
      };
    },
    attachTab: function (id) { state.tabId = id; },
    applyLanguage: async function (lang) {
      var l = I18n.normalizeLang(lang);
      state.langPref = l;
      state.lang = l;
      render();
      await storageSet({ cr_lang: l });
      notifyTab();
      return l;
    },
    setSettings: async function (patch) {
      state.settings = sanitizeSettings(Object.assign({}, state.settings, patch));
      render();
      await storageSet({ cr_settings: state.settings });
      notifyTab();
    },
    startReading: startReading,
    activateLicense: activateLicense,
    addTag: addTag,
    refresh: refreshAll
  };

  init();
})();
