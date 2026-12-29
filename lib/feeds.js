import { citeHtml, citeMarkdown } from './cites.js';
import { escapeMarkdown, markdownDestination, rewriteHtmlUrls } from './markdown.js';

/**
 * The site's feeds in the three formats the CMS serves, each written from one
 * feed item per post so they agree about every fact: identity, terms,
 * summary, the post it answers and its Markdown. See the CMS's docs/feeds.md.
 */

/** Dave Winer's source namespace, as its spec declares it. */
const SOURCE_NAMESPACE = 'http://source.scripting.com/';
const GENERATOR = '11ty-mdweb on Eleventy';

/** One post as every feed format sees it. */
function feedItem(doc, settings, rewriteLinks) {
  const link = doc.absoluteUrl;
  const absolute = (href) => {
    try {
      const resolved = new URL(href, link).href;
      return resolved === href ? undefined : resolved;
    } catch {
      return undefined;
    }
  };
  const guid = [doc.frontMatter.guid, doc.frontMatter.activitypub?.id].find(isWebUrl) ?? link;
  const reply = doc.cites.find((cite) => cite.property === 'in-reply-to');

  const citeBlocks = doc.cites.map((cite) => citeHtml(cite, { rsvp: doc.rsvp }));
  const photoHtml = doc.photos.map(
    (photo) => `<figure><img src="${escapeXml(photo.absoluteUrl)}" alt="${escapeXml(photo.alt)}"></figure>`,
  );
  const citeLines = doc.cites.flatMap((cite) => citeMarkdown(cite, (url) => url));
  const photoMarkdown = doc.photos.map((photo) => `![${escapeMarkdown(photo.alt)}](${markdownDestination(photo.absoluteUrl)})`);
  const body = rewriteLinks(doc.body, absolute, {
    rewriteImages: true,
    rewriteHtml: (html) => rewriteHtmlUrls(html, absolute),
  });

  return {
    id: guid,
    link,
    title: doc.named ? doc.title : undefined,
    published: doc.date,
    updated: doc.updated ?? doc.date,
    creator: doc.author.name,
    author: doc.author,
    terms: doc.terms.map((term) => term.label),
    summary: doc.summary,
    language: doc.lang !== undefined && doc.lang !== settings.language ? doc.lang : undefined,
    html: [...citeBlocks, ...photoHtml, rewriteHtmlUrls(doc.html, absolute)].join('\n'),
    markdown: [...citeLines, ...photoMarkdown, body].filter((part) => part !== '').join('\n\n'),
    image: doc.photos[0]?.absoluteUrl,
    inReplyTo: reply?.url,
  };
}

function isWebUrl(value) {
  return typeof value === 'string' && /^https?:\/\/\S+$/.test(value);
}

export function rssFeed(feed, settings, rewriteLinks) {
  const items = feed.posts.map((doc) => feedItem(doc, settings, rewriteLinks));
  const built = latest(items);
  const image = settings.icon ?? settings.person.photo;
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<rss version="2.0"',
    '     xmlns:atom="http://www.w3.org/2005/Atom"',
    '     xmlns:content="http://purl.org/rss/1.0/modules/content/"',
    '     xmlns:dc="http://purl.org/dc/elements/1.1/"',
    `     xmlns:source="${SOURCE_NAMESPACE}"`,
    '     xmlns:sy="http://purl.org/rss/1.0/modules/syndication/">',
    '  <channel>',
    element('title', feed.title, 2),
    element('link', settings.absolute(feed.link), 2),
    element('description', settings.tagline, 2),
    element('language', settings.language, 2),
    element('lastBuildDate', built.toUTCString(), 2),
    element('generator', GENERATOR, 2),
    element('sy:updatePeriod', settings.feedUpdatePeriod, 2),
    element('sy:updateFrequency', String(settings.feedUpdateFrequency), 2),
    `    <atom:link rel="self" type="application/rss+xml" href="${escapeXml(settings.absolute(feed.href))}"/>`,
    ...(settings.notify === undefined
      ? []
      : [
          `    <cloud domain="${escapeXml(settings.notify.cloud.domain)}" port="${settings.notify.cloud.port}" path="${escapeXml(settings.notify.cloud.path)}" registerProcedure="" protocol="${settings.notify.cloud.protocol}"/>`,
          element('source:cloud', settings.notify.pleaseNotify, 2),
          `    <atom:link rel="hub" href="${escapeXml(settings.notify.hub)}"/>`,
        ]),
    ...(image === undefined
      ? []
      : ['    <image>', element('url', image, 3), element('title', feed.title, 3), element('link', settings.absolute(feed.link), 3), '    </image>']),
  ];
  for (const item of items) {
    lines.push(
      '    <item>',
      ...(item.title === undefined ? [] : [element('title', item.title, 3)]),
      element('link', item.link, 3),
      `      <guid isPermaLink="${item.id === item.link}">${escapeXml(item.id)}</guid>`,
      ...(item.published === undefined ? [] : [element('pubDate', item.published.toUTCString(), 3)]),
      element('dc:creator', item.creator, 3),
      ...(item.language === undefined ? [] : [element('dc:language', item.language, 3)]),
      ...item.terms.map((term) => element('category', term, 3)),
      element('description', item.summary, 3),
      `      <content:encoded>${cdata(item.html)}</content:encoded>`,
      `      <source:markdown>${cdata(item.markdown)}</source:markdown>`,
      ...(item.inReplyTo === undefined ? [] : [element('source:inReplyTo', item.inReplyTo, 3)]),
      '    </item>',
    );
  }
  lines.push('  </channel>', '</rss>', '');
  return lines.join('\n');
}

