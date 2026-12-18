/**
 * MCP 工具实现。只依赖本包自己的映射，不引入运行时依赖。
 * 样式覆盖范围、Unicode 区块和反向还原都从真实的 maps 数据推出来。
 */
import {
  convert,
  detectStyle,
  getMap,
  getStyleLabel,
  isStyle,
  styles,
  toPlain,
  unicodeVersion,
  type Style,
} from './index';

/** 无障碍统计页。工具说明和返回文案都指向这里。 */
export const STATS_URL = 'https://fontquill.com/data/unicode-styled-text-statistics';

export const TOOL_ORDER = [
  'list_styles',
  'convert_text',
  'normalize_text',
  'strip_unicode_styles',
  'analyze_styled_text',
  'inspect_accessibility',
] as const;

export type ToolName = (typeof TOOL_ORDER)[number];

export interface ToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

interface ToolDefinition {
  name: ToolName;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: true;
    openWorldHint: false;
  };
}

const SCHEMA = 'https://json-schema.org/draft/2020-12/schema';

const ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const styleIdSchema = {
  type: 'string',
  enum: [...styles],
  description: 'Style id from list_styles, for example "bold" or "script".',
};

function objectSchema(
  properties: Record<string, unknown>,
  required: string[],
): Record<string, unknown> {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

/** 工具对外的根 schema 标明 JSON Schema 版本。嵌套对象不再重复 $schema。 */
function rootSchema(
  properties: Record<string, unknown>,
  required: string[],
): Record<string, unknown> {
  return { $schema: SCHEMA, ...objectSchema(properties, required) };
}

const textProperty = {
  type: 'string',
  description: 'Input text. Styled letters are read by code point and are never split.',
};

const styleHitSchema = objectSchema(
  {
    id: { type: 'string' },
    name: { type: 'string' },
    category: { type: 'string', enum: ['mathematical', 'enclosed', 'fullwidth'] },
    block: { type: 'string' },
    blocks: { type: 'array', items: { type: 'string' } },
    count: { type: 'integer', minimum: 0 },
  },
  ['id', 'name', 'category', 'block', 'blocks', 'count'],
);

const styleInfoSchema = objectSchema(
  {
    id: { type: 'string' },
    name: { type: 'string' },
    category: { type: 'string', enum: ['mathematical', 'enclosed', 'fullwidth'] },
    block: { type: 'string' },
    blocks: { type: 'array', items: { type: 'string' } },
    characterCount: { type: 'integer', minimum: 0 },
    supportedRanges: { type: 'array', items: { type: 'string' } },
    hasDigits: { type: 'boolean' },
    caseFolding: { type: 'boolean' },
  },
  ['id', 'name', 'category', 'block', 'blocks', 'characterCount', 'supportedRanges', 'hasDigits', 'caseFolding'],
);

const conversionSchema = objectSchema(
  {
    style: { type: 'string' },
    name: { type: 'string' },
    text: { type: 'string' },
    totalCodePoints: { type: 'integer', minimum: 0 },
    mappedCodePoints: { type: 'integer', minimum: 0 },
    passthroughCodePoints: { type: 'integer', minimum: 0 },
    restyledCodePoints: { type: 'integer', minimum: 0 },
    notes: { type: 'array', items: { type: 'string' } },
  },
  [
    'style',
    'name',
    'text',
    'totalCodePoints',
    'mappedCodePoints',
    'passthroughCodePoints',
    'restyledCodePoints',
    'notes',
  ],
);

const listStylesOutput = rootSchema(
  {
    unicodeVersion: { type: 'string' },
    styles: { type: 'array', items: styleInfoSchema },
  },
  ['unicodeVersion', 'styles'],
);

const convertOutput = rootSchema(
  {
    input: { type: 'string' },
    results: { type: 'array', items: conversionSchema },
  },
  ['input', 'results'],
);

const normalizeOutput = rootSchema(
  {
    text: { type: 'string' },
    plain: { type: 'string' },
    changed: { type: 'boolean' },
    styledCodePointCount: { type: 'integer', minimum: 0 },
    totalCodePoints: { type: 'integer', minimum: 0 },
    styles: { type: 'array', items: { type: 'string' } },
    caseFolded: { type: 'boolean' },
    notes: { type: 'array', items: { type: 'string' } },
  },
  ['text', 'plain', 'changed', 'styledCodePointCount', 'totalCodePoints', 'styles', 'caseFolded', 'notes'],
);

const analyzeOutput = rootSchema(
  {
    text: { type: 'string' },
    plain: { type: 'string' },
    totalCodePoints: { type: 'integer', minimum: 0 },
    styledCodePointCount: { type: 'integer', minimum: 0 },
    styles: { type: 'array', items: styleHitSchema },
    blocks: { type: 'array', items: { type: 'string' } },
    dominantStyle: { type: ['string', 'null'] },
    caseFolded: { type: 'boolean' },
    screenReaderNote: { type: 'string' },
  },
  [
    'text',
    'plain',
    'totalCodePoints',
    'styledCodePointCount',
    'styles',
    'blocks',
    'dominantStyle',
    'caseFolded',
    'screenReaderNote',
  ],
);

const DEFINITIONS: ToolDefinition[] = [
  {
    name: 'list_styles',
    title: 'List Unicode font styles',
    description:
      'List every Unicode font style this server can convert to. Each entry includes the style id, display name, category, Unicode block, character coverage count, and supported ranges (A-Z, a-z, 0-9).',
    inputSchema: rootSchema({}, []),
    outputSchema: listStylesOutput,
    annotations: ANNOTATIONS,
  },
  {
    name: 'convert_text',
    title: 'Convert text to a Unicode style',
    description:
      'Convert text into Unicode styled letters. Pass style for one style, styles for several, or all:true for every style. Characters with no glyph (accents, emoji, punctuation, and digits when the style has none) stay unchanged. Text that is already styled is converted from its plain letters first.',
    inputSchema: rootSchema(
      {
        text: textProperty,
        style: styleIdSchema,
        styles: {
          type: 'array',
          items: styleIdSchema,
          description: 'Convert the same text to each of these styles.',
        },
        all: {
          type: 'boolean',
          description: 'When true, convert to every supported style. style and styles are still validated if present.',
        },
      },
      ['text'],
    ),
    outputSchema: convertOutput,
    annotations: ANNOTATIONS,
  },
  {
    name: 'normalize_text',
    title: 'Normalize styled text to plain ASCII',
    description:
      'Map Unicode styled letters and digits back to plain ASCII for search and accessibility. Squared styles return uppercase letters. Equivalent to strip_unicode_styles.',
    inputSchema: rootSchema({ text: textProperty }, ['text']),
    outputSchema: normalizeOutput,
    annotations: ANNOTATIONS,
  },
  {
    name: 'strip_unicode_styles',
    title: 'Strip Unicode font styles',
    description:
      'Strip Unicode font styles and return plain ASCII letters and digits. Alias of normalize_text. Squared styles return uppercase letters.',
    inputSchema: rootSchema({ text: textProperty }, ['text']),
    outputSchema: normalizeOutput,
    annotations: ANNOTATIONS,
  },
  {
    name: 'analyze_styled_text',
    title: 'Analyze styled Unicode text',
    description:
      `Inspect text for styled Unicode alphanumeric characters. Reports how many styled code points there are, which styles and Unicode blocks appear, the plain ASCII equivalent, and a screen-reader note. Statistics: ${STATS_URL}`,
    inputSchema: rootSchema({ text: textProperty }, ['text']),
    outputSchema: analyzeOutput,
    annotations: ANNOTATIONS,
  },
  {
    name: 'inspect_accessibility',
    title: 'Inspect styled text accessibility',
    description:
      `Inspect styled Unicode text for screen-reader accessibility. Alias of analyze_styled_text. The note cites ${STATS_URL}.`,
    inputSchema: rootSchema({ text: textProperty }, ['text']),
    outputSchema: analyzeOutput,
    annotations: ANNOTATIONS,
  },
];

const HANDLERS: Record<ToolName, (args: Record<string, unknown>) => ToolCallResult> = {
  list_styles: () => succeed(listStyles()),
  convert_text: (args) => convertText(args),
  normalize_text: (args) => normalizeText(args),
  strip_unicode_styles: (args) => normalizeText(args),
  analyze_styled_text: (args) => analyzeText(args),
  inspect_accessibility: (args) => analyzeText(args),
};

/** 每个已映射字符属于哪一种样式。生成脚本保证跨样式不会撞车。 */
const OWNERS = new Map<string, Style>();
for (const style of styles) {
  for (const styled of Object.values(getMap(style))) {
    if (!OWNERS.has(styled)) OWNERS.set(styled, style);
  }
}

export function listToolDefinitions(): ToolDefinition[] {
  return DEFINITIONS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
  }));
}

