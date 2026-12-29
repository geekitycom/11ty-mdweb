import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

import { citeHtml } from './cites.js';
import { llmsTxt, robots, sitemap } from './discovery.js';
import { buildSite } from './documents.js';
import { atomFeed, jsonFeed, rssFeed } from './feeds.js';
import { hostFiles } from './hosting.js';
import { jsonLdScript } from './jsonld.js';
import { createMarkdown, markMissingWikiLinks } from './markdown.js';
import { documentMarkdown, listingMarkdown, statusMarkdown } from './markdown-representation.js';
import { FEED_FORMATS, settingsOf } from './site.js';
import { colorThemeOf, colorThemes, compileStyle } from './style.js';
import { webmentionSource } from './webmention-send.js';
import { fetchWebmentions, withWebmentions } from './webmentions.js';

const FEED_WRITERS = { rss: rssFeed, atom: atomFeed, json: jsonFeed };

/**
 * What this starter adds to the CMS's example config: the site model, the
 * Markdown version of every page, the feeds, the discovery files and the host
 * config. Every output is a virtual template, so nothing but content lives in
 * `content/` and the directory moves between this build and the CMS as is.
 *
 * `options` are the config's own pieces: the parsed `site.json`, `soloAuthor`,
 * and its `slugify`, `formatDate`, `conversation` and `sanitize` functions.
 */
export default function mdweb(eleventyConfig, options) {
  const { site, soloAuthor, slugify, formatDate, conversation, sanitize } = options;
  const settings = settingsOf(site, soloAuthor);
  if (/^https?:\/\/(www\.)?example\.(com|org|net)(\/|$)/.test(settings.url)) {
    console.warn(`[11ty-mdweb] "url" in content/_data/site.json is still ${settings.url}. Set it to your site's address: feeds, canonical links, Open Graph tags and JSON-LD use it.`);
  }
  const markdown = createMarkdown({ slugify, wikiBase: settings.bases.wiki });
  eleventyConfig.setLibrary('md', markdown.renderer);

  eleventyConfig.addGlobalData('webmentionIo', () => fetchWebmentions(settings));
  eleventyConfig.addGlobalData('settings', settings);

  let model;
  eleventyConfig.addCollection('mdweb', (collectionApi) =>
    (model = buildSite(collectionApi.getAll(), settings, {
      render: (body) => markdown.renderer.render(body),
      rewriteLinks: markdown.rewriteLinks,
      formatDate,
      conversation: (data, doc) =>
        withWebmentions(
          conversation(data.federation?.inbox, data.activityStreams, data.geekityPermalink),
          data.webmentionIo ?? [],
          doc.absoluteUrl,
          sanitize,
        ),
    })),
  );

  // What `npm run send-webmentions` sends from after a deploy: every post this
  // build published, with the pages it links to. Not part of the site.
  eleventyConfig.on('eleventy.after', async () => {
    if (model === undefined) return;
    const sources = model.documents.filter((doc) => doc.type === 'post').map((doc) => webmentionSource(doc, settings.url));
    await mkdir('.cache', { recursive: true });
    await writeFile('.cache/webmention-sources.json', `${JSON.stringify(sources, null, 2)}\n`);
  });

  eleventyConfig.addTransform('mdweb-missing-wiki-links', function (content) {
    if (model === undefined || !String(this.page.outputPath).endsWith('.html')) return content;
    return markMissingWikiLinks(content, new Set(model.documents.filter((doc) => doc.type === 'wiki').map((doc) => doc.url)));
  });

  eleventyConfig.addFilter('jsonLd', jsonLdScript);
  eleventyConfig.addFilter('citeHtml', (cite, rsvp, classes) => citeHtml(cite, { rsvp, classes }));
  eleventyConfig.addPassthroughCopy({ 'assets/mode.js': 'assets/mode.js' });

  const virtual = (name, data, render = () => '') =>
    eleventyConfig.addTemplate(`mdweb/${name}.11ty.js`, {
      data: { eleventyExcludeFromCollections: true, ...data },
      render,
    });
  const each = (data, alias) => ({ pagination: { data, size: 1, alias, addAllPagesToCollections: false } });

  const colorTheme = colorThemeOf(settings.colorTheme, colorThemes());
  if (colorTheme.warning) console.warn(`[11ty-mdweb] ${colorTheme.warning}`);
  eleventyConfig.addWatchTarget('assets/**/*.css');
  virtual('style', { permalink: '/assets/style.css' }, () => compileStyle(colorTheme.name));

  virtual('listing', { ...each('collections.mdweb.listings', 'listing'), layout: 'listing.njk', permalink: (data) => data.listing.url });
  virtual('not-found', { layout: 'not-found.njk', permalink: '/404.html' });

  virtual('markdown-documents', { ...each('collections.mdweb.documents', 'doc'), permalink: (data) => data.doc.markdownUrl }, (data) =>
    documentMarkdown(data.doc, data.collections.mdweb, settings, formatDate),
  );
  virtual('markdown-listings', { ...each('collections.mdweb.listings', 'listing'), permalink: (data) => data.listing.markdownUrl }, (data) =>
    listingMarkdown(data.listing, data.collections.mdweb, settings, formatDate),
  );
  virtual('markdown-not-found', { permalink: '/404.md' }, (data) =>
    statusMarkdown(data.collections.mdweb.status, data.collections.mdweb, settings, formatDate),
  );

  virtual('feeds', { ...each('collections.mdweb.feeds', 'feed'), permalink: (data) => data.feed.file }, (data) =>
    FEED_WRITERS[data.feed.format](data.feed, settings, markdown.rewriteLinks),
  );
  virtual('sitemap', { permalink: '/sitemap.xml' }, (data) => sitemap(data.collections.mdweb, settings));
  virtual('robots', { permalink: '/robots.txt' }, () => robots(site, settings));

  // A site that writes its own `content/llms.txt` serves it as written, as the
  // CMS does, and `"llmsTxt": false` serves none.
  if (settings.llmsTxt && existsSync('content/llms.txt')) {
    eleventyConfig.addPassthroughCopy({ 'content/llms.txt': 'llms.txt' });
  } else if (settings.llmsTxt) {
    virtual('llms', { permalink: '/llms.txt' }, (data) => llmsTxt(data.collections.mdweb, settings));
  }

  // The dev server knows `index.html` only; serve the feeds at their URLs too.
  eleventyConfig.setServerOptions({
    middleware: [
      (request, response, next) => {
        const [path, query = ''] = request.url.split('?');
        const format = Object.values(FEED_FORMATS).find((candidate) => path.endsWith(`/feed/${candidate.path}`));
        if (format !== undefined) {
          request.url = `${path}${format.file}${query === '' ? '' : `?${query}`}`;
          response.setHeader('Content-Type', `${format.type}; charset=utf-8`);
        }
        next();
      },
    ],
  });

  for (const [path, render] of Object.entries(hostFiles)) {
    virtual(`host${path.replace(/[^a-z]/gi, '-')}`, { permalink: path }, (data) => render(data.collections.mdweb, settings));
  }
}
