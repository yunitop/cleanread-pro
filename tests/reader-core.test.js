'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Core = require('../src/lib/reader-core.js');
const ROOT = path.join(__dirname, '..');

const ARTICLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Test Story Title - Example News</title>
  <meta property="og:title" content="Test Story Title">
  <meta property="og:site_name" content="Example News">
  <meta property="article:published_time" content="2026-12-19T23:30:00+09:00">
  <meta name="author" content="Jino Park">
  <meta name="description" content="A short summary of the test story.">
  <meta property="og:image" content="/images/photo.png">
  <style>.ad { color: red }</style>
  <script>window.tracking = "do not keep";</script>
</head>
<body>
  <header class="site-header"><nav><a href="/home">Home</a><a href="/world">World</a></nav></header>
  <div class="ad-banner">Sponsored banner should be removed</div>
  <main>
    <article class="post-content">
      <header><h1>Test Story Title</h1><p class="byline">By Jino Park</p></header>
      <p>First paragraph of the article has enough words to be scored properly, with commas, and details that matter to readers around the world.</p>
      <p>Second paragraph continues the story with more information about the topic, explaining what happened, why it matters, and what comes next for everyone involved.</p>
      <h2>Section heading</h2>
      <p>Third paragraph includes a <strong>bold phrase</strong>, an <em>italic phrase</em>, <code>inline code</code> and a <a href="/more/info">relative link</a> that should become absolute.</p>
      <blockquote><p>A quoted sentence that sounds important and memorable.</p></blockquote>
      <ul>
        <li>First list item with some text</li>
        <li>Second list item with more text</li>
      </ul>
      <figure><img src="/images/photo.png" alt="Sample photo" width="640"><figcaption>A caption for the photo</figcaption></figure>
      <pre><code>const answer = 42;
console.log(answer);</code></pre>
      <div class="ad-inline">Inline advertisement text should vanish</div>
      <p>Fourth paragraph closes the article with a final thought, a <a href="javascript:alert(1)">bad link</a> and an <img src="https://example.com/pixel.gif" width="1" height="1" alt=""> tracking pixel.</p>
      <script>document.write('inline script should be removed');</script>
      <iframe src="https://ads.example.com/frame"></iframe>
    </article>
    <section class="comments"><p>This comment must not appear in the reader output.</p></section>
  </main>
  <aside id="sidebar"><h3>Most read</h3><ul><li><a href="/p1">Sidebar popular link one</a></li><li><a href="/p2">Sidebar popular link two</a></li></ul></aside>
  <footer class="site-footer">Footer copyright must be removed.</footer>
  <div class="cookie-consent">We use cookies. Cookie notice must be removed.</div>
  <div class="newsletter-popup" role="dialog" aria-hidden="true"><p>Subscribe to our newsletter popup text</p></div>
  <div style="display:none">Hidden text must be removed.</div>
