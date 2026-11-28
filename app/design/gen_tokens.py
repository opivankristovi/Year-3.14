#!/usr/bin/env python3
"""Generate tokens.css (custom properties) and tailwind.css (Tailwind v4 @theme mapping)
from tokens.json. Standard library only. Re-run after every token change, including the rebrand:

    python gen_tokens.py            # reads ./tokens.json, writes ./tokens.css and ./tailwind.css
"""
import json
import pathlib

HERE = pathlib.Path(__file__).parent
t = json.loads((HERE / "tokens.json").read_text(encoding="utf-8"))

def public(d):
    return {k: v for k, v in d.items() if not k.startswith("_")}

lines = ["/* GENERATED from tokens.json by gen_tokens.py. Do not edit by hand. */", ":root {"]
for k, v in public(t["color"]).items():
    lines.append(f"  --kt-color-{k}: {v};")
for k, v in public(t["font"]).items():
    lines.append(f"  --kt-font-{k}: {v};")
for k, v in t["type"].items():
    lines.append(f"  --kt-text-{k}: {v['size']}px;")
    lines.append(f"  --kt-leading-{k}: {v['line']}px;")
    lines.append(f"  --kt-weight-{k}: {v['weight']};")
for i, v in enumerate(t["space"]):
    lines.append(f"  --kt-space-{i}: {v}px;")
for k, v in t["radius"].items():
    lines.append(f"  --kt-radius-{k}: {v}px;")
for k, v in t["shadow"].items():
    lines.append(f"  --kt-shadow-{k}: {v};")
for k, v in public(t["motion"]).items():
    lines.append(f"  --kt-motion-{k}: {v};")
lay = public(t["layout"])
for k, v in lay.items():
    if isinstance(v, dict):
        for kk, vv in v.items():
            lines.append(f"  --kt-layout-{k}-{kk}: {vv}px;")
    else:
        lines.append(f"  --kt-layout-{k}: {v}px;")
lines += ["}", "",
          "@media (prefers-reduced-motion: reduce) {",
          "  :root { --kt-motion-fast: 0ms; --kt-motion-base: 0ms; --kt-motion-slow: 0ms; }",
          "}", ""]
(HERE / "tokens.css").write_text("\n".join(lines), encoding="utf-8")

# Tailwind v4: map tokens into the theme so components write bg-surface, text-muted, rounded-md ...
tw = ["/* GENERATED from tokens.json by gen_tokens.py. Import after tokens.css:",
      "   @import \"tailwindcss\"; @import \"./tokens.css\"; @import \"./tailwind.css\"; */",
      "@theme inline {",
      "  --color-*: initial;"]
for k in public(t["color"]):
    tw.append(f"  --color-{k}: var(--kt-color-{k});")
for k in public(t["font"]):
    tw.append(f"  --font-{k}: var(--kt-font-{k});")
tw.append("  --text-*: initial;")
for k in t["type"]:
    tw.append(f"  --text-{k}: var(--kt-text-{k});")
    tw.append(f"  --text-{k}--line-height: var(--kt-leading-{k});")
    tw.append(f"  --text-{k}--font-weight: var(--kt-weight-{k});")
tw.append("  --spacing: 4px;")
tw.append("  --radius-*: initial;")
for k in t["radius"]:
    tw.append(f"  --radius-{k}: var(--kt-radius-{k});")
tw.append("  --shadow-*: initial;")
for k in t["shadow"]:
    tw.append(f"  --shadow-{k}: var(--kt-shadow-{k});")
tw.append(f"  --ease-out: var(--kt-motion-ease);")
tw.append(f"  --ease-pop: var(--kt-motion-pop);")
tw += ["}", ""]
(HERE / "tailwind.css").write_text("\n".join(tw), encoding="utf-8")
print("wrote tokens.css and tailwind.css")
