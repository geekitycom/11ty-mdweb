import { FEED_FORMATS } from './site.js';

/**
 * Host config, generated from the model so it names every feed and every
 * Markdown file there is. A static host serves `/feed/` only if it is told
 * that `feed/index.xml` is the file behind it, and serves `.md` as Markdown
 * only if it is told the type.
 *
 * `_headers` and `_redirects` are read by Netlify and Cloudflare Pages;
 * `.htaccess` by Apache.
 */
export const hostFiles = {
  '/_redirects': (model) =>
    lines(model.feeds.map((feed) => `${feed.href}  ${feed.file}  200`)),

  '/_headers': (model, settings) => {
    const rules = [];
    const rule = (path, headers) => rules.push(path, ...headers.map((header) => `  ${header}`));
    for (const feed of model.feeds) {
      for (const path of [feed.href, feed.file]) {
        rule(path, [
          `Content-Type: ${feed.type}; charset=utf-8`,
          'Access-Control-Allow-Origin: *',
          ...(settings.notify === undefined ? [] : [`Link: <${settings.notify.hub}>; rel="hub", <${settings.absolute(feed.href)}>; rel="self"`]),
        ]);
      }
    }
    for (const page of [...model.documents, ...model.listings]) {
      rule(page.markdownUrl, ['Content-Type: text/markdown; charset=utf-8']);
      rule(page.url, [`Link: <${page.markdownUrl}>; rel="alternate"; type="text/markdown"`]);
    }
    rule(model.status.markdownUrl, ['Content-Type: text/markdown; charset=utf-8']);
    rule('/llms.txt', ['Content-Type: text/markdown; charset=utf-8']);
    rule('/', ['Link: </llms.txt>; rel="describedby"; type="text/markdown"']);
    return lines(rules);
  },

  '/.htaccess': () =>
    lines([
      `DirectoryIndex index.html ${Object.values(FEED_FORMATS).map((format) => format.file).join(' ')}`,
      'ErrorDocument 404 /404.html',
      'AddType text/markdown .md',
      'AddType application/atom+xml .atom',
      'AddCharset utf-8 .md .txt .xml .atom .json',
      '<Files "index.xml">',
      '  ForceType application/rss+xml',
      '</Files>',
      '<Files "index.json">',
      '  ForceType application/feed+json',
      '</Files>',
      '<Files "llms.txt">',
      '  ForceType text/markdown',
      '</Files>',
      '<IfModule mod_headers.c>',
      '  <FilesMatch "^index\\.(xml|atom|json)$">',
      '    Header set Access-Control-Allow-Origin "*"',
      '  </FilesMatch>',
      '</IfModule>',
    ]),
};

function lines(list) {
  return `${list.join('\n')}\n`;
}