</body>
</html>`;

const BASE = 'https://news.example.com/stories/test-story';

test('decodeEntities handles named, decimal and hex entities', () => {
  assert.equal(Core.decodeEntities('A &amp; B &lt;tag&gt; &#8217;quote&#x2019; &nbsp;&hellip;'), 'A & B <tag> \u2019quote\u2019 \u00a0\u2026');
  assert.equal(Core.decodeEntities('no entities'), 'no entities');
  assert.equal(Core.decodeEntities('&unknown; &amp'), '&unknown; &amp');
});

test('parseHTML tolerates unclosed tags, quoted attributes and raw script text', () => {
  const doc = Core.parseHTML('<div class="a b" data-x=\'1 > 0\'><p>One<p>Two<ul><li>A<li>B</ul><script>if (a < b) { x("</p>"); }</script><img src="/x.png"></div>');
  const div = doc.children[0];
  assert.equal(div.tag, 'div');
  assert.equal(div.attrs.class, 'a b');
  assert.equal(div.attrs['data-x'], '1 > 0');
  const pTags = div.children.filter((c) => c.type === 'element' && c.tag === 'p');
  assert.equal(pTags.length, 2);
  assert.equal(Core.collapse(pTags[1].children[0].text), 'Two');
  const ul = div.children.find((c) => c.tag === 'ul');
  assert.equal(ul.children.filter((c) => c.tag === 'li').length, 2);
  const script = div.children.find((c) => c.tag === 'script');
  assert.ok(script.children[0].text.includes('x("</p>")'), 'raw script text kept intact');
  const img = div.children.find((c) => c.tag === 'img');
  assert.equal(img.attrs.src, '/x.png');
});

test('extract pulls metadata from Open Graph, meta and <time> sources', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  assert.equal(a.title, 'Test Story Title');
  assert.equal(a.byline, 'Jino Park');
  assert.equal(a.siteName, 'Example News');
  assert.equal(a.publishedTime, '2026-12-19');
  assert.equal(a.lang, 'en');
  assert.equal(a.url, BASE);
  assert.equal(a.excerpt, 'A short summary of the test story.');
  assert.equal(a.image, 'https://news.example.com/images/photo.png');
});

test('extract keeps only article content and removes ads, sidebar, popups and comments', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  assert.match(a.text, /First paragraph of the article/);
  assert.match(a.text, /Fourth paragraph closes the article/);
  for (const bad of [
    'Sponsored banner should be removed',
    'Inline advertisement text should vanish',
    'This comment must not appear',
    'Sidebar popular link',
    'Footer copyright must be removed',
    'Cookie notice must be removed',
    'Subscribe to our newsletter popup',
    'Hidden text must be removed',
    'do not keep',
    'inline script should be removed',
    'Home',
    'By Jino Park'
  ]) {
    assert.equal(a.text.includes(bad), false, 'leaked: ' + bad);
  }
  assert.equal(a.contentHtml.includes('<h1'), false, 'duplicate title heading removed');
  assert.equal(a.contentHtml.includes('<script'), false);
  assert.equal(a.contentHtml.includes('<iframe'), false);
  assert.equal(a.contentHtml.includes('<style'), false);
  assert.equal(/on\w+=/i.test(a.contentHtml), false, 'no inline event handlers');
  assert.equal(/class=|id=|style=/.test(a.contentHtml), false, 'attributes stripped');
  assert.match(a.contentHtml, /<h2>Section heading<\/h2>/);
  assert.match(a.contentHtml, /<strong>bold phrase<\/strong>/);
  assert.match(a.contentHtml, /<em>italic phrase<\/em>/);
  assert.match(a.contentHtml, /<code>inline code<\/code>/);
  assert.match(a.contentHtml, /<blockquote>/);
  assert.match(a.contentHtml, /<ul><li>/);
  assert.match(a.contentHtml, /<pre>const answer = 42;/);
  assert.match(a.contentHtml, /<figcaption>A caption for the photo<\/figcaption>/);
});

test('extract resolves URLs and neutralises unsafe links and tracking pixels', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  assert.match(a.contentHtml, /href="https:\/\/news\.example\.com\/more\/info"/);
  assert.match(a.contentHtml, /src="https:\/\/news\.example\.com\/images\/photo\.png"/);
  assert.equal(a.contentHtml.includes('javascript:'), false, 'javascript: link dropped');
  assert.match(a.contentHtml, /<a>bad link<\/a>|<a rel="noopener">bad link<\/a>|bad link/, 'anchor unwrapped or dropped href');
  assert.equal(a.contentHtml.includes('pixel.gif'), false, '1x1 tracking pixel dropped');
});

test('extract computes reading time and word count', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  assert.ok(a.wordCount > 80 && a.wordCount < 300, 'wordCount=' + a.wordCount);
  assert.ok(a.readingMinutes >= 1 && a.readingMinutes <= 2, 'readingMinutes=' + a.readingMinutes);

  const words = Array.from({ length: 440 }, () => 'word').join(' ');
  assert.equal(Core.readingMinutesFromText(words), 2);
  assert.equal(Core.readingMinutesFromText('only a few words'), 1);
  const korean = '한글 문장은 띄어쓰기로 단어를 셉니다. '.repeat(80);
  const mins = Core.readingMinutesFromText(korean);
  assert.ok(mins >= 1, 'korean reading time');
  const wc = Core.countWords(words);
  assert.equal(wc.words, 440);
  assert.equal(wc.units, 440);
});

test('extract falls back to body paragraphs on pages without <article>', () => {
  const html = '<html><head><title>Plain Page - Site Name</title></head><body>' +
    '<div class="menu"><a href="/a">Menu A</a><a href="/b">Menu B</a></div>' +
    '<div class="wrapper"><p>' + 'This is a plain page paragraph with enough text to be considered content, including commas, details and more words. '.repeat(2) + '</p>' +
    '<p>' + 'Another paragraph follows here and adds a second block of readable text so the fallback parser picks the wrapper element correctly. '.repeat(2) + '</p></div>' +
    '<div class="footer-links"><a href="/x">Footer link</a></div></body></html>';
  const a = Core.extract(html, { url: 'https://plain.example.org/page' });
  assert.equal(a.title, 'Plain Page');
  assert.equal(a.siteName, 'plain.example.org');
  assert.match(a.text, /This is a plain page paragraph/);
  assert.match(a.text, /Another paragraph follows here/);
  assert.equal(a.text.includes('Menu A'), false);
  assert.equal(a.contentHtml.includes('class='), false);
});

test('extract picks meta author/date fallbacks and time elements', () => {
  const html = '<html lang="ko"><head><title>제목 - 사이트</title>' +
    '<meta name="description" content="설명"><link rel="canonical" href="https://k.example.com/a"></head><body>' +
    '<article><h1>직접 쓴 제목</h1><time datetime="2026-12-01T10:00:00Z">2026년 12월 1일</time>' +
    '<p>' + '한국어 본문 문단입니다, 쉼표도 있고 내용이 충분히 길어서 점수를 받을 수 있습니다. '.repeat(3) + '</p>' +
    '<p>' + '두 번째 문단도 충분히 길고 내용이 있습니다, 세부 사항과 함께 설명합니다. '.repeat(2) + '</p></article></body></html>';
  const a = Core.extract(html, { url: 'https://k.example.com/a' });
  assert.equal(a.title, '직접 쓴 제목');
  assert.equal(a.publishedTime, '2026-12-01');
  assert.equal(a.lang, 'ko');
  assert.equal(a.siteName, 'k.example.com');
  assert.ok(a.readingMinutes >= 1);
});

test('extract converts data tables into sanitized markup', () => {
  const html = '<html><head><title>Table Page</title></head><body><article>' +
    '<p>' + 'Intro paragraph with enough length so that the article element wins the candidate scoring step without any problem. '.repeat(2) + '</p>' +
    '<table><thead><tr><th>Name</th><th>Score</th></tr></thead><tbody><tr><td><a href="/a">Alice</a></td><td>10</td></tr><tr><td>Bob</td><td>20</td></tr></tbody></table>' +
    '<p>' + 'Closing paragraph added to keep the article text long enough to pass every threshold in the extractor. '.repeat(2) + '</p></article></body></html>';
  const a = Core.extract(html, { url: 'https://t.example.com/t' });
  assert.match(a.contentHtml, /<table>/);
  assert.match(a.contentHtml, /<th>Name<\/th>/);
  assert.match(a.contentHtml, /<td>Bob<\/td>/);
  const md = Core.toMarkdown(a.contentHtml);
  assert.match(md, /\| Name \| Score \|/);
  assert.match(md, /\| --- \| --- \|/);
  assert.match(md, /\| \[Alice\]\(https:\/\/t\.example\.com\/a\) \| 10 \|/);
});

test('extract on the E2E fixture keeps the full article and drops every distraction', () => {
  const html = fs.readFileSync(path.join(ROOT, 'tests/e2e/fixture.html'), 'utf8');
  const a = Core.extract(html, { url: 'http://127.0.0.1:8080/news/quantum-sensors' });
  assert.equal(a.title, 'How Quantum Sensors Are Quietly Reshaping Navigation');
  assert.equal(a.byline, 'Mina Park');
  assert.equal(a.siteName, 'The Daily Sample');
  assert.equal(a.publishedTime, '2026-12-20');
  assert.ok(a.text.split('\n').length >= 12);
  for (const bad of ['ADVERTISEMENT', 'SPONSORED', 'Related articles', 'should never appear', 'Most read', 'cookie notice', 'Popup text should be removed', 'Footer text should be removed', 'Chat with us']) {
    assert.equal(a.text.includes(bad), false, 'leaked: ' + bad);
  }
  assert.match(a.contentHtml, /<img src="http:\/\/127\.0\.0\.1:8080\/photo\.png"/);
  assert.ok(a.readingMinutes >= 2);
});

test('slugify produces safe file names', () => {
  assert.equal(Core.slugify('Hello, World! A Test.'), 'hello-world-a-test');
  assert.equal(Core.slugify('  '), 'cleanread-article');
  assert.equal(Core.slugify('한국어 제목'), '한국어-제목');
  assert.ok(Core.slugify('x'.repeat(120)).length <= 60);
});

test('buildStandaloneHtml produces an offline archive with no scripts', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  const html = Core.buildStandaloneHtml(a, { saved: '2026-12-22' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Test Story Title<\/title>/);
  assert.match(html, /<h1 class="cr-doc-title">Test Story Title<\/h1>/);
  assert.match(html, /Mina|Jino Park/);
  assert.match(html, /2026-12-19/);
  assert.match(html, /Source: <a href="https:\/\/news\.example\.com\/stories\/test-story"/);
  assert.match(html, /Saved with CleanRead Pro · 2026-12-22/);
  assert.match(html, /class="cr-content"/);
  assert.equal(/<script/i.test(html), false);
  assert.equal(/javascript:/i.test(html), false);
  assert.equal(html.includes('Sponsored banner'), false);
  assert.match(html, /@media|max-width:760px/);
});

test('buildPrintHtml adds page margins, repeating header/footer and break control', () => {
  const a = Core.extract(ARTICLE_HTML, { url: BASE });
  const html = Core.buildPrintHtml(a, { saved: '2026-12-22' });
  assert.match(html, /@page\{size:auto;margin:22mm 16mm 24mm\}/);
  assert.match(html, /class="cr-print-wrap"/);
  assert.match(html, /<thead>/);
  assert.match(html, /<tfoot>/);
  assert.match(html, /display:table-header-group/);
  assert.match(html, /display:table-footer-group/);
  assert.match(html, /break-after:avoid/);
  assert.match(html, /break-inside:avoid/);
  assert.match(html, /orphans:3;widows:3/);
  assert.match(html, /CleanRead Pro · 2026-12-22/);
  assert.equal(/<script/i.test(html), false);
  const escaped = Core.buildStandaloneHtml({ title: '<img onerror=alert(1)>', contentHtml: '<p>ok</p>', lang: 'en' }, {});
  assert.equal(escaped.includes('<img onerror'), false);
  assert.match(escaped, /&lt;img onerror=alert\(1\)&gt;/);
  assert.equal(escaped.includes('<script'), false);
});
