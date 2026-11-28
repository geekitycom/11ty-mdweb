import { citedPage, describeCite } from './cites.js';

/**
 * What a post is, from its own front matter (Post Type Discovery, as the CMS
 * applies it). This table is the only place a kind is described: the HTML
 * layout, the Markdown header, the feeds and the JSON-LD all read it.
 *
 * `CITATIONS` are the front matter keys that point at another page, in the
 * order the CMS prints them. Each names the mf2 class the HTML puts on the
 * link, the verb the Markdown and the feeds write in front of it, and the
 * schema.org property the JSON-LD cites it with.
 */
export const CITATIONS = [
  { property: 'in-reply-to', kind: 'reply', verb: 'In reply to', mf2: 'u-in-reply-to', ld: 'parentItem' },
  { property: 'repost-of', kind: 'repost', verb: 'Reposted', mf2: 'u-repost-of', ld: 'sharedContent' },
  { property: 'like-of', kind: 'like', verb: 'Liked', mf2: 'u-like-of', ld: 'sharedContent' },
  { property: 'bookmark-of', kind: 'bookmark', verb: 'Bookmarked', mf2: 'u-bookmark-of', ld: 'citation' },
];

/** An RSVP is a reply whose `rsvp` says what its author will do. */
export const RSVP_PHRASES = {
  yes: 'Going to',
  no: 'Not going to',
  maybe: 'Maybe going to',
  interested: 'Interested in',
};

/**
 * Every kind, in Post Type Discovery's order: the first whose test passes
 * wins. `label` names the kind on a page, and `ldType` is the schema.org type
 * of the post itself.
 */
export const KINDS = [
  { id: 'rsvp', label: 'RSVP', ldType: 'Comment', test: (post) => post.rsvp !== undefined && post.cited.has('in-reply-to') },
  { id: 'repost', label: 'Repost', ldType: 'SocialMediaPosting', test: (post) => post.cited.has('repost-of') },
  { id: 'like', label: 'Like', ldType: 'SocialMediaPosting', test: (post) => post.cited.has('like-of') },
  { id: 'reply', label: 'Reply', ldType: 'Comment', test: (post) => post.cited.has('in-reply-to') },
  { id: 'photo', label: 'Photo', ldType: 'SocialMediaPosting', test: (post) => post.photos.length > 0 },
  { id: 'bookmark', label: 'Bookmark', ldType: 'SocialMediaPosting', test: (post) => post.cited.has('bookmark-of') },
  { id: 'article', label: 'Article', ldType: 'BlogPosting', test: (post) => post.named },
  { id: 'note', label: 'Note', ldType: 'SocialMediaPosting', test: () => true },
];

/**
 * A post's kind and the pages it cites, from its file front matter, its
 * photos and whether its title is a name of its own.
 */
export function postKind(frontMatter, { photos, named }) {
  const rsvp = RSVP_PHRASES[String(frontMatter.rsvp ?? '').trim().toLowerCase()];
  const cites = CITATIONS.flatMap((citation) => {
    const cited = citedPage(frontMatter[citation.property]);
    if (cited === undefined) return [];
    const verb = citation.property === 'in-reply-to' && rsvp !== undefined ? rsvp : citation.verb;
    return [{ ...citation, verb, ...describeCite(cited.url, cited.context) }];
  });
  const cited = new Set(cites.map((cite) => cite.property));
  const kind = KINDS.find((candidate) => candidate.test({ rsvp, cited, photos, named }));
  return { kind, cites, rsvp: rsvp === undefined ? undefined : String(frontMatter.rsvp).trim().toLowerCase() };
}
