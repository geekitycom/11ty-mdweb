import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { XMLParser } from 'fast-xml-parser';

import { changedFeeds, notifyEndpoints, notifyServerOf, pingFeeds } from '../lib/notify.js';

const SITE = new URL('../_site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SITE), 'utf8');
const BASE = JSON.parse(readFileSync(new URL('../content/_data/site.json', import.meta.url))).url;

test('notifyServer follows the CMS rule: missing is rpc.rsscloud.io, empty is off', () => {
  assert.equal(notifyServerOf({}).ping, 'https://rpc.rsscloud.io/ping');
  assert.equal(notifyServerOf({ notifyServer: '' }), undefined);
  assert.equal(notifyServerOf({ notifyServer: 'ftp://example.net' }), undefined);
  const custom = notifyEndpoints('https://notify.example.net/cloud/');
  assert.equal(custom.hub, 'https://notify.example.net/cloud/websub');
  assert.deepEqual(custom.cloud, {
    domain: 'notify.example.net',
    port: 80,
    path: '/cloud/pleaseNotify',
    registerProcedure: '',
    protocol: 'http-post',
  });
});

test('every feed format advertises the notify server', () => {
  const rss = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(read('feed/index.xml')).rss.channel;
  assert.equal(rss.cloud['@domain'], 'rpc.rsscloud.io');
  assert.equal(rss.cloud['@path'], '/pleaseNotify');
  assert.equal(rss['source:cloud'], 'https://rpc.rsscloud.io/pleaseNotify');
  assert.ok([rss['atom:link']].flat().some((link) => link['@rel'] === 'hub' && link['@href'] === 'https://rpc.rsscloud.io/websub'));
  assert.match(read('feed/atom/index.atom'), /<link rel="hub" href="https:\/\/rpc\.rsscloud\.io\/websub"\/>/);
  assert.deepEqual(JSON.parse(read('feed/json/index.json')).hubs, [{ type: 'WebSub', url: 'https://rpc.rsscloud.io/websub' }]);
  assert.ok(read('_headers').includes(`Link: <https://rpc.rsscloud.io/websub>; rel="hub", <${new URL('/feed/', BASE).href}>; rel="self"`));
});

test('only changed feeds ping, and a first run pings only the site feeds', () => {
  const feeds = [
    { url: 'https://example.com/feed/', body: 'a' },
    { url: 'https://example.com/tag/x/feed/', body: 'b' },
  ];
  const first = changedFeeds(feeds, undefined, ['https://example.com/feed/']);
  assert.deepEqual(first.changed, ['https://example.com/feed/']);
  assert.deepEqual(changedFeeds(feeds, first.fingerprints, []).changed, []);
  const edited = [feeds[0], { ...feeds[1], body: 'c' }];
  assert.deepEqual(changedFeeds(edited, first.fingerprints, []).changed, ['https://example.com/tag/x/feed/']);
});

test('a ping posts url= once per feed, and a refusal is reported, not thrown', async () => {
  const received = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk)).on('end', () => {
      received.push({ path: req.url, type: req.headers['content-type'], url: new URLSearchParams(body).get('url') });
      res.statusCode = received.length === 2 ? 500 : 200;
      res.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const endpoint = notifyEndpoints(`http://127.0.0.1:${server.address().port}`);
    const results = await pingFeeds(endpoint, ['https://example.com/feed/', 'https://example.com/feed/', 'https://example.com/feed/atom/']);
    assert.deepEqual(received.map((r) => r.url), ['https://example.com/feed/', 'https://example.com/feed/atom/']);
    assert.ok(received.every((r) => r.path === '/ping' && r.type === 'application/x-www-form-urlencoded'));
    assert.deepEqual(results.map((r) => r.ok), [true, false]);
    assert.match(results[1].error, /answered 500/);
  } finally {
    server.close();
  }
});
