/**
 * unicode-font-maps
 *
 * Maps plain ASCII letters (and digits, where a style has them) to the
 * Unicode characters that look like styled versions of them: mathematical
 * bold, italic, script, fraktur, double-struck, circled and so on.
 */
import mapsData from '../data/maps.json';

/** Every style id this package knows, in the order they are listed. */
export const styles = [
  'bold',
  'italic',
  'boldItalic',
  'script',
  'boldScript',
  'fraktur',
  'boldFraktur',
  'doubleStruck',
  'sans',
  'sansBold',
  'sansItalic',
  'sansBoldItalic',
  'monospace',
  'circled',
  'squared',
  'negativeSquared',
  'fullwidth',
] as const;

export type Style = (typeof styles)[number];

interface StyleEntry {
  label: string;
  map: Record<string, string>;
}

const data = mapsData as { unicodeVersion: string; styles: Record<Style, StyleEntry> };

/** The Unicode version of the data used to generate the maps. */
export const unicodeVersion: string = data.unicodeVersion;

const styleSet: ReadonlySet<string> = new Set(styles);

/** True if `value` is a known style id. */
export function isStyle(value: string): value is Style {
  return styleSet.has(value);
}

const forward = new Map<Style, ReadonlyMap<string, string>>();
const reverse = new Map<string, string>();

for (const style of styles) {
  const m = new Map(Object.entries(data.styles[style].map));
  forward.set(style, m);
  for (const [plain, styled] of m) {
    // Squared styles map both "a" and "A" to the same character; keep the
    // uppercase letter, which is the one the glyph is named after.
    const existing = reverse.get(styled);
    if (existing === undefined || (existing === existing.toLowerCase() && plain !== plain.toLowerCase())) {
      reverse.set(styled, plain);
    }
  }
}

function assertStyle(style: string): asserts style is Style {
  if (!styleSet.has(style)) {
    throw new RangeError(`Unknown style "${style}". Known styles: ${styles.join(', ')}`);
  }
}

/**
 * Return the character map for a style as a plain object
 * (ASCII letter or digit -> styled character). The object is a copy.
 */
export function getMap(style: Style): Record<string, string> {
  assertStyle(style);
  return Object.fromEntries(forward.get(style)!);
}

/** Human-readable label for a style, e.g. "Script (cursive)". */
export function getStyleLabel(style: Style): string {
  assertStyle(style);
  return data.styles[style].label;
}

/**
 * Convert `text` to `style`. Characters with no mapping in that style
 * (accented letters, emoji, punctuation, spaces, and digits for styles
 * without styled digits) are left unchanged. Input is read by code point,
 * so surrogate pairs and emoji are never split.
 *
 * Text that is already styled is converted back to plain first, so
 * converting bold text to script gives script, not bold.
 */
export function convert(text: string, style: Style): string {
  assertStyle(style);
  const map = forward.get(style)!;
  let out = '';
  for (const ch of text) {
    const plain = reverse.get(ch) ?? ch;
    out += map.get(plain) ?? plain;
  }
  return out;
}

/**
 * Map every styled character from any supported style back to its ASCII
 * letter or digit. Other characters are left unchanged. Squared and
 * negative squared characters come back as uppercase letters, because
 * those styles have no lowercase forms.
 */
export function toPlain(text: string): string {
  let out = '';
  for (const ch of text) {
    out += reverse.get(ch) ?? ch;
  }
  return out;
}

/**
 * Detect which supported style a string appears to be written in, or
 * `null` if it contains no styled characters. If the string mixes styles,
 * the style with the most characters wins.
 */
export function detectStyle(text: string): Style | null {
  const counts = new Map<Style, number>();
  for (const ch of text) {
    const plain = reverse.get(ch);
    if (plain === undefined) continue;
    for (const style of styles) {
      if (forward.get(style)!.get(plain) === ch) {
        counts.set(style, (counts.get(style) ?? 0) + 1);
      }
    }
  }
  let best: Style | null = null;
  let bestCount = 0;
  for (const style of styles) {
    const c = counts.get(style) ?? 0;
    if (c > bestCount) {
      best = style;
      bestCount = c;
    }
  }
  return best;
}
