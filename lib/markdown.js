import MarkdownIt from 'markdown-it';

/**
 * The site's Markdown: `renderer` renders a body as the CMS does
 * (`renderMarkdown`), with markdown-it's `html: true`, links only for URLs
 * written with a scheme, `[[wiki links]]`, an `id` on every heading and a
 * focusable `<pre>`. The CMS also renders footnotes; this starter does not,
 * to stay free of plugins. This starter adds picture sizes. `rewriteLinks` is
 * `rewriteMarkdownLinks` on the same parse.
 */
export function createMarkdown({ slugify, wikiBase }) {
  const renderer = new MarkdownIt({ html: true, linkify: true });
  schemedLinksOnly(renderer);
  wikiLinks(renderer, slugify, wikiBase);
  headingAnchors(renderer, slugify);
  focusableCodeBlocks(renderer);
  pictureSizes(renderer);

  const parser = new MarkdownIt({ html: true, linkify: true });
  schemedLinksOnly(parser);
  wikiLinks(parser, slugify, wikiBase);
  recordLinks(parser);
  parser.core.ruler.disable(['inline', 'linkify', 'replacements', 'smartquotes', 'text_join']);

  return {
    renderer,
    rewriteLinks: (body, rewrite, options) => rewriteMarkdownLinks(parser, body, rewrite, options),
  };
}

const WIKI_LINK = /^\[\[([^[\]\n]*)\]\]/;

/**
 * `[[Page]]`, `[[Page|words]]` and `[[Page#Heading|words]]` as links to
 * `/{wikiBase}/{slug}/`, as the CMS's `wikiLinks` writes them.
 */
