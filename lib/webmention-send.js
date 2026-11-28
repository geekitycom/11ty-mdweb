import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Sending webmentions, by the CMS's rules (docs/webmentions.md): posts only,
 * never pages; the targets are the page a post replies to, what it likes,
 * reposts or bookmarks, the external links in its body, and the syndication
 * targets it selects; links to the site's own pages send nothing; an edited
 * post also notifies the pages it stopped linking to, and a removed post
 * notifies every page it linked to.
 */

export const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 1_000_000;

/** What the build knows about one post: its URL, date, whether it is listed, a fingerprint and its targets in order. */
export function webmentionSource(doc, siteUrl) {
  const targets = new Set();
  const add = (href) => {
    const target = externalTarget(href, doc.absoluteUrl, siteUrl);
    if (target !== undefined) targets.add(target);
  };
  for (const cite of doc.cites.filter((cite) => cite.property === 'in-reply-to')) add(cite.url);
  for (const cite of doc.cites) {
    add(cite.url);
    add(cite.copy);
  }
  for (const href of linksIn(doc.html)) add(href);
  for (const target of doc.syndication.filter((entry) => entry.target)) add(target.url);
  return {
    source: doc.absoluteUrl,
    published: doc.date?.toISOString(),
    listed: doc.listed,
    fingerprint: createHash('sha256').update(JSON.stringify([doc.title, doc.html, [...targets]])).digest('hex'),
    targets: [...targets],
  };
}

function linksIn(html) {
  return [...html.matchAll(/<a\b([^>]*)>/gi)].map(([, attributes]) => attributesOf(attributes).href).filter(Boolean);
}

/** An http(s) URL without its fragment, unless it is on the site itself, with or without `www.`. */
export function externalTarget(href, base, siteUrl) {
  if (typeof href !== 'string' || href.trim() === '') return undefined;
  let url;
  try {
    url = new URL(href, base);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  url.hash = '';
  const site = new URL(siteUrl);
  const bare = (host) => host.replace(/^www\./, '');
  return url.port === site.port && bare(url.hostname) === bare(site.hostname) ? undefined : url.href;
}

/**
 * What to send this run, as `{ source, targets }` per post, and the record to
 * keep for next time. With no record at all only the newest post sends, so a
 * first deploy does not notify every page the archive ever linked to. That is
 * the newest listed post, the one the feed puts first.
 */
export function planSends(sources, record) {
  const next = {};
  const sends = [];
  const newest = sources.filter((post) => post.listed).sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))[0];

  for (const post of sources) {
    const before = record?.[post.source];
    const outcomes = post.targets.map((target) => [target, before?.targets[target] ?? 'unsent']);
    next[post.source] = { fingerprint: post.fingerprint, targets: Object.fromEntries(outcomes) };
    const changed = record === undefined ? post === newest : before === undefined || before.fingerprint !== post.fingerprint;
    if (!changed) continue;
    const dropped = Object.keys(before?.targets ?? {}).filter((target) => !post.targets.includes(target));
    sends.push({ source: post.source, targets: [...post.targets, ...dropped] });
  }
  for (const [source, before] of Object.entries(record ?? {})) {
    if (!(source in next)) sends.push({ source, targets: Object.keys(before.targets), removed: true });
  }
  return { sends, next };
}

/**
 * The target's Webmention endpoint: the `Link` header first, then the first
 * `<link>` or `<a>` with `rel="webmention"`, resolved against the page's final
 * URL. `undefined` when it takes none.
 */
export async function discoverEndpoint(target, options = {}) {
  const response = await fetchPublic(target, { method: 'GET', headers: { accept: 'text/html' } }, options);
  if (!response.ok) return undefined;
  const fromHeader = linkHeaderEndpoint(response.headers.get('link'));
  if (fromHeader !== undefined) return new URL(fromHeader, response.url).href;
  if (!/html/i.test(response.headers.get('content-type') ?? '')) return undefined;
  const html = (await response.text()).slice(0, MAX_HTML_BYTES).replace(/<!--[\s\S]*?-->/g, '');
  for (const [, attributes] of html.matchAll(/<(?:link|a)\b([^>]*)>/gi)) {
    const { rel = '', href } = attributesOf(attributes);
    if (href !== undefined && rel.toLowerCase().split(/\s+/).includes('webmention')) return new URL(href, response.url).href;
  }
  return undefined;
}

function linkHeaderEndpoint(header) {
  for (const part of (header ?? '').split(/,(?=\s*<)/)) {
    const match = part.match(/<([^>]*)>(.*)/);
    const rel = match?.[2].match(/;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]+))/i);
    if (match && rel && (rel[1] ?? rel[2]).toLowerCase().split(/\s+/).includes('webmention')) return match[1];
  }
  return undefined;
}

/** Sends one webmention: `sent` (with the copy a 201 or 202 names), `none` or `failed`. */
export async function sendWebmention(source, target, options = {}) {
  try {
    const endpoint = await discoverEndpoint(target, options);
    if (endpoint === undefined) return { outcome: 'none' };
    const response = await fetchPublic(
      endpoint,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ source, target }).toString(),
      },
      { ...options, follow: false },
    );
    if (!response.ok) return { outcome: 'failed', error: `${endpoint} answered ${response.status}` };
    const location = response.headers.get('location');
    const copy = (response.status === 201 || response.status === 202) && location ? new URL(location, endpoint).href : undefined;
    return { outcome: 'sent', ...(copy === undefined ? {} : { copy }) };
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : String(error) };
  }
}

/** `fetch`, refusing any host that resolves to a loopback, private, link-local or reserved address, on every redirect. */
async function fetchPublic(url, init, { allowPrivate = false, follow = true, fetchImpl = fetch } = {}) {
  let current = new URL(url);
  for (let hop = 0; ; hop++) {
    if (!allowPrivate) await assertPublic(current.hostname);
    const response = await fetchImpl(current, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const location = response.headers.get('location');
    if (!follow || response.status < 300 || response.status > 399 || !location) {
      Object.defineProperty(response, 'url', { value: current.href });
      return response;
    }
    if (hop === MAX_REDIRECTS) throw new Error(`${url} redirects more than ${MAX_REDIRECTS} times`);
    current = new URL(location, current);
  }
}

async function assertPublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((entry) => entry.address);
  const refused = addresses.find(isNonPublic);
  if (refused !== undefined) throw new Error(`${hostname} resolves to ${refused}, which is not a public address`);
}

function isNonPublic(address) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return isNonPublic(mapped);
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const lower = address.toLowerCase();
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || /^ff/.test(lower);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function attributesOf(text) {
  const attributes = {};
  for (const [, name, double, single, bare] of text.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attributes[name.toLowerCase()] ??= (double ?? single ?? bare ?? '').replace(
      /&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,
      (_, hex, dec, entity) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[entity.toLowerCase()]),
    );
  }
  return attributes;
}
