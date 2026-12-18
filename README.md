# unicode-font-maps

Maps and helper functions for Unicode "styled" text: 𝐛𝐨𝐥𝐝, 𝘪𝘵𝘢𝘭𝘪𝘤, 𝒸𝓊𝓇𝓈𝒾𝓋𝑒, 𝔣𝔯𝔞𝔨𝔱𝔲𝔯, 𝕕𝕠𝕦𝕓𝕝𝕖-𝕤𝕥𝕣𝕦𝕔𝕜, circled letters and a few more. These styles are not fonts. Each styled letter is a different Unicode character, mostly from the Mathematical Alphanumeric Symbols block, which is why the result can be copied and pasted into places that have no formatting options.

The package has no runtime dependencies and ships ESM, CommonJS, TypeScript types, and a stdio MCP server.

## Install

```bash
npm install unicode-font-maps
```

## Usage

```js
import { convert, toPlain, styles, getMap } from 'unicode-font-maps';

convert('Hello World', 'bold');    // 𝐇𝐞𝐥𝐥𝐨 𝐖𝐨𝐫𝐥𝐝
convert('Hello World', 'script');  // ℋℯ𝓁𝓁ℴ 𝒲ℴ𝓇𝓁𝒹
convert('Room 12', 'monospace');   // 𝚁𝚘𝚘𝚖 𝟷𝟸

toPlain('ℋℯ𝓁𝓁ℴ 𝒲ℴ𝓇𝓁𝒹');           // Hello World

styles;          // ['bold', 'italic', 'boldItalic', ...]
getMap('italic'); // { A: '𝐴', B: '𝐵', ..., h: 'ℎ', ... }
```

CommonJS works the same way:

```js
const { convert } = require('unicode-font-maps');
```

Only plain A to Z, a to z and, where the style has them, digits are converted. Accented letters, emoji, punctuation and other scripts stay as they are:

```js
convert('Café 😀!', 'bold'); // 𝐂𝐚𝐟é 😀!
```

Text that is already styled can be restyled directly, because `convert()` maps it back to plain letters first:

```js
convert('𝐇𝐞𝐥𝐥𝐨', 'fraktur'); // ℌ𝔢𝔩𝔩𝔬
```

## MCP Server

