import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  convert,
  toPlain,
  getMap,
  styles,
  isStyle,
  detectStyle,
  getStyleLabel,
  unicodeVersion,
  type Style,
} from '../src/index';

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const CASE_FOLDING: Style[] = ['squared', 'negativeSquared'];

describe('styles and maps', () => {
  it('lists 17 styles', () => {
    expect(styles).toHaveLength(17);
    expect(new Set(styles).size).toBe(17);
  });

  it('every style maps all 52 letters to distinct characters', () => {
    for (const s of styles) {
      const m = getMap(s);
      for (const c of ALNUM.slice(0, 52)) expect(m[c], s + ' ' + c).toBeDefined();
      const upper = [...ALNUM.slice(0, 26)].map((c) => m[c]);
      const lower = [...ALNUM.slice(26, 52)].map((c) => m[c]);
      expect(new Set(upper).size).toBe(26);
      expect(new Set(lower).size).toBe(26);
    }
  });

  it('every mapped character is a single code point, not a lone surrogate', () => {
    for (const s of styles) {
      for (const [plain, styled] of Object.entries(getMap(s))) {
        expect([...styled], s + ' ' + plain).toHaveLength(1);
        expect(styled).not.toBe(plain);
        const cp = styled.codePointAt(0)!;
        expect(cp >= 0xd800 && cp <= 0xdfff).toBe(false);
      }
    }
  });

  it('getMap returns a copy', () => {
    const m = getMap('bold');
    m['A'] = 'x';
    expect(getMap('bold')['A']).toBe('𝐀');
  });

  it('exposes labels and the Unicode data version', () => {
    expect(getStyleLabel('script')).toBe('Script (cursive)');
    expect(unicodeVersion).toMatch(/^\d+\.\d+/);
    expect(isStyle('bold')).toBe(true);
    expect(isStyle('wingdings')).toBe(false);
  });
});

describe('reserved holes use Letterlike Symbols substitutes', () => {
  const holes: Record<string, Record<string, string>> = {
    italic: { h: '\u210E' },
    script: {
      B: '\u212C', E: '\u2130', F: '\u2131', H: '\u210B', I: '\u2110',
      L: '\u2112', M: '\u2133', R: '\u211B',
      e: '\u212F', g: '\u210A', o: '\u2134',
    },
    fraktur: { C: '\u212D', H: '\u210C', I: '\u2111', R: '\u211C', Z: '\u2128' },
    doubleStruck: {
      C: '\u2102', H: '\u210D', N: '\u2115', P: '\u2119',
      Q: '\u211A', R: '\u211D', Z: '\u2124',
    },
  };
  for (const [style, map] of Object.entries(holes)) {
    it(style, () => {
      for (const [plain, cp] of Object.entries(map)) {
        expect(convert(plain, style as Style)).toBe(cp);
        expect(toPlain(cp)).toBe(plain);
      }
    });
  }

  it('script spells BEFHILMR bego with substitutes', () => {
    expect(convert('BEFHILMR bego', 'script')).toBe('ℬℰℱℋℐℒℳℛ 𝒷ℯℊℴ');
  });
});

describe('round trip', () => {
  for (const s of styles) {
    it(s, () => {
      const styled = convert(ALNUM, s);
      const back = toPlain(styled);
      if (CASE_FOLDING.includes(s)) {
        expect(back).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(2) + '0123456789');
      } else {
        expect(back).toBe(ALNUM);
      }
      expect(detectStyle(styled)).toBe(s);
    });
  }

  it('converts between styles', () => {
    const bold = convert('Hello World', 'bold');
    expect(convert(bold, 'script')).toBe(convert('Hello World', 'script'));
    expect(convert(bold, 'italic')).toBe('𝐻𝑒𝑙𝑙𝑜 𝑊𝑜𝑟𝑙𝑑');
  });
});

