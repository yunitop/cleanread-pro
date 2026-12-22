# CleanRead Pro — Reader Mode, Markdown & PDF (Chrome Extension, Manifest V3)

**CleanRead Pro** turns any web page into a clean reading view — ads, banners, sidebars and popups removed — with adjustable font, size, line height, column width and three themes (light by default). Copy the clean text/HTML, or keep the article as **Markdown**, **PDF** or a standalone **HTML** archive.

- 🔒 **100% on-device** — no servers, no analytics, no advertising, no remote code. Page content never leaves the browser.
- ⚡ **Manifest V3, minimal permissions** — `activeTab`, `scripting`, `storage`, plus the single host permission `https://api.gumroad.com/*` used only to verify a Pro license key. No content script on every site.
- 📖 **One-click reader** — a bundled Readability-style parser (no DOM library, no network) finds the article and strips everything else.
- 🎨 **Reader controls** — Light / Sepia / Dark theme (light default), Sans / Serif / Mono, text size 14–30px, line height 1.5–2.0, width 600/720/900px, reading time, word count.
- 🔎 **Search in article** — highlights every match, jumps between matches, never modifies the underlying text.
- 📋 **Copy** — clean text or HTML to the clipboard.
- 📝 **Markdown export** — `.md` with YAML frontmatter (`title`, `url`, `author`, `date`, `site`, `saved`, `reading_time`) — Notion / Obsidian friendly. Free plan: 5 exports per calendar month with a preview before download. Pro: unlimited.
- 🖨 **PDF** — print-optimised document (page margins, repeating header/footer on every page, smart page breaks, no clipped images); choose *Save as PDF* in the print dialog. Pro.
- 🗄 **Offline HTML** — a single self-contained `.html` file. Pro.
- 📚 **Reading list** — save articles locally with full text, search them and organise with tags. Stored only in `chrome.storage.local`. Pro.
- 🌍 **5 UI languages** — English · 한국어 · 日本語 · Tiếng Việt · 繁體中文 (detected from the browser, switchable in the popup).
- ⌨️ **Shortcut** — `Alt+Shift+R` toggles the reader on any page.

Repository: <https://github.com/yunitop/cleanread-pro> · Privacy policy: <https://yunitop.github.io/cleanread-pro/privacy.html>

---

## 1. Install (Load unpacked)

1. Clone this repository.
2. Open `chrome://extensions` in Chrome (114+).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select this folder (`cleanread-pro/` — the one containing `manifest.json`).
5. Pin **CleanRead Pro** to the toolbar.

## 2. How to use

### Free
1. Open any article page and click the **CleanRead Pro** icon (or press `Alt+Shift+R`).
2. Press **Start reading** — the reader overlay opens with the default eye-friendly **Light** theme.
3. Adjust the toolbar:
   - **Theme** — Light / Sepia / Dark
   - **Font** — Sans / Serif / Mono
   - **A− / A+** — text size; the dropdown next to it sets line height; **Narrow / Medium / Wide** sets column width
   - **Search** — type to highlight matches; the counter shows `1/12`; `‹ ›` (or Enter / Shift+Enter) move between matches
   - **Copy text** / **Copy HTML** — clipboard
   - **Markdown** — on the free plan a preview modal opens; press **Download .md** to save (5 per calendar month)
   - **HTML** / **PDF** / **Save** — Pro features (see below)
4. Press `Esc` or the ✕ button to leave the reader.

### Pro ($14.99 lifetime)
- **Unlimited Markdown export** — one click downloads `title-slug.md`.
- **HTML** — downloads a standalone offline archive (`title-slug.html`) with inline CSS and no scripts.
- **PDF** — builds a print-optimised document in a hidden frame and opens Chrome's print dialog; pick *Save as PDF*.
- **Reading list** — press **Save** in the reader. Open the popup to search saved articles, add/remove tags, filter by tag, open the original or delete.

### Pro license key
- Buy at <https://goodpicklab.gumroad.com/l/cleanread-pro>. You receive a Gumroad license key (`XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX`).
- Open the popup → **CleanRead Pro** → paste the key → **Activate**.
- The key is verified online once with Gumroad's license API (`POST https://api.gumroad.com/v2/licenses/verify`, `product_id=...`, `increment_uses_count=false`). Refunded or chargebacked purchases are rejected. Only the key and verification time are stored locally.
- **Offline demo / reviewer key (no network):** `CLRD-N3ZH-P25W-AEEC` — format `CLRD-XXXX-XXXX-CCCC` (checksum). Accepted for Chrome Web Store reviewers and local testing only; buyers receive Gumroad keys. Generate extra demo keys with:

  ```bash
  node scripts/gen-key.mjs "reviewer-label"
  ```

- ⚠️ `config.js` ships with `GUMROAD_PRODUCT_ID: ''` (empty) because the Gumroad product has not been published yet. **Before publishing:** create *CleanRead Pro* on Gumroad ($14.99) and paste its `product_id` into `config.js` (clearly marked `▼▼▼ GUMROAD PRODUCT ID — PASTE HERE ▼▼▼`), then rebuild the ZIP. Until then, Gumroad-format keys show the “store not connected” message and the demo key still works.

