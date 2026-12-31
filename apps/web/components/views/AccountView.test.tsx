import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/components/shell/App.tsx'
import { useStore } from '@/lib/store.ts'
import { useAccount } from '@/lib/account/account.ts'
import { ACCOUNT_KEY } from '@/lib/storage.ts'
import { exampleById } from '@outlive/core'
import { HOLDINGS } from '@outlive/service/protocol'

function reset() {
  window.localStorage.clear()
  window.location.hash = ''
  useStore.setState({
    ready: false,
    plans: [],
    activeId: '',
    past: [],
    future: [],
    toast: null,
    dirty: false,
  })
  useAccount.setState({ status: 'none', summary: null, remote: [], problem: null })
}

function goto(hash: string) {
  act(() => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}

function withPlan() {
  const plan = exampleById('two-of-three')!
  window.localStorage.setItem(
    'outlive.diy/plan-file/v1',
    JSON.stringify({
      schemaVersion: plan.schemaVersion,
      generator: 'test',
      savedAt: '2026-12-01',
      plans: [plan],
      activePlanId: plan.id,
    })
  )
  return plan
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the account', () => {
  it('is never asked for anything by a browser that has not signed in', async () => {
    reset()
    withPlan()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<App />)
    goto('#/overview')
    await screen.findByRole('link', { name: /assistants and account/i })
    goto('#/account')
    await screen.findByRole('heading', { name: 'Account and assistants' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('offers sign-in and says, in the checked words, everything an account keeps', async () => {
    reset()
    withPlan()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<App />)
    goto('#/account')
    // Pressed with no address, it says what it needs and asks the service nothing.
    await userEvent.click(await screen.findByRole('button', { name: 'Send me a code' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Type the address the code should go to.')
    expect(fetchSpy).not.toHaveBeenCalled()
    for (const holding of HOLDINGS) expect(screen.getByText(holding.what)).toBeInTheDocument()
    expect(
      screen.getByText(/the address is used to send that code and is not kept/i)
    ).toBeInTheDocument()
  })

  it('opens even with no plan in the browser, for somebody who started in an assistant', async () => {
    reset()
    render(<App />)
    goto('#/account')
    expect(
      await screen.findByRole('heading', { name: 'Account and assistants' })
    ).toBeInTheDocument()
  })

  it('asks the service for a code and shows where to type it', async () => {
    reset()
    withPlan()
    const user = userEvent.setup()
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }))
    render(<App />)
    goto('#/account')
    await user.type(await screen.findByLabelText('Email address'), 'owner@example.com')
    await user.click(screen.getByRole('button', { name: 'Send me a code' }))
    expect(await screen.findByLabelText(/the code sent to owner@example.com/i)).toBeInTheDocument()
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/code',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' })
    )
    expect(JSON.parse(String(fetchSpy.mock.calls[0]![1]!.body))).toEqual({
      email: 'owner@example.com',
    })
  })

  it('checks in with the account on load once this browser has one, and only then', async () => {
    reset()
    withPlan()
    window.localStorage.setItem(
      ACCOUNT_KEY,
      JSON.stringify({ id: 'acc_test', key: null, sync: {} })
    )
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'signed_out', message: 'Sign in first.' }), {
        status: 401,
      })
    )
    render(<App />)
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/api/account', expect.anything()))
    goto('#/account')
    expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeInTheDocument()
  })
})
