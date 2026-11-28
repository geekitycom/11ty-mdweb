import { existsSync } from 'node:fs';

import { buildSite } from './documents.js';
import { atomFeed, jsonFeed, rssFeed } from './feeds.js';
import { jsonLdScript } from './jsonld.js';
import { createRenderer } from './markdown.js';
import { documentMarkdown, listingMarkdown, statusMarkdown } from './markdown-representation.js';
import { settingsOf } from './site.js';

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
  const md = createRenderer(slugify);
  eleventyConfig.setLibrary('md', md);

  eleventyConfig.addGlobalData('settings', settings);

  eleventyConfig.addCollection('mdweb', (collectionApi) =>
    buildSite(collectionApi.getAll(), settings, {
      render: (body) => md.render(body),
      formatDate,
      conversation: (data) => conversation(data.federation?.inbox, data.activityStreams, data.geekitySlug),
    }),
  );

  eleventyConfig.addFilter('jsonLd', jsonLdScript);
  eleventyConfig.addPassthroughCopy({ assets: 'assets' });

  const virtual = (name, data, render = () => '') =>
    eleventyConfig.addTemplate(`mdweb/${name}.11ty.js`, {
      data: { eleventyExcludeFromCollections: true, ...data },
      render,
    });
  const each = (data, alias) => ({ pagination: { data, size: 1, alias, addAllPagesToCollections: false } });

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
    FEED_WRITERS[data.feed.format](data.feed, settings),
  );
}
