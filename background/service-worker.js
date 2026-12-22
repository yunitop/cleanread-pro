/* CleanRead Pro — MV3 service worker.
 * Injects the reader bundle into the active tab on demand (activeTab + scripting)
 * and relays toggle requests from the popup or the keyboard shortcut. No network.
 */
'use strict';

const READER_FILES = [
  'config.js',
  'src/lib/i18n.js',
  'src/lib/reader-core.js',
  'src/lib/license.js',
  'content/reader-style.js',
  'content/content.js'
];

async function toggleReader(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: READER_FILES });
  return chrome.tabs.sendMessage(tabId, { type: 'CR_TOGGLE' });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'CR_OPEN' || msg.type === 'CR_TOGGLE') {
    const tabId = msg.tabId != null ? msg.tabId : (sender.tab && sender.tab.id);
    if (tabId == null) {
      sendResponse({ ok: false, error: 'no_tab' });
      return;
    }
    toggleReader(tabId)
      .then((result) => sendResponse({ ok: true, result: result || null }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-reader') return;
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs && tabs[0];
    if (tab && tab.id != null) await toggleReader(tab.id);
  } catch (e) {
    // Restricted pages (chrome://, Web Store) cannot be scripted; ignore.
  }
});
