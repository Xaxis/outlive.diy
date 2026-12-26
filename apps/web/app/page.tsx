import { exampleById } from '@outlive/core'
import { Landing } from '@/components/shell/Landing.tsx'
import { provenFixFor } from '@/lib/proven-fix.ts'

/**
 * `/`, always the landing page. The app is a separate document at `/app/`, and
 * moving between them is a page load rather than a client-side fetch, which is
 * what lets the security policy allow connecting to Anthropic and the visit
 * counter's endpoint and nothing else.
 */
export default function Page() {
  // Found when the page is built, not in the visitor's browser: see provenFixFor.
  const example = exampleById('two-of-three')
  return <Landing proof={example ? provenFixFor(example) : null} />
}