/** 找到工具就执行。未知工具名返回 null，由协议层回 JSON-RPC 错误。 */
export function callTool(name: string, args: Record<string, unknown>): ToolCallResult | null {
  if (!isToolName(name)) return null;
  return HANDLERS[name](args);
}

function isToolName(name: string): name is ToolName {
  return (TOOL_ORDER as readonly string[]).includes(name);
}

function succeed(data: unknown): ToolCallResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
    isError: false,
  };
}

function fail(message: string): ToolCallResult {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function requireText(args: Record<string, unknown>): string | ToolCallResult {
  if (typeof args.text !== 'string') return fail('text is required and must be a string.');
  return args.text;
}

function categoryOf(style: Style): 'mathematical' | 'enclosed' | 'fullwidth' {
  if (style === 'fullwidth') return 'fullwidth';
  if (style === 'circled' || style === 'squared' || style === 'negativeSquared') return 'enclosed';
  return 'mathematical';
}

/** 按码位落在哪个 Unicode 区块，供无障碍检查说明字形来源。 */
function blockName(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp >= 0x2100 && cp <= 0x214f) return 'Letterlike Symbols';
  if (cp >= 0x2460 && cp <= 0x24ff) return 'Enclosed Alphanumerics';
  if (cp >= 0x1f100 && cp <= 0x1f1ff) return 'Enclosed Alphanumeric Supplement';
  if (cp >= 0xff00 && cp <= 0xffef) return 'Halfwidth and Fullwidth Forms';
  if (cp >= 0x1d400 && cp <= 0x1d7ff) return 'Mathematical Alphanumeric Symbols';
  return 'Other';
}

