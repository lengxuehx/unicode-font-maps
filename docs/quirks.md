# Quirks and compatibility notes

Unicode styled text is made of ordinary characters that happen to look bold, italic, script and so on. They are not a font, and a few properties follow from that. Everything below comes from the Unicode Standard and its character data, from a published screen reader test, or from behaviour you can reproduce with the snippets shown.

## Reserved holes and Letterlike Symbols

The Mathematical Alphanumeric Symbols block (U+1D400 to U+1D7FF) leaves some positions unassigned because those letters already existed in the Letterlike Symbols block (U+2100 to U+214F). A converter that just adds an offset lands on an unassigned code point for these letters, which usually shows up as a missing-glyph box.

This package fills each hole with the existing character:

| Style | Letter | Code point | Unicode name |
| --- | --- | --- | --- |
| italic | h | U+210E | PLANCK CONSTANT |
| script | B | U+212C | SCRIPT CAPITAL B |
| script | E | U+2130 | SCRIPT CAPITAL E |
| script | F | U+2131 | SCRIPT CAPITAL F |
| script | H | U+210B | SCRIPT CAPITAL H |
| script | I | U+2110 | SCRIPT CAPITAL I |
| script | L | U+2112 | SCRIPT CAPITAL L |
| script | M | U+2133 | SCRIPT CAPITAL M |
| script | R | U+211B | SCRIPT CAPITAL R |
| script | e | U+212F | SCRIPT SMALL E |
| script | g | U+210A | SCRIPT SMALL G |
| script | o | U+2134 | SCRIPT SMALL O |
| fraktur | C | U+212D | BLACK-LETTER CAPITAL C |
| fraktur | H | U+210C | BLACK-LETTER CAPITAL H |
| fraktur | I | U+2111 | BLACK-LETTER CAPITAL I |
| fraktur | R | U+211C | BLACK-LETTER CAPITAL R |
| fraktur | Z | U+2128 | BLACK-LETTER CAPITAL Z |
| double-struck | C | U+2102 | DOUBLE-STRUCK CAPITAL C |
| double-struck | H | U+210D | DOUBLE-STRUCK CAPITAL H |
| double-struck | N | U+2115 | DOUBLE-STRUCK CAPITAL N |
| double-struck | P | U+2119 | DOUBLE-STRUCK CAPITAL P |
| double-struck | Q | U+211A | DOUBLE-STRUCK CAPITAL Q |
| double-struck | R | U+211D | DOUBLE-STRUCK CAPITAL R |
| double-struck | Z | U+2124 | DOUBLE-STRUCK CAPITAL Z |

U+210E is named PLANCK CONSTANT for historical reasons. The Unicode name list notes that it is "simply a mathematical italic h".

`scripts/generate-maps.py` checks every output code point with Python's `unicodedata.name()` and stops if any of them is unassigned. It also stops if two different letters map to the same character, apart from the deliberate case folding in the squared styles.

## Characters that sit in the BMP

Most styled letters are above U+FFFF, but the substitutes in the table above are in the Basic Multilingual Plane. So are all circled letters and digits (U+2460 to U+24EA) and all fullwidth letters and digits (U+FF10 to U+FF5A). This matters for character counts, see below.

## Character counts

JavaScript strings are UTF-16, so a character above U+FFFF takes two code units and `.length` counts it twice.

```js
import { convert } from 'unicode-font-maps';

'hello'.length;                  // 5
convert('hello', 'bold').length;  // 10
[...convert('hello', 'bold')].length; // 5

convert('hello', 'italic').length; // 9, because ℎ (U+210E) is one code unit
convert('hello', 'circled').length; // 5, circled letters are in the BMP
```

In UTF-8, ASCII letters take 1 byte, BMP styled characters take 3 bytes, and characters above U+FFFF take 4 bytes. Any limit counted in UTF-16 units, UTF-8 bytes or graphemes will treat styled text differently from plain text, so measure the converted string with the same counting method the target uses.

To count visible characters, iterate by code point (`[...text].length`) or use `Intl.Segmenter`.

## Accents and other unmapped characters

Only plain A to Z, a to z, and digits (in styles that have styled digits) are converted. Precomposed accented letters such as é, ñ and ø are separate characters and pass through unchanged, as do emoji, punctuation and non-Latin scripts.

If the input is decomposed (NFD), an accented letter is an ASCII base letter followed by a combining mark. The base letter is converted and the mark stays attached:

```js
convert('e\u0301', 'bold');                  // '𝐞' + combining acute
convert('e\u0301'.normalize('NFC'), 'bold'); // 'é'
```

Normalize to NFC first if you want decomposed accents left alone.

## Case in squared styles

Unicode has squared capitals (U+1F130 to U+1F149) and negative squared capitals (U+1F170 to U+1F189), but no squared lowercase letters. Both `squared` and `negativeSquared` map a to z to the squared capitals, so `toPlain()` returns uppercase letters for them and the original case is lost.

## Styles without digits

Italic, bold italic, script, bold script, fraktur, bold fraktur, sans italic, sans bold italic, squared and negative squared have no styled digits, so digits pass through unchanged in those styles.

## Search and indexing

Styled characters are different code points from the plain letters, so a plain query does not match styled text in an exact or substring search:

```js
convert('hello', 'bold').includes('hello'); // false
```

Compatibility normalization (NFKC or NFKD) maps the mathematical, letterlike, circled, squared and fullwidth characters back to plain ASCII. Every style in this package except `negativeSquared` round-trips through `'NFKC'`. Negative squared letters have no compatibility decomposition, so `toPlain()` is the reliable way to get plain text back for all styles.

```js
import { convert, toPlain } from 'unicode-font-maps';

convert('hello', 'bold').normalize('NFKC');           // 'hello'
convert('hello', 'negativeSquared').normalize('NFKC'); // unchanged
toPlain(convert('hello', 'negativeSquared'));          // 'HELLO'
```

Sorting, spell checking and search indexing can behave the same way, depending on whether the tool normalizes text first.

## Screen readers and accessibility

Screen readers do not all handle these characters the same way. In a 2025 test of "fake bold or italic" social media text, Adrian Roselli found that JAWS 2025 announced each styled letter individually, including its case and style, NVDA, VoiceOver and Narrator did not announce the styled text, and TalkBack read it as regular text. Source: [Don't Use Fake Bold or Italic in Social Media](https://adrianroselli.com/2025/03/dont-use-fake-bold-or-italic-in-social-m).

So don't use styled characters for important information such as names, instructions, warnings or links. Keep a plain-text version available, and use real formatting where the platform supports it.

## Sources

- Unicode Standard, Mathematical Alphanumeric Symbols chart: https://www.unicode.org/Public/UCD/latest/charts/PDF/U1D400.pdf
- Unicode Standard, Letterlike Symbols chart: https://www.unicode.org/Public/UCD/latest/charts/PDF/U2100.pdf
- Unicode Technical Report #25, Unicode Support for Mathematics: https://www.unicode.org/reports/tr25/
- Unicode Standard Annex #15, Unicode Normalization Forms: https://www.unicode.org/reports/tr15/
- Unicode names list: https://www.unicode.org/Public/UCD/latest/ucd/NamesList.txt
- Adrian Roselli, Don't Use Fake Bold or Italic in Social Media (March 2025): https://adrianroselli.com/2025/03/dont-use-fake-bold-or-italic-in-social-m
