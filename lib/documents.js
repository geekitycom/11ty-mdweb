import { readFileSync } from 'node:fs';

import yaml from 'js-yaml';

import { documentLd, homeLd, listingLd } from './jsonld.js';
import { excerptFromHtml, firstWords, htmlToText, oneLine } from './markdown.js';
import { postKind } from './post-kinds.js';
import { FEED_FORMATS, feedsUnder, markdownUrlOf } from './site.js';

/**
 * The site as this starter renders it, built once per build from Eleventy's
 * items: every served document, every listing page, every feed and how to
 * find a page's Markdown from a link to it. The HTML layouts, the Markdown
 * versions, the feeds, the sitemap and llms.txt all read this one model, so
 * they cannot disagree about what is listed or what a page is called.
 *
 * `services` are the pieces the config owns: `render` and `rewriteLinks` (the
 * site's Markdown, see markdown.js),
 * `formatDate` (the CMS's `date` filter), `conversation` (the example
 * config's thread builder) and `webmentions` (replies fetched at build time).
 */
export function buildSite(items, settings, services) {
  const documents = items.filter(isServedDocument).map((item) => documentOf(item, settings, services));
  const listed = documents.filter((doc) => doc.listed).sort(newestFirst);
  const posts = listed.filter((doc) => doc.type === 'post');

  posts.forEach((post, index) => {
    post.next = linkTo(posts[index - 1]);
    post.previous = linkTo(posts[index + 1]);
  });
  // An unlisted post is in no list, but the CMS still links the listed posts
  // on either side of its date.
  for (const post of documents.filter((doc) => doc.type === 'post' && !doc.listed && doc.date)) {
    post.previous = linkTo(posts.find((other) => other.date < post.date));
    post.next = linkTo(posts.findLast((other) => other.date > post.date));
  }

  const entryOf = (doc) => ({ label: doc.label, url: doc.url, date: doc.dateLabel, description: doc.description });
  for (const doc of documents.filter((candidate) => candidate.archive)) {
    doc.archiveMonths = monthsOf(posts, (date) => services.formatDate(date, 'month')).map(
      ({ month, posts: inMonth }) => ({ month, posts: inMonth.map(entryOf) }),
    );
  }

  backlinksOf(documents, listed, settings, entryOf, services.rewriteLinks);

  const postsPage = items.find((item) => item.data.isPostsPage === true);
  const homeIntro = items.find((item) => item.data.isHomeIntro === true);
  const listings = listingsOf({ items, settings, posts, listed, postsPage, homeIntro, entryOf, render: services.render });
  const feeds = feedsOf(settings, posts, listings);
  const markdownUrls = new Map();
  for (const subject of [...documents, ...listings]) {
    markdownUrls.set(subject.url, subject.markdownUrl);
    for (const former of subject.redirectFrom ?? []) markdownUrls.set(former, subject.markdownUrl);
  }

  const home = documents.find((doc) => doc.url === '/') ?? listings.find((listing) => listing.url === '/');
  for (const doc of documents) doc.head = documentHead(doc, settings, home === doc);
  for (const listing of listings) listing.head = listingHead(listing, settings, home === listing);

  const status = {
    url: '/404.html',
    markdownUrl: '/404.md',
    title: 'Not found',
    archive: linkTo(listed.find((doc) => doc.archive)),
    feeds: feedsUnder('/', settings.title),
    head: {
      title: `Not found – ${settings.title}`,
      canonical: undefined,
      markdownUrl: '/404.md',
      feeds: feedsUnder('/', settings.title),
      noindex: true,
      meta: [],
      jsonLd: undefined,
    },
  };

  return {
    documents,
    listed,
    posts,
    listings,
    feeds,
    status,
    byInputPath: Object.fromEntries(documents.map((doc) => [doc.inputPath, doc])),
    rewriteLinks: services.rewriteLinks,
    /** The `.md` URL of the site's own page an href names, keeping its fragment, or undefined. */
    markdownHref(href, pageUrl) {
      const target = ownPage(href, pageUrl, settings);
      if (target === undefined) return undefined;
      const found = markdownUrls.get(target.pathname) ?? markdownUrls.get(`${target.pathname}/`);
      return found === undefined ? undefined : `${found}${target.hash}`;
    },
  };
}

/**
 * Each document's backlinks: the listed posts and pages whose bodies link to
 * it, newest first. A link is found by the same parse that rewrites links for
 * the Markdown version, so a link in code is not one.
 */
