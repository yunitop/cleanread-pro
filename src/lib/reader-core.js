/*!
 * CleanRead Pro — lightweight Readability-style article extractor, Markdown
 * converter and standalone HTML builder. 100% local, zero dependencies.
 * Works in the browser (window.CleanReadCore) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CleanReadCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /*  Entities                                                           */
  /* ------------------------------------------------------------------ */
  var NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
    ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019',
    ldquo: '\u201c', rdquo: '\u201d', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
    middot: '\u00b7', bull: '\u2022', laquo: '\u00ab', raquo: '\u00bb', times: '\u00d7',
    divide: '\u00f7', deg: '\u00b0', euro: '\u20ac', pound: '\u00a3', yen: '\u00a5',
    cent: '\u00a2', sect: '\u00a7', para: '\u00b6', shy: '\u00ad', thinsp: '\u2009',
    ensp: '\u2002', emsp: '\u2003', zwj: '\u200d', zwnj: '\u200c', larr: '\u2190',
    rarr: '\u2192', uarr: '\u2191', darr: '\u2193', harr: '\u2194', hearts: '\u2665',
    star: '\u2606', check: '\u2713', times: '\u00d7'
  };

  function decodeEntities(s) {
    if (!s || s.indexOf('&') === -1) return s || '';
    return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, function (m, body) {
      if (body.charAt(0) === '#') {
        var hex = body.charAt(1) === 'x' || body.charAt(1) === 'X';
        var code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!isFinite(code) || code < 1 || code > 0x10ffff) return m;
        try { return String.fromCodePoint(code); } catch (e) { return m; }
      }
      var key = body.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : m;
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ */
  /*  Minimal HTML parser (tolerant, no DOM)                             */
  /* ------------------------------------------------------------------ */
  var VOID_TAGS = {
    area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1,
    meta: 1, param: 1, source: 1, track: 1, wbr: 1
  };
  var RAW_TEXT_TAGS = { script: 1, style: 1, noscript: 1, template: 1 };
  var P_CLOSERS = {
    address: 1, article: 1, aside: 1, blockquote: 1, details: 1, div: 1, dl: 1,
    fieldset: 1, figcaption: 1, figure: 1, footer: 1, form: 1, h1: 1, h2: 1, h3: 1,
    h4: 1, h5: 1, h6: 1, header: 1, hgroup: 1, hr: 1, main: 1, menu: 1, nav: 1,
    ol: 1, p: 1, pre: 1, section: 1, table: 1, ul: 1
  };

  function parseHTML(html) {
    html = String(html == null ? '' : html);
    var doc = { type: 'document', tag: '#document', attrs: {}, children: [] };
    var stack = [doc];
    var i = 0;
    var len = html.length;

    function current() { return stack[stack.length - 1]; }
    function pushText(raw) {
      if (!raw) return;
      var text = decodeEntities(raw);
      var parent = current();
      var last = parent.children[parent.children.length - 1];
      if (last && last.type === 'text') last.text += text;
      else parent.children.push({ type: 'text', text: text });
    }
    function popTo(name) {
      for (var k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === name) { stack.length = k; return true; }
      }
      return false;
    }
    function autoClose(newTag) {
      var top = current();
      if (!top || top.type !== 'element') return;
      if (top.tag === 'p' && P_CLOSERS[newTag]) stack.pop();
      else if (top.tag === 'li' && newTag === 'li') stack.pop();
      else if ((top.tag === 'td' || top.tag === 'th') && (newTag === 'td' || newTag === 'th' || newTag === 'tr')) stack.pop();
      else if (top.tag === 'tr' && newTag === 'tr') stack.pop();
    }

    while (i < len) {
      var lt = html.indexOf('<', i);
      if (lt === -1) { pushText(html.slice(i)); break; }
      if (lt > i) pushText(html.slice(i, lt));
      var c1 = html.charAt(lt + 1);
      if (c1 === '!') {
        if (html.substr(lt, 4) === '<!--') {
          var cend = html.indexOf('-->', lt + 4);
          i = cend === -1 ? len : cend + 3;
        } else {
          var dend = html.indexOf('>', lt + 2);
          i = dend === -1 ? len : dend + 1;
        }
        continue;
      }
      if (c1 === '?') {
        var pend = html.indexOf('>', lt + 2);
        i = pend === -1 ? len : pend + 1;
        continue;
      }
      if (c1 === '/') {
        var j = lt + 2;
        while (j < len && /\s/.test(html.charAt(j))) j++;
        var nameStart = j;
        while (j < len && /[a-zA-Z0-9:-]/.test(html.charAt(j))) j++;
        var closeName = html.slice(nameStart, j).toLowerCase();
        while (j < len && html.charAt(j) !== '>') j++;
        i = j < len ? j + 1 : len;
        if (closeName) popTo(closeName);
        continue;
      }
      if (!/[a-zA-Z]/.test(c1)) { pushText('<'); i = lt + 1; continue; }

      var p = lt + 1;
      var nStart = p;
      while (p < len && /[a-zA-Z0-9:-]/.test(html.charAt(p))) p++;
      var tag = html.slice(nStart, p).toLowerCase();
      var attrs = {};
      var selfClosing = false;
      while (p < len) {
        while (p < len && /\s/.test(html.charAt(p))) p++;
        if (p >= len) break;
        var c = html.charAt(p);
        if (c === '>') { p++; break; }
        if (c === '/') { selfClosing = true; p++; continue; }
        var aStart = p;
        while (p < len && !/[\s=>\/]/.test(html.charAt(p))) p++;
        var aName = html.slice(aStart, p).toLowerCase();
        if (!aName) { p++; continue; }
        while (p < len && /\s/.test(html.charAt(p))) p++;
        var aValue = '';
        if (html.charAt(p) === '=') {
          p++;
          while (p < len && /\s/.test(html.charAt(p))) p++;
          var q = html.charAt(p);
          if (q === '"' || q === "'") {
            p++;
            var vEnd = html.indexOf(q, p);
            if (vEnd === -1) { aValue = html.slice(p); p = len; }
            else { aValue = html.slice(p, vEnd); p = vEnd + 1; }
          } else {
            var vStart = p;
            while (p < len && !/[\s>]/.test(html.charAt(p))) p++;
            aValue = html.slice(vStart, p);
          }
        }
        attrs[aName] = decodeEntities(aValue);
      }
      i = p;
      autoClose(tag);
      var el = { type: 'element', tag: tag, attrs: attrs, children: [] };
      current().children.push(el);
      if (RAW_TEXT_TAGS[tag] && !selfClosing) {
        var re = new RegExp('<\\/\\s*' + tag + '\\s*>', 'i');
        var rest = html.slice(i);
        var mm = re.exec(rest);
        var rawEnd = mm ? i + mm.index : len;
        el.children.push({ type: 'text', text: html.slice(i, rawEnd), raw: true });
        i = mm ? i + mm.index + mm[0].length : len;
      } else if (!VOID_TAGS[tag] && !selfClosing) {
        stack.push(el);
      }
    }
    return doc;
  }

  /* ------------------------------------------------------------------ */
  /*  Tree helpers                                                       */
  /* ------------------------------------------------------------------ */
  function isEl(n) { return !!(n && n.type === 'element'); }
  function attr(n, name) {
    return n && n.attrs && Object.prototype.hasOwnProperty.call(n.attrs, name) ? n.attrs[name] : '';
  }
  function hasAttr(n, name) {
    return !!(n && n.attrs && Object.prototype.hasOwnProperty.call(n.attrs, name));
  }
  function classId(n) {
    return ((attr(n, 'class') || '') + ' ' + (attr(n, 'id') || '')).toLowerCase();
  }
  function textContent(n) {
    if (!n) return '';
    if (n.type === 'text') return n.text || '';
    var out = '';
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) out += textContent(kids[i]);
    return out;
  }
  function walkElements(node, fn) {
    var kids = (node && node.children) || [];
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.type === 'element') { fn(k); walkElements(k, fn); }
    }
  }
  function findElement(root, pred) {
    var kids = (root && root.children) || [];
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.type === 'element') {
        if (pred(k)) return k;
        var found = findElement(k, pred);
        if (found) return found;
      }
    }
    return null;
  }
  function collapse(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  /* ------------------------------------------------------------------ */
  /*  Metadata                                                           */
  /* ------------------------------------------------------------------ */
  function isoDate(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) return '';
    var m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m) return m[1];
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      var y = d.getFullYear();
      var mo = ('0' + (d.getMonth() + 1)).slice(-2);
      var da = ('0' + d.getDate()).slice(-2);
      return y + '-' + mo + '-' + da;
    }
    return s;
  }

  function cleanDocTitle(t) {
    t = collapse(t);
    var parts = t.split(/\s+[|\u2013\u2014\u00b7\u2022\u00bb]\s+|\s+-\s+/);
    if (parts.length > 1) {
      var last = parts[parts.length - 1].trim();
      if (last.length >= 1 && last.length <= 40) {
        parts.pop();
        var joined = parts.join(' \u2014 ').trim();
        if (joined) return joined;
      }
    }
    return t;
  }

  function hostnameOf(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function collectMetadata(doc, opts) {
    var m = {
      docTitle: '', ogTitle: '', h1: '', siteName: '', byline: '', date: '',
      description: '', descMeta: '', image: '', ogUrl: '', lang: '', canonical: '',
      locale: '', timeDatetime: ''
    };
    walkElements(doc, function (el) {
      var tag = el.tag;
      if (tag === 'title' && !m.docTitle) {
        m.docTitle = collapse(textContent(el));
      } else if (tag === 'meta') {
        var key = collapse(attr(el, 'property') || attr(el, 'name') || attr(el, 'itemprop')).toLowerCase();
        var content = collapse(attr(el, 'content'));
        if (!key || !content) return;
        if (key === 'og:title' || key === 'twitter:title') { if (!m.ogTitle) m.ogTitle = content; }
        else if (key === 'og:site_name') { if (!m.siteName) m.siteName = content; }
        else if (key === 'og:description' || key === 'twitter:description') { if (!m.description) m.description = content; }
        else if (key === 'description') { if (!m.descMeta) m.descMeta = content; }
        else if (key === 'og:image' || key === 'twitter:image') { if (!m.image) m.image = content; }
        else if (key === 'og:url') { if (!m.ogUrl) m.ogUrl = content; }
        else if (key === 'article:published_time' || key === 'datepublished' || key === 'date' || key === 'pubdate' || key === 'dc.date.issued') {
          if (!m.date) m.date = content;
        }
        else if (key === 'author' || key === 'article:author' || key === 'byl') {
          if (!m.byline && content && !/^https?:\/\//i.test(content) && content.charAt(0) !== '@') m.byline = content;
        }
        else if (key === 'og:locale') { if (!m.locale) m.locale = content; }
      } else if (tag === 'html') {
        if (attr(el, 'lang') && !m.lang) m.lang = collapse(attr(el, 'lang'));
      } else if (tag === 'link') {
        if (collapse(attr(el, 'rel')).toLowerCase() === 'canonical' && attr(el, 'href') && !m.canonical) m.canonical = attr(el, 'href');
      } else if (tag === 'time') {
        if (!m.timeDatetime && attr(el, 'datetime')) m.timeDatetime = collapse(attr(el, 'datetime'));
      } else if (tag === 'h1' && !m.h1) {
        m.h1 = collapse(textContent(el));
      }
    });

    var byline = m.byline;
    var relAuthor = findElement(doc, function (el) { return el.tag === 'a' && /(^|\s)author(\s|$)/i.test(attr(el, 'rel') || ''); });
    if (!byline && relAuthor) byline = collapse(textContent(relAuthor));
    if (!byline) {
      var byEl = findElement(doc, function (el) {
        if (!isEl(el) || el.tag === 'a' || el.tag === 'meta') return false;
        return /(^|[\s_-])(byline|author-name|article-author|post-author)([\s_-]|$)/.test(classId(el));
      });
      if (byEl) byline = collapse(textContent(byEl)).replace(/^(by|written by)\s+/i, '');
    }

    var date = isoDate(m.date) || isoDate(m.timeDatetime);
    var canonical = m.canonical ? resolveUrl(m.canonical, opts.url || '') : '';
    var title = m.ogTitle || m.h1 || cleanDocTitle(m.docTitle);
    var description = m.description || m.descMeta || '';
    var siteName = m.siteName || hostnameOf(canonical || opts.url || '');
    var lang = m.lang || (opts.lang ? String(opts.lang) : '') || (m.locale ? m.locale.split(/[-_]/)[0] : '') || 'en';

    return {
      title: collapse(title),
      byline: collapse(byline),
      date: date,
      description: collapse(description),
      image: m.image ? resolveUrl(m.image, opts.url || canonical || '') : '',
      siteName: collapse(siteName),
      url: opts.url || canonical || m.ogUrl || '',
      lang: lang,
      canonical: canonical || m.ogUrl || ''
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Noise removal                                                      */
  /* ------------------------------------------------------------------ */
  var REMOVE_TAGS = {
    script: 1, style: 1, noscript: 1, template: 1, iframe: 1, svg: 1, canvas: 1,
    object: 1, embed: 1, form: 1, button: 1, input: 1, select: 1, textarea: 1,
    dialog: 1, video: 1, audio: 1, map: 1, link: 1, meta: 1, base: 1, title: 1,
    head: 1, nav: 1, footer: 1, aside: 1
  };

  var NOISE_RE = /(^|[\s_-])(ad|ads|adsbygoogle|adbox|adslot|advert|advertisement|advertising|advertorial|adsense|sponsor|sponsored|promo|promoted|promotion|banner|popup|pop-up|modal|overlay|lightbox|cookie|cookies|consent|gdpr|newsletter|subscribe|subscription|signup|social|share|sharing|sharebar|related|recommend|recommended|trending|popular|outbrain|taboola|sidebar|widget|comment|comments|disqus|breadcrumb|breadcrumbs|menu|nav|navbar|navigation|masthead|paywall|regwall|toolbar|skip|skiplink|cta|float|floating|sticky)([\s_-]|$)/;

  var CONTENT_NOISE_RE = /(^|[\s_-])(byline|author|authors|author-box|article-author|post-author|meta|article-meta|post-meta|entry-meta|dateline|share|sharebar|social-share|tags|tag-list|cat-links|breadcrumb|breadcrumbs|relpost|read-more|readmore)([\s_-]|$)/;

  var POSITIVE_RE = /(article|content|post|entry|story|main|prose|body|text|blog|markdown|rich-text|readability|hentry)/i;

  function isNoiseElement(el, ancestors) {
    var tag = el.tag;
    if (REMOVE_TAGS[tag]) return true;
    if (tag === 'header') {
      // Keep an article header (title/byline inside <article>); drop site headers.
      var inArticle = false;
      for (var i = 0; i < ancestors.length; i++) if (ancestors[i] === 'article') inArticle = true;
      if (!inArticle) return true;
    }
    var role = (attr(el, 'role') || '').toLowerCase();
    if (role === 'navigation' || role === 'banner' || role === 'contentinfo' || role === 'complementary' ||
        role === 'dialog' || role === 'alertdialog' || role === 'menu' || role === 'menubar' || role === 'search') return true;
    if (hasAttr(el, 'hidden')) return true;
    if ((attr(el, 'aria-hidden') || '').toLowerCase() === 'true') return true;
    var style = (attr(el, 'style') || '').toLowerCase().replace(/\s+/g, '');
    if (style.indexOf('display:none') !== -1 || style.indexOf('visibility:hidden') !== -1) return true;
    var ci = classId(el);
    if (ci && NOISE_RE.test(ci)) return true;
    return false;
  }

  function pruneNoise(node, ancestors) {
    ancestors = ancestors || [];
    if (!node || !node.children) return;
    var kept = [];
    for (var i = 0; i < node.children.length; i++) {
      var ch = node.children[i];
      if (ch.type === 'element') {
        if (isNoiseElement(ch, ancestors)) continue;
        pruneNoise(ch, ancestors.concat(ch.tag));
        kept.push(ch);
      } else {
        kept.push(ch);
      }
    }
    node.children = kept;
  }

  /* ------------------------------------------------------------------ */
  /*  Candidate scoring                                                  */
  /* ------------------------------------------------------------------ */
  var SCORED_BLOCKS = { p: 1, pre: 1, blockquote: 1, td: 1 };

  function linkDensity(el) {
    var total = collapse(textContent(el)).length;
    if (!total) return 0;
    var linkChars = 0;
    walkElements(el, function (n) {
      if (n.tag === 'a') linkChars += collapse(textContent(n)).length;
    });
    return Math.min(1, linkChars / total);
  }

  function findCandidate(doc) {
    var scores = [];
    var byEl = new Map();

    function addScore(el, val) {
      if (!el || el.type !== 'element') return;
      var rec = byEl.get(el);
      if (!rec) { rec = { el: el, raw: 0 }; byEl.set(el, rec); scores.push(rec); }
      rec.raw += val;
    }
    function scan(node, parent, grand) {
      var kids = node.children || [];
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        if (el.type !== 'element') continue;
        if (SCORED_BLOCKS[el.tag]) {
          var t = collapse(textContent(el));
          var len = t.length;
          if (len >= 30) {
            var commas = (t.match(/[,，、。]/g) || []).length;
            var s = 1 + commas + Math.min(Math.floor(len / 100), 3);
            addScore(parent, s);
            addScore(grand, s / 2);
          }
        }
        scan(el, node, parent);
      }
    }
    scan(doc, null, null);

    var best = null;
    var bestScore = 0;
    for (var j = 0; j < scores.length; j++) {
      var el2 = scores[j].el;
      var text = collapse(textContent(el2));
      if (text.length < 100) continue;
      var ld = linkDensity(el2);
      var score = scores[j].raw * (1 - ld);
      if (el2.tag === 'article') score += 10;
      else if (el2.tag === 'main') score += 5;
      var ci = classId(el2);
      if (ci && POSITIVE_RE.test(ci)) score += 8;
      if (ci && NOISE_RE.test(ci)) score *= 0.3;
      if (score > bestScore) { bestScore = score; best = el2; }
    }
    if (best) return best;

    var fb = null;
    var fbLen = 0;
    walkElements(doc, function (el) {
      if (el.tag === 'article' || el.tag === 'main') {
        var t2 = collapse(textContent(el));
        if (t2.length > fbLen && linkDensity(el) < 0.5) { fb = el; fbLen = t2.length; }
      }
    });
    if (fb && fbLen >= 80) return fb;

    var body = findElement(doc, function (n) { return n.tag === 'body'; });
    return body || doc;
  }

  /* ------------------------------------------------------------------ */
  /*  Content cleaning                                                   */
  /* ------------------------------------------------------------------ */
  var ALLOWED_TAGS = {
    p: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1,
    blockquote: 1, pre: 1, code: 1, strong: 1, b: 1, em: 1, i: 1, u: 1, s: 1,
    del: 1, mark: 1, a: 1, img: 1, figure: 1, figcaption: 1, hr: 1, br: 1,
    table: 1, thead: 1, tbody: 1, tfoot: 1, tr: 1, th: 1, td: 1, time: 1,
    span: 1, small: 1, sub: 1, sup: 1, cite: 1, q: 1, abbr: 1
  };
  var BLOCK_TAGS = {
    p: 1, div: 1, section: 1, article: 1, main: 1, header: 1, footer: 1, aside: 1,
    h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1, blockquote: 1,
    pre: 1, figure: 1, table: 1, hr: 1, dl: 1, dt: 1, dd: 1
  };
  var VOID_OUT = { img: 1, br: 1, hr: 1 };

  function sameTitle(a, b) {
    function norm(s) {
      return collapse(s).toLowerCase().replace(/[\s\u200b]+/g, '').replace(/[.,:;!?'"“”‘’()\-–—|·]/g, '');
    }
    var na = norm(a);
    return !!na && na === norm(b);
  }

  function resolveUrl(href, baseUrl) {
    if (href == null) return '';
    var h = String(href).trim();
    if (!h) return '';
    if (/^(javascript|data|vbscript|about):/i.test(h)) return '';
    if (h.charAt(0) === '#') return '';
    try {
      if (baseUrl) return new URL(h, baseUrl).href;
      return new URL(h).href;
    } catch (e) {
      return h;
    }
  }

  function cleanImageAttrs(el, baseUrl) {
    var raw = attr(el, 'src') || attr(el, 'data-src') || attr(el, 'data-lazy-src') || attr(el, 'data-original') || attr(el, 'data-url') || '';
    var src = resolveUrl(raw, baseUrl);
    if (!src) return null;
    if (!/^(https?:|data:image\/)/i.test(src)) return null;
    if (attr(el, 'width') === '1' || attr(el, 'height') === '1') return null;
    if (/(^|[/_.\-])(pixel|tracker|beacon|spacer|1x1|transparent)([/_.\-?]|$)/i.test(src)) return null;
    var out = { src: src, alt: collapse(attr(el, 'alt')).slice(0, 300) };
    var title = collapse(attr(el, 'title'));
    if (title) out.title = title.slice(0, 300);
    return out;
  }

  function cleanLinkAttrs(el, baseUrl) {
    var href = resolveUrl(attr(el, 'href'), baseUrl);
    if (!href || !/^(https?:|mailto:)/i.test(href)) return null;
    var out = { href: href };
    var title = collapse(attr(el, 'title'));
    if (title) out.title = title.slice(0, 300);
    return out;
  }

  function elementAttrs(tag, el, baseUrl) {
    if (tag === 'td' || tag === 'th') {
      var out = {};
      if (/^\d+$/.test(attr(el, 'colspan'))) out.colspan = attr(el, 'colspan');
      if (/^\d+$/.test(attr(el, 'rowspan'))) out.rowspan = attr(el, 'rowspan');
      return out;
    }
    if (tag === 'ol') {
      return /^\d+$/.test(attr(el, 'start')) ? { start: attr(el, 'start') } : {};
    }
    if (tag === 'time' && attr(el, 'datetime')) return { datetime: collapse(attr(el, 'datetime')) };
    if (tag === 'abbr' && attr(el, 'title')) return { title: collapse(attr(el, 'title')).slice(0, 200) };
    return {};
  }

  function isContentNoise(el) {
    var ci = classId(el);
    if (!ci) return false;
    return NOISE_RE.test(ci) || CONTENT_NOISE_RE.test(ci);
  }

  function hasBlockChild(node) {
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (c.type === 'element' && BLOCK_TAGS[c.tag]) return true;
    }
    return false;
  }

  function cleanInline(node, out, ctx) {
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      var ch = kids[i];
      if (ch.type === 'text') {
        var txt = String(ch.text || '').replace(/\s+/g, ' ');
        if (!txt.trim()) {
          if (txt.indexOf(' ') !== -1 && out.length) out.push({ type: 'text', text: ' ' });
          continue;
        }
        out.push({ type: 'text', text: txt });
        continue;
      }
      if (ch.type !== 'element') continue;
      var tag = ch.tag;
      if (tag === 'br') { out.push({ type: 'element', tag: 'br', attrs: {}, children: [] }); continue; }
      if (tag === 'img') {
        var ia = cleanImageAttrs(ch, ctx.baseUrl);
        if (ia) out.push({ type: 'element', tag: 'img', attrs: ia, children: [] });
        continue;
      }
      if (tag === 'a') {
        var aAttrs = cleanLinkAttrs(ch, ctx.baseUrl);
        var aKids = [];
        cleanInline(ch, aKids, ctx);
        if (!aKids.length) continue;
        if (aAttrs) out.push({ type: 'element', tag: 'a', attrs: aAttrs, children: aKids });
        else for (var ak = 0; ak < aKids.length; ak++) out.push(aKids[ak]);
        continue;
      }
      if (tag === 'code') {
        var codeText = collapse(textContent(ch));
        if (codeText) out.push({ type: 'element', tag: 'code', attrs: {}, children: [{ type: 'text', text: codeText }] });
        continue;
      }
      if (tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i' || tag === 'del' || tag === 's' ||
          tag === 'mark' || tag === 'u' || tag === 'sub' || tag === 'sup' || tag === 'small' || tag === 'cite' ||
          tag === 'q' || tag === 'abbr' || tag === 'time') {
        var wrapTag = tag;
        if (wrapTag === 'b') wrapTag = 'strong';
        if (wrapTag === 'i') wrapTag = 'em';
        if (wrapTag === 's') wrapTag = 'del';
        var inner = [];
        cleanInline(ch, inner, ctx);
        if (!inner.length) continue;
        out.push({ type: 'element', tag: wrapTag, attrs: elementAttrs(wrapTag, ch, ctx.baseUrl), children: inner });
        continue;
      }
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template' || tag === 'iframe' || tag === 'svg' || tag === 'button') continue;
      // span, font, unknown inline wrappers → unwrap
      cleanInline(ch, out, ctx);
    }
  }

  function cleanList(listEl, ctx) {
    if (isContentNoise(listEl)) return null;
    var textLen = collapse(textContent(listEl)).length;
    if (textLen < 2) return null;
    if (linkDensity(listEl) > 0.7 && textLen > 25) return null;
    var out = { type: 'element', tag: listEl.tag, attrs: elementAttrs(listEl.tag, listEl, ctx.baseUrl), children: [] };
    var kids = listEl.children || [];
    for (var i = 0; i < kids.length; i++) {
      var ch = kids[i];
      if (ch.type !== 'element') continue;
      if (ch.tag === 'li') {
        if (isContentNoise(ch)) continue;
        var li = { type: 'element', tag: 'li', attrs: {}, children: [] };
        cleanBlocks(ch, li.children, ctx);
        if (li.children.length) out.children.push(li);
      } else if (ch.tag === 'ul' || ch.tag === 'ol') {
        var nested = cleanList(ch, ctx);
        if (nested) out.children.push(nested);
      } else if (ch.tag === 'p' || ch.tag === 'div' || ch.tag === 'span' || ch.type === 'text') {
        var li2 = { type: 'element', tag: 'li', attrs: {}, children: [] };
        if (ch.type === 'text') {
          var tx = collapse(ch.text);
          if (tx) li2.children.push({ type: 'element', tag: 'p', attrs: {}, children: [{ type: 'text', text: tx }] });
        } else {
          cleanBlocks(ch, li2.children, ctx);
        }
        if (li2.children.length) out.children.push(li2);
      }
    }
    return out.children.length ? out : null;
  }

  function cleanTable(tableEl, ctx) {
    var rows = [];
    walkElements(tableEl, function (el) {
      if (el.tag !== 'tr') return;
      var cells = [];
      var kids = el.children || [];
      for (var i = 0; i < kids.length; i++) {
        var c = kids[i];
        if (c.type !== 'element' || (c.tag !== 'td' && c.tag !== 'th')) continue;
        var cell = { type: 'element', tag: c.tag, attrs: elementAttrs(c.tag, c, ctx.baseUrl), children: [] };
        cleanInline(c, cell.children, ctx);
        if (cell.children.length) cells.push(cell);
      }
      if (cells.length) rows.push(cells);
    });
    if (!rows.length) return null;
    var tbody = { type: 'element', tag: 'tbody', attrs: {}, children: [] };
    for (var r = 0; r < rows.length; r++) {
      tbody.children.push({ type: 'element', tag: 'tr', attrs: {}, children: rows[r] });
    }
    return { type: 'element', tag: 'table', attrs: {}, children: [tbody] };
  }

  function cleanHeading(el, out, ctx) {
    var tag = el.tag;
    var htext = collapse(textContent(el));
    if (!htext) return;
    if (tag === 'h1' && ctx.meta && sameTitle(htext, ctx.meta.title)) return;
    var ntag = tag === 'h1' ? 'h2' : (tag === 'h5' || tag === 'h6') ? 'h4' : tag;
    var hEl = { type: 'element', tag: ntag, attrs: {}, children: [] };
    cleanInline(el, hEl.children, ctx);
    if (hEl.children.length) out.push(hEl);
  }

  function cleanBlocks(node, out, ctx) {
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      var ch = kids[i];
      if (ch.type === 'text') {
        var lone = collapse(ch.text);
        if (lone) out.push({ type: 'element', tag: 'p', attrs: {}, children: [{ type: 'text', text: lone }] });
        continue;
      }
      if (ch.type !== 'element') continue;
      var tag = ch.tag;
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template' || tag === 'iframe' ||
          tag === 'form' || tag === 'button' || tag === 'svg' || tag === 'canvas' || tag === 'nav' || tag === 'aside' || tag === 'footer') continue;
      if (tag !== 'img' && tag !== 'br' && tag !== 'hr' && isContentNoise(ch)) continue;

      if (tag === 'img') {
        var ia = cleanImageAttrs(ch, ctx.baseUrl);
        if (ia) out.push({ type: 'element', tag: 'img', attrs: ia, children: [] });
        continue;
      }
      if (tag === 'br') continue;
      if (tag === 'hr') { out.push({ type: 'element', tag: 'hr', attrs: {}, children: [] }); continue; }
      if (tag === 'pre') {
        var preText = textContent(ch).replace(/^\n+/, '').replace(/\s+$/, '');
        if (preText.trim()) out.push({ type: 'element', tag: 'pre', attrs: {}, children: [{ type: 'text', text: preText }] });
        continue;
      }
      if (tag === 'table') {
        var tb = cleanTable(ch, ctx);
        if (tb) out.push(tb);
        continue;
      }
      if (tag === 'ul' || tag === 'ol') {
        var list = cleanList(ch, ctx);
        if (list) out.push(list);
        continue;
      }
      if (tag === 'figure') {
        var fig = { type: 'element', tag: 'figure', attrs: {}, children: [] };
        cleanBlocks(ch, fig.children, ctx);
        if (fig.children.length) out.push(fig);
        continue;
      }
      if (tag === 'figcaption') {
        if (linkDensity(ch) > 0.85) continue;
        var cap = { type: 'element', tag: 'figcaption', attrs: {}, children: [] };
        cleanInline(ch, cap.children, ctx);
        if (cap.children.length) out.push(cap);
        continue;
      }
      if (tag === 'blockquote') {
        var bq = { type: 'element', tag: 'blockquote', attrs: {}, children: [] };
        cleanBlocks(ch, bq.children, ctx);
        if (bq.children.length) out.push(bq);
        continue;
      }
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        cleanHeading(ch, out, ctx);
        continue;
      }
      if (tag === 'p') {
        if (linkDensity(ch) > 0.85) continue;
        var pEl = { type: 'element', tag: 'p', attrs: {}, children: [] };
        cleanInline(ch, pEl.children, ctx);
        if (pEl.children.length) out.push(pEl);
        continue;
      }
      if (tag === 'a' || tag === 'span' || tag === 'strong' || tag === 'em' || tag === 'b' || tag === 'i' ||
          tag === 'code' || tag === 'time' || tag === 'small' || tag === 'mark' || tag === 'u' || tag === 'del') {
        var loose = { type: 'element', tag: 'p', attrs: {}, children: [] };
        cleanInline(ch, loose.children, ctx);
        if (loose.children.length) out.push(loose);
        continue;
      }
      // containers: div, section, article, main, header, center, font, body, html, unknown
      var isRoot = tag === 'body' || tag === 'html' || tag === 'main' || tag === 'article';
      if (!isRoot && linkDensity(ch) > 0.7 && collapse(textContent(ch)).length > 25) continue;
      if (!hasBlockChild(ch)) {
        if (!collapse(textContent(ch))) continue;
        if (linkDensity(ch) > 0.85) continue;
        var asP = { type: 'element', tag: 'p', attrs: {}, children: [] };
        cleanInline(ch, asP.children, ctx);
        if (asP.children.length) out.push(asP);
      } else {
        cleanBlocks(ch, out, ctx);
      }
    }
  }

  function tidy(nodes) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.type === 'element') {
        if (n.children && n.children.length && n.tag !== 'img' && n.tag !== 'br' && n.tag !== 'hr' && n.tag !== 'pre') {
          n.children = tidy(n.children);
        }
        if (n.tag === 'p' && !collapse(textContent(n)) && !findElement(n, function (e) { return e.tag === 'img' || e.tag === 'br'; })) continue;
        if ((n.tag === 'ul' || n.tag === 'ol') && !n.children.length) continue;
        if (n.tag === 'li' && !n.children.length) continue;
        if (n.tag === 'figure' && !n.children.length) continue;
        if (n.tag === 'blockquote' && !n.children.length) continue;
      }
      out.push(n);
    }
    return out;
  }

  function serializeNodes(nodes) {
    var s = '';
    for (var i = 0; i < (nodes || []).length; i++) s += serializeNode(nodes[i]);
    return s;
  }
  function serializeNode(n) {
    if (n.type === 'text') return escapeHtml(n.text);
    var attrs = '';
    var a = n.attrs || {};
    for (var k in a) {
      if (Object.prototype.hasOwnProperty.call(a, k)) attrs += ' ' + k + '="' + escapeAttr(a[k]) + '"';
    }
    if (VOID_OUT[n.tag]) return '<' + n.tag + attrs + '>';
    return '<' + n.tag + attrs + '>' + serializeNodes(n.children || []) + '</' + n.tag + '>';
  }

  var INLINE_TAGS = {
    a: 1, strong: 1, b: 1, em: 1, i: 1, u: 1, s: 1, del: 1, mark: 1, code: 1,
    br: 1, span: 1, sub: 1, sup: 1, small: 1, time: 1, cite: 1, q: 1, abbr: 1
  };

  function inlineText(n) {
    if (n.type === 'text') return n.text || '';
    if (n.tag === 'br') return ' ';
    if (n.tag === 'img') return '';
    var s = '';
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) s += inlineText(kids[i]);
    return s;
  }

  function plainText(nodes) {
    var lines = [];
    function add(text) {
      var t = String(text || '').replace(/[ \t\u00a0]+/g, ' ').trim();
      if (t) lines.push(t);
    }
    function walk(arr) {
      var buf = '';
      function flush() { if (buf.trim()) add(buf); buf = ''; }
      for (var i = 0; i < arr.length; i++) {
        var n = arr[i];
        if (n.type === 'text') { buf += n.text; continue; }
        if (INLINE_TAGS[n.tag]) { buf += n.tag === 'br' ? ' ' : inlineText(n); continue; }
        flush();
        if (n.tag === 'p' || n.tag === 'h2' || n.tag === 'h3' || n.tag === 'h4' || n.tag === 'figcaption') {
          add(inlineText(n));
        } else if (n.tag === 'pre') {
          var raw = ((n.children || [])[0] || {}).text || '';
          if (raw.trim()) lines.push(raw.replace(/\s+$/, ''));
        } else if (n.tag === 'ul' || n.tag === 'ol') {
          for (var l = 0; l < (n.children || []).length; l++) walk(n.children[l].children || []);
        } else if (n.tag === 'table') {
          walkElements(n, function (tr) {
            if (tr.tag !== 'tr') return;
            var cells = [];
            for (var c = 0; c < (tr.children || []).length; c++) {
              var cell = tr.children[c];
              if (cell.type === 'element' && (cell.tag === 'td' || cell.tag === 'th')) cells.push(collapse(inlineText(cell)));
            }
            if (cells.length) add(cells.join(' | '));
          });
        } else if (n.tag === 'hr' || n.tag === 'img') {
          // skip
        } else {
          walk(n.children || []);
        }
      }
      flush();
    }
    walk(nodes || []);
    return lines.join('\n');
  }

  function countWords(text) {
    var tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    var latinWords = 0;
    var cjkChars = 0;
    for (var i = 0; i < tokens.length; i++) {
      var cjk = (tokens[i].match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) || []).length;
      if (cjk === 0) latinWords++;
      cjkChars += cjk;
    }
    return { words: latinWords, cjkChars: cjkChars, units: latinWords + cjkChars / 2.5 };
  }
  function readingMinutesFromText(text) {
    var units = countWords(text).units;
    return Math.max(1, Math.ceil(units / 220));
  }

  /* ------------------------------------------------------------------ */
  /*  extract()                                                          */
  /* ------------------------------------------------------------------ */
  function extract(html, opts) {
    opts = opts || {};
    var doc = parseHTML(html);
    var meta = collectMetadata(doc, opts);
    pruneNoise(doc);
    var candidate = findCandidate(doc);
    var ctx = { baseUrl: opts.url || meta.url || '', meta: meta };
    var nodes = [];
    cleanBlocks(candidate, nodes, ctx);
    nodes = tidy(nodes);

    var text = plainText(nodes);
    if (collapse(text).length < 20) {
      // Last resort: clean the whole body.
      var body = findElement(doc, function (n) { return n.tag === 'body'; }) || doc;
      var nodes2 = [];
      cleanBlocks(body, nodes2, ctx);
      nodes2 = tidy(nodes2);
      var text2 = plainText(nodes2);
      if (collapse(text2).length > collapse(text).length) { nodes = nodes2; text = text2; }
    }

    var stats = countWords(text);
    var readingMinutes = Math.max(1, Math.ceil(stats.units / 220));
    var firstLine = text.split('\n').filter(function (l) { return l.trim(); })[0] || '';
    var excerpt = meta.description || (firstLine.length > 200 ? firstLine.slice(0, 200).trim() + '\u2026' : firstLine);

    return {
      title: meta.title || 'Untitled',
      byline: meta.byline || '',
      siteName: meta.siteName || '',
      publishedTime: meta.date || '',
      url: meta.url || '',
      lang: meta.lang || 'en',
      excerpt: excerpt || '',
      image: meta.image || '',
      contentHtml: serializeNodes(nodes),
      text: text,
      wordCount: Math.round(stats.units),
      readingMinutes: readingMinutes
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Markdown                                                           */
  /* ------------------------------------------------------------------ */
  function mdEscape(text) {
    return String(text == null ? '' : text)
      .replace(/\s+/g, ' ')
      .replace(/([\\`*_\[\]])/g, '\\$1');
  }
  function mdUrl(href) {
    return String(href).replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  }
  function mdImage(n) {
    var src = attr(n, 'src');
    if (!src) return '';
    var alt = collapse(attr(n, 'alt')).replace(/\]/g, '\\]');
    return '![' + alt + '](' + mdUrl(src) + ')';
  }
  function mdInlineNode(n) {
    if (n.type === 'text') return mdEscape(n.text);
    var tag = n.tag;
    if (tag === 'br') return '  \n';
    if (tag === 'img') return mdImage(n);
    var inner = '';
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) inner += mdInlineNode(kids[i]);
    switch (tag) {
      case 'strong': case 'b': { var s = inner.trim(); return s ? '**' + s + '**' : inner; }
      case 'em': case 'i': { var e = inner.trim(); return e ? '*' + e + '*' : inner; }
      case 'del': case 's': { var d = inner.trim(); return d ? '~~' + d + '~~' : inner; }
      case 'code': {
        var code = ((kids[0] && kids[0].text) || inner).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
        if (!code) return '';
        if (code.indexOf('`') !== -1) return '`` ' + code + ' ``';
        return '`' + code + '`';
      }
      case 'a': {
        var href = attr(n, 'href');
        if (!href) return inner;
        var label = inner.trim() || href;
        return '[' + label + '](' + mdUrl(href) + ')';
      }
      default: return inner;
    }
  }
  function mdInlineChildren(n) {
    var s = '';
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) s += mdInlineNode(kids[i]);
    return s;
  }

  function listLines(listEl, depth) {
    var ordered = listEl.tag === 'ol';
    var idx = ordered ? (parseInt(attr(listEl, 'start'), 10) || 1) : 1;
    var indent = '';
    for (var d = 0; d < depth; d++) indent += '  ';
    var lines = [];
    var kids = listEl.children || [];
    for (var i = 0; i < kids.length; i++) {
      var li = kids[i];
      if (li.type !== 'element' || li.tag !== 'li') continue;
      var marker = ordered ? (idx++) + '. ' : '- ';
      var nested = [];
      var rest = [];
      var liKids = li.children || [];
      for (var k = 0; k < liKids.length; k++) {
        var c = liKids[k];
        if (c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol')) nested.push(c);
        else rest.push(c);
      }
      var blocks = mdBlocks(rest);
      var textLines = [];
      if (blocks.length) {
        var all = blocks.join('\n').split('\n');
        for (var t = 0; t < all.length; t++) if (all[t].trim()) textLines.push(all[t].trim());
      }
      if (!textLines.length) textLines.push('');
      lines.push(indent + marker + textLines[0]);
      var pad = indent + new Array(marker.length + 1).join(' ');
      for (var x = 1; x < textLines.length; x++) lines.push(pad + textLines[x]);
      for (var n = 0; n < nested.length; n++) {
        var sub = listLines(nested[n], depth + 1);
        for (var s = 0; s < sub.length; s++) lines.push(sub[s]);
      }
    }
    return lines;
  }

  function mdTable(table) {
    var rows = [];
    walkElements(table, function (el) {
      if (el.tag !== 'tr') return;
      var cells = [];
      var kids = el.children || [];
      for (var i = 0; i < kids.length; i++) {
        var c = kids[i];
        if (c.type === 'element' && (c.tag === 'th' || c.tag === 'td')) {
          cells.push(mdInlineChildren(c).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim());
        }
      }
      if (cells.length) rows.push(cells);
    });
    if (!rows.length) return '';
    var width = 0;
    for (var w = 0; w < rows.length; w++) width = Math.max(width, rows[w].length);
    if (!width) return '';
    function padRow(r) {
      var a = r.slice();
      while (a.length < width) a.push('');
      return '| ' + a.join(' | ') + ' |';
    }
    var sep = '|';
    for (var s = 0; s < width; s++) sep += ' --- |';
    var lines = [padRow(rows[0]), sep];
    for (var r = 1; r < rows.length; r++) lines.push(padRow(rows[r]));
    return lines.join('\n');
  }

  function mdBlocks(nodes) {
    var out = [];
    var buf = '';
    function flush() {
      var t = buf.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
      buf = '';
      if (t) out.push(t);
    }
    for (var i = 0; i < (nodes || []).length; i++) {
      var n = nodes[i];
      if (n.type === 'text') { buf += mdEscape(n.text); continue; }
      var tag = n.tag;
      if (INLINE_TAGS[tag]) { buf += mdInlineNode(n); continue; }
      flush();
      if (tag === 'p') {
        var pt = mdInlineChildren(n).replace(/[ \t]+/g, ' ').trim();
        if (pt) out.push(pt);
      } else if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
        var level = tag === 'h2' ? 2 : tag === 'h3' ? 3 : 4;
        var ht = mdInlineChildren(n).trim();
        if (ht) out.push(new Array(level + 1).join('#') + ' ' + ht);
      } else if (tag === 'ul' || tag === 'ol') {
        var lines = listLines(n, 0);
        if (lines.length) out.push(lines.join('\n'));
      } else if (tag === 'blockquote') {
        var inner = mdBlocks(n.children || []);
        if (inner.length) {
          var qb = inner.join('\n\n').split('\n').map(function (l) { return '> ' + l; });
          out.push(qb.join('\n'));
        }
      } else if (tag === 'pre') {
        var code = ((n.children || [])[0] || {}).text || '';
        code = code.replace(/^\n+|\s+$/g, '');
        if (code) {
          var fence = code.indexOf('```') !== -1 ? '````' : '```';
          out.push(fence + '\n' + code + '\n' + fence);
        }
      } else if (tag === 'hr') {
        out.push('---');
      } else if (tag === 'figure') {
        var fb = mdBlocks(n.children || []);
        if (fb.length) out.push(fb.join('\n\n'));
      } else if (tag === 'table') {
        var tb = mdTable(n);
        if (tb) out.push(tb);
      } else if (tag === 'img') {
        var im = mdImage(n);
        if (im) out.push(im);
      } else {
        var db = mdBlocks(n.children || []);
        if (db.length) out.push(db.join('\n\n'));
      }
    }
    flush();
    return out;
  }

  /** Convert cleaned content HTML (or content node array) to Markdown. */
  function toMarkdown(input) {
    var nodes;
    if (typeof input === 'string') {
      var doc = parseHTML(input);
      var body = findElement(doc, function (n) { return n.tag === 'body'; }) || doc;
      nodes = body.children || [];
    } else if (Array.isArray(input)) {
      nodes = input;
    } else {
      nodes = [];
    }
    return mdBlocks(nodes).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ------------------------------------------------------------------ */
  /*  Frontmatter & exports                                              */
  /* ------------------------------------------------------------------ */
  function pad2(n) { return ('0' + n).slice(-2); }
  function localIsoDate(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function yamlQuote(value) {
    return '"' + String(value == null ? '' : value)
      .replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').replace(/\t/g, ' ') + '"';
  }

  /** YAML frontmatter for Notion / Obsidian. Unknown author/date stay as empty strings. */
  function buildFrontmatter(meta) {
    meta = meta || {};
    var lines = ['---'];
    lines.push('title: ' + yamlQuote(meta.title || ''));
    lines.push('url: ' + yamlQuote(meta.url || ''));
    lines.push('author: ' + yamlQuote(meta.author || meta.byline || ''));
    lines.push('date: ' + yamlQuote(meta.date || meta.publishedTime || ''));
    var site = meta.site || meta.siteName || '';
    if (site) lines.push('site: ' + yamlQuote(site));
    lines.push('saved: ' + yamlQuote(meta.saved || localIsoDate()));
    lines.push('reading_time: ' + (Number(meta.readingMinutes) || 1));
    lines.push('---');
    return lines.join('\n');
  }

  function buildMarkdown(article, opts) {
    opts = opts || {};
    article = article || {};
    var fm = buildFrontmatter({
      title: article.title || '',
      url: article.url || opts.url || '',
      author: article.byline || article.author || '',
      date: article.publishedTime || article.date || '',
      site: article.siteName || '',
      saved: opts.saved,
      readingMinutes: article.readingMinutes
    });
    var body = opts.body !== undefined ? opts.body : toMarkdown(article.contentHtml || '');
    body = String(body || '').trim();
    if (!body) body = article.title ? '# ' + collapse(article.title) : '';
    return fm + '\n\n' + body + '\n';
  }

  function slugify(input) {
    var s = String(input == null ? '' : input).trim().toLowerCase()
      .replace(/['"\u201c\u201d\u2018\u2019]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    if (s.length > 60) s = s.slice(0, 60).replace(/-+$/g, '');
    return s || 'cleanread-article';
  }

  var READING_LABELS = {
    en: '{n} min read', ko: '약 {n}분 읽기', ja: '約{n}分で読めます',
    'zh-TW': '約 {n} 分鐘閱讀', vi: 'Đọc khoảng {n} phút'
  };
  function readingLabel(lang, minutes) {
    var l = READING_LABELS[lang] ? lang : (String(lang || '').toLowerCase().indexOf('ko') === 0 ? 'ko' : 'en');
    var tpl = READING_LABELS[l] || READING_LABELS.en;
    return tpl.replace('{n}', String(Number(minutes) || 1));
  }

  var DOC_CSS = [
    ':root{color-scheme:only light}',
    '*{box-sizing:border-box}',
    'html{font-size:100%}',
    'body{margin:0;background:#f7f7f5;color:#1f2328;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans KR","Noto Sans JP","PingFang TC","Microsoft YaHei",sans-serif;line-height:1.75;-webkit-font-smoothing:antialiased}',
    '.cr-article{max-width:760px;margin:0 auto;padding:48px 24px 72px}',
    '.cr-doc-site{margin:0 0 10px;font-size:.8rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e}',
    '.cr-doc-title{margin:0 0 14px;font-size:2rem;line-height:1.25;letter-spacing:-.02em}',
    '.cr-doc-meta{margin:0 0 28px;padding-bottom:20px;border-bottom:1px solid #e4e5e7;color:#6b7280;font-size:.9rem}',
    '.cr-doc-meta span+span:before{content:" · "}',
    'article h2{font-size:1.45rem;line-height:1.3;margin:2.1em 0 .6em}',
    'article h3{font-size:1.2rem;margin:1.7em 0 .5em}',
    'article h4{font-size:1.05rem;margin:1.5em 0 .4em}',
    'article p{margin:0 0 1.15em}',
    'article a{color:#0f766e}',
    'article img{max-width:100%;height:auto;border-radius:8px;display:block;margin:1.4em auto}',
    'article figure{margin:1.4em 0}',
    'article figcaption{margin-top:.5em;color:#6b7280;font-size:.85rem;text-align:center}',
    'article blockquote{margin:1.4em 0;padding:.2em 1.1em;border-left:3px solid #0f766e;color:#374151}',
    'article pre{margin:1.4em 0;padding:14px 16px;background:#f1f5f9;border-radius:8px;overflow-x:auto;font-size:.9rem;line-height:1.55}',
    'article code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em}',
    'article :not(pre)>code{background:#eef2f7;border-radius:4px;padding:1px 5px}',
    'article ul,article ol{margin:0 0 1.15em;padding-left:1.5em}',
    'article li{margin:.3em 0}',
    'article hr{border:0;border-top:1px solid #e4e5e7;margin:2em 0}',
    'article table{width:100%;border-collapse:collapse;margin:1.4em 0;font-size:.92rem}',
    'article th,article td{border:1px solid #e4e5e7;padding:8px 10px;text-align:left;vertical-align:top}',
    'article th{background:#f3f4f6;font-weight:700}',
    '.cr-doc-footer{margin-top:44px;padding-top:16px;border-top:1px solid #e4e5e7;color:#6b7280;font-size:.82rem;word-break:break-word}',
    '.cr-doc-footer a{color:#0f766e}'
  ].join('\n');

  function metaLine(article, lang) {
    var parts = [];
    if (article.byline) parts.push('<span>' + escapeHtml(article.byline) + '</span>');
    if (article.publishedTime) parts.push('<span>' + escapeHtml(article.publishedTime) + '</span>');
    parts.push('<span>' + escapeHtml(readingLabel(lang, article.readingMinutes)) + '</span>');
    if (article.siteName) parts.push('<span>' + escapeHtml(article.siteName) + '</span>');
    return parts.join('');
  }

  function buildStandaloneHtml(article, opts) {
    opts = opts || {};
    article = article || {};
    var title = collapse(article.title) || 'Untitled';
    var lang = collapse(article.lang) || 'en';
    var url = article.url || opts.url || '';
    var saved = opts.saved || localIsoDate();
    var header = '<header class="cr-doc-header">' +
      (article.siteName ? '<p class="cr-doc-site">' + escapeHtml(article.siteName) + '</p>' : '') +
      '<h1 class="cr-doc-title">' + escapeHtml(title) + '</h1>' +
      '<p class="cr-doc-meta">' + metaLine(article, lang) + '</p>' +
      '</header>';
    var footer = '<footer class="cr-doc-footer">' +
      (url ? '<p>Source: <a href="' + escapeAttr(url) + '" rel="noopener noreferrer">' + escapeHtml(url) + '</a></p>' : '') +
      '<p>Saved with CleanRead Pro · ' + escapeHtml(saved) + '</p>' +
      '</footer>';
    return '<!doctype html>\n<html lang="' + escapeAttr(lang) + '">\n<head>\n' +
      '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="generator" content="CleanRead Pro">\n' +
      '<title>' + escapeHtml(title) + '</title>\n' +
      '<style>\n' + DOC_CSS + '\n</style>\n</head>\n<body>\n' +
      '<article class="cr-article">\n' + header + '\n<div class="cr-content">\n' + (article.contentHtml || '') + '\n</div>\n' + footer + '\n</article>\n</body>\n</html>\n';
  }

  var PRINT_CSS = [
    '@page{size:auto;margin:22mm 16mm 24mm}',
    'html,body{margin:0;padding:0}',
    'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans KR","Noto Sans JP","PingFang TC","Microsoft YaHei",sans-serif;color:#111;line-height:1.65;font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.cr-print-wrap{width:100%;border-collapse:collapse}',
    '.cr-print-wrap>thead{display:table-header-group}',
    '.cr-print-wrap>tfoot{display:table-footer-group}',
    '.cr-print-wrap>tbody{display:table-row-group}',
    '.cr-print-wrap td{border:0;padding:0}',
    '.cr-print-head{font-size:8pt;color:#666;border-bottom:.5pt solid #bbb;padding-bottom:2mm;margin-bottom:6mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.cr-print-foot{font-size:8pt;color:#666;border-top:.5pt solid #bbb;padding-top:2mm;margin-top:6mm;display:flex;justify-content:space-between;gap:6mm}',
    '.cr-print-foot span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cr-doc-site{margin:0 0 6px;font-size:8.5pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e}',
    '.cr-doc-title{margin:0 0 8px;font-size:20pt;line-height:1.25;letter-spacing:-.01em}',
    '.cr-doc-meta{margin:0 0 14px;padding-bottom:10px;border-bottom:.5pt solid #ccc;color:#555;font-size:9pt}',
    '.cr-doc-meta span+span:before{content:" · "}',
    'article h2{font-size:14.5pt;line-height:1.3;margin:1.6em 0 .5em;break-after:avoid;page-break-after:avoid}',
    'article h3{font-size:12.5pt;margin:1.4em 0 .4em;break-after:avoid;page-break-after:avoid}',
    'article h4{font-size:11pt;margin:1.2em 0 .3em;break-after:avoid;page-break-after:avoid}',
    'article p{margin:0 0 .9em;orphans:3;widows:3}',
    'article a{color:inherit;text-decoration:none}',
    'article a[href^="http"]:after{content:" (" attr(href) ")";font-size:8pt;color:#666;word-break:break-all}',
    'article img{max-width:100%;height:auto;display:block;margin:1em auto;break-inside:avoid;page-break-inside:avoid}',
    'article figure{margin:1em 0;break-inside:avoid;page-break-inside:avoid}',
    'article figcaption{margin-top:.4em;color:#555;font-size:8.5pt;text-align:center}',
    'article blockquote{margin:1em 0;padding:.1em .9em;border-left:2pt solid #0f766e;color:#333;break-inside:avoid;page-break-inside:avoid}',
    'article pre{margin:1em 0;padding:8px 10px;background:#f4f4f4;border:.5pt solid #ddd;border-radius:4px;white-space:pre-wrap;word-break:break-word;font-size:8.5pt;line-height:1.45;break-inside:avoid;page-break-inside:avoid}',
    'article code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9pt}',
    'article ul,article ol{margin:0 0 .9em;padding-left:1.4em}',
    'article li{margin:.2em 0}',
    'article li,article tr{break-inside:avoid;page-break-inside:avoid}',
    'article hr{border:0;border-top:.5pt solid #bbb;margin:1.4em 0}',
    'article table{width:100%;border-collapse:collapse;margin:1em 0;font-size:9pt}',
    'article thead{display:table-header-group}',
    'article tr{break-inside:avoid;page-break-inside:avoid}',
    'article th,article td{border:.5pt solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}',
    'article th{background:#eee;font-weight:700}',
    '@media screen{body{max-width:720px;margin:24px auto;padding:0 18px;background:#fff}}'
  ].join('\n');

  /** Print-optimised standalone document (page margins, repeating header/footer, break control). */
  function buildPrintHtml(article, opts) {
    opts = opts || {};
    article = article || {};
    var title = collapse(article.title) || 'Untitled';
    var lang = collapse(article.lang) || 'en';
    var url = article.url || opts.url || '';
    var saved = opts.saved || localIsoDate();
    var header = '<header class="cr-doc-header">' +
      (article.siteName ? '<p class="cr-doc-site">' + escapeHtml(article.siteName) + '</p>' : '') +
      '<h1 class="cr-doc-title">' + escapeHtml(title) + '</h1>' +
      '<p class="cr-doc-meta">' + metaLine(article, lang) + '</p>' +
      '</header>';
    var printHead = escapeHtml(title) + (article.siteName ? ' · ' + escapeHtml(article.siteName) : '');
    return '<!doctype html>\n<html lang="' + escapeAttr(lang) + '">\n<head>\n' +
      '<meta charset="utf-8">\n<title>' + escapeHtml(title) + '</title>\n' +
      '<style>\n' + PRINT_CSS + '\n</style>\n</head>\n<body>\n' +
      '<table class="cr-print-wrap"><thead><tr><td><div class="cr-print-head">' + printHead + '</div></td></tr></thead>' +
      '<tfoot><tr><td><div class="cr-print-foot"><span>' + escapeHtml(url) + '</span><span>CleanRead Pro · ' + escapeHtml(saved) + '</span></div></td></tr></tfoot>' +
      '<tbody><tr><td><article class="cr-article">\n' + header + '\n<div class="cr-content">\n' + (article.contentHtml || '') + '\n</div>\n</article></td></tr></tbody></table>\n' +
      '</body>\n</html>\n';
  }

  return {
    parseHTML: parseHTML,
    decodeEntities: decodeEntities,
    escapeHtml: escapeHtml,
    extract: extract,
    toMarkdown: toMarkdown,
    buildFrontmatter: buildFrontmatter,
    buildMarkdown: buildMarkdown,
    buildStandaloneHtml: buildStandaloneHtml,
    buildPrintHtml: buildPrintHtml,
    slugify: slugify,
    countWords: countWords,
    readingMinutesFromText: readingMinutesFromText,
    isoDate: isoDate,
    localIsoDate: localIsoDate,
    collapse: collapse
  };
});
