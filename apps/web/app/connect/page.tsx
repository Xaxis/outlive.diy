import type { Metadata } from 'next'
import { TermsHeader } from '@/components/shell/TermsHeader.tsx'
import { ConnectView } from '@/components/connect/ConnectView.tsx'

export const metadata: Metadata = {
  title: 'Connect an assistant · outlive.diy',
  robots: { index: false },
}

/**
 * Where Claude, ChatGPT or another MCP client sends somebody to approve it:
 * the OAuth authorisation endpoint, as a page of this site, because approving
 * needs the account's data key and only a browser of the reader's has it.
 */
export default function ConnectPage() {
  return (
    <>
      <TermsHeader />
      <ConnectView />
    </>
  )
}
