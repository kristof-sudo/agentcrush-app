// The final AgentCrush mark, locked by the founder on 2026-12-26. Same shape as public/brand/mark.svg.
// Don't redraw, stretch or recolor it. Rules: docs/BRAND.md
const FACETS = [
  ['#ec0062', 'M-373 220L-175 378L-134 341.44L0 460L0 668C-120 620 -225 560 -297 486C-350 432 -373 396 -373 345Z'],
  ['#80005a', 'M134 341.44L0 460L0 668C110 624 206 566 297 486Z'],
  ['#a00069', 'M373 220L373 345C373 396 350 432 297 486L175 378Z'],
  ['#fb1c7e', 'M-200 57L-9 230L-175 378L-373 220Z'],
  ['#f50a81', 'M200 57L373 220L175 378L9 230Z'],
]

export default function Mark({ height = 32 }) {
  return (
    <svg width={Math.round((height * 746) / 611)} height={height} viewBox="-373 57 746 611">
      {FACETS.map(([color, d]) => (
        <path key={d} d={d} fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" />
      ))}
    </svg>
  )
}
