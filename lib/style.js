import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';

const SOURCE = resolve('assets/style.css');
const THEMES = resolve('assets/themes');

export const DEFAULT_COLOR_THEME = 'mono';

/** The themes in `assets/themes/`, by file name. */
export function colorThemes() {
  return readdirSync(THEMES)
    .filter((name) => name.endsWith('.css'))
    .map((name) => name.slice(0, -'.css'.length))
    .sort();
}

/** The theme `site.json` asks for, or the default with a warning when there is no such file. */
export function colorThemeOf(requested, available) {
  if (requested === '' || available.includes(requested)) return { name: requested || DEFAULT_COLOR_THEME };
  return {
    name: DEFAULT_COLOR_THEME,
    warning: `colorTheme "${requested}" is not one of ${available.join(', ')}; using ${DEFAULT_COLOR_THEME}.`,
  };
}

/** `assets/style.css` with the theme's tokens, compiled by Tailwind against `_includes/`. */
export async function compileStyle(theme) {
  const css = `@import "./themes/${theme}.css";\n${readFileSync(SOURCE, 'utf8')}`;
  const result = await postcss([tailwindcss({ optimize: { minify: true } })]).process(css, { from: SOURCE });
  return result.css;
}
