import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { XMLParser } from 'fast-xml-parser';

import { citedPage, citeHtml, citeMarkdown, describeCite } from '../lib/cites.js';

const SITE = new URL('../_site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SITE), 'utf8');
const cite = (value, extra = {}) => {
  const { url, context } = citedPage(value);
  return { property: 'like-of', verb: 'Liked', mf2: 'u-like-of', ...describeCite(url, context), ...extra };
};

test('a bare URL and a map of only a URL both read as "a page on" the host', () => {
  for (const value of ['https://example.net/a', ['https://example.net/a'], { url: 'https://example.net/a' }]) {
    assert.deepEqual(citeMarkdown(cite(value), (url) => url), ['Liked [a page on example.net](https://example.net/a)']);
  }
  assert.equal(citedPage({ name: 'No URL' }), undefined);
  assert.equal(citedPage('not a url'), undefined);
});

test('a cite names the page, then its author or else its site, as the CMS prints it', () => {
  assert.deepEqual(citeMarkdown(cite({ url: 'https://e.net/', name: 'Title', author: 'Ann', site: 'Ignored' }), (u) => u), ['Liked [Title](https://e.net/) by Ann']);
  assert.deepEqual(citeMarkdown(cite({ url: 'https://e.net/', name: 'Title', site: 'Site' }), (u) => u), ['Liked [Title](https://e.net/) · Site']);
  assert.deepEqual(citeMarkdown(cite({ url: 'https://e.net/', author: { name: 'Ann' } }), (u) => u), ['Liked [a post](https://e.net/) by Ann']);
  assert.deepEqual(citeMarkdown(cite({ url: 'https://e.net/', name: 'Flickermood by Forss', author: 'Forss' }), (u) => u), ['Liked [Flickermood by Forss](https://e.net/)']);
});

test('a name that ends in its author keeps the author as the h-card inside the name', () => {
  const html = citeHtml(cite({ url: 'https://e.net/', name: 'Flickermood by Forss', author: 'Forss' }));
  assert.match(html, /<span class="p-name"><a class="u-url p-name" href="https:\/\/e\.net\/">Flickermood<\/a> by <span class="p-author h-card"><span class="p-name">Forss<\/span><\/span><\/span>/);
});

test('a reply cites the original of a silo copy and links the copy too', () => {
  const reply = cite(
    { url: 'https://silo.example/123', name: 'Post', original: 'https://blog.example/post/', published: '2026-01-02T00:00:00Z', text: 'Quoted' },
    { property: 'in-reply-to', verb: 'In reply to', mf2: 'u-in-reply-to', publishedLabel: '2 January 2026' },
  );
  assert.deepEqual(citeMarkdown(reply, (u) => u), [
    'In reply to [Post](https://blog.example/post/), 2 January 2026',
    'Also in reply to [its copy on silo.example](https://silo.example/123)',
    '> Quoted',
  ]);
  const html = citeHtml(reply);
  assert.match(html, /href="https:\/\/blog\.example\/post\/">Post<\/a>, <time class="dt-published" datetime="2026-01-02T00:00:00.000Z">2 January 2026<\/time>/);
  assert.match(html, /<blockquote class="p-content">Quoted<\/blockquote>/);
  assert.match(html, /<a class="u-in-reply-to" href="https:\/\/silo\.example\/123">its copy on silo\.example<\/a>/);
});

test('the built site carries cite details in the HTML, the Markdown, the feed and JSON-LD', () => {
  assert.match(read('2026/09/liked-source-namespace/index.html'), /Liked <a class="u-url p-name" href="https:\/\/source\.scripting\.com\/">The source namespace<\/a> by <span class="p-author h-card"><a class="u-url p-name" href="http:\/\/scripting\.com\/">Dave Winer<\/a>/);
  assert.match(read('2026/09/liked-source-namespace/index.md'), /^Liked \[The source namespace\]\(https:\/\/source\.scripting\.com\/\) by Dave Winer$/m);
  assert.match(read('2026/09/reply-to-indieweb/index.md'), /^> Webmention is a web standard/m);

  const items = new XMLParser({ isArray: (name) => name === 'item' }).parse(read('feed/index.xml')).rss.channel.item;
  const like = items.find((item) => item.link.endsWith('/liked-source-namespace/'));
  assert.match(like['source:markdown'], /^Liked \[The source namespace\]\(https:\/\/source\.scripting\.com\/\) by Dave Winer/);
  assert.match(like['content:encoded'], /class="u-like-of h-cite"/);

  const ld = JSON.parse(read('2026/09/liked-source-namespace/index.html').match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const entry = (ld['@graph'] ?? [ld]).find((node) => node.sharedContent);
  assert.equal(entry.sharedContent.name, 'The source namespace');
  assert.equal(entry.sharedContent.author.name, 'Dave Winer');
});
