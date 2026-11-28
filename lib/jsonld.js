/**
 * schema.org JSON-LD for each kind of page. Every page names its Markdown
 * version as an `encoding`, so a crawler that reads JSON-LD finds it too.
 */

function personLd(settings) {
  const { person } = settings;
  return {
    '@type': 'Person',
    '@id': `${person.url}#person`,
    name: person.name,
    url: person.url,
    ...(person.photo === undefined ? {} : { image: person.photo }),
    ...(person.note === '' ? {} : { description: person.note }),
    ...(person.links.length === 0 ? {} : { sameAs: person.links.map((link) => link.url) }),
  };
}

function websiteLd(settings) {
  return {
    '@type': 'WebSite',
    '@id': `${settings.absolute('/')}#website`,
    name: settings.title,
    url: settings.absolute('/'),
    ...(settings.tagline === '' ? {} : { description: settings.tagline }),
    inLanguage: settings.language,
    publisher: { '@id': `${settings.person.url}#person` },
  };
}

function markdownEncoding(settings, markdownUrl) {
  return { '@type': 'MediaObject', encodingFormat: 'text/markdown', contentUrl: settings.absolute(markdownUrl) };
}

/** The site and its person, which the home page carries whatever else it is. */
export function homeLd(settings) {
  return [websiteLd(settings), personLd(settings)];
}

export function documentLd(doc, settings) {
  const author = {
    ...(doc.author.isPerson ? { '@id': `${settings.person.url}#person` } : {}),
    '@type': 'Person',
    name: doc.author.name,
    ...(doc.author.url === undefined ? {} : { url: doc.author.url }),
  };
  const type = doc.type === 'post' ? doc.kind.ldType : 'WebPage';
  const cited = Object.fromEntries(
    doc.cites.map((cite) => [
      cite.ld,
      {
        '@type': 'WebPage',
        url: cite.url,
        ...(cite.named ? { name: cite.name } : {}),
        ...(cite.author ? { author: { '@type': 'Person', name: cite.author.name, ...(cite.author.url ? { url: cite.author.url } : {}) } } : {}),
        ...(cite.site ? { isPartOf: { '@type': 'WebSite', name: cite.site } } : {}),
        ...(cite.published ? { datePublished: cite.published.toISOString() } : {}),
      },
    ]),
  );
  return {
    '@type': type,
    '@id': `${doc.absoluteUrl}#entry`,
    url: doc.absoluteUrl,
    mainEntityOfPage: doc.absoluteUrl,
    ...(doc.named ? { [type === 'WebPage' ? 'name' : 'headline']: doc.title } : {}),
    ...(doc.summary === '' ? {} : { description: doc.summary }),
    ...(doc.date === undefined ? {} : { datePublished: doc.date.toISOString() }),
    ...(doc.updated ?? doc.date ? { dateModified: (doc.updated ?? doc.date).toISOString() } : {}),
    author,
    ...(doc.terms.length === 0 ? {} : { keywords: doc.terms.map((term) => term.label) }),
    ...(doc.photos.length === 0 ? {} : { image: doc.photos.map((photo) => photo.absoluteUrl) }),
    inLanguage: doc.lang ?? settings.language,
    isPartOf: { '@id': `${settings.absolute('/')}#website` },
    encoding: markdownEncoding(settings, doc.markdownUrl),
    ...cited,
  };
}

export function listingLd(listing, settings) {
  return {
    '@type': 'CollectionPage',
    '@id': `${listing.absoluteUrl}#page`,
    name: listing.title,
    url: listing.absoluteUrl,
    isPartOf: { '@id': `${settings.absolute('/')}#website` },
    encoding: markdownEncoding(settings, listing.markdownUrl),
  };
}

/** JSON for a `<script>` element: `<` is escaped so no string can close it. */
export function jsonLdScript(value) {
  const graph = Array.isArray(value) ? value : [value];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(
    /</g,
    '\\u003c',
  );
}
