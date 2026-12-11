import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import '../styles/globals.css'
import { operator } from '@/lib/operator.ts'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://outlive.diy'

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'outlive.diy: design and stress-test a Bitcoin custody plan',
  description:
    'A local-only tool for designing a Bitcoin self-custody and recovery plan and finding where it breaks. It never accepts seed words, keys or addresses, and sends your plan nowhere unless you ask Claude with your own key.',
  applicationName: 'outlive.diy',
  keywords: [
    'bitcoin self custody planning',
    'multisig recovery plan',
    'bitcoin inheritance planning',
    'seed backup strategy',
    'custody threat model',
  ],
  openGraph: {
    type: 'website',
    siteName: 'outlive.diy',
    url: SITE_URL,
    title: 'outlive.diy',
    description:
      'Describe the shape of your Bitcoin custody setup. Find out where it breaks, and get the runbook and the recovery routes.',
  },
  // A self-hosted copy asks not to be indexed, so a search for outlive.diy
  // finds outlive.diy and not somebody else's copy of it.
  robots: operator ? { index: false, follow: false } : { index: true, follow: true },
  alternates: { canonical: SITE_URL },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0c1315' },
    { media: '(prefers-color-scheme: light)', color: '#fbfbf9' },
  ],
  width: 'device-width',
  initialScale: 1,
}

/**
 * Applied before first paint so the page never flashes the wrong theme.
 *
 * The system's preference until the reader picks one, and followed while it
 * changes: a page set as paper by day and as night after dark is what the
 * operating system was asked for.
 */
const THEME_SCRIPT = `(function(){var d=document.documentElement;function pick(){try{
var p=JSON.parse(localStorage.getItem('outlive.diy/preferences/v1')||'{}');
var t=p.theme||'system';
if(t==='system'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}
d.setAttribute('data-theme',t);
}catch(e){d.setAttribute('data-theme','light')}}
pick();try{window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',pick)}catch(e){}})()`

/**
 * The visit counter, and the only script this site loads from anywhere else.
 *
 * Overlook is the site owner's own analytics. Its script sends the page's
 * origin and path, the referrer, engaged time, scroll depth and Web Vitals:
 * no cookie, nothing stored on the device. On this site the path is `/`,
 * `/app/` or `/terms/` and nothing more, because every view and everything it
 * names lives in the fragment, which the counter drops unless told the site
 * routes by hash. So it is not told that, it is told not to report links or
 * downloads, and nothing in the app hands it a custom event. Each of those
 * would be a way for a plan to reach it. `tools/check-no-network.mjs` fails
 * the build if this tag changes shape or a second one appears, and the
 * policy names its two scripts and its one endpoint and nothing else there.
 *
 * The copy `make offline` builds has none of it: opened from a disk, the page
 * makes no request at all. Nor does a self-hosted copy (lib/operator.ts):
 * the owner's count is of visits to outlive.diy, not to somebody else's site.
 */
const COUNTED = process.env.OUTLIVE_RELATIVE_ASSETS !== '1' && !operator

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded focus:border focus:border-line-strong focus:bg-surface focus:px-4 focus:py-2 no-print"
        >
          Skip to content
        </a>
        {children}
        {COUNTED ? (
          <Script
            src="https://overlook.technology/s.js"
            data-site="ws_y77tp7lzb4"
            data-outbound="false"
            strategy="afterInteractive"
          />
        ) : null}
      </body>
    </html>
  )
}
