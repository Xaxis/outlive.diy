import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readOperator } from '@/lib/operator.ts'

/**
 * A self-hosted copy is built with its operator's name (docs/self-hosting.md).
 * Its pages must say who runs it, and must not describe outlive.diy's visit
 * counter or outlive.diy's hosts, which it does not have.
 */

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

async function renderAs(name: string | null) {
  if (name) {
    vi.stubEnv('NEXT_PUBLIC_OPERATOR_NAME', name)
    vi.stubEnv('NEXT_PUBLIC_OPERATOR_CONTACT', 'help@example.org')
  }
  vi.resetModules()
  const { TermsView } = await import('./TermsView.tsx')
  const { Holdings } = await import('@/components/account/Holdings.tsx')
  render(
    <>
      <TermsView />
      <Holdings />
    </>
  )
  return document.body.textContent ?? ''
}

describe('a self-hosted copy', () => {
  it('says who runs it, and counts nothing', async () => {
    const text = await renderAs('Example Co')
    expect(text).toContain('This copy is run by Example Co, not by outlive.diy')
    expect(screen.getAllByRole('link', { name: 'help@example.org' })[0]).toHaveAttribute(
      'href',
      'mailto:help@example.org'
    )
    expect(text).toContain('It counts no visits.')
    expect(text).not.toMatch(/overlook|ov_ignore|Counting visits/)
    expect(text).not.toMatch(/Vercel|Supabase|Resend/)
    expect(text).toContain('Example Co runs this copy’s service and its database')
  })

  it('reads as outlive.diy itself when no operator is given', async () => {
    const text = await renderAs(null)
    expect(text).not.toContain('This copy is run by')
    expect(text).toContain('Counting visits')
    expect(text).toContain('Vercel runs the service')
  })
})

describe('an operator’s contact', () => {
  it('is a link only when it is an address somebody can follow', () => {
    expect(readOperator('  ', 'x')).toBeNull()
    expect(readOperator('Co', 'help@example.org')?.contactHref).toBe('mailto:help@example.org')
    expect(readOperator('Co', 'https://github.com/example')?.contactHref).toBe(
      'https://github.com/example'
    )
    expect(readOperator('Co', 'javascript:alert(1)')?.contactHref).toBeNull()
    expect(readOperator('Co', 'Ring the bell')).toEqual({
      name: 'Co',
      contact: 'Ring the bell',
      contactHref: null,
    })
  })
})
