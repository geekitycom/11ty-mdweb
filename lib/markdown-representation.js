import { citeMarkdown } from './cites.js';
import yaml from 'js-yaml';

import { commentMarkdown, escapeMarkdown, markdownDestination, oneLine } from './markdown.js';

/**
 * The Markdown version of each page, in the four parts the CMS writes: front
 * matter, the header, the page's own Markdown and the footer. `header` and
 * `footer` follow the CMS default theme's `partials/markdown-header.md.njk`
 * and `partials/markdown-footer.md.njk` line for line, for the parts a static
 * build has.
 *
 * Every link to a page of the site points at that page's `.md` URL, because a
 * Markdown browser does no content negotiation.
 */

export function documentMarkdown(doc, model, settings, formatDate) {
  const linkUrl = (url) => model.markdownHref(url, doc.url) ?? url;
  const opensWithHeading = /^#[ \t]/.test(doc.body);
  const chrome = {
    type: doc.type,
    title: doc.title === '' || opensWithHeading ? undefined : doc.title,
    previous: doc.previous,
    next: doc.next,
    byline: doc.type === 'post' ? { label: doc.author.name, url: doc.author.url ?? '/' } : undefined,
    feeds: doc.head.feeds,
  };
  return markdownFile(
    { ...doc.frontMatter, ...navigation(chrome, linkUrl) },
    [
      header(chrome, doc, linkUrl),
      model.rewriteLinks(doc.body, (href) => model.markdownHref(href, doc.url)),
      footer(chrome, doc, linkUrl, settings, formatDate),
    ],
  );
}

export function listingMarkdown(listing, model, settings, formatDate) {
  const linkUrl = (url) => model.markdownHref(url, listing.url) ?? url;
  const chrome = {
    type: 'listing',
    title: listing.title,
    previous: listing.previous,
    next: listing.next,
    feeds: listing.feeds,
    bio: listing.url === '/' ? settings.person : undefined,
  };
  // The home page's intro says what the tagline says, so it replaces it there.
  const description = listing.url === '/' && listing.document !== undefined ? '' : oneLine(listing.description);
  const pager = [listing.previous, listing.next].filter(Boolean);
  const posts =
    listing.kind === 'wiki'
      ? byLetter(listing.markdownEntries).map(({ letter, entries }) => `## ${escapeMarkdown(letter)}\n\n${entryList(entries, linkUrl)}`)
      : [listing.markdownEntries.length === 0 ? '' : `## Posts\n\n${entryList(listing.markdownEntries, linkUrl)}`];
  return markdownFile(
    { title: listing.title, permalink: listing.url, ...navigation(chrome, linkUrl) },
    [
      header(chrome, undefined, linkUrl),
      description === '' ? '' : `> ${description}`,
      listing.document === undefined ? '' : model.rewriteLinks(listing.document.body, (href) => model.markdownHref(href, listing.url)),
      ...posts,
      pager.length === 0 ? '' : `## More posts\n\n${linkList(pager, linkUrl)}`,
      footer(chrome, {}, linkUrl, settings, formatDate),
    ],
  );
}

export function statusMarkdown(status, model, settings, formatDate) {
  const linkUrl = (url) => model.markdownHref(url, '/') ?? url;
  const chrome = { type: 'status', title: status.title, feeds: status.feeds };
  return markdownFile(
    { title: status.title, ...navigation(chrome, linkUrl) },
    [header(chrome, undefined, linkUrl), notFoundBody(status, linkUrl), footer(chrome, {}, linkUrl, settings, formatDate)],
  );
}

/** What the not-found page says: nothing is here, and where to look instead. */
function notFoundBody(status, linkUrl) {
  const archive = status.archive === undefined ? '' : ` The [${status.archive.label.toLowerCase()}](${linkUrl(status.archive.url)}) lists every post.`;
  return `Nothing is at this address.${archive}\n\nGo [home](${linkUrl('/')}).`;
}

/** The relations a Markdown browser reads from front matter. */
function navigation(chrome, linkUrl) {
  return {
    home: linkUrl('/'),
    ...(chrome.previous === undefined ? {} : { previous: linkUrl(chrome.previous.url) }),
    ...(chrome.next === undefined ? {} : { next: linkUrl(chrome.next.url) }),
    feeds: chrome.feeds.map(({ url, label, type }) => ({ url, title: label, type })),
  };
}

/** Front matter and blocks as one file; empty blocks are left out. */
function markdownFile(frontMatter, blocks) {
  const front = yaml.dump(frontMatter, { lineWidth: -1, noRefs: true });
  const written = blocks.map((block) => block.trim()).filter((block) => block !== '');
  return written.length === 0 ? `---\n${front}---\n` : `---\n${front}---\n\n${written.join('\n\n')}\n`;
}

function header(chrome, doc, linkUrl) {
  const lines = [];
  if (chrome.title) lines.push(`# ${escapeMarkdown(chrome.title)}`);
  for (const cite of doc?.cites ?? []) lines.push(...citeMarkdown(cite, linkUrl));
  for (const photo of doc?.photos ?? []) {
    lines.push(`![${escapeMarkdown(photo.alt)}](${linkUrl(photo.url)})`);
  }
  if (chrome.bio) {
    if (chrome.bio.note) lines.push(chrome.bio.note);
    if (chrome.bio.links.length > 0) lines.push(linkList(chrome.bio.links, linkUrl));
  }
  return lines.join('\n\n');
}

