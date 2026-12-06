import { escapeXml } from './feeds.js';
import { escapeMarkdown, oneLine } from './markdown.js';
import { uniqueMenuItems } from './markdown-representation.js';

/**
 * The files crawlers and language models look for at fixed paths, in the
 * shapes the CMS serves them: `/sitemap.xml`, `/robots.txt` and `/llms.txt`.
 * See "Sitemap and robots.txt" and "llms.txt" in the CMS's docs/public-site.md.
 */

export function sitemap(model, settings) {
  const urls = [
    ...model.listings.map((listing) => ({
      loc: listing.absoluteUrl,
      lastmod: newest(listing.entries.map((doc) => doc.updated ?? doc.date)),
    })),
    ...model.listed.map((doc) => ({ loc: doc.absoluteUrl, lastmod: doc.updated ?? doc.date })),
  ];
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      ({ loc, lastmod }) =>
        `  <url><loc>${escapeXml(loc)}</loc>${lastmod === undefined ? '' : `<lastmod>${lastmod.toISOString()}</lastmod>`}</url>`,
    ),
    '</urlset>',
    '',
  ].join('\n');
}

function newest(dates) {
  const times = dates.filter(Boolean).map((date) => date.getTime());
  return times.length === 0 ? undefined : new Date(Math.max(...times));
}

const TRAINING_CRAWLERS = ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'Bytespider', 'CCBot', 'meta-externalagent'];
const RETRIEVAL_CRAWLERS = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'meta-webindexer', 'meta-externalfetcher'];

/**
 * The CMS's robots.txt, `/admin/` rule and all, so the file reads the same
 * whichever of the two serves the content directory.
 */
export function robots(site, settings) {
  const signals = [
    ['search', site.contentSignalSearch],
    ['ai-input', site.contentSignalAiInput],
    ['ai-train', site.contentSignalAiTrain],
  ].filter(([, value]) => value === 'yes' || value === 'no');
  const signal = signals.length === 0 ? [] : [`Content-Signal: ${signals.map(([name, value]) => `${name}=${value}`).join(', ')}`];
  const blocked = {
    'block-training': TRAINING_CRAWLERS,
    'block-all': [...TRAINING_CRAWLERS, ...RETRIEVAL_CRAWLERS],
  }[site.aiCrawlers] ?? [];
  const groups = [
    ['User-agent: *', 'Disallow: /admin/', ...signal],
    ...blocked.map((agent) => [`User-agent: ${agent}`, 'Disallow: /']),
    [`Sitemap: ${settings.absolute('/sitemap.xml')}`],
  ];
  return `${groups.map((group) => group.join('\n')).join('\n\n')}\n`;
}

export function llmsTxt(model, settings) {
  const absoluteMarkdown = (url) => {
    const markdown = model.markdownHref(url, '/');
    return markdown === undefined ? new URL(url, settings.absolute('/')).href : settings.absolute(markdown);
  };
  const line = (label, url, after) =>
    `- [${escapeMarkdown(label)}](${absoluteMarkdown(url)})${after ? `: ${oneLine(after)}` : ''}`;
  const byName = (a, b) => a.label.localeCompare(b.label);
  // The page that carries the post listing is a page too, as the CMS lists it.
  // The home page's intro is not: it is the home page.
  const postsPages = model.listings
    .filter((listing) => listing.document !== undefined && listing.pageNumber === 1 && listing.url !== '/')
    .map((listing) => ({ label: listing.title, url: listing.url, description: listing.document.description }));
  const sections = [
    ['Navigation', uniqueMenuItems(settings.menus).map((item) => line(item.label, item.url))],
    ['Pages', [...model.listed.filter((doc) => doc.type === 'page'), ...postsPages].sort(byName).map((doc) => line(doc.label, doc.url, doc.description))],
    ['Wiki', model.listed.filter((doc) => doc.type === 'wiki').sort(byName).map((doc) => line(doc.label, doc.url, doc.description))],
    ['Posts', model.posts.map((doc) => line(doc.label, doc.url, [doc.dateLabel, doc.summary].filter(Boolean).join('. ')))],
  ].filter(([, lines]) => lines.length > 0);
  return [
    `# ${escapeMarkdown(settings.title)}`,
    ...(settings.tagline === '' ? [] : [`> ${oneLine(settings.tagline)}`]),
    ...sections.map(([heading, lines]) => `## ${heading}\n\n${lines.join('\n')}`),
  ].join('\n\n').concat('\n');
}
