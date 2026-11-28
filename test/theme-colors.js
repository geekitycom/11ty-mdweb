/**
 * Reads a color theme file (`assets/themes/<name>.css`) the way a browser
 * would resolve it, and measures WCAG 2.2 contrast between its tokens.
 *
 * A theme file is one `:root` rule: the light values, then an
 * `@variant dark { … }` block that overrides some of them. A value is a hex
 * color or `var(--token)` naming another token in the same mode.
 */

export const TOKENS = ['bg', 'surface', 'fg', 'muted', 'accent', 'border', 'focus'];

export function parseTheme(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const dark = source.match(/@variant\s+dark\s*\{([^{}]*)\}/);
  if (dark === null) throw new Error('no @variant dark { … } block');
  const lightDeclarations = declarations(source.replace(dark[0], ''));
  const darkDeclarations = { ...lightDeclarations, ...declarations(dark[1]) };
  return { light: resolve(lightDeclarations), dark: resolve(darkDeclarations) };
}

function declarations(css) {
  return Object.fromEntries([...css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

function resolve(raw) {
  const value = (token, seen = []) => {
    if (seen.includes(token)) throw new Error(`--${token} refers to itself`);
    const text = raw[token];
    if (text === undefined) throw new Error(`--${token} is not defined`);
    const reference = text.match(/^var\(--([\w-]+)\)$/);
    if (reference) return value(reference[1], [...seen, token]);
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)) throw new Error(`--${token}: ${text} is not a hex color or var(--token)`);
    return text.toLowerCase();
  };
  return Object.fromEntries(TOKENS.map((token) => [token, value(token)]));
}

function luminance(hex) {
  const digits = hex.length === 4 ? [...hex.slice(1)].map((digit) => digit + digit) : hex.slice(1).match(/../g);
  const [r, g, b] = digits.map((pair) => {
    const channel = parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(foreground, background) {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