function backlinksOf(documents, listed, settings, entryOf, rewriteLinks) {
  const byPath = new Map();
  for (const doc of documents) {
    doc.backlinks = [];
    for (const path of [doc.url, ...doc.redirectFrom]) byPath.set(path, doc);
  }
  for (const source of listed) {
    const targets = new Set();
    rewriteLinks(source.body, (href) => {
      const target = ownPage(href, source.url, settings);
      const doc = target && (byPath.get(target.pathname) ?? byPath.get(`${target.pathname}/`));
      if (doc !== undefined && doc !== source) targets.add(doc);
      return undefined;
    });
    for (const doc of targets) doc.backlinks.push(entryOf(source));
  }
}

const CONTENT_TYPES = { posts: 'post', pages: 'page', wiki: 'wiki' };

function typeOf(inputPath) {
  const segments = String(inputPath).split('/');
  const at = segments.indexOf('content');
  return CONTENT_TYPES[segments[at + 1]];
}

function isServedDocument(item) {
  return typeof item.url === 'string' && /\.(md|markdown)$/i.test(item.inputPath) && typeOf(item.inputPath) !== undefined;
}

const FRONT_MATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * The front matter exactly as the file writes it, not as Eleventy's data
 * cascade merges it with directory data. Dates stay the strings they are.
 */
function fileFrontMatter(inputPath) {
  const match = FRONT_MATTER.exec(readFileSync(inputPath, 'utf8'));
  const data = match === null ? {} : yaml.load(match[1], { schema: yaml.CORE_SCHEMA });
  return data !== null && typeof data === 'object' ? data : {};
}

function documentOf(item, settings, services) {
  const frontMatter = fileFrontMatter(item.inputPath);
  const type = typeOf(item.inputPath);
  const body = String(item.rawInput ?? '').replace(/\r\n?/g, '\n').trim();
  const html = services.render(body);
  const text = htmlToText(html);
  const title = oneLine(stringOf(frontMatter.title));
  const description = stringOf(frontMatter.description) || undefined;
  const words = text || oneLine(description ?? '');
  const named = title !== '' && !words.startsWith(title);
  const photos = photosOf(frontMatter.photo, settings);
  const { kind, cites, rsvp } = postKind(frontMatter, { photos, named });
  const tags = stringsOf(frontMatter.tags);
  const categories = stringsOf(frontMatter.categories);
  const termLink = (base) => (term) => ({ label: term, url: `/${base}/${encodeURIComponent(term)}/` });
  const url = item.url;
  const date = dateOf(frontMatter.date);

  const doc = {
    type,
    inputPath: item.inputPath,
    url,
    markdownUrl: markdownUrlOf(url),
    absoluteUrl: settings.absolute(url),
    redirectFrom: stringsOf(frontMatter.redirect_from),
    frontMatter: markdownFrontMatter(frontMatter, url),
    body,
    html,
    title,
    named,
    label: title || (words && firstWords(words)) || wordlessLabel(kind, cites, photos),
    kind: type === 'post' ? kind : undefined,
    cites: type === 'post' ? cites.map((cite) => ({ ...cite, publishedLabel: cite.published && services.formatDate(cite.published, 'readable') })) : [],
    rsvp: type === 'post' ? rsvp : undefined,
    photos,
    date,
    dateLabel: date && services.formatDate(date, 'html'),
    updated: dateOf(frontMatter.updated),
    description,
    summary: description ?? excerptFromHtml(html),
    categories: type === 'post' ? categories.map(termLink(settings.bases.category)) : [],
    tags: type === 'post' ? tags.map(termLink(settings.bases.tag)) : [],
    lang: stringOf(frontMatter.lang) || undefined,
    author: authorOf(stringOf(frontMatter.author), settings),
    listed: item.data.visibility !== 'unlisted',
    noindex: item.data.noindex === true,
    archive: frontMatter.archive === true,
    syndication: syndicationOf(frontMatter, url, settings),
    slug: item.data.geekitySlug,
  };
  doc.terms = [...doc.categories, ...doc.tags];
  doc.conversation = services.conversation(item.data, doc);
  return doc;
}

function stringOf(value) {
  return typeof value === 'string' ? value : '';
}

function stringsOf(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((entry) => typeof entry === 'string' && entry !== '');
}

function dateOf(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function newestFirst(a, b) {
  return (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0);
}

function linkTo(doc) {
  return doc === undefined ? undefined : { label: doc.label, url: doc.url };
}

/** A photo is an upload's path or a web address, with optional alt text. */
function photosOf(value, settings) {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).flatMap((entry) => {
    const url = typeof entry === 'string' ? entry : stringOf(entry?.url);
    if (!/^(\/uploads\/|https?:\/\/)/.test(url)) return [];
    return [{ url, absoluteUrl: settings.absolute(url), alt: stringOf(entry?.alt) }];
  });
}

function wordlessLabel(kind, cites, photos) {
  if (kind?.id === 'photo') return photos[0]?.alt ? firstWords(photos[0].alt) : 'Photo';
  const cite = cites[0];
  return cite === undefined ? 'Untitled' : `${cite.verb} ${cite.name}`;
}

