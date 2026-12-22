'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Core = require('../src/lib/reader-core.js');

const BODY_HTML = [
  '<h2>Main heading</h2>',
  '<p>Plain paragraph with <strong>bold</strong>, <em>italic</em>, <del>struck</del> and <code>inline code</code>.</p>',
  '<p>Read the <a href="https://example.com/a_(b)">linked page</a> and see <img src="https://example.com/pic.png" alt="A picture"> inline.</p>',
  '<ul><li>First item</li><li>Second item<ul><li>Nested item</li></ul></li></ul>',
  '<ol start="3"><li>Third</li><li>Fourth</li></ol>',
  '<blockquote><p>Quoted line one.</p><p>Quoted line two.</p></blockquote>',
  '<pre>const a = 1;\nconst b = 2;</pre>',
  '<hr>',
  '<figure><img src="https://example.com/figure.png" alt="Figure alt"><figcaption>Figure caption</figcaption></figure>',
  '<h3>Sub heading</h3>',
  '<p>Text with *stars* and _underscores_ and [brackets] to escape.</p>'
].join('');

test('toMarkdown renders headings, inline marks, links and images', () => {
  const md = Core.toMarkdown(BODY_HTML);
  assert.match(md, /^## Main heading$/m);
  assert.match(md, /^### Sub heading$/m);
  assert.match(md, /Plain paragraph with \*\*bold\*\*, \*italic\*, ~~struck~~ and `inline code`\./);
  assert.match(md, /\[linked page\]\(https:\/\/example\.com\/a_%28b%29\)/);
  assert.match(md, /!\[A picture\]\(https:\/\/example\.com\/pic\.png\)/);
  assert.match(md, /Text with \\\*stars\\\* and \\_underscores\\_ and \\\[brackets\\\] to escape\./);
});

test('toMarkdown renders nested and ordered lists', () => {
  const md = Core.toMarkdown(BODY_HTML);
  assert.match(md, /^- First item$/m);
  assert.match(md, /^- Second item$/m);
  assert.match(md, /^  - Nested item$/m);
  assert.match(md, /^3\. Third$/m);
  assert.match(md, /^4\. Fourth$/m);
});

test('toMarkdown renders blockquotes, code fences, rules and figures', () => {
  const md = Core.toMarkdown(BODY_HTML);
  assert.match(md, /^> Quoted line one\.$/m);
  assert.match(md, /^> Quoted line two\.$/m);
  assert.match(md, /```\nconst a = 1;\nconst b = 2;\n```/);
  assert.match(md, /^---$/m);
  assert.match(md, /!\[Figure alt\]\(https:\/\/example\.com\/figure\.png\)\n\nFigure caption/);
});

test('toMarkdown escapes triple backticks with a longer fence and handles inline backticks', () => {
  const md1 = Core.toMarkdown('<pre>code with ``` inside</pre>');
  assert.match(md1, /^````\ncode with ``` inside\n````$/);
  const md2 = Core.toMarkdown('<p>Use <code>a `tick` here</code></p>');
  assert.match(md2, /`` a `tick` here ``/);
});

test('toMarkdown renders tables as GitHub style pipes', () => {
  const md = Core.toMarkdown('<table><tbody><tr><th>Name</th><th>Note</th></tr><tr><td>Alice</td><td>a|b</td></tr><tr><td>Bob</td><td></td></tr></tbody></table>');
  assert.match(md, /\| Name \| Note \|/);
  assert.match(md, /\| --- \| --- \|/);
  assert.match(md, /\| Alice \| a\\\|b \|/);
  assert.match(md, /\| Bob \|  \|/);
});

test('toMarkdown accepts pre-parsed node arrays and empty input', () => {
  assert.equal(Core.toMarkdown(''), '');
  assert.equal(Core.toMarkdown(null), '');
  const doc = Core.parseHTML('<p>Hi <b>there</b></p>');
  const body = doc.children[0];
  assert.equal(Core.toMarkdown(body.children), 'Hi **there**');
});

test('buildFrontmatter quotes YAML values safely and includes title/url/author/date', () => {
  const fm = Core.buildFrontmatter({
    title: 'Title with "quotes" and \\ slash',
    url: 'https://example.com/a?b=1&c=2',
    author: 'Mina Park',
    date: '2026-12-20',
    site: 'The Daily Sample',
    saved: '2026-12-22',
    readingMinutes: 3
  });
  const lines = fm.split('\n');
  assert.equal(lines[0], '---');
  assert.equal(lines[lines.length - 1], '---');
  assert.ok(lines.includes('title: "Title with \\"quotes\\" and \\\\ slash"'));
  assert.ok(lines.includes('url: "https://example.com/a?b=1&c=2"'));
  assert.ok(lines.includes('author: "Mina Park"'));
  assert.ok(lines.includes('date: "2026-12-20"'));
  assert.ok(lines.includes('site: "The Daily Sample"'));
  assert.ok(lines.includes('saved: "2026-12-22"'));
  assert.ok(lines.includes('reading_time: 3'));
});

test('buildFrontmatter keeps author/date as empty quoted strings when unknown and omits empty site', () => {
  const fm = Core.buildFrontmatter({ title: 'T', url: 'https://e.com', saved: '2026-12-22', readingMinutes: 0 });
  const lines = fm.split('\n');
  assert.ok(lines.includes('author: ""'));
  assert.ok(lines.includes('date: ""'));
  assert.equal(lines.some((l) => l.startsWith('site:')), false);
  assert.ok(lines.includes('reading_time: 1'));
  assert.match(fm, /title: "T"/);
});

test('buildFrontmatter defaults saved to today and reading_time to 1', () => {
  const fm = Core.buildFrontmatter({ title: 'X', url: 'https://e.com' });
  const today = Core.localIsoDate();
  assert.ok(fm.includes('saved: "' + today + '"'));
  assert.ok(fm.includes('reading_time: 1'));
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
});

test('buildMarkdown produces frontmatter followed by blank line and body', () => {
  const md = Core.buildMarkdown({
    title: 'Md Title',
    url: 'https://e.com/p',
    byline: 'Mina Park',
    publishedTime: '2026-12-20',
    siteName: 'The Daily Sample',
    readingMinutes: 2,
    contentHtml: '<p>First para.</p><h2>Head</h2><p>Second para.</p>'
  }, { saved: '2026-12-22' });
  assert.ok(md.startsWith('---\ntitle: "Md Title"\nurl: "https://e.com/p"\nauthor: "Mina Park"\ndate: "2026-12-20"\n'));
  assert.match(md, /\n---\n\nFirst para\.\n\n## Head\n\nSecond para\.\n$/);
  assert.equal(md.endsWith('\n'), true);
});

test('buildMarkdown falls back to a title heading when the body is empty', () => {
  const md = Core.buildMarkdown({ title: 'Only Title', url: 'https://e.com', contentHtml: '' }, { saved: '2026-12-22' });
  assert.match(md, /\n---\n\n# Only Title\n$/);
});

test('isoDate normalises several date formats to YYYY-MM-DD', () => {
  assert.equal(Core.isoDate('2026-12-20T08:00:00+09:00'), '2026-12-20');
  assert.equal(Core.isoDate('2026-12-20'), '2026-12-20');
  assert.equal(Core.isoDate('December 20, 2026'), '2026-12-20');
  assert.equal(Core.isoDate(''), '');
});
