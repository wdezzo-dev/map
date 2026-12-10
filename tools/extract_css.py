"""Slice css/style.css out of the monthly dashboard's styles.css.

Keeps only: theme variables (:root/html/body/[data-theme] rules, * reset),
#mapWorkspace rules, every .ws-* rule, and the .button/.section-kicker
component classes the workspace markup uses. Handles nested @media blocks
by recursing and re-emitting wrappers only when a child rule survives.

Usage: python tools/extract_css.py [src.css] [out.css]
Defaults read BUFF assets/monthly/css/styles.css (+ harmonize.css appended).
"""
import re
import sys
from pathlib import Path

KEEP_CLASS_RE = re.compile(r"\.(button-primary|button-quiet|button|section-kicker)(?![\w-])")
WS_CLASS_RE = re.compile(r"\.ws-[a-z0-9-]+")


def strip_comments(css):
    out = []
    i = 0
    in_str = None
    while i < len(css):
        ch = css[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < len(css):
                out.append(css[i + 1])
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch in "'\"":
            in_str = ch
            out.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < len(css) and css[i + 1] == "*":
            end = css.find("*/", i + 2)
            i = len(css) if end == -1 else end + 2
            out.append(" ")
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def parse_nodes(css):
    """Yield (prelude, block_or_None) at one nesting level."""
    nodes = []
    i = 0
    start = 0
    in_str = None
    while i < len(css):
        ch = css[i]
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch in "'\"":
            in_str = ch
            i += 1
            continue
        if ch == ";":
            prelude = css[start:i].strip()
            if prelude:
                nodes.append((prelude, None))
            start = i + 1
            i += 1
            continue
        if ch == "{":
            prelude = css[start:i].strip()
            depth = 1
            j = i + 1
            inner_str = None
            while j < len(css) and depth:
                c = css[j]
                if inner_str:
                    if c == "\\":
                        j += 2
                        continue
                    if c == inner_str:
                        inner_str = None
                elif c in "'\"":
                    inner_str = c
                elif c == "{":
                    depth += 1
                elif c == "}":
                    depth -= 1
                j += 1
            nodes.append((prelude, css[i + 1:j - 1]))
            start = j
            i = j
            continue
        i += 1
    tail = css[start:].strip()
    if tail:
        nodes.append((tail, None))
    return nodes


def split_selectors(prelude):
    parts = []
    depth = 0
    in_str = None
    current = []
    for ch in prelude:
        if in_str:
            current.append(ch)
            if ch == in_str:
                in_str = None
            continue
        if ch in "'\"":
            in_str = ch
            current.append(ch)
            continue
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(current).strip())
            current = []
            continue
        current.append(ch)
    if current:
        parts.append("".join(current).strip())
    return [p for p in parts if p]


def selector_kept(selector):
    s = selector.strip()
    if re.match(r"^(:root|html|body|\*)($|[\s\[.:])", s):
        return True
    if s.startswith("[data-theme"):
        return True
    if "#mapWorkspace" in s:
        return True
    if WS_CLASS_RE.search(s):
        return True
    if KEEP_CLASS_RE.search(s):
        return True
    return False


def slice_css(css):
    out = []
    for prelude, block in parse_nodes(strip_comments(css)):
        if block is None:
            continue  # drop @import/@charset statements
        if prelude.startswith("@"):
            inner = slice_css(block)
            if inner:
                out.append(f"{prelude} {{\n{inner}}}\n")
            continue
        kept = [s for s in split_selectors(prelude) if selector_kept(s)]
        if kept:
            out.append(f"{', '.join(kept)} {{{block}}}\n")
    return "".join(out)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    buff = Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")
    src = Path(argv[0]) if argv else buff / "assets" / "monthly" / "css" / "styles.css"
    out = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parent.parent / "css" / "style.css"
    css = src.read_text(encoding="utf-8")
    harmonize = buff / "assets" / "monthly" / "css" / "harmonize.css"
    if harmonize.is_file() and src == (buff / "assets" / "monthly" / "css" / "styles.css"):
        css += "\n" + harmonize.read_text(encoding="utf-8")
    sliced = slice_css(css)
    header = "/* Map workspace styles sliced from the monthly dashboard styles.css by tools/extract_css.py */\n"
    footer = "\nhtml, body { height: 100%; margin: 0; }\n#mapWorkspace { position: fixed; inset: 0; height: 100dvh; }\n"
    out.write_text(header + sliced + footer, encoding="utf-8")
    print(f"Wrote {out} ({len(sliced)} chars from {len(css)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