function wikiLinks(md, slugify, wikiBase) {
  md.inline.ruler.before('link', 'wiki_link', (state, silent) => {
    if (state.linkLevel > 0 || !state.src.startsWith('[[', state.pos)) return false;
    const match = WIKI_LINK.exec(state.src.slice(state.pos));
    if (match === null || state.pos + match[0].length > state.posMax) return false;
    const inner = match[1];
    const bar = inner.indexOf('|');
    const destination = bar === -1 ? inner : inner.slice(0, bar);
    const label = bar === -1 ? '' : inner.slice(bar + 1).trim();
    const hash = destination.indexOf('#');
    const target = (hash === -1 ? destination : destination.slice(0, hash)).trim();
    const anchor = hash === -1 ? '' : slugify(destination.slice(hash + 1));
    const slug = slugify(target);
    if (slug === '') return false;

    if (!silent) {
      const open = state.push('link_open', 'a', 1);
      open.attrs = [['class', 'wiki-link'], ['href', `/${wikiBase}/${slug}/${anchor === '' ? '' : `#${anchor}`}`]];
      open.markup = 'wiki';
      state.push('text', '', 0).content = label === '' ? target : label;
      state.push('link_close', 'a', -1).markup = 'wiki';
    }
    state.pos += match[0].length;
    return true;
  });
}

/**
 * Each wiki link in built HTML whose page does not exist becomes plain text
 * marked `wiki-link-missing`, so a reader can tell it from a working link
 * instead of following it to a 404. `wikiUrls` are the wiki pages' URLs.
 */
export function markMissingWikiLinks(html, wikiUrls) {
  return html.replace(/<a class="wiki-link" href="([^"#]*)[^"]*">([^<]*)<\/a>/g, (link, url, text) =>
    wikiUrls.has(url) ? link : `<span class="wiki-link wiki-link-missing" title="Not written yet">${text}</span>`,
  );
}

function schemedLinksOnly(md) {
  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
  for (const schema of ['ftp:', '//', 'mailto:']) md.linkify.add(schema, null);
}

function headingAnchors(md, slugify) {
  md.core.ruler.push('heading_anchors', (state) => {
    const used = new Map();
    let index = 0;
    for (const [position, token] of state.tokens.entries()) {
      if (token.type !== 'heading_open') continue;
      index += 1;
      const text = state.tokens[position + 1]?.content ?? '';
      const base = slugify(text) || `section-${index}`;
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      token.attrSet('id', seen === 0 ? base : `${base}-${seen + 1}`);
    }
    return true;
  });
}

function focusableCodeBlocks(md) {
  for (const rule of ['fence', 'code_block']) {
    const render = md.renderer.rules[rule];
    md.renderer.rules[rule] = (...args) =>
      render(...args).replace('<pre>', '<pre tabindex="0">');
  }
}

/** The size at the end of a picture's description, as Obsidian writes it. */
const PICTURE_SIZE = /\|([1-9]\d{0,3})(?:x([1-9]\d{0,3}))?$/;

/**
 * `![Description|300](…)` as a picture 300 pixels wide, and
 * `![Description|300x200](…)` as one that also has that shape. This runs
 * before markdown-it joins an escaped `\|` to the text around it, so that one
 * stays a part of the description.
 */
function pictureSizes(md) {
  md.core.ruler.after('inline', 'picture_sizes', (state) => {
    for (const token of state.tokens.flatMap(({ children }) => children ?? [])) {
      if (token.type !== 'image') continue;
      const words = token.children.at(-1);
      const size = words?.type === 'text' ? PICTURE_SIZE.exec(words.content) : null;
      // markdown-it leaves escaped characters and entities out of a description otherwise.
      for (const child of token.children) if (child.type === 'text_special') child.type = 'text';
      if (size === null) continue;
      const [written, width, height] = size;
      words.content = words.content.slice(0, -written.length);
      token.attrSet('width', width);
      if (height === undefined) continue;
      token.attrSet('height', height);
      // The stylesheet gives pictures `height: auto`, so that they fit on a phone.
      token.attrSet('style', `aspect-ratio:${width}/${height}`);
    }
  });
}

/**
 * A Markdown body with every link destination `rewrite` answers for replaced
 * by its answer: inline links, autolinks, bare URLs and reference definitions,
 * and images when `rewriteImages` is set. Code and raw HTML are left alone
 * unless `rewriteHtml` is given, which then gets each piece of raw HTML.
 * Picture sizes are taken out, because other readers of Markdown would show
 * them as a part of the description.
 *
 * A port of the CMS's `rewriteMarkdownLinks`: markdown-it keeps no source
 * offsets for inline tokens, so the rules that write a destination are wrapped
 * to record where they found it.
 */
function rewriteMarkdownLinks(parser, body, rewrite, { rewriteImages = false, rewriteHtml } = {}) {
  const source = body.replace(/\r\n?/g, '\n');
  const edits = [];
  const found = linksIn(parser, source);

  if (rewriteHtml !== undefined) {
    for (const { start, end } of found.html) {
      edits.push({ start, end, text: rewriteHtml(source.slice(start, end)) });
    }
  }

  for (const { start, end } of found.sizes) edits.push({ start, end, text: '' });

  for (const link of found.links) {
    if (link.image && !rewriteImages) continue;
    const target = rewrite(link.href) ?? (link.wiki ? link.href : undefined);
    if (target === undefined) continue;
    const destination = markdownDestination(target);
    const text =
      link.bare === undefined ? destination : `[${escapeLinkText(link.bare)}](${destination})`;
    edits.push({ start: link.start, end: link.end, text });
  }

  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), source);
}