The same package is a [Model Context Protocol](https://modelcontextprotocol.io) server. It still has no runtime dependencies. Cursor, Claude Desktop, Claude Code and Codex start it with npx and talk JSON-RPC over stdio. Logs go to stderr. stdout is only protocol messages.

```bash
npx -y unicode-font-maps
```

Cursor and Claude Desktop use an `mcpServers` entry. Claude Code takes the same shape.

```json
{
  "mcpServers": {
    "unicode-font-maps": {
      "command": "npx",
      "args": ["-y", "unicode-font-maps"]
    }
  }
}
```

Codex (`config.toml`):

```toml
[mcp_servers.unicode-font-maps]
command = "npx"
args = ["-y", "unicode-font-maps"]
```

| Tool | What it does |
| --- | --- |
| `list_styles` | Lists each style id, display name, category, Unicode block, character coverage count and supported ranges. |
| `convert_text` | Converts text to one style (`style`), several (`styles`), or every style (`all: true`), and reports what was mapped or left unchanged. |
| `normalize_text` | Maps styled characters back to plain ASCII. |
| `strip_unicode_styles` | Alias of `normalize_text`. |
| `analyze_styled_text` | Counts styled code points, names the styles and blocks, returns the plain equivalent, and adds a screen-reader note. |
| `inspect_accessibility` | Alias of `analyze_styled_text`. |

`convert_text` example arguments: `{ "text": "Hello", "style": "bold" }`.

Styled letters paste easily and read poorly. The accessibility tools cite FontQuill's [Unicode styled text statistics](https://fontquill.com/data/unicode-styled-text-statistics). The same styles can be tried in the browser at [fontquill.com](https://fontquill.com/). Author: Miro.

The Official MCP Registry name is `io.github.lengxuehx/unicode-font-maps`.

## API

| Function | What it does |
| --- | --- |
| `convert(text, style)` | Converts plain letters (and digits, where available) to `style`. Throws `RangeError` for an unknown style. |
| `toPlain(text)` | Maps styled characters from any supported style back to ASCII. Squared characters come back as uppercase letters. |
| `getMap(style)` | Returns a copy of the style's character map as a plain object. |
| `getStyleLabel(style)` | Returns a readable label, such as `"Script (cursive)"`. |
| `detectStyle(text)` | Returns the style most of the styled characters belong to, or `null`. |
| `isStyle(value)` | Type guard for style ids. |
| `styles` | Array of all style ids. |
| `unicodeVersion` | Unicode version of the data used to generate the maps. |

The raw maps are also available as JSON:

```js
import maps from 'unicode-font-maps/maps.json' with { type: 'json' };
```

## Styles

| Style id | Name | "Hello World" | Digits |
| --- | --- | --- | --- |
| `bold` | Bold | 𝐇𝐞𝐥𝐥𝐨 𝐖𝐨𝐫𝐥𝐝 | 𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗 |
| `italic` | [Italic](https://fontquill.com/italic-text-generator) | 𝐻𝑒𝑙𝑙𝑜 𝑊𝑜𝑟𝑙𝑑 | 0123456789 |
| `boldItalic` | Bold italic | 𝑯𝒆𝒍𝒍𝒐 𝑾𝒐𝒓𝒍𝒅 | 0123456789 |
| `script` | [Script (cursive)](https://fontquill.com/cursive-text-generator) | ℋℯ𝓁𝓁ℴ 𝒲ℴ𝓇𝓁𝒹 | 0123456789 |
| `boldScript` | Bold script | 𝓗𝓮𝓵𝓵𝓸 𝓦𝓸𝓻𝓵𝓭 | 0123456789 |
| `fraktur` | Fraktur | ℌ𝔢𝔩𝔩𝔬 𝔚𝔬𝔯𝔩𝔡 | 0123456789 |
| `boldFraktur` | Bold fraktur | 𝕳𝖊𝖑𝖑𝖔 𝖂𝖔𝖗𝖑𝖉 | 0123456789 |
| `doubleStruck` | Double-struck | ℍ𝕖𝕝𝕝𝕠 𝕎𝕠𝕣𝕝𝕕 | 𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡 |
| `sans` | Sans-serif | 𝖧𝖾𝗅𝗅𝗈 𝖶𝗈𝗋𝗅𝖽 | 𝟢𝟣𝟤𝟥𝟦𝟧𝟨𝟩𝟪𝟫 |
| `sansBold` | Sans-serif bold | 𝗛𝗲𝗹𝗹𝗼 𝗪𝗼𝗿𝗹𝗱 | 𝟬𝟭𝟮𝟯𝟰𝟱𝟲𝟳𝟴𝟵 |
| `sansItalic` | Sans-serif italic | 𝘏𝘦𝘭𝘭𝘰 𝘞𝘰𝘳𝘭𝘥 | 0123456789 |
| `sansBoldItalic` | Sans-serif bold italic | 𝙃𝙚𝙡𝙡𝙤 𝙒𝙤𝙧𝙡𝙙 | 0123456789 |
| `monospace` | Monospace | 𝙷𝚎𝚕𝚕𝚘 𝚆𝚘𝚛𝚕𝚍 | 𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿 |
| `circled` | Circled | Ⓗⓔⓛⓛⓞ Ⓦⓞⓡⓛⓓ | ⓪①②③④⑤⑥⑦⑧⑨ |
| `squared` | Squared | 🄷🄴🄻🄻🄾 🅆🄾🅁🄻🄳 | 0123456789 |
| `negativeSquared` | Negative squared | 🅷🅴🅻🅻🅾 🆆🅾🆁🅻🅳 | 0123456789 |
| `fullwidth` | Fullwidth | Ｈｅｌｌｏ Ｗｏｒｌｄ | ０１２３４５６７８９ |

Where the digits column shows plain digits, that style has no styled digits and they pass through unchanged. The squared styles have capitals only, so lowercase input comes out as squared capitals.

Try it in the browser: [fontquill.com](https://fontquill.com/) shows these styles side by side with a copy button.

## Quirks

A few things tend to surprise people the first time they use styled Unicode text:

- Some letters in the math blocks were never assigned, because they already existed in Letterlike Symbols. Italic h is U+210E (ℎ), and script, fraktur and double-struck have their own lists. This package uses those characters, so no letter turns into a missing-glyph box.
- Most styled letters are outside the Basic Multilingual Plane and take two UTF-16 code units, so JavaScript's `"𝐇𝐞𝐥𝐥𝐨".length` is 10. Count with `[...text].length` if you need visible characters.
- A plain-text search won't match styled text, because the code points are different.
- The squared styles lose the difference between upper and lower case.

[docs/quirks.md](docs/quirks.md) has the full hole table, code samples and sources.

## Discord and other chat apps

Discord, Instagram bios and similar text fields don't let you format text, so styled Unicode characters are a common way to get bold or cursive-looking names there. The [Discord fonts page](https://fontquill.com/discord-fonts) shows previews for names and bios.

## Accessibility

Screen readers treat these characters inconsistently. In [a 2025 test by Adrian Roselli](https://adrianroselli.com/2025/03/dont-use-fake-bold-or-italic-in-social-m), JAWS read styled letters one by one with their style, while NVDA, VoiceOver and Narrator skipped them. Avoid styled text for anything people need to read, such as names, instructions or warnings.

## Development

```bash
npm install
npm run build
npm test    # builds, then runs the library tests and the MCP stdio handshake
python3 scripts/generate-maps.py   # regenerates data/maps.json and checks every code point
```

## License

MIT © 2026 Miro
