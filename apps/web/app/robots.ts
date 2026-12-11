import type { MetadataRoute } from 'next'
import { operator } from '@/lib/operator.ts'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://outlive.diy'

export const dynamic = 'force-static'

export default function robots(): MetadataRoute.Robots {
  // A self-hosted copy is somebody's own service, not a page to be found.
  if (operator) return { rules: { userAgent: '*', disallow: '/' } }
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
