import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { XMLParser } from 'fast-xml-parser';

import { atomFeed, jsonFeed, rssFeed } from '../lib/feeds.js';
import { settingsOf } from '../lib/site.js';

const ICON = '/uploads/icon.png';
const PHOTO = '/uploads/ada.png';
const FEED = { title: 'Example', link: '/', href: '/feed/', posts: [] };

const settingsWith = (site) => settingsOf({ url: 'https://example.com', ...site });
const xml = (text) => new XMLParser().parse(text);
const rssImage = (site) => xml(rssFeed(FEED, settingsWith(site))).rss.channel.image?.url;
const atomIcon = (site) => xml(atomFeed(FEED, settingsWith(site))).feed.icon;
const json = (site) => JSON.parse(jsonFeed(FEED, settingsWith(site)));

test('every kind of page names the site icon as its favicon', () => {
  const { icon } = JSON.parse(readFileSync(new URL('../content/_data/site.json', import.meta.url)));
  for (const page of ['index.html', 'about/index.html', '2026/09/a-short-note/index.html', '404.html']) {
    const html = readFileSync(new URL(`../_site/${page}`, import.meta.url), 'utf8');
    assert.deepEqual(html.match(/<link rel="icon"[^>]*>/g), [`<link rel="icon" href="${icon}">`], page);
  }
});

test('the feeds carry the site icon as their picture and the photo as the author\'s', () => {
  const site = { icon: ICON, person: { photo: PHOTO } };
  assert.equal(rssImage(site), 'https://example.com/uploads/icon.png');
  assert.equal(atomIcon(site), 'https://example.com/uploads/icon.png');
  assert.equal(json(site).icon, 'https://example.com/uploads/icon.png');
  assert.equal(json(site).authors[0].avatar, 'https://example.com/uploads/ada.png');
});

test('without a site icon, only the RSS feed shows the photo as its picture', () => {
  const site = { person: { photo: PHOTO } };
  assert.equal(rssImage(site), 'https://example.com/uploads/ada.png');
  assert.equal(atomIcon(site), undefined);
  assert.equal(json(site).icon, undefined);
});

test('without a photo, the site icon is the author\'s photo', () => {
  assert.equal(json({ icon: ICON }).authors[0].avatar, 'https://example.com/uploads/icon.png');
});
