import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { colorThemeOf } from '../lib/style.js';
import { contrast, parseTheme, TOKENS } from './theme-colors.js';

// Forward slashes on every platform, so the theme-directory prefix check holds on Windows too.
const { join, relative } = posix;
const ROOT = fileURLToPath(new URL('..', import.meta.url)).replaceAll(sep, '/');
const THEMES = join(ROOT, 'assets/themes');
const themeFiles = readdirSync(THEMES).filter((name) => name.endsWith('.css'));

function filesIn(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

/** The colors of the mode toggle as base.njk sets them, unpressed and pressed. */
function toggleColors() {
  const classes = readFileSync(join(ROOT, '_includes/base.njk'), 'utf8').match(/class="(mode-toggle [^"]*)"/)[1].split(' ');
  const token = (prefix, utility) =>
    classes.map((name) => name.match(new RegExp(`^${prefix}${utility}-(\\w+)$`))?.[1]).find((name) => TOKENS.includes(name));
  return [
    { state: 'unpressed', text: token('', 'text'), background: token('', 'bg') },
    { state: 'pressed', text: token('aria-pressed:', 'text'), background: token('aria-pressed:', 'bg') },
  ];
}

test('the toggle button uses theme tokens for its text and background in both states', () => {
  for (const { state, text, background } of toggleColors()) {
    assert.ok(text && background, `the ${state} toggle has no token text and background color`);
  }
});

for (const file of themeFiles) {
  test(`the ${file.slice(0, -4)} theme meets WCAG 2.2 AA contrast in light and dark`, () => {
    const theme = parseTheme(readFileSync(join(THEMES, file), 'utf8'));
    const pairs = [
      ...['fg', 'muted', 'accent'].flatMap((text) => [
        [text, 'bg', 4.5],
        [text, 'surface', 4.5],
      ]),
      ['border', 'bg', 3],
      ['focus', 'bg', 3],
      ...toggleColors().map(({ text, background }) => [text, background, 4.5]),
    ];
    for (const mode of ['light', 'dark']) {
      for (const [foreground, background, minimum] of pairs) {
        const ratio = contrast(theme[mode][foreground], theme[mode][background]);
        assert.ok(
          ratio >= minimum,
          `${file} ${mode}: --${foreground} ${theme[mode][foreground]} on --${background} ${theme[mode][background]} is ${ratio.toFixed(2)}:1, under ${minimum}:1`,
        );
      }
    }
  });
}

const PALETTE = new RegExp(
  String.raw`(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[xytrbls])?|ring|ring-offset|outline|fill|stroke|decoration|divide|placeholder|caret|accent|shadow|inset-shadow|from|via|to)-` +
    String.raw`(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-\d{2,3}|black|white)(?![\w-])`,
);
const LITERAL = /#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const NAMED = /:\s*[^;{}]*(?<![\w-])(?:black|white|red|green|blue|gray|grey|silver|yellow|orange|purple|navy|maroon)(?![\w-])/i;

test('templates and styles outside the theme files use theme tokens, not palette colors or color literals', () => {
  const sources = [...filesIn(join(ROOT, '_includes')), ...filesIn(join(ROOT, 'assets'))].filter(
    (path) => !path.startsWith(`${THEMES}/`) && /\.(njk|css|js)$/.test(path),
  );
  assert.ok(sources.length > 5);
  for (const path of sources) {
    const text = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    text.split('\n').forEach((line, index) => {
      const where = `${relative(ROOT, path)}:${index + 1}`;
      assert.doesNotMatch(line, PALETTE, `${where} uses a Tailwind palette color; use a theme token`);
      assert.doesNotMatch(line, LITERAL, `${where} has a color literal; use a theme token`);
      if (path.endsWith('.css')) assert.doesNotMatch(line, NAMED, `${where} has a named color; use a theme token`);
    });
  }
});

test('an unknown colorTheme falls back to mono with a warning', () => {
  const available = ['mono', 'paper'];
  assert.deepEqual(colorThemeOf('', available), { name: 'mono' });
  assert.deepEqual(colorThemeOf('paper', available), { name: 'paper' });
  const fallback = colorThemeOf('../secret', available);
  assert.equal(fallback.name, 'mono');
  assert.match(fallback.warning, /colorTheme "\.\.\/secret" is not one of mono, paper/);
});

test('the built stylesheet carries the selected theme in both modes and only token colors', () => {
  const css = readFileSync(join(ROOT, '_site/assets/style.css'), 'utf8');
  assert.match(css, /:root\{--bg:/);
  assert.match(css, /\[data-mode=dark\]/);
  assert.match(css, /prefers-color-scheme:dark/);
  assert.match(css, /\.bg-bg\{background-color:var\(--bg\)\}/);
  assert.doesNotMatch(css, /--color-(?:gray|red|blue|slate)-/);
});
