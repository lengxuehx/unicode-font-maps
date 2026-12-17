#!/usr/bin/env python3
"""Generate data/maps.json from Unicode block offsets, filling reserved holes
with their Letterlike Symbols substitutes. Every output code point is checked
with unicodedata.name so an unassigned or reserved slot fails the build."""
import json, unicodedata, sys, pathlib

UP = [chr(c) for c in range(ord('A'), ord('Z') + 1)]
LO = [chr(c) for c in range(ord('a'), ord('z') + 1)]
DI = [chr(c) for c in range(ord('0'), ord('9') + 1)]

def rng(start, chars):
    return {c: chr(start + i) for i, c in enumerate(chars)}

def style(upper=None, lower=None, digits=None, holes=None, fold_lower_to_upper=False):
    m = {}
    if upper is not None:
        m.update(rng(upper, UP))
    if lower is not None:
        m.update(rng(lower, LO))
    elif fold_lower_to_upper and upper is not None:
        m.update({c.lower(): chr(upper + i) for i, c in enumerate(UP)})
    if digits is not None:
        if isinstance(digits, list):
            m.update(dict(zip(DI, digits)))
        else:
            m.update(rng(digits, DI))
    for src, sub in (holes or {}).items():
        m[src] = chr(sub)
    return m

STYLES = {
  # id: (label, map, digits?, notes)
  "bold":            ("Bold", style(0x1D400, 0x1D41A, 0x1D7CE)),
  "italic":          ("Italic", style(0x1D434, 0x1D44E, None, {"h": 0x210E})),
  "boldItalic":      ("Bold italic", style(0x1D468, 0x1D482)),
  "script":          ("Script (cursive)", style(0x1D49C, 0x1D4B6, None, {
                        "B": 0x212C, "E": 0x2130, "F": 0x2131, "H": 0x210B, "I": 0x2110,
                        "L": 0x2112, "M": 0x2133, "R": 0x211B,
                        "e": 0x212F, "g": 0x210A, "o": 0x2134})),
  "boldScript":      ("Bold script", style(0x1D4D0, 0x1D4EA)),
  "fraktur":         ("Fraktur", style(0x1D504, 0x1D51E, None, {
                        "C": 0x212D, "H": 0x210C, "I": 0x2111, "R": 0x211C, "Z": 0x2128})),
  "boldFraktur":     ("Bold fraktur", style(0x1D56C, 0x1D586)),
  "doubleStruck":    ("Double-struck", style(0x1D538, 0x1D552, 0x1D7D8, {
                        "C": 0x2102, "H": 0x210D, "N": 0x2115, "P": 0x2119,
                        "Q": 0x211A, "R": 0x211D, "Z": 0x2124})),
  "sans":            ("Sans-serif", style(0x1D5A0, 0x1D5BA, 0x1D7E2)),
  "sansBold":        ("Sans-serif bold", style(0x1D5D4, 0x1D5EE, 0x1D7EC)),
  "sansItalic":      ("Sans-serif italic", style(0x1D608, 0x1D622)),
  "sansBoldItalic":  ("Sans-serif bold italic", style(0x1D63C, 0x1D656)),
  "monospace":       ("Monospace", style(0x1D670, 0x1D68A, 0x1D7F6)),
  "circled":         ("Circled", style(0x24B6, 0x24D0, ["\u24EA"] + [chr(0x2460 + i) for i in range(9)])),
  "squared":         ("Squared", style(0x1F130, None, None, fold_lower_to_upper=True)),
  "negativeSquared": ("Negative squared", style(0x1F170, None, None, fold_lower_to_upper=True)),
  "fullwidth":       ("Fullwidth", style(0xFF21, 0xFF41, 0xFF10)),
}

errors = []
seen = {}
out = {"unicodeVersion": unicodedata.unidata_version, "styles": {}}
for sid, (label, m) in STYLES.items():
    holes = []
    for src, dst in m.items():
        cp = ord(dst)
        try:
            name = unicodedata.name(dst)
        except ValueError:
            errors.append(f"{sid}: {src} -> U+{cp:04X} unassigned"); continue
        if unicodedata.category(dst) in ("Cn", "Cs", "Co"):
            errors.append(f"{sid}: {src} -> U+{cp:04X} category {unicodedata.category(dst)}")
        # Squared styles fold a-z onto A-Z on purpose; anything else sharing an
        # output character (within or across styles) would break toPlain().
        prev = seen.get(dst)
        if prev and not (prev[0] == sid and prev[1].lower() == src.lower()):
            errors.append(f"collision {dst}: {prev} vs {(sid, src)}")
        if not prev or src.isupper():
            seen[dst] = (sid, src)
    expected = 52 + (10 if any(c in DI for c in m) else 0)
    if len(m) != expected:
        errors.append(f"{sid}: has {len(m)} entries, expected {expected}")
    out["styles"][sid] = {"label": label, "map": m}

if errors:
    print("\n".join(errors)); sys.exit(1)

p = pathlib.Path(__file__).resolve().parent.parent / "data" / "maps.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"wrote {p} with {len(out['styles'])} styles, Unicode {out['unicodeVersion']}; all code points assigned, no collisions")
for sid, s in out["styles"].items():
    m = s["map"]
    print(f"{sid:16} {''.join(m[c] for c in UP)} {''.join(m.get(c, c) for c in LO)} {''.join(m.get(c, c) for c in DI)}")
