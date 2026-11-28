import { escapeMarkdown, markdownDestination } from './markdown.js';

/**
 * A cited page as the post's front matter holds it: the URL alone, or a map
 * of the page (Geekity CMS, "Cited pages"). Returns `{ url, context }`, or
 * `undefined` when the value names no http(s) URL. A list of one is its one
 * value, as mf2 allows.
 */
export function citedPage(value) {
  const first = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (typeof first === 'string') return webUrl(first) === undefined ? undefined : { url: webUrl(first), context: {} };
  if (first === null || typeof first !== 'object') return undefined;
  const url = webUrl(first.url);
  if (url === undefined) return undefined;
  const text = (key) => (typeof first[key] === 'string' && first[key].trim() !== '' ? first[key].trim() : undefined);
  const author = authorOf(first.author);
  const published = text('published') === undefined ? undefined : new Date(text('published'));
  return {
    url,
    context: {
      name: text('name'),
      author,
      site: text('site'),
      published: published && !Number.isNaN(published.getTime()) ? published : undefined,
      text: text('text'),
      location: text('location'),
      original: webUrl(first.original),
    },
  };
}

/** An author is a name, or a map whose `name` it is printed by. */
function authorOf(value) {
  if (typeof value === 'string') return value.trim() === '' ? undefined : { name: value.trim() };
  if (value === null || typeof value !== 'object' || typeof value.name !== 'string' || value.name.trim() === '') return undefined;
  return {
    name: value.name.trim(),
    url: webUrl(value.url),
    handle: typeof value.handle === 'string' && value.handle.trim() !== '' ? value.handle.trim().replace(/^@/, '') : undefined,
  };
}

function webUrl(value) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a citation prints, by the CMS's `cited-page.njk`: the name is the link;
 * with no name, "a post" when it has an author, else "a page on" its host. The
 * author follows, unless the name already ends in " by " and the author; the
 * site follows only when there is no author. A cite of a silo copy cites the
 * original and keeps the copy as `copy`.
 */
export function describeCite(target, context) {
  const url = context.original ?? target;
  const name = context.name ?? (context.author ? 'a post' : `a page on ${new URL(url).hostname}`);
  const bylined = context.author !== undefined && name.toLowerCase().endsWith(` by ${context.author.name.toLowerCase()}`);
  return {
    url,
    name,
    named: context.name !== undefined,
    author: context.author,
    bylined,
    site: context.author === undefined ? context.site : undefined,
    published: context.published,
    text: context.text,
    location: context.location,
    copy: context.original === undefined ? undefined : target,
  };
}

/** The cite line in Markdown, as the CMS's Markdown header and `source:markdown` write it. */
export function citeMarkdown(cite, linkUrl) {
  const line =
    `${cite.verb} [${escapeMarkdown(cite.name)}](${markdownDestination(linkUrl(cite.url))})` +
    (cite.author && !cite.bylined ? ` by ${escapeMarkdown(cite.author.name)}` : '') +
    (cite.site ? ` · ${escapeMarkdown(cite.site)}` : '') +
    (cite.publishedLabel ? `, ${cite.publishedLabel}` : '') +
    (cite.location ? `, ${escapeMarkdown(cite.location)}` : '');
  const copy = cite.copy ? [`Also in reply to [its copy on ${escapeMarkdown(new URL(cite.copy).hostname)}](${markdownDestination(linkUrl(cite.copy))})`] : [];
  const quote = cite.property === 'in-reply-to' && cite.text ? [cite.text.split('\n').map((line) => `> ${escapeMarkdown(line)}`).join('\n')] : [];
  return [line, ...copy, ...quote];
}

/**
 * The cite as an embedded `h-cite`, by the CMS's `reply-context.njk` and
 * `citations.njk`. A reply prints its target's date and quotes its text; a
 * like, repost or bookmark prints the line alone. `classes` style the parts.
 */
export function citeHtml(cite, { rsvp, classes = {} } = {}) {
  const reply = cite.property === 'in-reply-to';
  const link = cite.named
    ? `<a class="u-url p-name" href="${escapeHtml(cite.url)}">${escapeHtml(cite.bylined ? cite.name.slice(0, -(cite.author.name.length + 4)) : cite.name)}</a>`
    : `<a class="u-url" href="${escapeHtml(cite.url)}">${escapeHtml(cite.name)}</a>`;
  const card = cite.author ? authorCard(cite.author, cite.bylined ? cite.name.slice(-cite.author.name.length) : cite.author.name) : '';
  const parts = [
    `${escapeHtml(cite.verb)} `,
    cite.bylined ? `<span class="p-name">${link} by ${card}</span>` : link,
    cite.author && !cite.bylined ? ` by ${card}` : '',
    cite.site ? ` · <span class="cite-site">${escapeHtml(cite.site)}</span>` : '',
    reply && cite.published ? `, <time class="dt-published" datetime="${cite.published.toISOString()}">${escapeHtml(cite.publishedLabel)}</time>` : '',
    reply && cite.location ? `, <span class="p-location">${escapeHtml(cite.location)}</span>` : '',
    reply && rsvp ? ` <data class="p-rsvp" value="${escapeHtml(rsvp)}"></data>` : '',
  ];
  const quote = reply && cite.text ? `<blockquote class="p-content${cls(classes.quote)}">${escapeHtml(cite.text)}</blockquote>` : '';
  const copy = cite.copy
    ? `<p class="cite-copy${cls(classes.line)}">Also in reply to <a class="u-in-reply-to" href="${escapeHtml(cite.copy)}">its copy on ${escapeHtml(new URL(cite.copy).hostname)}</a></p>`
    : '';
  return `<div class="${cite.mf2} h-cite${cls(classes.block)}"><p class="cite-line${cls(classes.line)}">${parts.join('')}</p>${quote}</div>${copy}`;
}

function authorCard(author, name) {
  const inner = author.url
    ? `<a class="u-url p-name" href="${escapeHtml(author.url)}">${escapeHtml(name)}</a>`
    : `<span class="p-name">${escapeHtml(name)}</span>`;
  const handle = author.handle ? ` <span class="p-nickname">@${escapeHtml(author.handle)}</span>` : '';
  return `<span class="p-author h-card">${inner}${handle}</span>`;
}

const cls = (value) => (value ? ` ${value}` : '');

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
