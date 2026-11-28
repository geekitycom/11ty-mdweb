#!/usr/bin/env node
// Sends webmentions for the posts that changed since the last run. Run it
// after the built site is live, since a receiver fetches the post to check
// that it links to the target:
//
//   node scripts/send-webmentions.js                 send for changed posts
//   node scripts/send-webmentions.js --dry-run       say what it would send
//   node scripts/send-webmentions.js --resend <url>  send one post's again
//
// The build lists every post and its targets in .cache/webmention-sources.json.
// What was sent lives in .cache/webmentions-sent.json. Keep that file between
// deploys (the Netlify plugin does) so a post sends only when it changes.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { planSends, sendWebmention } from '../lib/webmention-send.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES_FILE = join(ROOT, '.cache', 'webmention-sources.json');
const RECORD_FILE = join(ROOT, '.cache', 'webmentions-sent.json');

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return undefined;
  }
}

export async function run({ dryRun = false, resend, log = console.log, allowPrivate = process.env.WEBMENTION_ALLOW_PRIVATE === 'true' } = {}) {
  const site = JSON.parse(await readFile(join(ROOT, 'content', '_data', 'site.json'), 'utf8'));
  if (site.webmentionsSend === false) {
    log('webmentionsSend is false in site.json, so no webmentions are sent.');
    return [];
  }
  const sources = await readJson(SOURCES_FILE);
  if (sources === undefined) throw new Error(`${relative(ROOT, SOURCES_FILE)} is missing. Run the build first.`);

  const record = await readJson(RECORD_FILE);
  let { sends, next } = planSends(sources, record);
  if (resend !== undefined) {
    const post = sources.find((candidate) => candidate.source === resend);
    if (post === undefined) throw new Error(`${resend} is not a post this build published.`);
    sends = [{ source: post.source, targets: post.targets }];
  }

  if (sends.every((send) => send.targets.length === 0)) log('No post has a webmention to send.');
  if (dryRun) {
    for (const { source, targets } of sends) for (const target of targets) log(`Would send ${source} -> ${target}`);
    return [];
  }

  const results = [];
  for (const { source, targets, removed } of sends) {
    for (const target of targets) {
      const result = await sendWebmention(source, target, { allowPrivate });
      results.push({ source, target, ...result });
      const note = result.copy ? `, copy at ${result.copy}` : result.error ? `: ${result.error}` : '';
      log(`${result.outcome.padEnd(6)} ${source} -> ${target}${note}`);
      if (!removed && next[source]?.targets[target] !== undefined) next[source].targets[target] = result.outcome;
    }
  }

  await mkdir(dirname(RECORD_FILE), { recursive: true });
  await writeFile(RECORD_FILE, `${JSON.stringify(next, null, 2)}\n`);
  log(`Recorded ${Object.keys(next).length} posts in ${relative(ROOT, RECORD_FILE)}.`);
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--resend');
  await run({ dryRun: process.argv.includes('--dry-run'), resend: at === -1 ? undefined : process.argv[at + 1] });
}