/**
 * Who wrote a document: the site's person when the file names nobody or names
 * them, else the name as written.
 */
function authorOf(name, settings) {
  const { person } = settings;
  if (name === '' || name === person.name || person.usernames.includes(name)) {
    return { name: person.name, url: person.url, photo: person.photo, isPerson: true };
  }
  return { name, url: undefined, isPerson: false };
}

/** The front matter keys in the order the CMS writes them, the rest after. */
const KNOWN_KEYS = ['title', 'date', 'updated', 'permalink', 'redirect_from', 'tags', 'categories', 'draft', 'description', 'author', 'in-reply-to', 'activitypub'];

/**
 * A document's front matter as its Markdown version prints it: the file's own
 * keys in the CMS's order, with `permalink` the URL it is served at and the
 * keys that carry nothing left out.
 */
function markdownFrontMatter(frontMatter, url) {
  const data = { ...frontMatter, permalink: url };
  if (stringOf(data.title) === '') delete data.title;
  if (data.draft !== true) delete data.draft;
  for (const key of ['tags', 'categories', 'redirect_from']) {
    if (stringsOf(data[key]).length === 0) delete data[key];
  }
  const ordered = {};
  for (const key of KNOWN_KEYS) if (key in data) ordered[key] = data[key];
  for (const [key, value] of Object.entries(data)) if (!(key in ordered)) ordered[key] = value;
  return ordered;
}

/**
 * Where a post says it is copied: its own `syndication` front matter, and the
 * syndication targets it selects, which IndieNews and Bridgy look for as
 * links. The targets file is read from disk rather than through the data
 * cascade, as the CMS's own config reads it.
 */
