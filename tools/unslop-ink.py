#!/usr/bin/env python3
"""
unslop-ink.py — move a page's Tailwind classes onto the AgentCrush ink system
(Unslop pass, 2026-12-11). Safe, mechanical, idempotent class rewrites:

  - text colours → 3-step ramp: #eef0f5 (primary) / #a3a9b8 (secondary) / #7a8296 (tertiary)
  - neon accents (violet/cyan/fuchsia/lime) → neutral; status colours → quiet status tokens
  - uppercase + wide tracking labels → sentence-case-looking small labels
  - bold/black/semibold → medium; tiny sizes up to readable sizes
  - glows, gradients, pulse animations removed
  - page <h1> → serif display (Newsreader) when it has no inline style already

Usage: python3 tools/unslop-ink.py <file.js> [...]
Content (copy, numbers) is NOT touched — review each page for copy separately.
"""
import re
import sys

PRIMARY, SECONDARY, TERTIARY = '#eef0f5', '#a3a9b8', '#7a8296'
SERIF_STYLE = "style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}"
H1_CLASS = 'text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4'

RULES = [
    # decorative effects
    (r'\s?(?:hover:)?shadow-\[0_0[^\]]*\]', ''),
    (r'\s?drop-shadow(?:-\[[^\]]*\]|-\w+)?', ''),
    (r'\s?animate-(?:pulse|ping|bounce)', ''),
    (r'\s?bg-gradient-to-\w+', ''),
    (r'(?<=\s)(?:from|via|to)-(?:\[[^\]]*\]|[\w#./-]+)(?:/\d+)?', ''),
    (r'\s?blur-3xl', ''),
    # labels
    (r'(?<=\s)uppercase(?=\s|$)', ''),
    (r'\s?tracking-(?:widest|wider|\[0\.\d+em\])', ''),
    # weights
    (r'\bfont-(?:black|extrabold|bold|semibold)\b', 'font-medium'),
    # sizes
    (r'\btext-\[(?:8|9|10|11)px\]', 'text-[12px]'),
    (r'\btext-xs\b', 'text-[13px]'),
    (r'\btext-sm\b', 'text-[15px]'),
    (r'\btext-base\b', 'text-[16px]'),
    (r'\btext-lg\b', 'text-[17px]'),
    (r'\btext-xl\b', 'text-[20px]'),
    # white-alpha text → ramp
    (r'\btext-white(?:/(?:9\d|8\d|100))?\b(?!/)', f'text-[{PRIMARY}]'),
    (r'\btext-white/(?:7\d|6\d|5\d|50)\b', f'text-[{SECONDARY}]'),
    (r'\btext-white/(?:4\d|3\d|2\d|1\d|\d)\b', f'text-[{TERTIARY}]'),
    (r'\bhover:text-white(?:/\d+)?\b', f'hover:text-[{PRIMARY}]'),
    # neon accent text → neutral
    (r'\btext-(?:violet|purple|fuchsia|indigo|sky|cyan|pink|rose|orange|teal)-\d{3}(?:/\d+)?\b', f'text-[{SECONDARY}]'),
    (r'\btext-\[#(?:00d4ff|00e5ff|39ff14|a78bfa|c084fc|818cf8|ff40c8|f97316|f0a500|67e8f9|22d3ee)\](?:/\d+)?', f'text-[{SECONDARY}]'),
    (r'\bhover:text-(?:violet|purple|fuchsia|indigo|sky|cyan|pink|rose|orange|teal)-\d{3}\b', f'hover:text-[{PRIMARY}]'),
    # status colours → quiet tokens
    (r'\btext-(?:emerald|green)-\d{3}(?:/\d+)?\b', 'text-[#4cc38a]'),
    (r'\btext-(?:red)-\d{3}(?:/\d+)?\b', 'text-[#e5484d]'),
    (r'\btext-(?:amber|yellow)-\d{3}(?:/\d+)?\b', 'text-[#d4a24c]'),
    # coloured borders/backgrounds → hairlines / raised surface
    (r'\bborder-(?:violet|purple|fuchsia|indigo|sky|cyan|pink|rose|orange|teal|emerald|green|amber|yellow|red)-\d{3}(?:/\[?[\d.]+\]?)?', 'border-white/[0.08]'),
    (r'\bborder-\[(?:rgba\([^\]]*\)|#[0-9a-fA-F]{3,8})\](?:/\d+)?', 'border-white/[0.08]'),
    (r'\bbg-(?:violet|purple|fuchsia|indigo|sky|cyan|pink|rose|orange|teal|emerald|green|amber|yellow|red)-\d{3}/\[?[\d.]+\]?', 'bg-white/[0.04]'),
    (r'\bbg-\[#(?:0a0a14|0d0d18|05050[0-9a-f]|0a0a0a|0d0d0d|07090f|12071f)\]', 'bg-[#11141c]'),
    (r'\bbg-white/\[0\.0[1-3]\]', 'bg-[#11141c]'),
    (r'\bborder-white/\[0\.0[4-7]\]', 'border-white/[0.08]'),
    (r'\bdecoration-(?:violet|purple|cyan)-\d{3}(?:/\d+)?', 'decoration-white/25'),
    # tidy whitespace inside class strings
    (r'className="\s+', 'className="'),
    (r'\s+"', '"'),
]


def h1_serif(s):
    def fix(m):
        tag = m.group(0)
        if 'style=' in tag:
            return tag
        return re.sub(r'className="[^"]*"', f'className="{H1_CLASS}" {SERIF_STYLE}', tag, count=1)
    return re.sub(r'<h1\b[^>]*>', fix, s)


def convert(s):
    def in_class(m):
        cls = m.group(1)
        for a, b in RULES[:-2]:
            cls = re.sub(a, b, ' ' + cls).strip()
        cls = re.sub(r'\s{2,}', ' ', cls)
        return f'className="{cls}"'
    s = re.sub(r'className="([^"]*)"', in_class, s)
    # template-literal classNames: only the static parts
    s = re.sub(r'className=\{`([^`]*)`\}', lambda m: 'className={`' + re.sub(r'\s{2,}', ' ', ' '.join(
        [re.sub(r'\bfont-(?:black|extrabold|bold|semibold)\b', 'font-medium', p) for p in [m.group(1)]])) + '`}', s)
    return h1_serif(s)


if __name__ == '__main__':
    for path in sys.argv[1:]:
        src = open(path, encoding='utf8').read()
        out = convert(src)
        if out != src:
            open(path, 'w', encoding='utf8').write(out)
            print('converted', path)