function primaryBlock(counts: Map<string, number>): string {
  let best = 'Other';
  let bestCount = -1;
  for (const [block, count] of counts) {
    if (count > bestCount) {
      best = block;
      bestCount = count;
    }
  }
  return best;
}

function describeStyle(style: Style) {
  const map = getMap(style);
  const blockCounts = new Map<string, number>();
  for (const styled of Object.values(map)) {
    const block = blockName(styled);
    blockCounts.set(block, (blockCounts.get(block) ?? 0) + 1);
  }
  const supportedRanges: string[] = [];
  if (map.A !== undefined && map.Z !== undefined) supportedRanges.push('A-Z');
  if (map.a !== undefined && map.z !== undefined) supportedRanges.push('a-z');
  if (map['0'] !== undefined && map['9'] !== undefined) supportedRanges.push('0-9');
  return {
    id: style,
    name: getStyleLabel(style),
    category: categoryOf(style),
    block: primaryBlock(blockCounts),
    blocks: [...blockCounts.keys()],
    characterCount: Object.keys(map).length,
    supportedRanges,
    hasDigits: map['0'] !== undefined,
    caseFolding: map.a !== undefined && map.a === map.A,
  };
}

function listStyles() {
  return {
    unicodeVersion,
    styles: styles.map(describeStyle),
  };
}

function dedupe(list: Style[]): Style[] {
  const seen = new Set<Style>();
  const out: Style[] = [];
  for (const style of list) {
    if (seen.has(style)) continue;
    seen.add(style);
    out.push(style);
  }
  return out;
}

function readRequestedStyles(args: Record<string, unknown>): Style[] | ToolCallResult {
  const picked: Style[] = [];
  if ('style' in args && args.style !== undefined) {
    if (typeof args.style !== 'string') return fail('style must be a string style id.');
    if (!isStyle(args.style)) {
      return fail(`Unknown style "${args.style}". Known styles: ${styles.join(', ')}.`);
    }
    picked.push(args.style);
  }
  if ('styles' in args && args.styles !== undefined) {
    if (!Array.isArray(args.styles)) return fail('styles must be an array of style ids.');
    for (const item of args.styles) {
      if (typeof item !== 'string') return fail('styles must be an array of style ids.');
      if (!isStyle(item)) return fail(`Unknown style "${item}". Known styles: ${styles.join(', ')}.`);
      picked.push(item);
    }
  }
  if ('all' in args && args.all !== undefined && typeof args.all !== 'boolean') {
    return fail('all must be a boolean.');
  }
  if (args.all === true) return [...styles];
  const unique = dedupe(picked);
  if (unique.length === 0) return fail('Provide style, styles, or set all to true.');
  return unique;
}

function convertText(args: Record<string, unknown>): ToolCallResult {
  const text = requireText(args);
  if (typeof text !== 'string') return text;
  const requested = readRequestedStyles(args);
  if (!Array.isArray(requested)) return requested;

  const plain = toPlain(text);
  const results = requested.map((style) => {
    const map = getMap(style);
    let total = 0;
    let mapped = 0;
    let passthrough = 0;
    let restyled = 0;
    const samples: string[] = [];
    for (const ch of text) {
      total += 1;
      const plainCh = toPlain(ch);
      if (plainCh !== ch) restyled += 1;
      if (map[plainCh] !== undefined && map[plainCh] !== plainCh) {
        mapped += 1;
      } else {
        passthrough += 1;
        if (samples.length < 8 && plainCh.trim() !== '' && !samples.includes(plainCh)) samples.push(plainCh);
      }
    }
    const notes: string[] = [];
    if (passthrough > 0) {
      const sampleText = samples.length > 0 ? ` Left unchanged: ${samples.map((ch) => JSON.stringify(ch)).join(', ')}.` : '';
      notes.push(`${passthrough} code point(s) have no mapping in this style and were left unchanged.${sampleText}`);
    }
    if (restyled > 0) {
      notes.push(`${restyled} code point(s) were already styled and were converted from their plain letters.`);
    }
    if (!map['0'] && /[0-9]/.test(plain)) {
      notes.push('This style has no styled digits, so digits stay as plain ASCII.');
    }
    if (map.a !== undefined && map.a === map.A) {
      notes.push('This style has capital glyphs only. Lowercase letters use those capitals, and plain-text normalization returns uppercase.');
    }
    return {
      style,
      name: getStyleLabel(style),
      text: convert(text, style),
      totalCodePoints: total,
      mappedCodePoints: mapped,
      passthroughCodePoints: passthrough,
      restyledCodePoints: restyled,
      notes,
    };
  });

  return succeed({ input: text, results });
}