function linksIn(parser, source) {
  const env = { found: [], html: [], sizes: [] };
  const tokens = parser.parse(source, env);
  const lines = lineStarts(source);
  const links = env.found;
  const html = [];
  const sizes = [];
  const cursors = new Map();

  for (const token of tokens) {
    if (token.map === null) continue;
    if (token.type === 'html_block') {
      const start = lines[token.map[0]] ?? source.length;
      const end = (lines[token.map[1]] ?? source.length + 1) - 1;
      html.push({ start, end });
      continue;
    }
    if (token.type !== 'inline') continue;
    const offsets = contentOffsets(source, lines, token.map[0], token.content, cursors);
    if (offsets === undefined) continue;

    const inline = { found: [], html: [], sizes: [], references: env.references };
    parser.inline.parse(token.content, parser, inline, []);
    const placed = (at) => {
      const start = toSource(offsets, at.start);
      const end = toSource(offsets, at.end);
      return source.slice(start, end) === token.content.slice(at.start, at.end)
        ? { ...at, start, end }
        : undefined;
    };
    links.push(...inline.found.flatMap((link) => placed(link) ?? []));
    html.push(...inline.html.flatMap((tag) => placed(tag) ?? []));
    sizes.push(...inline.sizes.flatMap((size) => placed(size) ?? []));
  }

  return { links, html, sizes };
}

function lineStarts(source) {
  const starts = [0];
  for (let index = source.indexOf('\n'); index !== -1; index = source.indexOf('\n', index + 1)) {
    starts.push(index + 1);
  }
  return starts;
}

/**
 * Where each line of an inline token's content sits in the source. A
 * container's prefix (`> `, a list marker, indentation) is what the content
 * has lost, so each line but the last is the end of its source line.
 */
function contentOffsets(source, lines, firstLine, content, cursors) {
  const offsets = [];
  const parts = content.split('\n');
  let at = 0;

  for (const [index, part] of parts.entries()) {
    const lineNumber = firstLine + index;
    const lineStart = lines[lineNumber];
    if (lineStart === undefined) return undefined;
    const lineEnd = (lines[lineNumber + 1] ?? source.length + 1) - 1;
    const line = source.slice(lineStart, lineEnd);

    let column;
    if (index < parts.length - 1) {
      if (!line.endsWith(part)) return undefined;
      column = line.length - part.length;
    } else {
      const trimmed = line.trimEnd();
      column = trimmed.endsWith(part)
        ? trimmed.length - part.length
        : line.indexOf(part, cursors.get(lineNumber) ?? 0);
      if (column === -1) return undefined;
      cursors.set(lineNumber, column + part.length);
    }

    offsets.push({ at, offset: lineStart + column });
    at += part.length + 1;
  }

  return offsets;
}

function toSource(offsets, position) {
  let line = offsets[0] ?? { at: 0, offset: 0 };
  for (const candidate of offsets) {
    if (candidate.at > position) break;
    line = candidate;
  }
  return line.offset + position - line.at;
}

export function markdownDestination(url) {
  return /[\s()<>]/.test(url) ? `<${url}>` : url;
}

function escapeLinkText(text) {
  return text.replace(/[\\[\]]/g, (character) => `\\${character}`);
}

