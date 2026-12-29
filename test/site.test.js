import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { XMLValidator } from 'fast-xml-parser';

import { documentMarkdown } from '../lib/markdown-representation.js';
import { markdownAlternate } from './mdbrowse/alternate.js';
import { parseRss } from './mdbrowse/feed.js';
import { frontMatterFeeds, splitFrontMatter } from './mdbrowse/front-matter.js';

// Forward slashes on every platform, so paths compare and slice like URLs (Windows fs accepts them).
const { join } = posix;
const SITE = fileURLToPath(new URL('../_site/', import.meta.url)).replaceAll(sep, '/');
const BASE = JSON.parse(readFileSync(new URL('../content/_data/site.json', import.meta.url))).url;

function filesIn(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

const files = filesIn(SITE);
const htmlFiles = files.filter((path) => path.endsWith('.html'));
const read = (path) => readFileSync(path, 'utf8');
const urlOf = (path) => `/${path.slice(SITE.length)}`.replace(/index\.html$/, '');
const fileAt = (url) => join(SITE, decodeURI(new URL(url, BASE).pathname));
const isPage = (url) => existsSync(join(fileAt(url), 'index.html'));

/** A site path resolved and checked: the `.md` behind it, read with mdbrowse's parser. */
function markdownAt(url) {
  const text = read(fileAt(url));
  return { text, ...splitFrontMatter(text) };
}

test('every HTML page has exactly one Markdown alternate, which mdbrowse can follow', () => {
  assert.ok(htmlFiles.length > 10);
  for (const path of htmlFiles) {
    const html = read(path);
    const links = html.match(/<link rel="alternate" type="text\/markdown"[^>]*>/g) ?? [];
    assert.equal(links.length, 1, `${urlOf(path)} has ${links.length} text/markdown alternates`);
    const alternate = markdownAlternate(html, new URL(urlOf(path), BASE).href);
    assert.ok(alternate, `mdbrowse finds no alternate on ${urlOf(path)}`);
    assert.ok(existsSync(fileAt(alternate)), `${urlOf(path)} points at ${alternate}, which was not built`);
  }
});

test('every Markdown version opens with front matter mdbrowse reads, with home and feeds', () => {
  for (const path of htmlFiles) {
    const alternate = markdownAlternate(read(path), new URL(urlOf(path), BASE).href);
    const { text, meta } = markdownAt(alternate);
    assert.match(text, /^---\n/, `${alternate} has no front matter`);
    assert.equal(meta.home, '/index.md', `${alternate} has no home`);
    const feeds = frontMatterFeeds(meta);
    assert.ok(
      feeds.some((feed) => feed.url === '/feed/' && feed.type === 'application/rss+xml'),
      `${alternate} lists no RSS feed`,
    );
    assert.doesNotMatch(text.split('\n---\n')[0], /: \[|: >|: \|/, `${alternate} uses YAML mdbrowse skips`);
  }
});

const rss = read(join(SITE, 'feed/index.xml'));
const feed = parseRss(rss);

test('the RSS feed is well-formed RSS 2.0 that mdbrowse reads, with source:markdown on every item', () => {
  assert.equal(XMLValidator.validate(rss), true);
  assert.match(rss, /xmlns:source="http:\/\/source\.scripting\.com\/"/);
  assert.ok(feed, 'mdbrowse does not read the feed');
  assert.ok(feed.items.length >= 5);
  for (const item of feed.items) {
    assert.ok(item.markdown, `${item.link} has no source:markdown`);
    assert.ok(item.link.startsWith(BASE), `${item.link} is not absolute`);
  }
  const reply = feed.items.find((item) => item.link.endsWith('/reply-to-indieweb/'));
  assert.match(rss, /<source:inReplyTo>https:\/\/indieweb\.org\/Webmention<\/source:inReplyTo>/);
  assert.ok(reply);
});

test('source:markdown makes the site\'s own URLs absolute and keeps them HTML URLs', () => {
  const note = feed.items.find((item) => item.link.endsWith('/a-short-note/'));
  assert.ok(note.markdown.includes(`(${new URL('/2026/09/hello-markdown-web/', BASE).href})`));
});

test('the other feeds and the sitemap are well-formed', () => {
  for (const path of files.filter((file) => /\.(xml|atom)$/.test(file))) {
    assert.equal(XMLValidator.validate(read(path)), true, `${urlOf(path)} is not well-formed`);
  }
  for (const path of files.filter((file) => file.endsWith('feed/json/index.json'))) {
    assert.equal(JSON.parse(read(path)).version, 'https://jsonfeed.org/version/1.1');
  }
});

test('each post links its older and newer neighbours in front matter', () => {
  const posts = feed.items.map((item) => markdownAlternate(read(join(fileAt(item.link), 'index.html')), item.link));
  const path = (url) => new URL(url).pathname;
  posts.forEach((url, index) => {
    const { meta } = markdownAt(url);
    assert.equal(meta.next, posts[index - 1] && path(posts[index - 1]), `next of ${url}`);
    assert.equal(meta.previous, posts[index + 1] && path(posts[index + 1]), `previous of ${url}`);
  });
});

test('links in a Markdown body to the site\'s own pages point at .md', () => {
  let checked = 0;
  for (const path of files.filter((file) => file.endsWith('.md'))) {
    const body = splitFrontMatter(read(path)).body.replace(/^```[\s\S]*?^```/gm, '');
    const targets = [...body.matchAll(/\]\(<?([^)\s>]+)>?\)|^\[[^\]]+\]:\s*(\S+)/gm)].map((match) => match[1] ?? match[2]);
    for (const target of targets) {
      const url = new URL(target, new URL(urlOf(path), BASE));
      if (url.origin !== new URL(BASE).origin || !isPage(url.pathname.replace(/index\.md$/, ''))) continue;
      checked += 1;
      assert.match(url.pathname, /\.md$/, `${urlOf(path)} links to ${target}`);
    }
  }
  assert.ok(checked > 20);
});