function stylesIn(text: string): { total: number; styled: number; found: Style[] } {
  const present = new Set<Style>();
  let total = 0;
  let styled = 0;
  for (const ch of text) {
    total += 1;
    const style = OWNERS.get(ch);
    if (!style) continue;
    styled += 1;
    present.add(style);
  }
  return { total, styled, found: styles.filter((style) => present.has(style)) };
}

function normalizeText(args: Record<string, unknown>): ToolCallResult {
  const text = requireText(args);
  if (typeof text !== 'string') return text;
  const plain = toPlain(text);
  const { total, styled, found } = stylesIn(text);
  const caseFolded = found.includes('squared') || found.includes('negativeSquared');
  const notes: string[] = [];
  if (styled === 0) {
    notes.push('No supported styled characters were found. The text is already plain for these maps.');
  } else {
    notes.push(
      `Styled Unicode letters are different code points from ASCII, so plain-text search and some screen readers miss the original. Statistics: ${STATS_URL}`,
    );
  }
  if (caseFolded) {
    notes.push('Squared and negative squared letters normalize to uppercase because those styles have no lowercase forms.');
  }
  return succeed({
    text,
    plain,
    changed: plain !== text,
    styledCodePointCount: styled,
    totalCodePoints: total,
    styles: found,
    caseFolded,
    notes,
  });
}

function screenReaderNote(styled: number, caseFolded: boolean): string {
  const cite = `See FontQuill's styled-text statistics: ${STATS_URL}`;
  if (styled === 0) {
    return `No styled Unicode alphanumeric characters were found, so screen readers can treat this string as ordinary text. ${cite}`;
  }
  const noun = styled === 1 ? 'code point' : 'code points';
  const caseNote = caseFolded ? ' Squared letters come back as uppercase.' : '';
  return (
    `This string contains ${styled} Unicode styled alphanumeric ${noun}. ` +
    'Screen readers handle them inconsistently: JAWS may announce each letter with its style, while NVDA, VoiceOver and Narrator may skip them, and TalkBack may read them as plain text. ' +
    'Avoid styled characters for names, instructions or warnings, and prefer the plain ASCII equivalent.' +
    caseNote +
    ' ' +
    cite
  );
}

function analyzeText(args: Record<string, unknown>): ToolCallResult {
  const text = requireText(args);
  if (typeof text !== 'string') return text;

  const perStyle = new Map<Style, { count: number; blocks: Map<string, number> }>();
  const blocks: string[] = [];
  const seenBlocks = new Set<string>();
  let total = 0;
  let styled = 0;

  for (const ch of text) {
    total += 1;
    const style = OWNERS.get(ch);
    if (!style) continue;
    styled += 1;
    const block = blockName(ch);
    if (!seenBlocks.has(block)) {
      seenBlocks.add(block);
      blocks.push(block);
    }
    let entry = perStyle.get(style);
    if (!entry) {
      entry = { count: 0, blocks: new Map() };
      perStyle.set(style, entry);
    }
    entry.count += 1;
    entry.blocks.set(block, (entry.blocks.get(block) ?? 0) + 1);
  }

  const found = styles.filter((style) => perStyle.has(style)).map((id) => {
    const entry = perStyle.get(id)!;
    return {
      id,
      name: getStyleLabel(id),
      category: categoryOf(id),
      block: primaryBlock(entry.blocks),
      blocks: [...entry.blocks.keys()],
      count: entry.count,
    };
  });
  const caseFolded = found.some((hit) => hit.id === 'squared' || hit.id === 'negativeSquared');

  return succeed({
    text,
    plain: toPlain(text),
    totalCodePoints: total,
    styledCodePointCount: styled,
    styles: found,
    blocks,
    dominantStyle: detectStyle(text),
    caseFolded,
    screenReaderNote: screenReaderNote(styled, caseFolded),
  });
}
