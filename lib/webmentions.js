import Fetch from '@11ty/eleventy-fetch';

/**
 * Webmentions a hosted receiver such as webmention.io collected for the site,
 * fetched once per build and cached for an hour. Nothing is fetched unless
 * `WEBMENTION_IO_TOKEN` is set, so a build without one never touches the
 * network.
 */
export async function fetchWebmentions(settings, token = process.env.WEBMENTION_IO_TOKEN) {
  if (!token) return [];
  const domain = new URL(settings.absolute('/')).hostname;
  const url = `https://webmention.io/api/mentions.jf2?domain=${encodeURIComponent(domain)}&token=${encodeURIComponent(token)}&per-page=1000`;
  try {
    const feed = await Fetch(url, { duration: '1h', type: 'json' });
    return Array.isArray(feed.children) ? feed.children : [];
  } catch (error) {
    console.warn(`[11ty-mdweb] Could not fetch webmentions from webmention.io: ${error.message}`);
    return [];
  }
}

/** webmention.io's `wm-property` as the CMS's conversation kinds. */
const KIND_OF = {
  'in-reply-to': 'reply',
  'like-of': 'like',
  'repost-of': 'boost',
  'bookmark-of': 'mention',
  'mention-of': 'mention',
  rsvp: 'reply',
};

/**
 * A page's conversation with the fetched webmentions added: replies join the
 * thread oldest first, likes, reposts and mentions join their lists, and a
 * source already in the conversation (the CMS stores webmentions too) is not
 * counted twice. Every entry's HTML goes through `sanitize`.
 */
export function withWebmentions(conversation, mentions, pageUrl, sanitize) {
  const target = pathOf(pageUrl);
  const known = new Set(
    [...conversation.replies, ...conversation.likes, ...conversation.boosts, ...conversation.mentions].map((entry) => entry.url),
  );
  const added = { reply: [], like: [], boost: [], mention: [] };
  for (const mention of mentions) {
    const kind = KIND_OF[mention['wm-property']];
    const source = mention.url ?? mention['wm-source'];
    if (kind === undefined || pathOf(mention['wm-target']) !== target || known.has(source)) continue;
    known.add(source);
    added[kind].push({
      id: String(mention['wm-id'] ?? source),
      source: 'webmention',
      kind,
      author: {
        name: mention.author?.name || hostOf(source),
        handle: null,
        url: mention.author?.url || null,
        avatar: mention.author?.photo || null,
      },
      url: source,
      content: sanitize(mention.content?.html ?? escapeText(mention.content?.text ?? '')),
      published: mention.published ?? mention['wm-received'] ?? '',
      inReplyTo: null,
      status: 'approved',
      replies: [],
    });
  }
  const replies = [...conversation.replies, ...added.reply].sort((a, b) =>
    String(a.published ?? '').localeCompare(String(b.published ?? '')),
  );
  const likes = [...conversation.likes, ...added.like];
  const boosts = [...conversation.boosts, ...added.boost];
  const others = [...conversation.mentions, ...added.mention];
  const replyCount = conversation.counts.replies + added.reply.length;
  return {
    replies,
    likes,
    boosts,
    mentions: others,
    counts: {
      replies: replyCount,
      likes: likes.length,
      boosts: boosts.length,
      mentions: others.length,
      total: replyCount + likes.length + boosts.length + others.length,
    },
  };
}

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/\/?$/, '/');
  } catch {
    return undefined;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return String(url);
  }
}

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