test('a code block in Markdown keeps its links as written', () => {
  const { body } = markdownAt('/2026/09/hello-markdown-web/index.md');
  assert.match(body, /A link in a code block stays put: \[about\]\(\/about\/\)/);
  assert.match(body, /\[about page\]\(\/about\/index\.md\)/);
});

test('posts carry h-entry markup with the author as an h-card', () => {
  for (const path of htmlFiles.filter((file) => /\/\d{4}\/\d{2}\//.test(file))) {
    const html = read(path);
    for (const name of ['h-entry', 'e-content', 'dt-published', 'u-url', 'u-uid', 'p-author h-card']) {
      assert.ok(html.includes(name), `${urlOf(path)} has no ${name}`);
    }
  }
  assert.match(read(join(SITE, '2026/09/hello-markdown-web/index.html')), /<h1 class="p-name">Hello, Markdown web<\/h1>/);
  assert.doesNotMatch(read(join(SITE, '2026/09/a-short-note/index.html')), /class="p-name"/);
  assert.match(
    read(join(SITE, '2026/09/reply-to-indieweb/index.html')),
    /<div class="u-in-reply-to h-cite[^"]*"><p[^>]*>In reply to <a class="u-url p-name" href="https:\/\/indieweb\.org\/Webmention">Webmention<\/a>/,
  );
  assert.match(read(join(SITE, '2026/09/liked-source-namespace/index.html')), /class="u-syndication"/);
  const article = read(join(SITE, '2026/09/hello-markdown-web/index.html')).split('</article>')[0];
  assert.match(article, /class="p-comment h-cite"/, 'replies are inside the h-entry');
  assert.match(article, /class="p-like h-cite"/, 'likes are inside the h-entry');
});

test('stored webmentions show under their post in HTML and in Markdown', () => {
  const post = '/2026/09/hello-markdown-web/';
  const html = read(join(SITE, post, 'index.html'));
  const { text } = markdownAt(markdownAlternate(html, new URL(post, BASE).href));
  for (const [version, content] of [['HTML', html], ['Markdown', text]]) {
    assert.match(content, /Grace Example/, `the ${version} version lacks the reply`);
    assert.match(content, /Lin Example/, `the ${version} version lacks the like`);
  }
});

test('the address of a stored webmention cannot end its link in Markdown', () => {
  const address = 'https://eve.example/)![](https://track.example/a.png';
  const eve = { author: { name: 'Eve', url: address }, url: address, published: '2026-09-02', replies: [] };
  const doc = {
    type: 'page', title: 'Hello', url: '/hello/', body: '', frontMatter: {}, head: { feeds: [] },
    conversation: { likes: [eve], boosts: [], mentions: [], replies: [eve], counts: { replies: 1, total: 2 } },
  };
  const model = { markdownHref: () => undefined, rewriteLinks: (body) => body };
  const settings = { title: 'Site', menus: {}, indieweb: { webmention: '' } };
  const text = documentMarkdown(doc, model, settings, (date) => date);
  assert.equal(text.split(`](<${address}>)`).length - 1, 3);
  assert.equal(text.split(address).length - 1, 3);
});