function recordLinks(md) {
  const record = (state, link) => state.env.found.push(link);
  const openedAt = (state, before) =>
    state.tokens.slice(before).find((token) => token.type === 'link_open');
  const destinationAfter = (state, labelEnd) => {
    let pos = labelEnd + 2;
    while (pos < state.posMax && /\s/.test(state.src[pos] ?? '')) pos += 1;
    const parsed = md.helpers.parseLinkDestination(state.src, pos, state.posMax);
    return parsed.ok && parsed.pos > pos ? { start: pos, end: parsed.pos } : undefined;
  };

  wrapInline(md, 'link', (state, silent, original) => {
    const start = state.pos;
    const labelEnd =
      state.src.charCodeAt(start) === 0x5b ? md.helpers.parseLinkLabel(state, start, true) : -1;
    const before = state.tokens.length;
    if (!original(state, silent)) return false;
    if (silent || labelEnd < 0 || state.src.charCodeAt(labelEnd + 1) !== 0x28) return true;
    const at = destinationAfter(state, labelEnd);
    const href = openedAt(state, before)?.attrGet('href');
    if (at !== undefined && typeof href === 'string') record(state, { ...at, href });
    return true;
  });

  wrapInline(md, 'image', (state, silent, original) => {
    const start = state.pos;
    const labelEnd =
      state.src.charCodeAt(start) === 0x21 && state.src.charCodeAt(start + 1) === 0x5b
        ? md.helpers.parseLinkLabel(state, start + 1, false)
        : -1;
    const before = state.tokens.length;
    if (!original(state, silent)) return false;
    if (silent || labelEnd < 0) return true;
    const size = sizeIn(state.src.slice(start + 2, labelEnd));
    // In `![words|300]` and `![words|300][]` the words are also the name of the reference.
    if (size !== undefined && /^(?:\(|\[[^\]])/.test(state.src.slice(labelEnd + 1))) {
      state.env.sizes.push({ start: labelEnd - size.length, end: labelEnd });
    }
    if (state.src.charCodeAt(labelEnd + 1) !== 0x28) return true;
    const at = destinationAfter(state, labelEnd);
    const src = state.tokens
      .slice(before)
      .find((token) => token.type === 'image')
      ?.attrGet('src');
    if (at !== undefined && typeof src === 'string') record(state, { ...at, href: src, image: true });
    return true;
  });

  wrapInline(md, 'html_inline', (state, silent, original) => {
    const start = state.pos;
    if (!original(state, silent)) return false;
    if (!silent) state.env.html.push({ start, end: state.pos });
    return true;
  });

  wrapInline(md, 'autolink', (state, silent, original) => {
    const start = state.pos;
    const before = state.tokens.length;
    if (!original(state, silent)) return false;
    const open = openedAt(state, before);
    const href = open?.attrGet('href');
    if (!silent && typeof href === 'string' && open.markup === 'autolink') {
      record(state, { start, end: state.pos, href, bare: state.src.slice(start + 1, state.pos - 1) });
    }
    return true;
  });

  wrapInline(md, 'linkify', (state, silent, original) => {
    const colon = state.pos;
    const protoMin = colon - Math.min(10, state.pending.length, colon);
    const before = state.tokens.length;
    if (!original(state, silent)) return false;
    let start = colon;
    while (start > protoMin && /[a-z0-9.+-]/i.test(state.src[start - 1] ?? '')) start -= 1;
    const href = openedAt(state, before)?.attrGet('href');
    if (!silent && typeof href === 'string') {
      record(state, { start, end: state.pos, href, bare: state.src.slice(start, state.pos) });
    }
    return true;
  });

  wrapInline(md, 'wiki_link', (state, silent, original) => {
    const start = state.pos;
    const before = state.tokens.length;
    if (!original(state, silent)) return false;
    const open = openedAt(state, before);
    const text = state.tokens[state.tokens.indexOf(open) + 1];
    if (!silent && open !== undefined && text?.type === 'text') {
      record(state, { start, end: state.pos, href: open.attrGet('href'), bare: text.content, wiki: true });
    }
    return true;
  });

  wrapReference(md);
}

/** The size at the end of a description as it is written, where `\|` starts none. */
function sizeIn(label) {
  const size = PICTURE_SIZE.exec(label);
  if (size === null) return undefined;
  const [backslashes] = /\\*$/.exec(label.slice(0, size.index));
  return backslashes.length % 2 === 0 ? size[0] : undefined;
}

function wrapInline(md, name, wrapped) {
  const original = md.inline.ruler.__rules__.find((rule) => rule.name === name)?.fn;
  if (original === undefined) throw new Error(`markdown-it has no inline rule ${name}`);
  md.inline.ruler.at(name, (state, silent) => wrapped(state, silent, original));
}

/** A reference definition leaves no token, so its destination is taken as the rule succeeds. */
function wrapReference(md) {
  const original = md.block.ruler.__rules__.find((rule) => rule.name === 'reference')?.fn;
  md.block.ruler.at('reference', (state, startLine, endLine, silent) => {
    if (!original(state, startLine, endLine, silent)) return false;
    if (silent) return true;

    const src = state.src;
    const max = state.bMarks[state.line] ?? src.length;
    let pos = state.bMarks[startLine] + state.tShift[startLine] + 1;
    while (pos < max && src[pos] !== ']') pos += src[pos] === '\\' ? 2 : 1;
    if (src[pos + 1] !== ':') return true;
    pos += 2;
    while (pos < max && /\s/.test(src[pos] ?? '')) pos += 1;

    const parsed = md.helpers.parseLinkDestination(src, pos, max);
    if (!parsed.ok || parsed.pos <= pos) return true;
    const href = md.normalizeLink(parsed.str);
    if (md.validateLink(href)) state.env.found.push({ start: pos, end: parsed.pos, href });
    return true;
  });
}

/** Every `href`, `src` and `srcset` URL in a piece of HTML passed through `resolve`. */
export function rewriteHtmlUrls(html, resolve) {
  return html
    .replace(/\b(href|src)\s*=\s*(["'])(.*?)\2/gi, (whole, name, quote, value) => {
      return `${name}=${quote}${resolve(value) ?? value}${quote}`;
    })
    .replace(/\bsrcset\s*=\s*(["'])(.*?)\1/gi, (whole, quote, value) => {
      const candidates = value.split(',').map((candidate) => {
        const [url, ...descriptor] = candidate.trim().split(/\s+/);
        return [resolve(url) ?? url, ...descriptor].join(' ');
      });
      return `srcset=${quote}${candidates.join(', ')}${quote}`;
    });
}

/**
 * Text that reads literally wherever Markdown puts it: on one line, with the
 * characters that would open emphasis, code, a link or raw HTML escaped, and a
 * line start that would open a block escaped too.
 */
export function escapeMarkdown(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>~|]/g, (character) => `\\${character}`)
    .replace(/^[#+-]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2');
}

export function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export function htmlToText(html) {
  return oneLine(decodeEntities(html.replace(/<[^>]*>/g, ' ')));
}

/** WordPress's excerpt length, which the CMS's feeds use. */
const EXCERPT_WORDS = 55;

/** The first paragraph of some HTML as plain text, cut where WordPress cuts an excerpt. */
export function excerptFromHtml(html) {
  const paragraph = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? html;
  const text = oneLine(decodeEntities(paragraph.replace(/<[^>]*>/g, '')));
  const words = text === '' ? [] : text.split(' ');
  return words.length <= EXCERPT_WORDS ? text : `${words.slice(0, EXCERPT_WORDS).join(' ')} …`;
}

/** The first ten words, which is how the CMS names an untitled post. */
export function firstWords(text, count = 10) {
  const words = oneLine(text).split(' ');
  return words.length <= count ? words.join(' ') : `${words.slice(0, count).join(' ')} …`;
}

/** Sanitised comment HTML as Markdown: links and paragraph breaks kept, other tags dropped. */
export function commentMarkdown(html) {
  const out = [];
  let href;
  for (const part of html.split(/(<[^>]*>)/)) {
    const tag = /^<(\/?)([a-z0-9]+)([^>]*)>$/i.exec(part);
    if (tag === null) {
      out.push(escapeInline(decodeEntities(part)));
      continue;
    }
    const [, closing, name] = tag;
    if (name.toLowerCase() === 'a') {
      if (closing === '') href = /href\s*=\s*"([^"]*)"/i.exec(tag[3])?.[1];
      if (href !== undefined) out.push(closing === '' ? '[' : `](${markdownDestination(decodeEntities(href))})`);
      if (closing !== '') href = undefined;
    } else if (closing !== '' && /^(p|blockquote|li|pre)$/i.test(name)) out.push('\n\n');
    else if (/^br$/i.test(name)) out.push('\n');
  }
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

function escapeInline(text) {
  return text.replace(/[\\`*_[\]<>~|]/g, (character) => `\\${character}`);
}
