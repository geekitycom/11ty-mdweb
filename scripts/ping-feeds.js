#!/usr/bin/env node
// Tells the notify server (rssCloud and WebSub) which feeds changed since the
// last ping. Run it after the built site is live:
//
//   node scripts/ping-feeds.js            ping the feeds that changed
//   node scripts/ping-feeds.js --dry-run  say what it would ping
//   node scripts/ping-feeds.js --all      ping every feed
//
// The fingerprints of the last ping live in .cache/rsscloud.json. Keep that
// file between deploys (the Netlify plugin does) so only changed feeds ping.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { changedFeeds, notifyServerOf, pingFeeds } from '../lib/notify.js';
import { absoluteUrl, FEED_FORMATS } from '../lib/site.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIR = join(ROOT, '_site');
const STATE_FILE = join(ROOT, '.cache', 'rsscloud.json');

/** Every built feed, as its public URL and its bytes. */
async function builtFeeds(siteUrl) {
  const files = await readdir(SITE_DIR, { recursive: true });
  const feedFile = new RegExp(
    `(^|/)feed/(${Object.values(FEED_FORMATS).map(({ path, file }) => `${path}${file}`.replaceAll('.', '\\.')).join('|')})$`,
  );
  const feeds = [];
  for (const file of files.map((name) => name.split(sep).join('/')).filter((name) => feedFile.test(name)).sort()) {
    const path = `/${file.slice(0, file.lastIndexOf('/') + 1)}`;
    feeds.push({ url: absoluteUrl(path, siteUrl), body: await readFile(join(SITE_DIR, file), 'utf8') });
  }
  return feeds;
}

async function readState() {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf8'));
  } catch {
    return undefined;
  }
}

export async function run({ dryRun = false, all = false, log = console.log } = {}) {
  const site = JSON.parse(await readFile(join(ROOT, 'content', '_data', 'site.json'), 'utf8'));
  const endpoint = notifyServerOf(site);
  if (endpoint === undefined) {
    log('notifyServer is empty in site.json, so no feeds are pinged.');
    return [];
  }

  const feeds = await builtFeeds(site.url);
  const siteFeeds = Object.values(FEED_FORMATS).map(({ path }) => absoluteUrl(`/feed/${path}`, site.url));
  const previous = all ? {} : await readState();
  const { changed, fingerprints } = changedFeeds(feeds, previous, siteFeeds);

  if (changed.length === 0) log(`No feed changed since the last ping of ${endpoint.ping}.`);
  if (dryRun) {
    for (const url of changed) log(`Would ping ${endpoint.ping} about ${url}`);
    return [];
  }

  const results = await pingFeeds(endpoint, changed);
  for (const result of results) {
    log(result.ok ? `Pinged ${endpoint.ping} about ${result.url}` : `Could not ping about ${result.url}: ${result.error}`);
  }

  // A feed whose ping failed keeps its old fingerprint, so the next run tries it again.
  const failed = new Set(results.filter((result) => !result.ok).map((result) => result.url));
  const state = Object.fromEntries(
    Object.entries(fingerprints).flatMap(([url, hash]) =>
      failed.has(url) ? (previous?.[url] === undefined ? [] : [[url, previous[url]]]) : [[url, hash]],
    ),
  );
  await mkdir(dirname(STATE_FILE), { recursive: true });
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  log(`Recorded ${Object.keys(state).length} feed fingerprints in ${relative(ROOT, STATE_FILE)}.`);
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run({ dryRun: process.argv.includes('--dry-run'), all: process.argv.includes('--all') });
}