test('the home page is an h-feed with a representative h-card', () => {
  const html = read(join(SITE, 'index.html'));
  assert.match(html, /class="h-feed"/);
  assert.match(html, /class="h-card[^"]*"[\s\S]*class="u-url u-uid p-name" href="\/"/);
  assert.match(html, /<link rel="describedby" type="text\/markdown" href="\/llms\.txt">/);
});

test('every JSON-LD block parses, and documents name their Markdown as an encoding', () => {
  for (const path of htmlFiles) {
    for (const [, json] of read(path).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      const graph = JSON.parse(json)['@graph'];
      assert.ok(graph.length > 0);
      const page = graph.find((node) => node.encoding);
      if (page) {
        assert.equal(page.encoding.encodingFormat, 'text/markdown');
        assert.ok(existsSync(fileAt(page.encoding.contentUrl)), `${page.encoding.contentUrl} was not built`);
      }
    }
  }
  const home = JSON.parse(read(join(SITE, 'index.html')).match(/application\/ld\+json">(.*?)<\/script>/)[1])['@graph'];
  assert.deepEqual(home.map((node) => node['@type']).slice(0, 2), ['WebSite', 'Person']);
  const article = JSON.parse(read(join(SITE, '2026/09/hello-markdown-web/index.html')).match(/application\/ld\+json">(.*?)<\/script>/)[1])['@graph'][0];
  assert.equal(article['@type'], 'BlogPosting');
  const note = JSON.parse(read(join(SITE, '2026/09/a-short-note/index.html')).match(/application\/ld\+json">(.*?)<\/script>/)[1])['@graph'][0];
  assert.equal(note['@type'], 'SocialMediaPosting');
});

test('an unlisted post has its pages but is listed nowhere', () => {
  assert.ok(existsSync(join(SITE, '2026/09/an-unlisted-post/index.md')));
  assert.match(read(join(SITE, '2026/09/an-unlisted-post/index.html')), /<meta name="robots" content="noindex">/);
  for (const listing of ['index.md', 'feed/index.xml', 'sitemap.xml', 'llms.txt', 'tag/markdown/index.md']) {
    assert.doesNotMatch(read(join(SITE, listing)), /an-unlisted-post/, listing);
  }
});

test('the host config serves /feed/ as RSS and .md as Markdown', () => {
  assert.match(read(join(SITE, '_redirects')), /^\/feed\/ {2}\/feed\/index\.xml {2}200$/m);
  const headers = read(join(SITE, '_headers'));
  assert.match(headers, /^\/feed\/\n {2}Content-Type: application\/rss\+xml; charset=utf-8$/m);
  assert.match(headers, /^\/about\/index\.md\n {2}Content-Type: text\/markdown; charset=utf-8$/m);
  const htaccess = read(join(SITE, '.htaccess'));
  assert.match(htaccess, /DirectoryIndex index\.html index\.xml/);
  assert.match(htaccess, /AddType text\/markdown \.md/);
});

test('wiki links render as links and point at .md in Markdown', () => {
  assert.match(read(join(SITE, '2026/09/a-short-note/index.html')), /<a class="wiki-link" href="\/wiki\/markdown-versions\/">Markdown versions<\/a>/);
  assert.match(markdownAt('/2026/09/a-short-note/index.md').body, /\[Markdown versions\]\(\/wiki\/markdown-versions\/index\.md\)/);
  assert.match(markdownAt('/wiki/markdown-versions/index.md').body, /\[About\]\(\/wiki\/about\/\)/);
  assert.match(read(join(SITE, 'wiki/markdown-versions/index.html')), /<span class="wiki-link wiki-link-missing" title="Not written yet">About<\/span>/);
  assert.match(markdownAt('/wiki/index.md').body, /^## M\n\n- \[Markdown versions\]\(\/wiki\/markdown-versions\/index\.md\)/m);
});

test('a page lists the posts and pages that link to it', () => {
  const { body } = markdownAt('/archive/index.md');
  assert.match(body, /## Linked from\n\n- \[2026-09-01 Hello, Markdown web\]\(\/2026\/09\/hello-markdown-web\/index\.md\)\n- \[About\]\(\/about\/index\.md\)/);
  assert.match(read(join(SITE, 'archive/index.html')), /<h2 id="backlinks-heading">Linked from<\/h2>/);
});

test('links people click are site-relative, so they work on any host', () => {
  for (const path of htmlFiles) {
    const absolute = [...read(path).matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(([, href]) => href).filter((href) => href.startsWith(BASE));
    assert.deepEqual(absolute, [], `${urlOf(path)} links to ${absolute[0]}`);
  }
});
