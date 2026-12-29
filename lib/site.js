import { notifyServerOf } from './notify.js';

/**
 * `content/_data/site.json` read once into the settings this starter uses. The
 * CMS's own keys keep their meaning; `person` and `indieweb` are this
 * starter's, and the CMS keeps keys it does not know when it saves the file.
 */
export function settingsOf(site, soloAuthor) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const url = text(site.url) || 'http://localhost:8080';
  const absolute = (path) => absoluteUrl(path, url);
  const person = site.person ?? {};
  const indieweb = site.indieweb ?? {};
  const name = text(person.name) || soloAuthor?.name || text(site.title) || 'Anonymous';
  const icon = text(site.icon);
  const photo = text(person.photo) || icon || text(site.avatar);
  const links = (Array.isArray(person.links) ? person.links : []).filter(
    (link) => text(link?.url) !== '',
  );

  return {
    title: text(site.title) || name,
    tagline: text(site.tagline),
    url,
    absolute,
    icon: icon === '' ? undefined : absolute(icon),
    iconPath: icon === '' ? undefined : icon,
    language: text(site.language) || 'en',
    postsPerPage: positive(site.postsPerPage, 10),
    feedSize: positive(site.feedSize, 20),
    feedUpdatePeriod: text(site.feedUpdatePeriod) || 'hourly',
    feedUpdateFrequency: positive(site.feedUpdateFrequency, 1),
    bases: {
      tag: text(site.tagBase) || 'tag',
      category: text(site.categoryBase) || 'category',
      wiki: text(site.wikiBase) || 'wiki',
    },
    menus: site.menus ?? {},
    colorTheme: text(site.colorTheme),
    llmsTxt: site.llmsTxt !== false,
    notify: notifyServerOf(site),
    webmentionsSend: site.webmentionsSend !== false,
    person: {
      name,
      url: absolute('/'),
      path: '/',
      photo: photo === '' ? undefined : absolute(photo),
      photoPath: photo === '' ? undefined : photo,
      note: text(person.note),
      links: links.map((link) => ({ label: text(link.label) || link.url, url: link.url })),
      usernames: [soloAuthor?.username, text(site.author)].filter(Boolean),
    },
    indieweb: {
      webmention: text(indieweb.webmention),
      pingback: text(indieweb.pingback),
      indieauthMetadata: text(indieweb.indieauthMetadata),
      authorizationEndpoint: text(indieweb.authorizationEndpoint),
      tokenEndpoint: text(indieweb.tokenEndpoint),
    },
  };
}

function positive(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** A path on the site's base URL, base path and all, as the CMS's `absoluteUrl` makes it. */
export function absoluteUrl(pathname, base) {
  try {
    const root = new URL(base.endsWith('/') ? base : `${base}/`);
    const directory = root.pathname === '/' ? '' : root.pathname.replace(/\/$/, '');
    return new URL(pathname.startsWith('/') ? `${directory}${pathname}` : pathname, root).href;
  } catch {
    return pathname;
  }
}

/** The three formats every feed comes in, at the URLs the CMS serves them. */
export const FEED_FORMATS = {
  rss: { format: 'RSS', type: 'application/rss+xml', path: '', file: 'index.xml' },
  atom: { format: 'Atom', type: 'application/atom+xml', path: 'atom/', file: 'index.atom' },
  json: { format: 'JSON Feed', type: 'application/feed+json', path: 'json/', file: 'index.json' },
};

/** The feeds of a listing rooted at `root`, `/` for the site's own. */
export function feedsUnder(root, label) {
  return Object.values(FEED_FORMATS).map(({ format, type, path }) => ({
    label,
    format,
    type,
    url: `${root}feed/${path}`,
  }));
}

/** A served path's Markdown URL, as the CMS's `representationHref` writes it. */
export function markdownUrlOf(url) {
  return url.endsWith('/') ? `${url}index.md` : `${url.replace(/\.html$/, '')}.md`;
}
