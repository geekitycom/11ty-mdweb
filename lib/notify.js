import { createHash } from 'node:crypto';

/**
 * Real-time feed notification, the CMS's `notifyServer` rule (docs/feeds.md,
 * "Real-time notification"). One server URL gives every endpoint: subscribers
 * register at `/pleaseNotify` (rssCloud) or `/websub` (WebSub), and the site
 * reports a changed feed at `/ping`.
 */
export const DEFAULT_NOTIFY_SERVER = 'https://rpc.rsscloud.io';
export const NOTIFY_TIMEOUT_MS = 10_000;

/** A missing key means the default; an empty string, or anything that is not an http(s) URL, turns it off. */
export function notifyServerOf(site) {
  const configured = site.notifyServer;
  if (configured === undefined) return notifyEndpoints(DEFAULT_NOTIFY_SERVER);
  return typeof configured === 'string' ? notifyEndpoints(configured) : undefined;
}

export function notifyEndpoints(server) {
  let url;
  try {
    url = new URL(server.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  const path = url.pathname.replace(/\/$/, '');
  const base = url.origin + path;
  return {
    base,
    pleaseNotify: `${base}/pleaseNotify`,
    hub: `${base}/websub`,
    ping: `${base}/ping`,
    // The legacy <cloud> element always says port 80 and http-post, as
    // rpc.rsscloud.io's quick start prescribes, whatever scheme the site uses.
    cloud: { domain: url.hostname, port: 80, path: `${path}/pleaseNotify`, registerProcedure: '', protocol: 'http-post' },
  };
}

/**
 * The feeds whose bytes differ from the fingerprints of the last ping. With no
 * record of a last ping, only the site's own feeds count as changed: a first
 * deploy is not a reason to ping every tag feed on the site.
 */
export function changedFeeds(feeds, previous, siteFeedUrls) {
  const fingerprints = Object.fromEntries(feeds.map((feed) => [feed.url, fingerprint(feed.body)]));
  const changed =
    previous === undefined
      ? feeds.filter((feed) => siteFeedUrls.includes(feed.url))
      : feeds.filter((feed) => previous[feed.url] !== fingerprints[feed.url]);
  return { changed: changed.map((feed) => feed.url), fingerprints };
}

function fingerprint(body) {
  return createHash('sha256').update(body).digest('hex');
}

/**
 * Pings the server about each feed, one after another. Best effort, as the
 * CMS does it: each ping has ten seconds, and a refusal is reported, never
 * thrown, so a notify server that is down never fails a deploy.
 */
export async function pingFeeds(endpoint, urls, { fetchImpl = fetch } = {}) {
  const results = [];
  for (const url of new Set(urls)) {
    try {
      const response = await fetchImpl(endpoint.ping, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({ url }).toString(),
        signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
      });
      results.push(response.ok ? { url, ok: true } : { url, ok: false, error: `${endpoint.ping} answered ${response.status}` });
    } catch (error) {
      results.push({ url, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
