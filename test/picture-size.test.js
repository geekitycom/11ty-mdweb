import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMarkdown } from '../lib/markdown.js';

const { renderer, rewriteLinks } = createMarkdown({ slugify: (text) => text, wikiBase: 'wiki' });
const html = (markdown) => renderer.render(markdown).trim();
const markdown = (body) => rewriteLinks(body, () => undefined);

test('a number at the end of a description is the width of the picture', () => {
  assert.equal(html('![A kite|300](/kite.jpg)'), '<p><img src="/kite.jpg" alt="A kite" width="300"></p>');
  assert.equal(html('![|300](/kite.jpg)'), '<p><img src="/kite.jpg" alt="" width="300"></p>');
  assert.equal(
    html('[![A kite|300](/kite.jpg)](/kites/)'),
    '<p><a href="/kites/"><img src="/kite.jpg" alt="A kite" width="300"></a></p>',
  );
});

test('two numbers are the width and the height, in that shape on a narrow screen too', () => {
  assert.equal(
    html('![A kite|300x200](/kite.jpg)'),
    '<p><img src="/kite.jpg" alt="A kite" width="300" height="200" style="aspect-ratio:300/200"></p>',
  );
});

test('a description that only looks like it has a size stays whole', () => {
  for (const words of ['A kite 300', 'A kite|0', 'A kite|300px', '300|A kite', 'A kite|12345']) {
    assert.equal(html(`![${words}](/kite.jpg)`), `<p><img src="/kite.jpg" alt="${words}"></p>`);
    assert.equal(markdown(`![${words}](/kite.jpg)`), `![${words}](/kite.jpg)`);
  }
  assert.equal(html('![A kite\\|300](/kite.jpg)'), '<p><img src="/kite.jpg" alt="A kite|300"></p>');
  assert.equal(markdown('![A kite\\|300](/kite.jpg)'), '![A kite\\|300](/kite.jpg)');
});

test('the Markdown version has the description without the size', () => {
  assert.equal(
    markdown('> Look: ![A kite|300](/kite.jpg) and ![Two|30x20](/two.jpg "Kites")\n'),
    '> Look: ![A kite](/kite.jpg) and ![Two](/two.jpg "Kites")\n',
  );
  assert.equal(markdown('`![A kite|300](/kite.jpg)`'), '`![A kite|300](/kite.jpg)`');
});

test('a feed gets the address made absolute and the size taken out together', () => {
  const absolute = (href) => `https://example.com${href}`;
  assert.equal(
    rewriteLinks('![A kite|300](/kite.jpg)', absolute, { rewriteImages: true }),
    '![A kite](https://example.com/kite.jpg)',
  );
});

test('a picture with a reference keeps its reference', () => {
  const named = '![A kite|300][kite]\n\n[kite]: /kite.jpg';
  assert.equal(html(named), '<p><img src="/kite.jpg" alt="A kite" width="300"></p>');
  assert.equal(markdown(named), '![A kite][kite]\n\n[kite]: /kite.jpg');
  const short = '![A kite|300]\n\n[A kite|300]: /kite.jpg';
  assert.equal(markdown(short), short);
});

test('a description keeps its escaped characters and entities', () => {
  assert.equal(html('![snake\\_case &amp; co](/kite.jpg)'), '<p><img src="/kite.jpg" alt="snake_case &amp; co"></p>');
});