describe('passthrough', () => {
  const unchanged = ['é', 'ü', 'ñ', 'ø', '😀🎉👨‍👩‍👧‍👦', '你好，世界', '!@#$%^&*()_+-=[]{}', '¿¡ß∂∆', '\n\t '];
  for (const s of styles) {
    it(s + ' leaves accents, emoji, CJK and punctuation unchanged', () => {
      for (const text of unchanged) expect(convert(text, s), text).toBe(text);
    });
  }

  it('accented words keep their accented letters and convert the ASCII ones', () => {
    expect(convert('café', 'bold')).toBe('𝐜𝐚𝐟é');
    expect(convert('naïve résumé', 'italic')).toBe('𝑛𝑎ï𝑣𝑒 𝑟é𝑠𝑢𝑚é');
    expect(convert('Ångström', 'script')).toBe('Å𝓃ℊ𝓈𝓉𝓇ö𝓂');
    expect(toPlain(convert('café', 'bold'))).toBe('café');
  });

  it('a decomposed letter (ASCII base + combining mark) styles the base and keeps the mark', () => {
    expect(convert('e\u0301', 'bold')).toBe('𝐞\u0301');
    expect(convert('e\u0301'.normalize('NFC'), 'bold')).toBe('é');
  });

  it('does not split surrogate pairs', () => {
    const out = convert('a😀b', 'bold');
    expect(out).toBe('𝐚😀𝐛');
    expect([...out]).toEqual(['𝐚', '😀', '𝐛']);
    expect(out.includes('\uFFFD')).toBe(false);
  });

  it('digits change only in styles that have styled digits', () => {
    const withDigits: Style[] = ['bold', 'doubleStruck', 'sans', 'sansBold', 'monospace', 'circled', 'fullwidth'];
    for (const s of styles) {
      const out = convert('123', s);
      if (withDigits.includes(s)) expect(out, s).not.toBe('123');
      else expect(out, s).toBe('123');
    }
    expect(convert('0', 'circled')).toBe('⓪');
    expect(convert('1', 'circled')).toBe('①');
  });
});

describe('toPlain on mixed text', () => {
  it('handles mixed styles, plain text, accents and emoji', () => {
    const mixed =
      convert('Bold', 'bold') + ' plain ' + convert('Script', 'script') + ' café 😀 ' +
      convert('77', 'circled') + ' ' + convert('Fw', 'fullwidth');
    expect(toPlain(mixed)).toBe('Bold plain Script café 😀 77 Fw');
  });

  it('restores hole substitutes inside mixed text', () => {
    expect(toPlain('ℎello ℬℯℊℴ ℂℍℕℙℚℝℤ ℭℌℑℜℨ')).toBe('hello Bego CHNPQRZ CHIRZ');
  });

  it('returns uppercase for squared styles', () => {
    expect(toPlain(convert('abc', 'negativeSquared'))).toBe('ABC');
  });

  it('leaves plain text alone', () => {
    expect(toPlain('Plain ASCII 123')).toBe('Plain ASCII 123');
    expect(detectStyle('Plain ASCII')).toBeNull();
  });
});

describe('errors', () => {
  it('throws on unknown style', () => {
    expect(() => convert('a', 'wingdings' as Style)).toThrow(RangeError);
    expect(() => getMap('wingdings' as Style)).toThrow(RangeError);
  });
});

describe('built outputs', () => {
  it('ESM build works', async () => {
    const esm = await import('../dist/index.js');
    expect(esm.convert('Abc 1', 'bold')).toBe('𝐀𝐛𝐜 𝟏');
  });

  it('CJS build works', () => {
    const require = createRequire(import.meta.url);
    const cjs = require('../dist/index.cjs');
    expect(cjs.convert('hi', 'script')).toBe('𝒽𝒾');
    expect(cjs.toPlain('𝒽𝒾')).toBe('hi');
  });

  it('maps.json is valid JSON with every style', () => {
    const json = JSON.parse(readFileSync(new URL('../data/maps.json', import.meta.url), 'utf8'));
    expect(Object.keys(json.styles).sort()).toEqual([...styles].sort());
  });
});
