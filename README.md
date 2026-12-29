# 11ty-mdweb

An [Eleventy](https://www.11ty.dev) 3 starter for a static site written in
Markdown. Every page is published twice: as HTML for browsers and as Markdown
for Markdown browsers and language models. The site is IndieWeb-ready, and
its content directory is also a [Geekity CMS](https://github.com/geekitycom/cms)
content directory, though you never need the CMS to use it.

```sh
npm install
npm start      # build and serve at http://localhost:8080
npm run build  # write _site/
npm test       # build, then check _site/
```

You need Node.js 22 or later.

## What a build writes

| URL | What it is |
| --- | --- |
| a document's permalink | The post, page or wiki page as HTML. |
| the same URL plus `index.md` | The page as Markdown. Every HTML page names it with `<link rel="alternate" type="text/markdown">`. |
| `/`, `/page/2/` and on | The latest posts, `postsPerPage` at a time. |
| `/tag/{tag}/`, `/category/{name}/` | The tag and category archives, paginated the same way. |
| `/wiki/` | Every wiki page, A to Z, when the site has any. |
| `/feed/`, `/feed/atom/`, `/feed/json/` | RSS 2.0, Atom and JSON Feed 1.1. Each tag and category has the same three under its archive. |
| `/llms.txt` | The site for a language model, each entry linked to its Markdown. |
| `/sitemap.xml`, `/robots.txt` | For crawlers. |
| `/404.html`, `/404.md` | The not-found page. |
| `_headers`, `_redirects`, `.htaccess` | Host config. See [Deploying](#deploying). |

## Content

Everything you write lives in `content/`:

```
content/
  _data/site.json         the site's settings
  _data/comments/         stored comments and webmentions (optional)
  posts/                  dated posts, default URL /{yyyy}/{mm}/{slug}/
  pages/                  pages, default URL /{slug}/
  wiki/                   wiki pages, URL /{wikiBase}/{slug}/
  uploads/                files, copied to /uploads/
```

The build follows these rules:

- `draft: true` hides a document. `BUILD_DRAFTS=1` builds drafts anyway.
- `visibility: unlisted` builds the page and its Markdown, but leaves the page
  out of every listing, feed, sitemap and `llms.txt`.
- A post dated in the future waits for a build after its date.
  `BUILD_SCHEDULED=1` builds it anyway.
- A file with no `permalink` gets the default URL above.
- `homepage` and `postsPage` in `site.json` put a page at `/` and the post
  listing on a page of its own.
- Without a `homepage`, `homeIntro` in `site.json` names a page whose words
  appear above the latest posts at `/`. The page has no URL of its own.
- `[[Page name]]` links to the wiki page with that name. When no such page
  exists, the HTML shows the name as dotted text instead of a link.
- `content/_trash/` is not built. Markdown is not run through a template
  engine.

The theme lives in `_includes/` beside `content/`, not inside it, so
`content/` holds nothing but content.

### Site icon

`icon` in `content/_data/site.json` is the path of a picture that stands for
the site:

```json
{ "icon": "/uploads/2026/09/avatar.svg" }
```

Every page names it as its favicon, and the site's feeds carry it as their
picture. Without it, pages name no favicon and the RSS feed carries
`person.photo`. Without a `person.photo`, the icon is also the author's photo.

Use a square picture. Browsers take SVG and PNG. The RSS specification allows
only PNG, JPEG and GIF, so some feed readers do not show an SVG.

### Picture sizes

A picture is as large as its file, up to the width of the text. A number at the
end of its description gives it another width, in pixels, as in Obsidian:

```md
![A red kite|300](/uploads/2026/09/kite.jpg)
![A red kite|300x200](/uploads/2026/09/kite.jpg)
```

The second one also sets the height, which stretches a picture of another
shape. Pages and feeds show the size. The Markdown version of a page leaves it
out, so that a reader gets only the description. Write `\|300` for a description
that ends like that itself.

Geekity CMS does not read sizes, and shows them as a part of the description.

### Front matter

The build reads these front matter keys:

| Key | Effect |
| --- | --- |
| `title` | A post with no title is a note. |
| `date`, `updated` | UTC instants, shown in the site's `timezone`. |
| `permalink`, `redirect_from` | Where the page is, and the URLs that link to it. |
| `tags`, `categories` | The two taxonomies. |
| `description` | The summary in feeds, listings and meta tags. |
| `author` | Defaults to the site's person. |
| `in-reply-to`, `like-of`, `repost-of`, `bookmark-of`, `rsvp` | The post's kind, and the page it cites. See [Post kinds](#post-kinds) and [Cited pages](#cited-pages). |
| `photo` | A URL, or a list of `{ url, alt }`. |
| `syndication` | URLs of copies on other sites. |
| `syndicate-to` | Ids from `content/_data/syndicationTargets.json`. |
| `archive: true` | On a page, lists every post by month. |
| `lang` | The post's language, when it is not the site's. |

## Reading the site in mdbrowse

[mdbrowse](https://md.geekity.com) fetches a page, finds its
`rel="alternate" type="text/markdown"` link, and shows the Markdown. It reads
`title`, `updated`, `home`, `previous`, `next` and `feeds` from the front
matter. The front matter uses only the YAML that mdbrowse parses: block maps,
block lists, and one-line values. mdbrowse reads the RSS feed and shows each
item from its `source:markdown`.

`npm test` checks the built site with mdbrowse's own alternate, front matter
and RSS readers, copied into `test/mdbrowse/`.

To browse your local build, run mdbrowse with `MDBROWSE_ALLOW_PRIVATE=true`
and open `http://localhost:8080/`.

## IndieWeb

Most of this works with no setup. Settings go in `content/_data/site.json`.

```json
{
  "person": {
    "name": "Ada Example",
    "photo": "/uploads/2026/09/avatar.svg",
    "note": "Writes about the open web.",
    "links": [{ "label": "GitHub", "url": "https://github.com/ada-example" }]
  },
  "indieweb": {
    "webmention": "https://webmention.io/example.com/webmention",
    "pingback": "https://webmention.io/example.com/xmlrpc",
    "indieauthMetadata": "",
    "authorizationEndpoint": "https://indieauth.com/auth",
    "tokenEndpoint": "https://tokens.indieauth.com/token"
  }
}
```

| Feature | How it works |
| --- | --- |
| h-card | The footer of every page has your `h-card` with `u-url`, `u-uid`, `p-name`, `u-photo` and `p-note`. On the home page it is the representative h-card. |
| `rel="me"` | Every entry in `person.links` is a `<link rel="me">` in the head and a `rel="me"` link in the h-card. A menu item with `"rel": "me"` keeps it. |
| h-entry | Each post has `p-name` only when it has a title, `e-content`, `p-summary` (from `description`), `dt-published`, `dt-updated`, `u-url`, `u-uid`, `p-category`, `p-author h-card` and `u-syndication`. |
| Post kinds | Replies, likes, reposts, bookmarks and RSVPs link their target as an `h-cite` with the right `u-*-of` class. |
| h-feed | Every listing is an `h-feed` of `h-entry` items. |
| Webmention and pingback | When `indieweb.webmention` and `indieweb.pingback` are set, every page has a `rel="webmention"` and a `rel="pingback"` link. Each post also gets a form that sends a webmention by hand. See [Receiving webmentions](#receiving-webmentions). |
| Showing webmentions | Set `WEBMENTION_IO_TOKEN` when you build. The build fetches your mentions from webmention.io and caches them for an hour in `.cache/`. Replies, likes, reposts and mentions show under each post as `h-cite`s. Without the token, the build does not fetch. |
| Stored comments | Comments and webmentions stored in `content/_data/comments/` show the same way. Each post has one file, named after its permalink as Geekity CMS names it: `/2026/09/hello/` is `2026-09-hello-{digits}.json`, where the digits are the first 16 of the permalink's SHA-256 in hex. Posts with the same slug in different months keep separate files. The two sources are merged, and a source URL appears once. |
| IndieAuth | When set, the home page has `rel="indieauth-metadata"`, `rel="authorization_endpoint"` and `rel="token_endpoint"`. Use a hosted IndieAuth server. |
| Backlinks | Each page lists the site's posts and pages that link to it. |
| Feeds | RSS, Atom and JSON Feed, each linked with `rel="alternate"` from every page. |
| Discovery | Every page links its Markdown and the home page links `/llms.txt` with `rel="describedby"`. Each page has `rel="canonical"`, OpenGraph and Twitter card meta tags. |

### JSON-LD

Each page has one `application/ld+json` block:

- The home page has a `WebSite` and a `Person`.
- A titled post is a `BlogPosting`. A note, like, repost, bookmark or photo is
  a `SocialMediaPosting`. A reply or RSVP is a `Comment` whose `parentItem` is
  the page it answers.
- A page is a `WebPage`, and a listing is a `CollectionPage`.
- Each document has `author`, `datePublished`, `dateModified`,
  `mainEntityOfPage`, `keywords`, and an `encoding` `MediaObject` with
  `encodingFormat: text/markdown` that points at its `.md` URL.

### Post kinds

`lib/post-kinds.js` is the one table of kinds. The HTML, the Markdown, the
feeds and the JSON-LD all read it. To add a kind, add a row to `CITATIONS`
and to `KINDS`.

| Front matter | Kind | mf2 class | Says |
| --- | --- | --- | --- |
| `in-reply-to` | reply | `u-in-reply-to` | In reply to |
| `in-reply-to` and `rsvp` | rsvp | `u-in-reply-to`, `p-rsvp` | Going to, Not going to, Maybe going to, Interested in |
| `repost-of` | repost | `u-repost-of` | Reposted |
| `like-of` | like | `u-like-of` | Liked |
| `bookmark-of` | bookmark | `u-bookmark-of` | Bookmarked |

### Cited pages

A cite holds the page's URL, or a map that says what the page is. Everything
the site shows about the page comes from the post itself:

```yaml
like-of:
  url: https://source.scripting.com/
  name: The source namespace
  author:
    name: Dave Winer
    url: http://scripting.com/
```

| Field | What it holds |
| --- | --- |
| `url` | The cited page. Required. |
| `name` | Its title. It becomes the link text. |
| `author` | Who wrote it: a name, or a map of `name`, `url` and `handle` (`user@host`). |
| `site` | The site it is on, shown when there is no author. |
| `published` | When it was published, an ISO 8601 date. A reply shows it. |
| `text` | A short excerpt. A reply shows it as a quote. |
| `location` | Where a cited event is. |
| `original` | The post that `url` is a silo copy of. The post cites the original and links the copy too. |

The page prints it as "Liked [The source namespace](…) by Dave Winer", as an
embedded `h-cite` with the author as an `h-card`. The Markdown, both feed
bodies and the JSON-LD say the same. With no `name`, the link reads "a post"
when there is an author, and "a page on" the host when there is not. The
fields match Geekity CMS, which fills them in when it fetches a cited page.

### Real-time feed notification

The feeds advertise an [rssCloud](https://rpc.rsscloud.io/docs) and
[WebSub](https://www.w3.org/TR/websub/) server, so a feed reader can be told
about a new post instead of waiting for its next poll. One key in `site.json`
controls it:

| `notifyServer` | Result |
| --- | --- |
| missing | `https://rpc.rsscloud.io` |
| a URL | that server |
| `""` | off: no elements, no headers, no pings |

From that URL the build derives `{notifyServer}/pleaseNotify`,
`{notifyServer}/websub` and `{notifyServer}/ping`. The RSS channel carries
`<cloud>`, `<source:cloud>` and `<atom:link rel="hub">`. The Atom feed carries
`source:cloud` and `rel="hub"`. JSON Feed carries `hubs`. `_headers` sends
WebSub's `Link: rel="hub"` and `rel="self"` header on every feed.

A reader is notified only after the site pings the server, so run this once the
deploy is live:

```sh
npm run ping-feeds              # ping the feeds that changed
npm run ping-feeds -- --dry-run # list them without pinging
npm run ping-feeds -- --all     # ping every feed
```

The script compares each built feed with its fingerprint from the last ping,
stored in `.cache/rsscloud.json`, and posts `url={feed}` to `/ping` for each
feed that changed. That includes the feeds of the tags a post joined or left.
With no stored fingerprints, it pings the three site feeds only. Pings are
best effort: each has ten seconds, and a failure is logged and retried on the
next run, never thrown.

On Netlify, `netlify.toml` runs the local plugin in
`plugins/netlify-plugin-rsscloud` after each production deploy. It keeps the
fingerprints in Netlify's build cache. On another host, run
`npm run ping-feeds` after deploying, and keep `.cache/rsscloud.json` between
runs.

### Receiving webmentions

A static site has no server to accept a webmention, so a hosted receiver
takes them for you and the build shows what it received. These steps use
[webmention.io](https://webmention.io).

1. **Deploy the site at its final address**, with `url` in `site.json` set to
   it.
2. **Add a `rel="me"` link webmention.io can sign you in with.** It signs you
   in by your site's address and checks a `rel="me"` link on your home page:
   an email address, or an account such as GitHub whose profile links back to
   your site. Put it in `person.links` in `site.json`, which the starter
   prints as `rel="me"`:

   ```json
   "links": [{ "label": "GitHub", "url": "https://github.com/your-name" }]
   ```

3. **Sign in at webmention.io with your site's address.** It shows the two
   endpoints for your domain.
4. **Put the endpoints in `site.json`**, and deploy. Every page then names
   them, and webmention.io starts collecting mentions:

   ```json
   "indieweb": {
     "webmention": "https://webmention.io/your-domain/webmention",
     "pingback": "https://webmention.io/your-domain/xmlrpc"
   }
   ```

5. **Copy the API key** from webmention.io's settings into an environment
   variable named `WEBMENTION_IO_TOKEN` where the site builds (on Netlify,
   Site configuration, Environment variables), and deploy again. Each build
   now fetches every mention of the domain and shows the replies, likes,
   reposts and mentions under the post they name, in the HTML and in the
   Markdown version.

Without step 5, webmention.io collects mentions but the site never shows
them.

A mention shows up at the next build. To rebuild when one arrives, create a
build hook in Netlify (Site configuration, Build & deploy, Build hooks) and
have something post to it, such as a web hook setting on your receiver or a
scheduled job. A scheduled build is also how a site picks up posts dated in
the future.

Replies and likes on Mastodon or Bluesky can come in too. [Bridgy](https://brid.gy)
sends them to your site as webmentions once you add `rel="me"` links to those
accounts in `person.links`.

The build asks webmention.io for up to 1,000 mentions in one request. A site
with more than that shows only the first 1,000 the request returns, until the
fetch is changed to read further pages.

**When you move or copy a site, check `indieweb.webmention` in `site.json`.**
It travels with the files, so the pages keep telling other sites to send
webmentions to the old address. Clear it, or put in the new address. On
SiteWomp, press **Take no more webmentions** before you move away, which
clears it for you.

### Sending webmentions

When a post links to another site, that site can be told with a webmention.
A receiver fetches the post to check the link, so this runs after the deploy
is live:

```sh
npm run send-webmentions                     # send for posts that changed
npm run send-webmentions -- --dry-run        # list what it would send
npm run send-webmentions -- --resend <url>   # send one post's again
```

Only posts send, never pages. A post's targets, in order, are the page it
replies to, what it likes, reposts or bookmarks, the external links in its
body, and the syndication targets it selects. Links to the site's own pages,
with or without `www.`, send nothing. For each target the script looks for an
endpoint in the `Link` header, then in the first `<link>` or `<a>` with
`rel="webmention"`, and posts `source` and `target` to it. It fetches only
public addresses, on every redirect. `WEBMENTION_ALLOW_PRIVATE=true` lifts
that for local testing.

The build lists every post and its targets in `.cache/webmention-sources.json`.
The script keeps what it sent in `.cache/webmentions-sent.json` and sends for
a post only when the post is new or has changed. An edited post also notifies
the pages it no longer links to, and a post that is gone notifies every page it
linked to, so they can drop the mention. The first run, with no record, sends
for the newest listed post only, so a first deploy does not notify every page
the archive ever linked to. A target that answers with the address of its copy,
as Bridgy Publish and IndieNews do, is logged. Add that address to the post's
`syndication` front matter to show it.

Set `"webmentionsSend": false` in `site.json` to turn sending off. On Netlify,
`plugins/netlify-plugin-send-webmentions` runs the script after each
production deploy and keeps the record in the build cache. On another host,
run it after deploying and keep `.cache/webmentions-sent.json` between runs.

### What a static site cannot do

A static site has no server to receive a request. Use these services for the
features that need one:

- Receiving webmentions and pingbacks: use a hosted receiver such as
  webmention.io. It stores them, and the build shows them. See
  [Receiving webmentions](#receiving-webmentions).
- Micropub publishing: use a hosted Micropub server that commits to your
  repository, or run Geekity CMS on the same `content/`.
- Comments: none. Take replies as webmentions.
- Scheduled posts: a post appears at the first build after its date, so build
  on a schedule.
- Fetching cited pages: the build does not read a page a post cites. Write
  what you want shown into the post's front matter. See
  [Cited pages](#cited-pages).

## Design

The theme uses [Tailwind CSS](https://tailwindcss.com) 4, system fonts and a
38rem measure. Templates in `_includes/` style themselves with utility
classes. Colors come from a color theme, and every color theme has a light
mode and a dark mode.

### How the CSS is built

`assets/style.css` is the Tailwind source. It holds the theme tokens, the
dark mode rule, the colors of Markdown bodies and the defaults of elements
that Markdown writes, such as links and headings. `lib/style.js` puts the
selected color theme in front of it and compiles the result with
`@tailwindcss/postcss` while Eleventy builds, as the page `/assets/style.css`.
Tailwind reads the class names in `_includes/` only, so the stylesheet holds
only the classes that the templates use. `npm run build` and `npm start` need
no second process. `npm start` rebuilds the stylesheet when a template or a
CSS file changes.

Post and page bodies use the `prose` class from `@tailwindcss/typography`.
`style.css` maps its colors to the tokens.

### Tokens

A color theme sets seven custom properties. Tailwind turns each into a color
utility, so `--fg` becomes `text-fg`, `bg-fg` and `border-fg`.

| Token | Used for |
| --- | --- |
| `--bg` | The page background. |
| `--surface` | Code blocks. |
| `--fg` | Body text and headings. |
| `--muted` | Secondary text: dates, bylines, the tagline. |
| `--accent` | Links. |
| `--border` | Rules between sections and entries, and form fields. |
| `--focus` | The focus outline. |

`style.css` removes Tailwind's own palette, so a class such as `text-gray-500`
produces nothing. Templates and `style.css` use tokens only.

### Color themes

| Theme | Light | Dark |
| --- | --- | --- |
| `mono` | Black on white. | White on black. |
| `paper` | Dark brown on cream, rust links. | Cream on dark brown, tan links. |
| `slate` | Navy on blue-white, blue links. | Blue-gray on navy, light blue links. |
| `terminal` | Dark green on off-white. | Green on near-black. |

`mono` is the default. To pick another theme, set `colorTheme` in
`content/_data/site.json`:

```json
{ "colorTheme": "slate" }
```

The key is `colorTheme`, not `theme`, because Geekity CMS uses `theme` for its
own theme. A name with no file in `assets/themes/` builds with `mono` and
prints a warning. Only the selected theme is in the built stylesheet.

### Light and dark mode

The page follows the reader's system setting, or is light when there is none.
The button in the header shows a sun in light mode and a moon in dark mode, and
a click switches between the two. A mode that differs from the system setting
is set as `data-mode="light"` or `data-mode="dark"` on `<html>` and saved in
`localStorage`. When the two match again, after a click or because the system
setting changed, both are removed and the page follows the system. A script in
the head applies the saved choice before the first paint. Without JavaScript,
the page follows the system setting and hides the button. Tailwind's `dark:`
variant follows the same rule.

### Making a color theme

1. Copy `assets/themes/mono.css` to `assets/themes/<name>.css`.
2. Change the values. Each value is a hex color or `var(--token)`. Light
   values go in `:root`. Dark values go in its `@variant dark` block, which
   needs to list only the tokens that change.
3. Set `"colorTheme": "<name>"` in `site.json`.
4. Run `npm test`.

### Contrast test

`npm test` reads every file in `assets/themes/` and checks WCAG 2.2 AA
contrast in both modes:

| Pair | Minimum |
| --- | --- |
| `--fg`, `--muted` and `--accent` on `--bg` and on `--surface` | 4.5:1 |
| `--border` and `--focus` on `--bg` | 3:1 |
| The mode button's icon on its background | 4.5:1 |

The test reads the button's colors from its classes in `base.njk`. A second
test fails when a template, `style.css` or `mode.js` uses a Tailwind palette
class or a color literal, such as `#333`, `rgb()` or `white`. The failure
names the file, the line and the pair or class.

Links are underlined, so color does not carry them alone. The page has a skip
link and a visible focus outline.

## Deploying

Upload `_site/`. The host needs to know two things that file names do not
tell it. `/feed/` is served from `feed/index.xml` as `application/rss+xml`.
A `.md` file is served as `text/markdown; charset=utf-8`. The build writes the
config for three kinds of host:

- **Netlify and Cloudflare Pages** read `_redirects`, which rewrites each feed
  URL to its file. They also read `_headers`, which sets each feed's and each
  `.md` file's type. `_headers` also sends a `Link: rel="alternate"` header for
  each page.
- **Apache** reads `.htaccess`. It sets `DirectoryIndex` for the feed files,
  the types of `.md`, `.atom` and the feeds, and the 404 page.
- **Other hosts**: serve `index.xml`, `index.atom` and `index.json` as
  directory indexes, and set the types as above. mdbrowse also accepts a `.md`
  file served as `text/plain`.

After a deploy is live, run `npm run ping-feeds` and
`npm run send-webmentions`. On Netlify, `netlify.toml` runs both for each
production deploy.

On Netlify, connect the repository and deploy. `netlify.toml` sets the build
command and the `_site` publish directory, and `.node-version` pins Node 26.
Set `WEBMENTION_IO_TOKEN` in the site's environment variables to show
webmentions.

Set `url` in `site.json` to the site's address. Absolute URLs in feeds,
JSON-LD and the sitemap use it.

`npm start` serves the feeds at their URLs too. A middleware in
`lib/plugin.js` maps `/feed/` to `feed/index.xml`, which the Eleventy dev
server does not do by itself.

## Geekity CMS compatibility

You can ignore this section unless you use [Geekity CMS](https://github.com/geekitycom/cms).
The `content/` directory has the CMS's layout, so you can move it between
this starter and the CMS, in either direction, without converting anything.

`eleventy.config.js` started as the CMS's
[`eleventy.config.example.js`](https://github.com/geekitycom/cms/blob/main/packages/cms/docs/eleventy.config.example.js),
and this starter's changes are marked `11ty-mdweb:`. The build ignores
templates inside `content/`, so a CMS content directory that carries its own
`_includes/` still builds with this theme. `site.json` uses the CMS's keys,
and the CMS keeps the `person` and `indieweb` blocks this starter adds.


The Markdown follows the CMS's "The Markdown" spec. The front matter is the
file's front matter plus `home`, `previous`, `next` and `feeds`. Then come the
header, the body and the footer. The body's links to the site's own pages point
at their `.md` URLs. External links, images, code, raw HTML and URLs that have
no Markdown, such as `/feed/`, stay as written.

The RSS items carry the CMS's elements: `title`, `link`, `guid`, `pubDate`,
`dc:creator`, `category`, `description`, `content:encoded`,
`source:markdown` and `source:inReplyTo`.

A build was compared with the CMS serving the same content. It differs where a
static site cannot do the same thing, and where this starter adds to it:

- There is no comments feed, comment form or contact form, so the Markdown
  footer lists no comments feeds and no form links. Feed items have no
  `comments` or `wfw:commentRss`.
- The CMS pings the notify server the moment a post is saved. This starter
  pings after a deploy, with `npm run ping-feeds`. See
  [Real-time feed notification](#real-time-feed-notification).
- The CMS names authors from user accounts in `data/users.json`. This starter
  names them from the `person` block in `site.json`. The Markdown therefore
  has a "Written by" line and a bio on the home page.
- `llms.txt` has no MCP line, and there is no Gemini, JSON or search
  representation.
- The source namespace is declared as `http://source.scripting.com/`, as its
  spec writes it. The CMS writes `https://`. Readers, mdbrowse among them,
  accept both.

## Releases

Versions follow [semantic versioning](https://semver.org), and
[release-please](https://github.com/googleapis/release-please) makes them from
[Conventional Commits](https://www.conventionalcommits.org). Each push to
`main` updates a release pull request. Merging it writes `CHANGELOG.md`, tags
the release and publishes it on GitHub.

[SiteWomp](https://wompland.com) starts new sites from the newest release of
one major version, so these are a breaking change (`feat!:` or `fix!:`):

- moving `content/_data/site.json`, or changing the meaning of its keys
- moving `content/posts/`, `content/pages/`, `content/wiki/` or
  `content/uploads/`, or the `/uploads/` address
- changing the meaning of a front matter key
- renaming the `build` script or the `_site` folder

If you start your own site from this repository, delete `.github/` and
`CHANGELOG.md`. They are only for the starter itself.

## Layout of the code

| Path | What it does |
| --- | --- |
| `eleventy.config.js` | The CMS's example config, with this starter's changes marked. |
| `lib/plugin.js` | Registers the site model, the Markdown renderer and every generated file. |
| `lib/documents.js` | Builds the model: documents, listing pages, feeds, neighbours and backlinks. |
| `lib/markdown.js` | The renderer and the link rewriter, ported from the CMS. |
| `lib/markdown-representation.js` | The Markdown version of each page. |
| `lib/feeds.js` | RSS, Atom and JSON Feed. |
| `lib/discovery.js` | `llms.txt`, `sitemap.xml` and `robots.txt`. |
| `lib/hosting.js` | `_headers`, `_redirects` and `.htaccess`. |
| `lib/notify.js` | The notify server's endpoints, and the feed pings. |
| `scripts/ping-feeds.js` | Pings the notify server about the feeds that changed. |
| `plugins/netlify-plugin-rsscloud/` | Runs that script after a Netlify production deploy. |
| `lib/webmention-send.js` | Finds each post's targets and their endpoints, and sends webmentions. |
| `scripts/send-webmentions.js` | Sends webmentions for the posts that changed. |
| `plugins/netlify-plugin-send-webmentions/` | Runs that script after a Netlify production deploy. |
| `lib/post-kinds.js` | The table of post kinds. |
| `lib/jsonld.js` | The JSON-LD. |
| `lib/webmentions.js` | Fetches mentions from webmention.io. |
| `lib/style.js` | Picks the color theme and compiles the stylesheet with Tailwind. |
| `assets/style.css` | The Tailwind source: tokens, dark mode and element defaults. |
| `assets/themes/` | The color themes, one file each. |
| `assets/mode.js` | The mode button: light or dark, saved only when it differs from the system. |
| `_includes/` | The HTML theme. |
| `test/site.test.js` | Checks the built site. |
| `test/theme.test.js` | Checks the themes' contrast and that templates use only tokens. |

## License

The code is under the [MIT License](LICENSE). Anyone may use, change and share
it. In a site that started from this repository, the license covers the
starter's code and theme, not what you write in `content/`.