## 3. Permissions & privacy

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Temporary access to the current tab **only after you click the extension icon or use its shortcut**. Used to read the page HTML and show the reader overlay. No `<all_urls>`. |
| `scripting` | Injects the reader bundle (`config.js`, `src/lib/*`, `content/*`) into the active tab on demand. |
| `storage` | Saves settings, UI language, license key, monthly Markdown counter and the reading list in `chrome.storage.local`. |
| `https://api.gumroad.com/*` (host permission) | Used only when you press **Activate** with a Pro license key: sends the key to Gumroad's license API to confirm the purchase. No page content, reading list or browsing data is sent. |

- No `tabs`, `downloads`, `clipboardWrite`, `contextMenus`, `history` or any `<all_urls>` host permission. Clipboard and file downloads use standard web APIs from the content script / popup.
- **No network requests** in runtime code except the Gumroad license verification in `src/lib/license.js` when activating a Pro key (enforced by a unit test that scans the sources). Demo keys validate offline.
- Page parsing, exports and the reading list are 100% local.
- Full policy in 5 languages: [`privacy.html`](privacy.html).

## 4. Project layout

```
manifest.json               MV3 manifest (activeTab, scripting, storage; api.gumroad.com)
config.js                   GUMROAD_PRODUCT_ID (fill before publishing), PURCHASE_URL, FREE_MD_LIMIT
_locales/{en,ko,ja,vi,zh_TW}/messages.json   Manifest name / description
background/service-worker.js   Injects the reader on demand; relays popup + shortcut toggles
content/reader-style.js     Shadow-DOM stylesheet string (themes, typography, toolbar, modal)
content/content.js          Reader overlay controller (search, copy, exports, reading list, modals)
src/lib/reader-core.js      Minimal HTML parser, Readability-style extractor, Markdown + HTML builders
src/lib/i18n.js             UI dictionary for 5 languages + helpers
src/lib/license.js          Gumroad verification + offline checksum demo keys
popup/popup.html|css|js     Start reader, quick settings, Pro activation, reading list, language
icons/                      16 / 32 / 48 / 128 px PNG + 512 preview (scripts/make_icons.py)
scripts/                    make_icons.py, gen-key.mjs, build-zip.mjs
tests/                      node:test unit suites + real-Chrome E2E (tests/e2e)
privacy.html                Privacy policy (5 languages, GitHub Pages)
STORE_LISTING.md            Chrome Web Store submission package (copy, permissions, reviewer notes)
```

### How extraction works (no external libraries)

`src/lib/reader-core.js` is a dependency-free UMD module that runs both in the content script and in Node:

1. **Tolerant HTML parser** → a small tree (handles void tags, optional end tags such as `<p>`/`<li>`, raw `<script>/<style>`, entities).
2. **Noise pruning** → removes scripts, styles, iframes, forms, nav/footer/aside, role/hidden/aria-hidden elements, and class/id noise (ads, banners, popups, cookies, newsletter, related, comments, sidebar, share, …).
3. **Candidate scoring** (Readability-style) → scores parents/grandparents of paragraph-like blocks by text length, commas and link density, with bonuses for `<article>`/`<main>` and content-like class names.
4. **Cleaning** → whitelists semantic tags and attributes, resolves relative URLs to absolute, drops `javascript:` links and 1×1 tracking pixels, removes the duplicate `<h1>` title, converts divs into paragraphs, keeps lists, quotes, code blocks, figures and tables.
5. **Metadata** → Open Graph / meta / `<time>` / `<h1>` / `<link rel=canonical>`, normalized dates (`YYYY-MM-DD`), reading time (220 units/min, CJK-aware), word count, excerpt.
6. **Outputs** → sanitized `contentHtml`, plain `text`, Markdown (`toMarkdown`, `buildFrontmatter`, `buildMarkdown`), standalone archive (`buildStandaloneHtml`) and print-optimised document (`buildPrintHtml`).

## 5. Development & verification

```bash
npm test            # node --test tests/*.test.js  (unit tests: extraction, markdown, i18n, manifest, license)
npm run test:e2e    # real Chrome + unpacked extension via playwright-core (tests/e2e/run-ext-tests.mjs)
npm run icons       # regenerate PNG icons
npm run gen-key -- "label"   # offline demo key
npm run build:zip   # -> ../downloads/cleanread-pro-v1.0.0.zip
```

The E2E suite loads the unpacked extension in Chrome, grants `activeTab` via CDP `Extensions.triggerAction`, opens the popup, and drives the real reader overlay on a fixture article page stuffed with ads, a sidebar, a cookie notice and a newsletter popup. It checks extraction, theme/font/size/line-height/width switching, in-article search, clipboard copy, free Markdown preview + 5/month limit + upgrade modal, demo-key activation, Pro Markdown/HTML/PDF exports, the reading list (save, search, tags, delete), 5-language switching and `Esc` to close — and asserts zero console errors.

## 6. License

Proprietary — see [`LICENSE`](LICENSE). © 2026 DESIGNGAGE (Jino) / Goodpick Lab.
