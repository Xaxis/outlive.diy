import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'

export const alt = 'outlive.diy: design a Bitcoin custody plan, then find out where it breaks.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const dynamic = 'force-static'

/**
 * The share card, rendered once at build time into a static PNG.
 *
 * Nothing about it is fetched: the serif is read from the installed package at
 * build time, and there is no remote image. It is the same mark and the same
 * sentence the page opens with, set the way the page sets them, because a
 * share card that promises something the page does not say is a share card
 * that has started marketing.
 */
export default async function OpengraphImage() {
  // The renderer reads WOFF and not WOFF2, so the card takes the static cut
  // from the build-time package rather than the variable file the page serves.
  const serif = await readFile(
    createRequire(join(process.cwd(), 'package.json')).resolve(
      '@fontsource/newsreader/files/newsreader-latin-500-normal.woff'
    )
  )
  const ink = '#121417'
  const teal = '#0b5d63'
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#fbfbf9',
        padding: '72px 80px',
        fontFamily: 'sans-serif',
        color: '#5a6068',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <svg width="56" height="56" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 6 18.9 17.8M5.4 17.8h13.5"
            stroke={teal}
            strokeWidth="1.3"
            strokeLinecap="round"
            opacity="0.3"
          />
          <path d="M12 6 5.4 17.8" stroke={teal} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="6" r="2.9" fill={teal} />
          <circle cx="5.4" cy="17.8" r="2.9" fill={teal} />
          <circle cx="18.9" cy="17.8" r="2.3" stroke={teal} strokeWidth="1.5" />
        </svg>
        <div style={{ display: 'flex', fontSize: 44, fontFamily: 'Newsreader' }}>
          <span style={{ color: ink }}>outlive</span>
          <span style={{ color: '#5a6068' }}>.diy</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
        <div
          style={{
            display: 'flex',
            fontFamily: 'Newsreader',
            fontSize: 74,
            lineHeight: 1.04,
            letterSpacing: -1.5,
            color: ink,
            maxWidth: 1000,
          }}
        >
          Design a Bitcoin custody plan, then find out where it breaks.
        </div>
        <div style={{ display: 'flex', fontSize: 28, maxWidth: 900 }}>
          It will not accept a seed word, a key or an address.
        </div>
      </div>
    </div>,
    { ...size, fonts: [{ name: 'Newsreader', data: serif, weight: 500, style: 'normal' }] }
  )
}
