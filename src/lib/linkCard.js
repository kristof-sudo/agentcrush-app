/**
 * linkCard.js: the picture that X and others show for a link to us. Same look as our X posts
 * (brain, tools/social/scenes.html): purple glow, final logo, bold headline, facts in rows.
 *
 * Used by /api/og and /api/og/agent. The pictures in public/og are made from it as well:
 * see tools/link-pictures.mjs. X puts the page title over the bottom left corner, so keep it empty.
 */
import { ImageResponse } from 'next/og'
import Mark from '@/components/brand/Mark'

const PINK = '#ff5a9d'
const CYAN = '#22d3ee'
const SOFT = '#b9b3c9'

const load = (url) => fetch(url).then((r) => r.arrayBuffer())
const FONTS = Promise.all([
  load(new URL('../assets/fonts/Inter-Medium.otf', import.meta.url)),
  load(new URL('../assets/fonts/Inter-Bold.otf', import.meta.url)),
  load(new URL('../assets/fonts/Inter-ExtraBold.otf', import.meta.url)),
])

/** As big as the space allows: with rows or numbers below, the headline gets less of it. */
function titleSize(title, hasSubtitle, items) {
  const n = title.length
  if (items > 2 && hasSubtitle) return n > 36 ? 50 : 60
  if (items > 0) return n > 40 ? 60 : n > 26 ? 68 : 80
  return n > 60 ? 64 : n > 40 ? 76 : 96
}

/**
 * @param {object} card
 * @param {string} card.tag       small pink line at the top
 * @param {string} card.title     headline
 * @param {string} [card.subtitle]
 * @param {{text: string, value?: string, detail?: string}[]} [card.rows]  up to 3 facts; the value stands on the right
 * @param {{value: string, label: string}[]} [card.kpis]  up to 3 big numbers
 * @param {string} [card.accent]  colour of the values
 */
export async function linkCard({ tag, title, subtitle, rows = [], kpis = [], accent = CYAN, height = 630 }) {
  const [medium, bold, extra] = await FONTS
  const items = rows.length + kpis.length
  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex', flexDirection: 'column', width: 1200, height, padding: '56px 72px', color: '#ffffff',
          fontFamily: 'Inter', fontWeight: 500, backgroundColor: '#08080f',
          backgroundImage: 'radial-gradient(circle at 62% 30%, #3b1466 0%, #1c0b33 48%, #08080f 100%)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', color: PINK, fontSize: 28, fontWeight: 700, letterSpacing: '0.04em' }}>{tag}</div>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 40, fontWeight: 700, letterSpacing: '-0.02em' }}>
            <Mark height={54} />
            <div style={{ display: 'flex', marginLeft: 16, color: '#ff3d8b' }}>Agent</div>
            <div style={{ display: 'flex' }}>Crush</div>
          </div>
        </div>

        <div style={{ display: 'flex', marginTop: 36, maxWidth: 1056, textWrap: 'balance', fontSize: titleSize(title, Boolean(subtitle), items), fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.03em' }}>
          {title}
        </div>
        {subtitle ? (
          <div style={{ display: 'flex', marginTop: 20, maxWidth: 1056, color: SOFT, fontSize: items ? 30 : 40, lineHeight: 1.3 }}>{subtitle}</div>
        ) : null}

        {rows.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 28 }}>
            {rows.map((r) => (
              <div
                key={r.text}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 68, borderTop: '2px solid rgba(255,255,255,0.13)', fontSize: 34, fontWeight: 700 }}
              >
                <div style={{ display: 'flex' }}>
                  {r.text}
                  {r.detail ? <div style={{ display: 'flex', marginLeft: 32, color: SOFT, fontWeight: 500 }}>{r.detail}</div> : null}
                </div>
                {r.value ? <div style={{ display: 'flex', color: accent }}>{r.value}</div> : null}
              </div>
            ))}
          </div>
        )}

        {kpis.length > 0 && (
          <div style={{ display: 'flex', marginTop: 40 }}>
            {kpis.map((k) => (
              <div key={k.label} style={{ display: 'flex', flexDirection: 'column', marginRight: 64 }}>
                <div style={{ display: 'flex', color: accent, fontSize: 76, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em' }}>{k.value}</div>
                <div style={{ display: 'flex', color: SOFT, fontSize: 26, marginTop: 10 }}>{k.label}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', position: 'absolute', right: 72, bottom: 40, color: SOFT, fontSize: 26 }}>agentcrush.xyz</div>
      </div>
    ),
    {
      width: 1200,
      height,
      fonts: [
        { name: 'Inter', data: medium, weight: 500, style: 'normal' },
        { name: 'Inter', data: bold, weight: 700, style: 'normal' },
        { name: 'Inter', data: extra, weight: 800, style: 'normal' },
      ],
    }
  )
}
