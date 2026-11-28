import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { discoverEndpoint, externalTarget, planSends, sendWebmention } from '../lib/webmention-send.js';

const BASE = JSON.parse(readFileSync(new URL('../content/_data/site.json', import.meta.url))).url;

/** A local site whose routes answer with [status, headers, body]. Records every POST. */
async function serve(routes) {
  const posts = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk)).on('end', () => {
      if (req.method === 'POST') posts.push({ path: req.url, form: Object.fromEntries(new URLSearchParams(body)) });
      const [status, headers, text] = routes[req.url] ?? [404, {}, ''];
      res.writeHead(status, headers).end(text);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, posts, close: () => server.close() };
}

const html = (body) => [200, { 'content-type': 'text/html' }, body];

test('the build lists posts only, reply target first, without the site\'s own links', () => {
  const sources = JSON.parse(readFileSync(new URL('../.cache/webmention-sources.json', import.meta.url), 'utf8'));
  assert.ok(sources.every((post) => post.source.includes('/2026/')), 'pages send nothing');
  const reply = sources.find((post) => post.source.endsWith('/reply-to-indieweb/'));
  assert.equal(reply.targets[0], 'https://indieweb.org/Webmention');
  assert.ok(sources.every((post) => post.targets.every((target) => new URL(target).hostname !== new URL(BASE).hostname)));
});

test('a link to the site itself, with or without www, is not a target', () => {
  assert.equal(externalTarget('https://www.example.com/a/', 'https://example.com/p/', 'https://example.com'), undefined);
  assert.equal(externalTarget('/a/', 'https://example.com/p/', 'https://example.com'), undefined);
  assert.equal(externalTarget('mailto:a@b.c', 'https://example.com/p/', 'https://example.com'), undefined);
  assert.equal(externalTarget('https://other.net/x#y', 'https://example.com/p/', 'https://example.com'), 'https://other.net/x');
});

test('endpoint discovery: Link header first, then the first <link> or <a>, relative to the page', async () => {
  const site = await serve({
    '/header': [200, { link: '</from-header>; rel="webmention"', 'content-type': 'text/html' }, '<link rel="webmention" href="/from-html">'],
    '/html': html('<!-- <link rel="webmention" href="/commented"> --><a rel="nofollow webmention" href="ep?x=1">'),
    '/empty': html('<link rel="webmention" href="">'),
    '/moved': [301, { location: '/html' }, ''],
    '/none': html('<p>no endpoint</p>'),
  });
  try {
    const options = { allowPrivate: true };
    assert.equal(await discoverEndpoint(`${site.base}/header`, options), `${site.base}/from-header`);
    assert.equal(await discoverEndpoint(`${site.base}/html`, options), `${site.base}/ep?x=1`);
    assert.equal(await discoverEndpoint(`${site.base}/empty`, options), `${site.base}/empty`);
    assert.equal(await discoverEndpoint(`${site.base}/moved`, options), `${site.base}/ep?x=1`);
    assert.equal(await discoverEndpoint(`${site.base}/none`, options), undefined);
  } finally {
    site.close();
  }
});

test('sending posts source and target, reports a copy, and refuses private addresses by default', async () => {
  const site = await serve({
    '/post': html('<link rel="webmention" href="/endpoint">'),
    '/endpoint': [201, { location: '/copies/1' }, ''],
  });
  try {
    const result = await sendWebmention('https://example.com/p/', `${site.base}/post`, { allowPrivate: true });
    assert.deepEqual(result, { outcome: 'sent', copy: `${site.base}/copies/1` });
    assert.deepEqual(site.posts, [{ path: '/endpoint', form: { source: 'https://example.com/p/', target: `${site.base}/post` } }]);

    const refused = await sendWebmention('https://example.com/p/', `${site.base}/post`);
    assert.equal(refused.outcome, 'failed');
    assert.match(refused.error, /not a public address/);
  } finally {
    site.close();
  }
});

test('planning: a first run sends the newest listed post; later runs send changes, unlinked pages and removals', () => {
  const post = (source, published, targets, fingerprint = 'a', listed = true) => ({ source, published, targets, fingerprint, listed });
  const old = post('https://s/old/', '2026-01-01', ['https://t/1']);
  const latest = post('https://s/new/', '2026-02-01', ['https://t/2']);
  const hidden = post('https://s/unlisted/', '2026-03-01', ['https://t/3'], 'a', false);

  const first = planSends([old, latest, hidden], undefined);
  assert.deepEqual(first.sends, [{ source: 'https://s/new/', targets: ['https://t/2'] }]);

  assert.deepEqual(planSends([old, latest, hidden], first.next).sends, []);

  const edited = { ...old, fingerprint: 'b', targets: ['https://t/9'] };
  assert.deepEqual(planSends([edited, latest, hidden], first.next).sends, [
    { source: 'https://s/old/', targets: ['https://t/9', 'https://t/1'] },
  ]);

  assert.deepEqual(planSends([latest, hidden], first.next).sends, [
    { source: 'https://s/old/', targets: ['https://t/1'], removed: true },
  ]);
});