export function atomFeed(feed, settings, rewriteLinks) {
  const items = feed.posts.map((doc) => feedItem(doc, settings, rewriteLinks));
  const self = settings.absolute(feed.href);
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:thr="http://purl.org/syndication/thread/1.0"${settings.notify === undefined ? '' : ` xmlns:source="${SOURCE_NAMESPACE}"`} xml:lang="${escapeXml(settings.language)}">`,
    element('id', self, 1),
    element('title', feed.title, 1),
    ...(settings.tagline === '' ? [] : [element('subtitle', settings.tagline, 1)]),
    ...(settings.icon === undefined ? [] : [element('icon', settings.icon, 1)]),
    element('updated', latest(items).toISOString(), 1),
    `  <link rel="self" type="application/atom+xml" href="${escapeXml(self)}"/>`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(settings.absolute(feed.link))}"/>`,
    ...(settings.notify === undefined
      ? []
      : [`  <link rel="hub" href="${escapeXml(settings.notify.hub)}"/>`, element('source:cloud', settings.notify.pleaseNotify, 1)]),
    element('generator', GENERATOR, 1),
    '  <author>',
    element('name', settings.person.name, 2),
    element('uri', settings.person.url, 2),
    '  </author>',
  ];
  for (const item of items) {
    lines.push(
      `  <entry${item.language === undefined ? '' : ` xml:lang="${escapeXml(item.language)}"`}>`,
      element('id', item.id, 2),
      element('title', item.title ?? '', 2),
      element('updated', (item.updated ?? new Date(0)).toISOString(), 2),
      ...(item.published === undefined ? [] : [element('published', item.published.toISOString(), 2)]),
      `    <link rel="alternate" type="text/html" href="${escapeXml(item.link)}"/>`,
      '    <author>',
      element('name', item.author.name, 3),
      ...(item.author.url === undefined ? [] : [element('uri', item.author.url, 3)]),
      '    </author>',
      ...item.terms.map((term) => `    <category term="${escapeXml(term)}"/>`),
      ...(item.summary === '' ? [] : [element('summary', item.summary, 2)]),
      `    <content type="html">${escapeXml(item.html)}</content>`,
      ...(item.inReplyTo === undefined
        ? []
        : [`    <thr:in-reply-to ref="${escapeXml(item.inReplyTo)}" href="${escapeXml(item.inReplyTo)}"/>`]),
      '  </entry>',
    );
  }
  lines.push('</feed>', '');
  return lines.join('\n');
}

export function jsonFeed(feed, settings, rewriteLinks) {
  const items = feed.posts.map((doc) => feedItem(doc, settings, rewriteLinks));
  const person = { name: settings.person.name, url: settings.person.url, ...(settings.person.photo ? { avatar: settings.person.photo } : {}) };
  return `${JSON.stringify(
    {
      version: 'https://jsonfeed.org/version/1.1',
      title: feed.title,
      home_page_url: settings.absolute(feed.link),
      feed_url: settings.absolute(feed.href),
      ...(settings.tagline === '' ? {} : { description: settings.tagline }),
      ...(settings.icon === undefined ? {} : { icon: settings.icon }),
      language: settings.language,
      authors: [person],
      ...(settings.notify === undefined ? {} : { hubs: [{ type: 'WebSub', url: settings.notify.hub }] }),
      items: items.map((item) => ({
        id: item.id,
        url: item.link,
        ...(item.title === undefined ? {} : { title: item.title }),
        content_html: item.html,
        ...(item.summary === '' ? {} : { summary: item.summary }),
        ...(item.image === undefined ? {} : { image: item.image }),
        ...(item.published === undefined ? {} : { date_published: item.published.toISOString() }),
        ...(item.updated === undefined ? {} : { date_modified: item.updated.toISOString() }),
        ...(item.terms.length === 0 ? {} : { tags: item.terms }),
        authors: [item.author.isPerson ? person : { name: item.author.name }],
        ...(item.language === undefined ? {} : { language: item.language }),
        ...(item.inReplyTo === undefined ? {} : { _geekity: { in_reply_to: item.inReplyTo } }),
      })),
    },
    null,
    2,
  )}\n`;
}

/** The newest date a feed's items carry, the epoch for an empty feed, as the CMS dates one. */
function latest(items) {
  const times = items.map((item) => (item.updated ?? item.published)?.getTime() ?? 0);
  return new Date(Math.max(0, ...times));
}

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function element(name, text, depth) {
  return `${'  '.repeat(depth)}<${name}>${escapeXml(text)}</${name}>`;
}

/** A CDATA section; `]]>` in the text is split across two so it cannot end one early. */
function cdata(value) {
  const text = value.replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, '');
  return `<![CDATA[${text.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
}