function footer(chrome, doc, linkUrl, settings, formatDate) {
  const sections = [];
  for (const group of doc.archiveMonths ?? []) {
    sections.push(`## ${escapeMarkdown(group.month)}\n\n${entryList(group.posts, linkUrl)}`);
  }

  const filed = [
    ...(doc.categories ?? []).map((link) => ({ label: `Category: ${link.label}`, url: link.url })),
    ...(doc.tags ?? []).map((link) => ({ label: `Tag: ${link.label}`, url: link.url })),
  ];
  if (filed.length > 0) sections.push(`## Filed under\n\n${linkList(filed, linkUrl)}`);

  if (doc.backlinks?.length > 0 && doc.url !== '/') {
    sections.push(`## Linked from\n\n${entryList(doc.backlinks.map(({ description, ...entry }) => entry), linkUrl)}`);
  }

  if (chrome.type === 'post' && (chrome.previous || chrome.next)) {
    const neighbours = [
      chrome.previous && { label: `Previous: ${chrome.previous.label}`, url: chrome.previous.url },
      chrome.next && { label: `Next: ${chrome.next.label}`, url: chrome.next.url },
    ].filter(Boolean);
    sections.push(`## More posts\n\n${linkList(neighbours, linkUrl)}`);
  }

  const conversation = doc.conversation;
  if (conversation !== undefined && conversation.counts.total > 0) {
    const named = (person) => (person.url ? `[${escapeMarkdown(person.name)}](${markdownDestination(linkUrl(person.url))})` : escapeMarkdown(person.name));
    for (const [label, people] of [['Likes', conversation.likes], ['Boosts', conversation.boosts], ['Mentions', conversation.mentions]]) {
      if (people.length === 0) continue;
      sections.push(`## ${label} (${people.length})\n\n${people.map((entry) => `- ${named(entry.author)}`).join('\n')}`);
    }
    if (conversation.replies.length > 0) {
      const count = conversation.counts.replies;
      const said = (entry) => {
        const day = formatDate(entry.published);
        const source = entry.source === 'webmention' ? ', via webmention' : entry.source === 'activitypub' ? ', via the fediverse' : '';
        return `${named(entry.author)}, ${entry.url ? `[${day}](${markdownDestination(linkUrl(entry.url))})` : day}${source}`;
      };
      const reply = (entry) => {
        const text = entry.withheld ? '' : commentMarkdown(entry.content ?? '');
        const lines = [entry.withheld ? '- This comment is no longer shown.' : `- ${said(entry)}`];
        if (text !== '') lines.push('', indent(text));
        for (const child of entry.replies) lines.push('', indent(reply(child)));
        return lines.join('\n');
      };
      sections.push(
        `## ${count === 1 ? 'One reply' : `${count} replies`}\n\n${conversation.replies.map(reply).join('\n\n')}`,
      );
      if (settings.indieweb.webmention === '') sections.push('Comments are closed.');
    }
  }

  if (chrome.type === 'post' && settings.indieweb.webmention !== '') {
    sections.push(
      `## Reply\n\nReply from your own site and send a [webmention](https://indieweb.org/Webmention) to [${escapeMarkdown(settings.indieweb.webmention)}](${settings.indieweb.webmention}).`,
    );
  }

  if (chrome.feeds.length > 0) {
    sections.push(`## Feeds\n\n${linkList(chrome.feeds.map((feed) => ({ label: `${feed.label} (${feed.format})`, url: feed.url })), linkUrl)}`);
  }

  const menuItems = uniqueMenuItems(settings.menus);
  if (chrome.byline || menuItems.length > 0) {
    const parts = [`## ${escapeMarkdown(settings.title)}`];
    if (chrome.byline) parts.push(`[Written by ${escapeMarkdown(chrome.byline.label)}](${linkUrl(chrome.byline.url)})`);
    if (menuItems.length > 0) parts.push(linkList(menuItems, linkUrl));
    sections.push(parts.join('\n\n'));
  }
  return sections.join('\n\n');
}

/** Every item of every menu, each URL once, in the order the menus are stored. */
export function uniqueMenuItems(menus) {
  const seen = new Set();
  return Object.values(menus ?? {})
    .flat()
    .filter((item) => item && typeof item.url === 'string' && typeof item.label === 'string')
    .filter((item) => !seen.has(item.url) && seen.add(item.url));
}

/** Posts as a list, one `YYYY-MM-DD Title` link each, the description after it. */
function entryList(entries, linkUrl) {
  return entries
    .map((entry) => {
      const label = [entry.date, entry.label].filter(Boolean).join(' ');
      const link = `- [${escapeMarkdown(label)}](${linkUrl(entry.url)})`;
      const description = oneLine(entry.description);
      return description === '' ? link : `${link}: ${description}`;
    })
    .join('\n');
}

function linkList(links, linkUrl) {
  return links.map((link) => `- [${escapeMarkdown(link.label)}](${linkUrl(link.url)})`).join('\n');
}

/** Text indented to sit under a list item. */
function indent(text) {
  return text.replace(/^(?=.)/gm, '  ');
}

function byLetter(entries) {
  const groups = [];
  for (const entry of entries) {
    const letter = entry.label.charAt(0).toUpperCase();
    if (groups.at(-1)?.letter !== letter) groups.push({ letter, entries: [] });
    groups.at(-1).entries.push(entry);
  }
  return groups;
}