function syndicationOf(frontMatter, url, settings) {
  const copies = stringsOf(frontMatter.syndication);
  const selected = new Set(stringsOf(frontMatter['syndicate-to']));
  const tags = new Set(stringsOf(frontMatter.tags));
  const lang = stringOf(frontMatter.lang) || settings.language;
  const targets = (readJson('content/_data/syndicationTargets.json') ?? []).filter(
    (target) => target && (selected.has(target.id) || (target.tag && tags.has(target.tag))),
  );
  return [
    ...targets.map((target) => ({ label: target.name, url: String(target.url).replace('{lang}', lang), target: true })),
    ...[...new Set(copies)].flatMap((copy) => {
      try {
        return [{ label: new URL(copy).hostname, url: copy, target: false }];
      } catch {
        return [];
      }
    }),
  ];
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Posts grouped by the month they were published, newest month first. */
function monthsOf(posts, monthOf) {
  const months = [];
  for (const post of posts) {
    if (post.date === undefined) continue;
    const month = monthOf(post.date);
    if (months.at(-1)?.month !== month) months.push({ month, posts: [] });
    months.at(-1).posts.push(post);
  }
  return months;
}

/**
 * Every listing page: the latest posts (at `/`, or on the posts page when a
 * page is the homepage), each tag and category archive, and the wiki index.
 * A listing's `document` is the page whose words sit above it: the posts
 * page, or the `homeIntro` page at `/`.
 * A listing past its first page is at `{root}page/{n}/`, as in the CMS.
 */
function listingsOf({ items, settings, posts, listed, postsPage, homeIntro, entryOf, render }) {
  const homepage = items.some((item) => item.data.isHomepage === true);
  const subjects = [];

  if (!homepage || postsPage !== undefined) {
    const page = postsPage === undefined ? undefined : postsPageOf(postsPage, render);
    const intro = homeIntro === undefined ? undefined : postsPageOf(homeIntro, render);
    subjects.push({
      kind: 'home',
      root: page?.url ?? '/',
      title: page?.title || settings.title,
      description: page?.description ?? settings.tagline,
      document: page ?? intro,
      entries: posts,
      ownFeeds: [],
    });
  }

  for (const [taxonomy, field] of [['tag', 'tags'], ['category', 'categories']]) {
    const terms = new Map();
    for (const doc of listed) {
      for (const term of doc[field]) terms.set(term.label, [...(terms.get(term.label) ?? []), doc]);
    }
    for (const [term, entries] of [...terms].sort(([a], [b]) => a.localeCompare(b))) {
      const root = `/${settings.bases[taxonomy]}/${encodeURIComponent(term)}/`;
      subjects.push({
        kind: taxonomy,
        term,
        root,
        title: term,
        description: '',
        entries,
        ownFeeds: feedsUnder(root, `${settings.title}: ${term}`),
      });
    }
  }

  const wiki = listed.filter((doc) => doc.type === 'wiki').sort((a, b) => a.label.localeCompare(b.label));
  if (wiki.length > 0) {
    subjects.push({ kind: 'wiki', root: `/${settings.bases.wiki}/`, title: 'Wiki', description: '', entries: wiki, ownFeeds: [], single: true });
  }

  return subjects.flatMap((subject) => {
    const size = subject.single ? subject.entries.length || 1 : settings.postsPerPage;
    const count = Math.max(1, Math.ceil(subject.entries.length / size));
    const hrefOf = (index) => (index === 0 ? subject.root : `${subject.root}page/${index + 1}/`);
    return Array.from({ length: count }, (_, index) => {
      const url = hrefOf(index);
      const entries = subject.entries.slice(index * size, (index + 1) * size);
      return {
        ...subject,
        url,
        markdownUrl: markdownUrlOf(url),
        absoluteUrl: settings.absolute(url),
        pageNumber: index + 1,
        previous: index === 0 ? undefined : { label: 'Newer posts', url: hrefOf(index - 1) },
        next: index === count - 1 ? undefined : { label: 'Older posts', url: hrefOf(index + 1) },
        entries,
        markdownEntries: entries.map(entryOf),
        feeds: [...feedsUnder('/', settings.title), ...subject.ownFeeds],
      };
    });
  });
}

/** The page whose URL carries the post listing, read from its file. */
function postsPageOf(item, render) {
  const frontMatter = fileFrontMatter(item.inputPath);
  const body = String(item.rawInput ?? '').replace(/\r\n?/g, '\n').trim();
  return {
    url: item.data.listingUrl,
    title: oneLine(stringOf(frontMatter.title)),
    description: stringOf(frontMatter.description) || undefined,
    body,
    html: render(body),
  };
}

/** Each feed this build writes: the site's, and each tag's and category's, in three formats. */
function feedsOf(settings, posts, listings) {
  const sources = [
    { title: settings.title, root: '/', link: '/', posts },
    ...listings
      .filter((listing) => listing.ownFeeds.length > 0 && listing.pageNumber === 1)
      .map((listing) => ({
        title: `${settings.title}: ${listing.term}`,
        root: listing.root,
        link: listing.root,
        posts: posts.filter((post) => post.terms.some((term) => term.label === listing.term && term.url === listing.root)),
      })),
  ];
  return sources.flatMap((source) =>
    Object.entries(FEED_FORMATS).map(([format, { type, path, file }]) => ({
      format,
      type,
      title: source.title,
      href: `${source.root}feed/${path}`,
      file: `${source.root}feed/${path}${file}`,
      link: source.link,
      posts: source.posts.slice(0, settings.feedSize),
    })),
  );
}

/**
 * The site's own page an href names, as a URL, or undefined for another site
 * or a URL that is not a page. `http`, `https` and a `www.` prefix are all
 * the site's own host, as the CMS reads them.
 */
function ownPage(href, pageUrl, settings) {
  let target;
  try {
    target = new URL(href, settings.absolute(pageUrl));
  } catch {
    return undefined;
  }
  const base = new URL(settings.absolute('/'));
  const host = (url) => url.hostname.replace(/^www\./, '');
  if (!/^https?:$/.test(target.protocol) || host(target) !== host(base)) return undefined;
  if (target.search !== '') return undefined;
  const pathname = decodeURI(target.pathname);
  return { pathname, hash: target.hash };
}

function documentHead(doc, settings, isHome) {
  const titled = doc.named ? doc.title : doc.type === 'post' ? doc.label : '';
  const image = doc.photos[0]?.absoluteUrl ?? settings.person.photo;
  return {
    title: titled === '' ? settings.title : `${titled} – ${settings.title}`,
    ogTitle: titled || settings.title,
    description: doc.summary,
    canonical: doc.absoluteUrl,
    markdownUrl: doc.markdownUrl,
    feeds: feedsUnder('/', settings.title),
    noindex: doc.noindex,
    ogType: doc.type === 'post' ? 'article' : 'website',
    image,
    largeImage: doc.photos.length > 0,
    published: doc.date?.toISOString(),
    modified: (doc.updated ?? doc.date)?.toISOString(),
    tags: doc.terms.map((term) => term.label),
    isHome,
    jsonLd: isHome ? [...homeLd(settings), documentLd(doc, settings)] : documentLd(doc, settings),
  };
}

function listingHead(listing, settings, isHome) {
  return {
    title: listing.pageNumber > 1 ? `${listing.title}, page ${listing.pageNumber} – ${settings.title}` : isHome ? settings.title : `${listing.title} – ${settings.title}`,
    ogTitle: listing.title,
    description: listing.description,
    canonical: listing.absoluteUrl,
    markdownUrl: listing.markdownUrl,
    feeds: listing.feeds,
    noindex: false,
    ogType: 'website',
    image: settings.person.photo,
    largeImage: false,
    tags: [],
    isHome,
    jsonLd: isHome ? [...homeLd(settings), listingLd(listing, settings)] : listingLd(listing, settings),
  };
}
