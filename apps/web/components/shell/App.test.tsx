import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App.tsx'
import { Landing } from './Landing.tsx'
import { TermsView } from '@/components/views/TermsView.tsx'

import { useStore } from '@/lib/store.ts'
import { provenFixFor } from '@/lib/proven-fix.ts'
import { analyze, exampleById, today } from '@outlive/core'

const originalLocation = window.location

/** Navigate the fragment router the way the address bar would. */
function goto(hash: string) {
  act(() => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}

/** A title as a pattern: titles carry quotes and full stops. */
function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function reset() {
  window.localStorage.clear()
  window.location.hash = ''
  useStore.setState({
    ready: false,
    plans: [],
    activeId: '',
    compareId: null,
    selection: null,
    vendorData: null,
    past: [],
    future: [],
    toast: null,
    dirty: false,
    lastEditAt: 0,
  })
}

describe('the application', () => {
  it('renders the landing page before anything is stored', async () => {
    reset()
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: /design a bitcoin custody plan/i })
    ).toBeInTheDocument()
    // The promise the whole product rests on is stated before anything is typed.
    expect(screen.getByText(/it refuses key material/i)).toBeInTheDocument()
    expect(screen.getByText(/it sends your plan nowhere/i)).toBeInTheDocument()
  })

  it('lets the guard be tried on the landing page', async () => {
    reset()
    const user = userEvent.setup()
    render(<Landing />)
    const demo = await screen.findByRole('region', { name: /try to give it a seed phrase/i })
    await user.click(within(demo).getByRole('button', { name: /a made-up seed phrase/i }))
    expect(within(demo).getByText('Refused.')).toBeInTheDocument()
    // The clean example is clean: accepted, not kept with a warning.
    await user.click(within(demo).getByRole('button', { name: /^a description$/i }))
    expect(within(demo).getByText('Accepted.')).toBeInTheDocument()
    expect(useStore.getState().plans).toHaveLength(0)
  })

  it("shows the worked example's worst finding and the fix it tested", async () => {
    reset()
    const example = exampleById('two-of-three')!
    const proof = provenFixFor(example)
    render(<Landing proof={proof} />)
    const section = await screen.findByRole('region', { name: /proves it first/i })
    // The worst finding the engine reports, and its situation, before.
    const worst = analyze(example).findings[0]!
    expect(within(section).getByText(worst.title, { selector: 'p' })).toBeInTheDocument()
    const before = within(section).getByRole('list', { name: /^each wallet, /i })
    expect(before).toHaveTextContent(/Vault\s*unspendable/)
    // A structural change that closes it, and the same situation afterwards.
    expect(proof?.fix?.closes.map((closed) => closed.title)).toContain(worst.title)
    const after = within(section).getByRole('list', { name: /each wallet afterwards/i })
    expect(after).not.toHaveTextContent(/Vault\s*unspendable/)
  })

  it('lets the landing playground be shaped and broken before anything is stored', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    const whatIf = await screen.findByRole('group', { name: /what if/i })
    await user.click(within(whatIf).getByRole('button', { name: 'Home gone' }))
    expect(within(whatIf).getByRole('button', { name: 'Home gone' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    // The engine's answer, in words, over the redrawn world: two of three
    // keys spread over three places loses its spare with the house.
    expect(screen.getByText(/Home is destroyed or emptied\./)).toBeInTheDocument()
    const wallets = screen.getByRole('list', { name: 'Each wallet' })
    expect(wallets).toHaveTextContent(/Vault\s*no spare/)

    // Every key at home, and the same fire takes the wallet.
    await user.click(screen.getByRole('button', { name: 'Key B at Home' }))
    await user.click(screen.getByRole('button', { name: 'Key C at Home' }))
    await user.click(within(whatIf).getByRole('button', { name: 'Home gone' }))
    expect(screen.getByRole('list', { name: 'Each wallet' })).toHaveTextContent(
      /Vault\s*unspendable/
    )
    // And nothing was stored by asking.
    expect(useStore.getState().plans).toHaveLength(0)

    // Until it is opened, as the plan it is.
    await user.click(screen.getByRole('button', { name: 'Open this plan' }))
    const [opened] = useStore.getState().plans
    expect(opened?.locations.map((location) => location.label)).toContain('Home')
    expect(new Set(opened?.keys.flatMap((key) => key.backups.map((b) => b.locationId))).size).toBe(
      1
    )
  })

  it('opens a worked example and reports findings about it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))

    // The example is deliberately a plan that fails, and the failure it is
    // meant to teach is that one place holds everything.
    expect(await screen.findByRole('heading', { name: 'Findings' })).toBeInTheDocument()
    expect(await screen.findByText(/Site A alone is enough to spend/i)).toBeInTheDocument()
  })

  it('starts an empty plan on the first step of describing it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))
    expect(await screen.findByRole('heading', { name: 'Purpose' })).toBeInTheDocument()
  })
})

describe('the input guard, in the interface', () => {
  it('refuses to store seed words typed into a label', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))
    goto('#/design/locations')

    const label = await screen.findByLabelText('Label')
    await user.clear(label)
    await user.type(label, 'legal winner thank year wave sausage worth useful')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/not stored/i)
    expect(alert).toHaveTextContent(/consecutive words from the BIP-39 wordlist/i)
    // The refusal must not repeat the thing it refused.
    expect(alert).not.toHaveTextContent('sausage')

    // And the plan itself must not have taken it.
    const plan = useStore
      .getState()
      .plans.find((entry) => entry.id === useStore.getState().activeId)
    expect(JSON.stringify(plan)).not.toContain('sausage')
  })

  it('refuses the four-letter form a metal plate is stamped in', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))
    goto('#/design/locations')

    const label = await screen.findByLabelText('Label')
    await user.clear(label)
    await user.type(label, 'lega winn than year wave saus wort usef lega winn than yell')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/not stored/i)
    expect(alert).toHaveTextContent(/shortened to four letters/i)
    expect(alert).not.toHaveTextContent('saus')

    // A field that saves as you type commits whatever the guard accepted last,
    // so a partial seed does briefly land. Leaving the field puts the stored
    // value back to what it was before the typing started, rather than keeping
    // the first few words of twelve.
    await user.tab()
    const plan = () =>
      useStore.getState().plans.find((entry) => entry.id === useStore.getState().activeId)
    expect(JSON.stringify(plan())).not.toContain('lega')
    expect(JSON.stringify(plan())).not.toContain('winn')
    expect(plan()?.locations[0].label).toBe('Site A')
  })

  it('shows the warnings it does not refuse', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))
    goto('#/design/locations')

    const label = await screen.findByLabelText('Label')
    await user.clear(label)
    await user.type(label, 'The safe at 42 Oakfield Road')

    // A street address in a plan about a program whose first rule is that
    // locations are roles. It is stored, because refusing it would take away
    // the field the user is typing in, and it is said out loud. Committing the
    // value used to clear the hits in the same render that allowed them, so
    // every warning in the program painted for no frames at all: this one, the
    // one about coordinates, and the one about a person's name.
    expect(await screen.findByText(/looks like a street address/i)).toBeInTheDocument()
    expect(screen.getByText(/Locations are roles here/i)).toBeInTheDocument()
    // Stored, unlike a refusal.
    await user.tab()
    expect((label as HTMLInputElement).value).toBe('The safe at 42 Oakfield Road')
    // And still said, because the file still holds it.
    expect(screen.getByText(/looks like a street address/i)).toBeInTheDocument()
  })

  it('accepts ordinary prose about a backup', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))
    goto('#/design/locations')

    const label = await screen.findByLabelText('Label')
    await user.clear(label)
    await user.type(label, 'Steel plate safe box')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('storage', () => {
  it('lists exactly what this origin holds, and erases it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByText('One signer, one backup'))
    goto('#/file')

    expect(await screen.findByText('outlive.diy/plan-file/v1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /erase everything/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /erase it/i }))

    expect(window.localStorage.length).toBe(0)
  })
})

describe('every view renders', () => {
  // The cheapest possible guard against a view that throws at runtime, which
  // is the one class of defect the type checker cannot see.
  const views: [string, RegExp][] = [
    ['#/overview', /two of three, three sites/i],
    ['#/design/locations', /^places$/i],
    ['#/design/people', /^people$/i],
    ['#/design/devices', /^devices$/i],
    ['#/design/keys', /^keys$/i],
    ['#/design/wallets', /^wallets$/i],
    ['#/design/checks', /^checks$/i],
    ['#/design/profile', /^purpose$/i],
    ['#/findings', /^findings$/i],
    ['#/map', /^what if$/i],
    // The stress test was folded into the map, and its links still land there.
    ['#/scenarios', /^what if$/i],
    ['#/runbook', /build runbook/i],
    ['#/recovery', /recovery routes/i],
    ['#/letter', /successor letter/i],
    ['#/compare', /compare plans/i],
    ['#/file', /your plan file/i],
    ['#/reasoning', /how it reasons/i],
    // The guided route was folded into the design screens, and its links still
    // land on the step they named.
    ['#/start', /^purpose$/i],
    ['#/start/keys', /^keys$/i],
  ]

  for (const [hash, heading] of views) {
    it(`renders ${hash}`, async () => {
      reset()
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

      goto(hash)

      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
    })
  }
})

describe('the map and the findings agree', () => {
  it('paints a column red exactly when a finding says that place is enough', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('One signer, one backup'))

    // The findings say Site A alone is enough to spend.
    expect(await screen.findByText(/Site A alone is enough to spend/i)).toBeInTheDocument()

    goto('#/map')

    // And the map's column for Site A says the same, in its own words.
    expect(await screen.findByTitle(/can be spent from this location alone/i)).toBeInTheDocument()
  })
})

describe('drafts', () => {
  it('offers a way to make something to compare when there is one plan', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    goto('#/compare')
    const empty = await screen.findByRole('region', { name: /nothing to compare against yet/i })
    // No chooser with nothing in it.
    expect(screen.queryByText(/choose a plan to compare against/i)).not.toBeInTheDocument()
    await user.click(within(empty).getByRole('button', { name: /change a copy by hand/i }))
    // The copy is a draft, and with two plans the page compares them.
    expect(useStore.getState().plans).toHaveLength(2)
    expect(await screen.findByText(/the findings are identical/i)).toBeInTheDocument()
  })

  it('forks a plan and compares the findings', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    await user.click(await screen.findByRole('button', { name: /try a change as a draft/i }))

    expect(useStore.getState().plans).toHaveLength(2)
    expect(useStore.getState().compareId).not.toBeNull()

    goto('#/compare')
    // Nothing has been changed yet, so the two runs must be identical.
    expect(await screen.findByText(/the findings are identical/i)).toBeInTheDocument()
    // And so is every world, wallet by wallet.
    expect(screen.getByText(/no world gives a different answer/i)).toBeInTheDocument()
  })
})

describe('building a plan by its shape', () => {
  it('builds a whole plan in one screen, with the analysis live beside it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)

    // From the landing playground's link to the whole builder.
    await user.click(await screen.findByRole('link', { name: /every option in the builder/i }))
    expect(await screen.findByRole('heading', { name: /^build a new plan$/i })).toBeInTheDocument()

    // One key is one click, and the analysis answers straight away.
    await user.click(screen.getByRole('button', { name: /^one key$/i }))
    expect(screen.getByText(/alone is enough to spend/i)).toBeInTheDocument()
    // Two of three spreads the keys out again.
    await user.click(screen.getByRole('button', { name: /^2 of 3$/i }))
    expect(screen.getByRole('button', { name: /Key A device at Site A/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    // At the top and again where the editing ends.
    const creates = screen.getAllByRole('button', { name: /create this plan/i })
    expect(creates).toHaveLength(2)
    await user.click(creates[1])
    const plan = useStore.getState().plans[0]
    expect(plan.keys).toHaveLength(3)
    expect(plan.wallets[0].paths[0].threshold).toBe(2)
    expect(await screen.findByRole('heading', { name: 'My plan' })).toBeInTheDocument()
  })
})

describe('asking Claude', () => {
  it('sends nothing without a key, and asks for one where the question was asked', async () => {
    reset()
    const user = userEvent.setup()
    const calls: unknown[] = []
    const original = globalThis.fetch
    globalThis.fetch = ((...args: unknown[]) => {
      calls.push(args)
      return Promise.reject(new Error('no network in tests'))
    }) as typeof fetch
    try {
      render(<App />)
      await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
      goto('#/overview')
      await user.click(await screen.findByRole('button', { name: /review my plan/i }))

      expect(await screen.findByText(/use your own anthropic api key/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/anthropic api key/i)).toHaveAttribute('type', 'password')
      expect(calls).toHaveLength(0)
      // And the key is nowhere in the plan.
      expect(JSON.stringify(useStore.getState().plans)).not.toMatch(/sk-ant/)
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('the terms', () => {
  it('are a page of their own, linked from the app, saying who is responsible', async () => {
    reset()
    render(<App />)
    const link = await screen.findByRole('link', { name: /terms and disclaimer/i })
    expect(link).toHaveAttribute('href', '/terms/')

    cleanup()
    window.history.replaceState(null, '', '/terms/')
    render(<TermsView />)
    expect(
      screen.getByRole('heading', { name: /terms of use and disclaimer/i })
    ).toBeInTheDocument()
    expect(screen.getByText(/you are responsible for your bitcoin/i)).toBeInTheDocument()
    expect(screen.getByText(/not responsible or liable for any loss/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to outlive\.diy/i })).toHaveAttribute('href', '/')
  })
})

describe('the way home', () => {
  it('links home from inside a plan, and home lists the plan with a way back in', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    await screen.findByRole('heading', { name: 'Findings' })
    // A page load to /, not a fragment: the landing page is its own document.
    expect(screen.getByRole('link', { name: /outlive\.diy, home/i })).toHaveAttribute('href', '/')

    cleanup()
    window.history.replaceState(null, '', '/')
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign, pathname: '/', hash: '', protocol: 'http:' },
    })
    try {
      render(<Landing />)
      expect(
        await screen.findByRole('heading', { name: /design a bitcoin custody plan/i })
      ).toBeInTheDocument()
      expect(await screen.findByText('Your plans')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /continue/i }))
      expect(assign).toHaveBeenCalledWith('/app/#/overview')
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    }
  })

  it('reads what is stored before it can write, so it never overwrites saved plans', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    const saved = window.localStorage.getItem('outlive.diy/plan-file/v1')
    expect(saved).toContain('Two of three, three sites')

    // A fresh landing page, as a new tab would load it, with nothing in memory.
    cleanup()
    useStore.setState({ ready: false, plans: [], activeId: '' })
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign, pathname: '/', hash: '', protocol: 'http:' },
    })
    try {
      useStore.getState().openExample('one-signer')
      const stored = window.localStorage.getItem('outlive.diy/plan-file/v1') ?? ''
      expect(stored).toContain('Two of three, three sites')
      expect(stored).toContain('One signer, one backup')
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    }
  })
})

describe('a device, picked rather than typed', () => {
  it('offers makers and their models, and fills in what a model is', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/devices')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Maker' }), 'Foundation')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'Passport Prime')

    const device = useStore.getState().plans[0].devices[0]
    expect(device.label).toBe('Foundation Passport Prime')
    expect(device.vendor).toBe('Foundation')
    expect(device.model).toBe('Passport Prime')
    // An air-gap-only model is air-gapped: it cannot be anything else.
    expect(device.airGapped).toBe(true)
    expect(device.kind).toBe('air-gapped-signer')
  })

  it('takes a maker that is not on the list through Other', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/devices')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Maker' }), '__other')
    await user.type(screen.getByRole('textbox', { name: 'Maker name' }), 'Homebrew')
    await user.type(screen.getByRole('textbox', { name: 'Model name' }), 'Mark 1')
    const device = useStore.getState().plans[0].devices[0]
    expect(device.vendor).toBe('Homebrew')
    expect(device.model).toBe('Mark 1')
    // Named for what it is now, since the reader never named it.
    expect(device.label).toBe('Homebrew Mark 1')
    // And it reads back as Other, with the name in its field.
    expect(screen.getByRole('combobox', { name: 'Maker' })).toHaveValue('__other')
  })

  it('shows a maker typed before the list existed as Other, with its name', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    goto('#/design/devices')
    // The example's makers are "Vendor One" and "Vendor Two", which no list has.
    expect(await screen.findByRole('combobox', { name: 'Maker' })).toHaveValue('__other')
    expect(screen.getByRole('textbox', { name: 'Maker name' })).toHaveValue('Vendor One')
  })
})

describe('starting a step from a template', () => {
  it('fills a step in one click, says what it did, and undoes in one', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

    goto('#/design/locations')
    const start = await screen.findByRole('group', { name: /start from/i })
    await user.click(within(start).getByRole('button', { name: 'Home, a relative, a second home' }))
    expect(useStore.getState().plans[0].locations).toHaveLength(3)

    // A template that needs something first says so instead of half working.
    goto('#/design/wallets')
    const wallets = await screen.findByRole('group', { name: /start from/i })
    const vault = within(wallets).getByRole('button', { name: /two of three vault/i })
    expect(vault).toHaveAttribute('aria-disabled', 'true')
    const walletsBefore = useStore.getState().plans[0].wallets.length
    await user.click(vault)
    expect(useStore.getState().plans[0].wallets).toHaveLength(walletsBefore)
    expect(screen.getByRole('status')).toHaveTextContent(/needs something first/i)

    await user.keyboard('{Control>}z{/Control}')
    expect(useStore.getState().plans[0].locations).toHaveLength(0)
  })
})

describe('the year ahead', () => {
  it('puts every check on the calendar and records an overdue one from it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/checks')
    const late = await screen.findByRole('button', {
      name: /restore a backup and check it matches for key a: done today/i,
    })
    await user.click(late)
    const check = useStore
      .getState()
      .plans[0].verifications.find((entry) => entry.id === 'ver_restore_a')
    expect(check?.lastVerifiedAt).toBe(new Date().toISOString().slice(0, 10))
    // Done, it is no longer due now, so its button is gone.
    expect(
      screen.queryByRole('button', {
        name: /restore a backup and check it matches for key a: done today/i,
      })
    ).toBeNull()
  })
})

describe('the next move', () => {
  it('names one change, makes it in one click, and undoes it in one', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    const make = await screen.findByRole(
      'button',
      { name: /apply this change/i },
      { timeout: 15000 }
    )
    const before = analyze(useStore.getState().plans[0]).findings.length
    await user.click(make)
    const after = analyze(useStore.getState().plans[0]).findings.length
    expect(after).toBeLessThan(before)

    await user.keyboard('{Control>}z{/Control}')
    expect(analyze(useStore.getState().plans[0]).findings.length).toBe(before)

    // And from the toast, which is the only undo a phone shows.
    await user.click(await screen.findByRole('button', { name: /apply this change/i }))
    expect(analyze(useStore.getState().plans[0]).findings.length).toBeLessThan(before)
    await user.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }))
    expect(analyze(useStore.getState().plans[0]).findings.length).toBe(before)
    expect(screen.getByRole('status')).toHaveTextContent('Undone')
  }, 30000)
})

describe('a way to spend', () => {
  it('is its keys and how many, edited in place', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/wallets')
    const keys = await screen.findByRole('group', { name: /everyday: keys in it/i })
    const path = () => useStore.getState().plans[0].wallets[0].paths[0]
    expect(path().threshold).toBe(2)

    await user.click(screen.getByRole('button', { name: /more keys needed/i }))
    expect(path().threshold).toBe(3)

    // Taking a key out can never leave more needed than there are.
    await user.click(within(keys).getByRole('button', { name: /key c/i, pressed: true }))
    expect(path().keyIds).toHaveLength(2)
    expect(path().threshold).toBe(2)
  })
})

describe('what goes where', () => {
  it('moves and adds things by clicking a grid, on the real plan', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/keys')
    const grid = await screen.findByRole('table', { name: /what goes where/i })
    await user.click(within(grid).getByRole('button', { name: 'Key A device at Site C' }))
    const key = () => useStore.getState().plans[0].keys.find((entry) => entry.label === 'Key A')!
    expect(key().deviceLocationId).toBe('loc_family')
    await user.click(within(grid).getByRole('button', { name: 'Key A backup at Site B' }))
    expect(key().backups.map((backup) => backup.locationId)).toContain('loc_bank')
    await user.click(within(grid).getByRole('button', { name: 'Key A backup at Site B' }))
    expect(key().backups.map((backup) => backup.locationId)).not.toContain('loc_bank')
  })
})

describe('fixing a finding', () => {
  it('finds the change, applies it, and undoes it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')
    const title = await screen.findByText(/Vault has only one copy of its wallet configuration/i)
    const card = title.closest('article')!
    await user.click(title)
    const apply = await within(card).findByRole('button', { name: /^apply$/i }, { timeout: 5000 })
    const before = useStore.getState().plans[0].wallets[0].configBackups.length
    await user.click(apply)
    expect(useStore.getState().plans[0].wallets[0].configBackups.length).toBeGreaterThan(before)
    // The finding it was for is gone.
    expect(screen.queryByText(/Vault has only one copy of its wallet configuration/i)).toBeNull()

    await user.keyboard('{Control>}z{/Control}')
    expect(useStore.getState().plans[0].wallets[0].configBackups.length).toBe(before)
  })

  it('fixes what can be fixed as a draft, and opens the comparison', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')
    await user.click(await screen.findByRole('button', { name: /fix all in a draft/i }))
    await screen.findByRole('heading', { name: /compare plans/i }, { timeout: 10000 })
    const { plans, compareId, activeId } = useStore.getState()
    expect(plans).toHaveLength(2)
    // The original is untouched and is the baseline.
    expect(compareId).toBe(plans[0].id)
    expect(plans.find((plan) => plan.id === activeId)?.kind).toBe('draft')
    expect(screen.getByText(/^Closes \d+/)).toBeInTheDocument()

    // And adopting it puts the fixes into the original, under its own name.
    const originalId = plans[0].id
    const fixed = plans.find((plan) => plan.id === activeId)!
    await user.click(screen.getByRole('button', { name: /use this version/i }))
    const after = useStore.getState()
    expect(after.plans).toHaveLength(1)
    expect(after.plans[0].id).toBe(originalId)
    expect(after.plans[0].name).toBe('Two of three, three sites')
    expect(after.plans[0].locations).toHaveLength(fixed.locations.length)
  }, 20000)

  it('records a whole runbook phase and an overdue check in one click each', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/runbook')
    await user.click((await screen.findAllByRole('button', { name: /mark phase done/i }))[0])
    const rail = screen.getByRole('navigation', { name: /phases/i })
    expect(within(rail).getByRole('button', { name: /prepare: 3 of 3 done/i })).toBeInTheDocument()

    goto('#/overview')
    // The list shows five at a time and refills, so what falls is the total.
    const total = () =>
      Number(
        /(\d+) check/.exec(
          screen.getAllByRole('button', { name: /^check in:/i })[0].textContent ?? ''
        )![1]
      )
    const done = await screen.findAllByRole('button', { name: /done today/i })
    const before = total()
    await user.click(done[0])
    expect(total()).toBe(before - 1)
  })
})

describe('stepping through worlds', () => {
  it('moves the map to the next and previous world on the bracket keys', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    expect(await screen.findByText(/as it stands, with nothing wrong/i)).toBeInTheDocument()
    await user.keyboard(']')
    // The first world the engine builds for this plan is losing its first place.
    expect(
      await screen.findByText(/Site A is destroyed or emptied\. Can you still spend/)
    ).toBeInTheDocument()
    await user.keyboard('[[')
    expect(await screen.findByText(/as it stands, with nothing wrong/i)).toBeInTheDocument()
    // And round the other way, to the last one.
    await user.keyboard('[[')
    expect(screen.queryByText(/as it stands, with nothing wrong/i)).toBeNull()
  })
})

describe('going anywhere by name', () => {
  it('opens on the shortcut and goes to what was typed', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    await screen.findByRole('heading', { name: /two of three, three sites/i })
    await user.keyboard('{Control>}k{/Control}')
    const box = await screen.findByRole('combobox', { name: /go to/i })

    // Every typed word has to start a word, so this is Site A's worlds and not
    // everything with an "a" in it.
    await user.type(box, 'site a opened')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent(/Site A is opened by someone else/)

    await user.keyboard('{Enter}')
    expect(window.location.hash).toBe('#/map/location-compromised%3Aloc_home')
    expect(screen.queryByRole('combobox', { name: /go to/i })).toBeNull()
  })

  it('opens a thing in the plan for editing', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    await user.click(await screen.findByRole('button', { name: /go to anything/i }))
    await user.type(screen.getByRole('combobox', { name: /go to/i }), 'signer c')
    await user.click(screen.getByRole('option', { name: /^Signer C device/ }))

    expect(window.location.hash).toBe('#/design/devices')
    expect(useStore.getState().selection?.type).toBe('device')
  })
})

describe('the scope statement', () => {
  it('is said once and then never again', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    const notice = await screen.findByText(/structure, not advice/i)
    expect(notice).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /understood/i }))
    expect(screen.queryByText(/structure, not advice/i)).not.toBeInTheDocument()

    // And it stays dismissed across a reload.
    goto('#/map')
    expect(screen.queryByText(/structure, not advice/i)).not.toBeInTheDocument()
  })
})

describe('rehearsing a recovery', () => {
  it('records a dated drill only once every step is ticked', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/recovery')

    const before = useStore.getState().plans[0].verifications.length
    // Routes with no recoverable path offer no rehearsal at all, so every
    // button on the page belongs to a route with steps.
    const buttons = await screen.findAllByRole('button', { name: /rehearse this route/i })
    expect(buttons.every((button) => !(button as HTMLButtonElement).disabled)).toBe(true)
    await user.click(buttons[0])

    // Not offered until the whole route has been walked.
    expect(screen.getByText(/^0 of \d+ done$/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /record this as done/i })).toBeNull()

    for (const step of screen.getAllByRole('button', { pressed: false })) {
      await user.click(step)
    }
    await user.click(await screen.findByRole('button', { name: /record this as done today/i }))

    const after = useStore.getState().plans[0].verifications
    expect(after).toHaveLength(before + 1)
    expect(after[after.length - 1].lastVerifiedAt).not.toBeNull()
  })
})

describe('undo', () => {
  it('actually restores what was there before the edit', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('One signer, one backup'))

    goto('#/design/locations')

    const before = useStore.getState().plans[0].locations[0].label
    // Opening the example is itself an undoable step, so stop above it.
    const floor = useStore.getState().past.length

    const label = await screen.findByLabelText('Label')
    await user.clear(label)
    await user.type(label, 'Site Z')
    expect(useStore.getState().plans[0].locations[0].label).toBe('Site Z')

    // Edits inside half a second are coalesced into one step, so a burst of
    // typing is one undo rather than one per character.
    expect(useStore.getState().past.length - floor).toBeLessThan(3)
    while (useStore.getState().past.length > floor) useStore.getState().undo()
    expect(useStore.getState().plans[0].locations[0].label).toBe(before)

    useStore.getState().redo()
    expect(useStore.getState().plans[0].locations[0].label).not.toBe(before)
  })
})

describe('composing a failure by hand', () => {
  it('draws the world it composed rather than answering beside it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    // The composer's toggles, not the phone row of chips that names the same
    // places and is present here because the test has no stylesheet.
    const toggle = (name: string) =>
      screen
        .getAllByRole('button', { name, pressed: false })
        .find((button) => !button.closest('[aria-label="Take something away"]'))!

    // The composer is folded away: clicking boxes is the quick way, and
    // building a whole situation by hand is what you come back for.
    await user.click(await screen.findByRole('button', { name: /compose a situation by hand/i }))

    // Nothing switched off, so the drawing is still the world chosen above it.
    expect(await screen.findByText(/within reach in this world/i)).toBeInTheDocument()

    // Losing Site B alone is survivable: Key B's device is at Site A, so its
    // backup being unreachable does not take the key with it. The picture is
    // the answer, and it is the picture that changes.
    await user.click(toggle('Site B'))
    expect(await screen.findByText(/a situation you composed/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Site B.*Not available/i })).toBeInTheDocument()

    // Site A as well, and there is neither a threshold nor a descriptor left.
    await user.click(toggle('Site A'))
    expect(await screen.findAllByText(/unspendable/i)).not.toHaveLength(0)
  })
})

describe('an empty plan', () => {
  // A derived page given nothing is technically correct and completely
  // misleading, so every one of them has to say so rather than go quiet.
  const derived: [string, string][] = [
    ['#/findings', 'the silence below means nothing'],
    ['#/map', 'nothing to draw'],
    ['#/runbook', 'no steps to order'],
    ['#/recovery', 'nothing that could go wrong'],
  ]

  for (const [hash, phrase] of derived) {
    it(`says so on ${hash}`, async () => {
      reset()
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

      goto(hash)

      expect(await screen.findByText(/nothing to work from yet/i)).toBeInTheDocument()
      expect(screen.getByText(new RegExp(phrase, 'i'))).toBeInTheDocument()
    })
  }

  it('never claims a clean bill of health for it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

    goto('#/findings')

    expect(await screen.findByText(/nothing to work from yet/i)).toBeInTheDocument()
    // "Nothing found" is the clean-bill-of-health heading, and it must not
    // appear for a plan that has not been described. (The one-time scope notice
    // uses similar words on purpose, so match the heading rather than prose.)
    expect(screen.queryByRole('heading', { name: /nothing found/i })).not.toBeInTheDocument()
  })
})

describe('vendor data', () => {
  const file = (body: unknown) =>
    new File([JSON.stringify(body)], 'vendors.json', { type: 'application/json' })

  it('ships with none, and what a loaded file says is dated and disclaimed', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/file')
    // Empty on purpose: a built-in table of which signer has a secure element
    // is correct on the day it ships and quietly wrong a year later.
    expect(await screen.findByText(/none loaded, which is the default/i)).toBeInTheDocument()

    await user.upload(
      screen.getByLabelText(/choose a vendor data file/i),
      file({
        version: 1,
        asOf: '2026-08-01',
        source: 'My own notes',
        vendors: [
          {
            id: 'Vendor One',
            name: 'Vendor One',
            architecture: 'Own firmware',
            secureElement: true,
          },
        ],
      })
    )
    // One vendor, said as one vendor.
    expect(await screen.findByText(/^1 vendor$/)).toBeInTheDocument()

    // Beside the device it is a claim from a file, with the day it was true.
    goto('#/design/devices')
    expect(await screen.findByText(/from your vendor file, as of 2026-08-01/i)).toBeInTheDocument()
    expect(screen.getByText(/architecture: own firmware/i)).toBeInTheDocument()
    expect(screen.getByText(/not conclusions this program reached/i)).toBeInTheDocument()
  })

  it('says what a file it accepted contains', async () => {
    reset()
    render(<App />)
    const plan = exampleById('one-signer')!
    // A plan somebody wrote by hand, or an older build wrote, with a real
    // address in a note. Nothing here is refused, so it loads, and the moment
    // it loads is the only moment the reader is looking at this file.
    plan.locations[0] = { ...plan.locations[0], notes: 'The safe at 42 Oakfield Road' }
    act(() => {
      useStore.getState().importFile(
        JSON.stringify({
          schemaVersion: 1,
          generator: 'a hand',
          savedAt: '2026-03-01',
          plans: [plan],
          activePlanId: plan.id,
        })
      )
    })
    const toast = useStore.getState().toast!
    expect(toast.tone).toBe('warn')
    expect(toast.message).toMatch(/worth looking at/i)
    expect(toast.detail).toMatch(/street address/i)
    expect(toast.detail).toMatch(/all in the file as it stands/i)
    // And on screen, not only in the store.
    expect(await screen.findByText(/worth looking at/i)).toBeInTheDocument()
  })

  it('refuses a file it cannot read rather than half-loading it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/file')
    await user.upload(
      await screen.findByLabelText(/choose a vendor data file/i),
      file({ version: 1 })
    )

    expect(await screen.findByText(/could not be read/i)).toBeInTheDocument()
    expect(screen.getByText(/none loaded, which is the default/i)).toBeInTheDocument()
  })
})

describe('a plan built from nothing', () => {
  it('says what the drawing leaves out, and why', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

    // A place and a key and nothing joining the key to a wallet. A wallet
    // added after its keys starts with them; one added first does not, and a
    // key added after it is on nothing.
    goto('#/design/locations')
    await user.click(await screen.findByRole('button', { name: /add the first one/i }))
    await user.clear(screen.getByLabelText('Label'))
    await user.type(screen.getByLabelText('Label'), 'Home')
    goto('#/design/wallets')
    await user.click(await screen.findByRole('button', { name: /add the first one/i }))
    goto('#/design/keys')
    await user.click(await screen.findByRole('button', { name: /add the first one/i }))

    goto('#/map')

    // The drawing can only hold what a wallet reaches, so it holds almost
    // nothing. Two boxes where the reader described four things reads as the
    // program having lost the rest.
    expect(await screen.findByText(/not in the drawing/i)).toBeInTheDocument()
    expect(screen.getByText(/1 key, 1 place/i)).toBeInTheDocument()

    // And the analysis is not silent about the key either.
    goto('#/findings')
    expect(await screen.findByText(/nothing can be spent with/i)).toBeInTheDocument()
  })

  it('says nothing about omissions when everything is reached', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    expect(await screen.findByRole('heading', { name: /^what if$/i })).toBeInTheDocument()
    expect(screen.queryByText(/not in the drawing/i)).not.toBeInTheDocument()
  })
})

describe('a recovery time that is a floor', () => {
  it('names what is missing and offers the field that would fix it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    // Site A is on the route for both wallets, so forgetting how far away it is
    // is a gap the figure depends on. Site B is not, and the engine is right
    // not to call that a gap.
    goto('#/design/locations')
    await user.click(
      within(await screen.findByRole('list', { name: /^places$/i })).getByText('Site A')
    )
    await user.clear(screen.getByLabelText(/travel time/i))

    goto('#/overview')

    // Said out loud rather than in a tooltip, which is not a place a reader
    // finds anything and not a place a finger reaches at all.
    expect(await screen.findByText(/floors rather than estimates/i)).toBeInTheDocument()
    const gap = screen.getByText(/how far away site a is has not been recorded/i)
    expect(gap).toBeInTheDocument()

    await user.click(within(gap).getByRole('button', { name: /record it/i }))
    expect(await screen.findByRole('heading', { name: /^places$/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Site A', level: 2 })).toBeInTheDocument()
  })
})

describe('the rules it applies', () => {
  it('opens a category and shows what each rule looks for', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/reasoning')

    // The page promises every rule, behind eight doors that have to look like
    // doors. Shut to begin with, because sixty four rules is not a page.
    const loss = await screen.findByRole('button', { name: /remove one thing/i })
    expect(loss).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/fire, flood, theft and eviction/i)).not.toBeInTheDocument()

    await user.click(loss)
    expect(loss).toHaveAttribute('aria-expanded', 'true')
    // What the rule looks for, and why, which is what makes disagreeing with
    // it a legitimate outcome of reading it.
    expect(
      screen.getByText(/one location lost and a wallet becomes unspendable/i)
    ).toBeInTheDocument()
    expect(screen.getByText(/fire, flood, theft and eviction/i)).toBeInTheDocument()
  })
})

describe('narrowing the findings', () => {
  it('says it is narrowed, and offers the way back', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')

    // The counts above the list are the controls, which is not something two
    // rows of numbers say on their own.
    expect(await screen.findByText(/narrow the list/i)).toBeInTheDocument()
    // The two numbers come from the button's own label rather than being
    // written down here: some of this example's findings are overdue checks,
    // so the totals move with the calendar and a literal 8 was a test with an
    // expiry date on it.
    const critical = within(screen.getByRole('group', { name: /by severity/i })).getByRole(
      'button',
      { name: /critical/ }
    )
    const counted = Number(critical.textContent?.match(/\d+/)?.[0])
    const total = analyze(exampleById('two-of-three')!).findings.length
    expect(counted).toBeGreaterThan(0)
    expect(critical).toHaveAttribute('aria-pressed', 'false')

    await user.click(critical)
    expect(critical).toHaveAttribute('aria-pressed', 'true')
    // A filtered list that does not say so has quietly stopped being the list.
    const showing = new RegExp(`showing ${counted} of ${total}`, 'i')
    expect(await screen.findByText(showing)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /show all of them/i }))
    expect(screen.queryByText(showing)).not.toBeInTheDocument()
    expect(critical).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('the findings on a wide screen', () => {
  it('stand beside the open one, and move with the arrow keys', async () => {
    reset()
    // jsdom has no layout and no matchMedia, which is a phone as far as the
    // page is concerned. This one is wide.
    const matchMedia = vi.fn((query: string) => ({
      matches: query === '(min-width: 1280px)',
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }))
    vi.stubGlobal('matchMedia', matchMedia)
    try {
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
      goto('#/findings')

      const [first, second, third] = analyze(exampleById('two-of-three')!).findings
      const list = await screen.findByRole('list', { name: 'Findings' })
      // The worst one is open before anything is pressed, beside the list.
      expect(screen.getByRole('region', { name: first!.title })).toBeInTheDocument()
      expect(
        within(list).getByRole('button', { name: new RegExp(escape(first!.title)) })
      ).toHaveAttribute('aria-current', 'true')

      await user.click(
        within(list).getByRole('button', { name: new RegExp(escape(second!.title)) })
      )
      const open = screen.getByRole('region', { name: second!.title })
      expect(within(open).getByText(second!.detail)).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: first!.title })).not.toBeInTheDocument()

      await user.keyboard('{ArrowDown}')
      expect(screen.getByRole('region', { name: third!.title })).toBeInTheDocument()
      expect(document.activeElement).toHaveAttribute('data-item', third!.id)

      // A link from another view that names one opens that one.
      goto(`#/findings/${encodeURIComponent(first!.id)}`)
      expect(await screen.findByRole('region', { name: first!.title })).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('linking to one finding', () => {
  it('opens it, from the overview, in a list of twenty-three', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    // Wait for the overview to actually be on screen. The findings list has a
    // button with the same name, so clicking before the switch lands would
    // silently test the wrong thing.
    await screen.findByRole('heading', { name: /two of three, three sites/i })

    await user.click(
      screen.getByRole('button', { name: /losing site a makes vault and daily unspendable/i })
    )

    // The list is open at that finding, with its remediation showing, rather
    // than at the top with everything folded away.
    expect(
      await screen.findByText(/place a further independent copy of the key material/i)
    ).toBeInTheDocument()
    expect(window.location.hash).toContain('L001')
  })
})

describe('naming a plan', () => {
  it('can be renamed after it exists, and the new name sticks', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

    goto('#/design/profile')
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Household vault')

    const plans = useStore.getState().plans
    expect(plans[0].name).toBe('Household vault')

    // And it is what the switcher and every printed page will say.
    expect(await screen.findAllByText(/household vault/i)).not.toHaveLength(0)
  })

  it('refuses a name that is key material, like every other field', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /describe one by hand/i }))

    goto('#/design/profile')
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'legal winner thank year wave sausage worth useful')

    expect(await screen.findByRole('alert')).toHaveTextContent(/not stored/i)
    expect(JSON.stringify(useStore.getState().plans)).not.toContain('sausage')
  })
})

describe('a change that closes nothing', () => {
  it('says which findings about that thing are still standing', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    await screen.findByRole('heading', { name: /two of three, three sites/i })
    await user.click(screen.getByRole('button', { name: /try a change as a draft/i }))

    // Move the bank box out of the home city. It looks like the fix for
    // "the quorum is concentrated in Home city" and it is not: two of the
    // three keys have material at home, so the group is still concentrated.
    goto('#/design/locations')
    const places = await screen.findByRole('list', { name: /^places$/i })
    await user.click(within(places).getByText('Site B'))
    const group = await screen.findByLabelText('Disaster group')
    await user.clear(group)
    await user.type(group, 'Second city')

    goto('#/compare')
    expect(await screen.findByText(/the findings are identical/i)).toBeInTheDocument()
    expect(await screen.findByText(/still standing, about what you changed/i)).toBeInTheDocument()
    expect(await screen.findByText(/concentrated in "Home city"/i)).toBeInTheDocument()
  })
})

describe('keeping a plan current', () => {
  it('marks an overdue check done in one click, and the finding goes', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')
    expect(
      await screen.findByText(/a backup restore test is \d+ days overdue/i)
    ).toBeInTheDocument()

    goto('#/design/checks')
    const [check] = await screen.findAllByText(/restore a backup and check it matches/i)
    await user.click(check)
    await user.click(await screen.findByRole('button', { name: /^done today$/i }))

    const plan = useStore.getState().plans[0]
    const done = plan.verifications.find((entry) => entry.id === 'ver_restore_a')
    expect(done?.lastVerifiedAt).toBe(new Date().toISOString().slice(0, 10))

    // And the finding that was about it is gone from the list.
    goto('#/findings')
    expect(screen.queryByText(/a backup restore test is \d+ days overdue/i)).not.toBeInTheDocument()
  })
})

describe('opening a file over unsaved work', () => {
  const file = JSON.stringify({
    schemaVersion: 1,
    generator: 'test',
    savedAt: '2026-03-01',
    plans: [
      {
        schemaVersion: 1,
        id: 'plan_opened',
        name: 'Opened from disk',
        kind: 'current',
        createdAt: '2026-03-01',
        updatedAt: '2026-03-01',
      },
    ],
    activePlanId: 'plan_opened',
  })

  async function pick(user: ReturnType<typeof userEvent.setup>) {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File([file], 'plan.json', { type: 'application/json' }))
  }

  it('asks before replacing changes that are not saved', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    // Make a change, so there is something to lose.
    goto('#/design/profile')
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Mine')
    expect(useStore.getState().dirty).toBe(true)

    goto('#/file')
    await pick(user)

    expect(await screen.findByRole('dialog')).toHaveTextContent(/close what is open first/i)
    expect(useStore.getState().plans[0].name).toBe('Mine')

    await user.click(screen.getByRole('button', { name: /keep what i have/i }))
    expect(useStore.getState().plans[0].name).toBe('Mine')
  })

  it('opens without asking when there is nothing to lose', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await pick(user)

    expect(await screen.findByText(/opened the plan/i)).toBeInTheDocument()
    expect(useStore.getState().plans[0].name).toBe('Opened from disk')
  })
})

describe('removing a plan', () => {
  it('asks first, and undo brings it back', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/file')
    await user.click(await screen.findByRole('button', { name: /remove two of three/i }))
    expect(await screen.findByRole('dialog')).toHaveTextContent(/remove two of three/i)
    expect(useStore.getState().plans).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: /remove it/i }))
    expect(useStore.getState().plans).toHaveLength(0)

    useStore.getState().undo()
    expect(useStore.getState().plans).toHaveLength(1)
  })
})

describe('a policy with a timelock', () => {
  it('is drawn, and a plain m-of-n is not', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('Two of three, repaired'))

    goto('#/design/wallets')
    // The vault has an everyday path and an inheritance path that waits.
    expect(await screen.findByText(/when each way opens/i)).toBeInTheDocument()
    expect(screen.getByText(/after 180d/i)).toBeInTheDocument()

    // The phone wallet is one way to spend, available now. A picture of that
    // would be a picture of the number beside it. Taken from the list rather
    // than by name, because the step's own drawing has a box called Daily too.
    await user.click(within(screen.getByRole('list', { name: /^wallets$/i })).getByText('Daily'))
    expect(screen.queryByText(/when each way opens/i)).not.toBeInTheDocument()
  })
})

describe('a stored plan this build cannot read', () => {
  it('is set aside and reported, not silently thrown away', async () => {
    reset()
    // Something a previous build, or a text editor, left behind.
    window.localStorage.setItem(
      'outlive.diy/plan-file/v1',
      JSON.stringify({ schemaVersion: 1, plans: [{ id: 'x' }] })
    )
    render(<App />)

    expect(
      await screen.findByText(/something was stored here that this build cannot read/i)
    ).toBeInTheDocument()

    // Kept, under its own key, where the storage page lists it.
    expect(window.localStorage.getItem('outlive.diy/unreadable/v1')).toContain('schemaVersion')
    // And out of the way, so the first edit does not write over it.
    expect(window.localStorage.getItem('outlive.diy/plan-file/v1')).toBeNull()
  })

  it('says nothing when there is simply nothing stored', async () => {
    reset()
    render(<App />)
    await screen.findByRole('heading', { name: /design a bitcoin custody plan/i })
    expect(screen.queryByText(/cannot read/i)).not.toBeInTheDocument()
  })
})

describe('the diagram', () => {
  it('draws the chain from a wallet down to the place it rests on', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    // The whole dependency chain, as boxes rather than as a table.
    expect(await screen.findByRole('button', { name: /^Vault\b.*wallet/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Key A.*key\./i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Site A.*place\./i })).toBeInTheDocument()
  })

  it('takes a place away and reports what stops working', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    // As it stands, everything is in reach.
    expect(await screen.findByText(/within reach in this world/i)).toBeInTheDocument()

    // Losing Site C breaks nothing, so it is behind the second filter rather
    // than in the list of what breaks.
    await user.click(screen.getByRole('button', { name: /^All \d+$/ }))
    await user.click(screen.getByRole('button', { name: /Site C is destroyed or emptied/ }))

    // And now one branch of it is not, named rather than only coloured.
    expect(await screen.findByText(/out of reach here/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Site C.*Not available/i })).toBeInTheDocument()
  })

  it('carries every world the engine can build, with what each one breaks', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    // The stress test used to be a page of its own. It is the control for the
    // drawing, so it is a strip above it, and each world says what it costs.
    const gone = await screen.findByRole('button', { name: /Site A is destroyed or emptied/ })
    expect(gone).toHaveAccessibleName(/2 unspendable/)
    // A verdict per wallet, named as well as coloured.
    expect(gone).toHaveAccessibleName(/Vault: unspendable/)
  })

  it('gives the drawing controls to move around in it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    expect(await screen.findByRole('button', { name: /zoom in/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /zoom out/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /fit the whole plan/i })).toBeInTheDocument()
    // And the surface itself is reachable from the keyboard.
    expect(
      screen.getByRole('group', { name: /drag the background to move it/i })
    ).toBeInTheDocument()
  })

  it('moves a box within its column, and not out of it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    const box = (label: RegExp) => screen.getByRole('button', { name: label })
    const topOf = (label: RegExp) => Number.parseFloat((box(label) as HTMLElement).style.top || '0')
    const keyB = /^Key B.*key\./i
    const keyC = /^Key C.*key\./i

    // Two boxes in the keys column, in the order the layout argued for.
    const before = topOf(keyB)
    expect(before).toBeLessThan(topOf(keyC))
    const column = (box(keyB) as HTMLElement).style.left

    // Dragging is the usual way and is no way at all without a pointer.
    await user.click(box(keyB))
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')

    expect(topOf(keyB)).toBeGreaterThan(topOf(keyC))
    // Down the column it already belonged to. Across that boundary the box
    // would be claiming to be a different kind of thing.
    expect((box(keyB) as HTMLElement).style.left).toBe(column)

    // And there is a way back, which only appears once there is something to
    // go back from.
    await user.click(screen.getByRole('button', { name: /put the boxes back in order/i }))
    expect(topOf(keyB)).toBeLessThan(topOf(keyC))
    expect(
      screen.queryByRole('button', { name: /put the boxes back in order/i })
    ).not.toBeInTheDocument()
  })

  it('reads a wallet an intruder can spend as the failure, not as good news', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('One signer, one backup'))

    goto('#/map')
    await user.click(await screen.findByRole('button', { name: /is opened by someone else/i }))

    // The list inverts with the actor: what they hold, not what they missed.
    // The story over the world says it, and so does the summary under it.
    expect((await screen.findAllByText(/what they can reach/i)).length).toBe(2)
    expect(screen.getByText(/^In their hands: /)).toBeInTheDocument()
    // Said in the standing above the drawing and again beside the world in the
    // list, which is why this counts them rather than naming one.
    expect(screen.getAllByText(/they can spend it/i).length).toBeGreaterThan(0)
  })
})

describe('the purpose questions', () => {
  it('offer consequences rather than a number box', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/profile')

    // The answer says what it commits you to.
    expect(
      await screen.findByText(/every route has to be walkable this afternoon/i)
    ).toBeInTheDocument()
  })

  it('measure the answers against the plan underneath them', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/profile')

    expect(await screen.findByText(/what you said, against what you built/i)).toBeInTheDocument()
    // Met, so the measurement is one click away rather than on the page.
    await user.click(
      screen.getByRole('button', { name: /how long could you go without being able to move/i })
    )
    // Measured from the plan, not asserted: this is the real slowest route.
    expect(screen.getByText(/the slowest recovery that still works/i)).toBeInTheDocument()
  })

  it('changes the measurement when the answer changes', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('Two of three, repaired'))

    goto('#/design/profile')
    // A month is enough for this plan's slowest surviving route.
    await user.click(
      await screen.findByRole('button', {
        name: /how long could you go without being able to move/i,
      })
    )
    expect(await screen.findByText(/the slowest recovery that still works/i)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /the same day/i }))
    // Missed now, so the measurement is on the page without asking.
    expect(screen.getByText(/the slowest recovery that still works/i)).toBeInTheDocument()

    // Same measurement, different verdict, and the finding appears with it.
    goto('#/findings')
    expect(await screen.findByText(/Recovering Vault takes/i)).toBeInTheDocument()
  })
})

describe('describing a plan', () => {
  it('reads back what a step told the analysis', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/locations')

    expect(await screen.findByText(/what this told the analysis/i)).toBeInTheDocument()
    // Two of the three sites share a disaster group, which is the whole point
    // of asking for one.
    expect(screen.getByText(/Site A and Site B fail together/i)).toBeInTheDocument()
  })

  it('offers the intervals that mean something instead of a number box', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/checks')

    // 365 gets typed because it is a year, not because a year was decided.
    const yearly = await screen.findByRole('button', { name: 'Once a year' })
    expect(yearly).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Every 3 months' }))
    expect(screen.getByRole('button', { name: 'Every 3 months' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    // And the exact number is still there, because sometimes it is 45 days.
    expect(screen.getByLabelText(/how often/i)).toHaveValue(90)
  })

  it('draws the plan above the editor and opens a box for editing', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/keys')
    // The grid leads on this step; the drawing is one tab away.
    await user.click(await screen.findByRole('button', { name: /^diagram$/i }))
    const drawing = await screen.findByRole('group', { name: /the plan, drawn/i })

    // A place, from the keys step: it opens on its own step, selected.
    await user.click(within(drawing).getByRole('button', { name: /^Site B\b/ }))
    expect(window.location.hash).toBe('#/design/locations')
    expect(await screen.findByRole('heading', { name: /^places$/i })).toBeInTheDocument()
    expect(useStore.getState().selection).toEqual({ type: 'location', id: 'loc_bank' })
  })

  it('is one screen with a position in an order, not two screens', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/locations')

    // The step says where it is, why it is being asked, and where it goes next.
    expect(await screen.findByText(/step 2 of 7/i)).toBeInTheDocument()
    const header = screen.getByRole('heading', { name: /^places$/i }).closest('header')!
    await user.click(within(header).getByRole('button', { name: /^more$/i }))
    expect(screen.getByText(/two sites in one flood plain are one site/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^next/i }))
    expect(await screen.findByRole('heading', { name: /^people$/i })).toBeInTheDocument()

    // And the last step hands over to the findings rather than to nothing.
    goto('#/design/checks')
    await user.click(await screen.findByRole('button', { name: /read the findings/i }))
    expect(await screen.findByRole('heading', { name: /^findings$/i })).toBeInTheDocument()
  })
})

describe('a finding and its picture', () => {
  it('draws its own world once opened, with what it is about tagged', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')
    const title = await screen.findByText(/Losing Site A makes Vault and Daily unspendable/i)
    const card = title.closest('article')!
    // Shut, it draws nothing: twenty-four drawings for a list nobody opens.
    expect(within(card).queryByRole('group', { name: /the plan, drawn/i })).toBeNull()

    await user.click(title)
    const drawing = within(card).getByRole('group', { name: /the plan, drawn/i })
    // In the world where Site A is gone, which is where the finding came from.
    const site = within(drawing).getByRole('button', { name: /^Site A\b/ })
    expect(site).toHaveAccessibleName(/not available/i)
    // And tagged as the thing the finding is about.
    expect(site).toHaveAccessibleName(/what this finding is about\.$/)
  })

  it('opens the map in the world the finding came out of', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/findings')
    // Every card renders its body so that printing gets the whole list, so the
    // link has to be taken from the one card rather than from the page.
    const title = await screen.findByText(/Losing Site A makes Vault and Daily unspendable/i)
    const card = title.closest('article')!
    await user.click(within(card).getByRole('button', { name: /draw this on the map/i }))

    // Not the default view of the map: the one where Site A is gone.
    expect(await screen.findByRole('heading', { name: /^what if$/i })).toBeInTheDocument()
    expect(
      screen.getByText(/Site A is destroyed or emptied\. Can you still spend/i)
    ).toBeInTheDocument()
  })
})

/**
 * The row of an item list, and not the box of the same name in the drawing
 * above the editor. The row is the one that opens.
 */
async function itemRow(name: RegExp): Promise<HTMLElement> {
  const named = await screen.findAllByRole('button', { name })
  const row = named.find((button) => button.hasAttribute('aria-expanded'))
  if (!row) throw new Error(`No item row named ${name}`)
  return row
}

describe('the repeated parts of an entity', () => {
  it('are rows that say what they are, shut, until you open one', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/keys')

    // The backup reads as a line, not as five fields.
    // Anchored, because the remove button beside it is "Remove Steel plate".
    const row = await itemRow(/^Steel plate/)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(row).toHaveTextContent(/Site A/)

    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Backup name')).toBeInTheDocument()
  })

  it('open a row that has just been added, because that is why you added it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/keys')
    await user.click(screen.getByRole('button', { name: /add backup/i }))

    const added = await itemRow(/^Backup 2/)
    expect(added).toHaveAttribute('aria-expanded', 'true')
    // And it says immediately what is still missing from it.
    expect(added).toHaveTextContent(/no place recorded/)
    // The one that was already there stays shut.
    expect(await itemRow(/^Steel plate/)).toHaveAttribute('aria-expanded', 'false')
  })

  it('use the same pattern for the ways to spend a wallet', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByText('Two of three, repaired'))

    goto('#/design/wallets')

    // Each way to spend is one card: its quorum open, the rest folded inside
    // it, and not listed a second time underneath.
    const everyday = await screen.findByRole('group', { name: 'Everyday: keys needed' })
    expect(everyday).toHaveTextContent(/2 of 3/)
    expect(screen.getByRole('group', { name: 'Inheritance: keys needed' })).toBeInTheDocument()
    expect(screen.getByText(/opens after 180 days/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /name, purpose, timelock/i })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /^Everyday.*2 of 3/ })).toBeNull()
  })

  it('will not offer to remove the only way a wallet can be spent', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/design/wallets')
    const wallets = await screen.findByRole('list', { name: /^wallets$/i })
    await user.click(within(wallets).getByText('Daily'))

    // One path, and no way to delete it from here: a wallet with none is a
    // description of coins nobody can move.
    expect(screen.queryByRole('button', { name: /Remove Phone/i })).not.toBeInTheDocument()
  })
})

describe('the map, as one instrument', () => {
  it('takes a box away on a click, and puts it back on the next', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    const verdicts = await screen.findByRole('list', { name: /what happens to each wallet/i })
    expect(verdicts).toHaveTextContent(/Vault\s*survives/)

    await user.click(screen.getByRole('button', { name: /^Site A.*place\./i }))
    // The answer is on the drawing, not below it.
    expect(verdicts).toHaveTextContent(/Vault\s*unspendable/)
    // What is gone is shown pressed in the list of things to take away, so the
    // list and the picture are one control.
    const takeAway = screen.getByRole('group', { name: 'Take something away' })
    expect(within(takeAway).getByRole('button', { name: 'Site A' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    // And several at once, which no single world in the list is.
    await user.click(screen.getByRole('button', { name: /^Site C.*place\./i }))
    expect(within(takeAway).getByRole('button', { name: 'Site C' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    await user.click(screen.getByRole('button', { name: /put everything back/i }))
    expect(verdicts).toHaveTextContent(/Vault\s*survives/)
  })

  it('answers about the box you clicked, without leaving the world you are in', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    await user.click(await screen.findByRole('button', { name: /^explain$/i }))
    await user.click(screen.getByRole('button', { name: /^Site A.*place\./i }))

    // Still on the map, now with an answer about that one box.
    expect(screen.getByRole('heading', { name: /^what if$/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Site A', level: 3 })).toBeInTheDocument()
    expect(screen.getByText(/what is kept here/i)).toBeInTheDocument()
    expect(screen.getByText(/Site A alone is enough to spend Daily/i)).toBeInTheDocument()
  })

  it('keeps editing as a deliberate act rather than the price of looking', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')
    await user.click(await screen.findByRole('button', { name: /^explain$/i }))
    await user.click(screen.getByRole('button', { name: /^Key A.*key\./i }))
    // Clicking the node did not navigate anywhere.
    expect(screen.getByRole('heading', { name: /^what if$/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^edit$/i }))
    expect(await screen.findByRole('heading', { name: /^keys$/i })).toBeInTheDocument()
  })
})

describe('what a page shows at rest', () => {
  it('lists every way the plan fails before it shows any one of them', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/recovery')

    // Fourteen routes, each one line: the verdict and how long it takes.
    // The chart above the list names its bars the same way, so the row is the
    // one of the two that opens.
    const named = await screen.findAllByRole('button', { name: /^Site B is destroyed or emptied/ })
    const row = named.find((button) => button.hasAttribute('aria-expanded')) as HTMLElement
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(row).toHaveTextContent(/same day, no travel/)

    // The steps are there when you ask for them. Scoped to the row, because
    // every route keeps its body in the document so that printing gets them all.
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    const body = within(row.closest('li') as HTMLElement)
    expect(body.getByText(/get the wallet configuration first/i)).toBeInTheDocument()
    expect(body.getByText(/collect from site a/i)).toBeInTheDocument()
  })

  it('opens a route from its bar on the chart', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/recovery')

    // Shut until asked for, and asked for from the picture rather than the list.
    const named = await screen.findAllByRole('button', { name: /^Signer B is lost or destroyed/ })
    const row = named.find((button) => button.hasAttribute('aria-expanded')) as HTMLElement
    const bar = named.find((button) => !button.hasAttribute('aria-expanded')) as HTMLElement
    expect(row).toHaveAttribute('aria-expanded', 'false')
    // The bar says how long, in words, not only in length.
    expect(bar).toHaveAccessibleName(/about a day/)
    await user.click(bar)
    expect(row).toHaveAttribute('aria-expanded', 'true')
  })

  it("opens the overview on the answer, in the engine's words", async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    const answer = await screen.findByRole('region', { name: 'Where it stands' })
    // Every wallet as it stands, by the verdict table's word.
    const wallets = within(answer).getByRole('list', { name: /each wallet as it stands/i })
    expect(wallets).toHaveTextContent(/Vault\s*survives/)
    expect(wallets).toHaveTextContent(/Daily\s*no spare/)
    // The sentence is the first line of what breaks it, said whole.
    const first = within(screen.getByRole('list', { name: /what breaks it/i })).getAllByRole(
      'button'
    )[0]!
    expect(first).toHaveTextContent(/^You are compelled, for 8 hours of travel/)
    expect(answer).toHaveTextContent(
      'If you are compelled, for 8 hours of travel, they can spend Vault and Daily.'
    )

    await user.click(within(answer).getByRole('button', { name: /see it in what if/i }))
    expect(window.location.hash).toMatch(/^#\/map\/./)
    expect(
      await screen.findByText(/You are compelled, for 8 hours of travel\. /)
    ).toBeInTheDocument()
  })

  it('opens the world a line of what breaks it names', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/overview')
    const list = await screen.findByRole('list', { name: /what breaks it/i })
    // Each line names the situation and what it does, in words as well as dots.
    const line = within(list).getByRole('button', { name: /^Site A is destroyed or emptied/ })
    expect(line).toHaveTextContent(/Vault: unspendable/)
    await user.click(line)

    expect(window.location.hash).toBe('#/map/location-lost%3Aloc_home')
    // And the map is drawing that world, not today.
    expect(
      await screen.findByText(/Site A is destroyed or emptied\. Can you still spend\?/)
    ).toBeInTheDocument()
  })

  it('says, by phase, how far the build has got and what is next', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/runbook')
    const rail = await screen.findByRole('navigation', { name: /phases/i })
    expect(
      within(rail).getByRole('button', { name: /phase 1, prepare: 0 of 3 done/i })
    ).toBeInTheDocument()
    expect(within(rail).getByText(/^Acquire 3 signing devices$/)).toBeInTheDocument()

    // Tick the first step and the rail moves on with it.
    await user.click(screen.getAllByRole('button', { name: 'Mark done' })[0])
    expect(
      within(rail).getByRole('button', { name: /phase 1, prepare: 1 of 3 done/i })
    ).toBeInTheDocument()
    expect(within(rail).getByText(/^Verify the firmware on every device/)).toBeInTheDocument()
  })

  it('says a phase-wide instruction once rather than once per key', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/runbook')

    // Three keys generated the same way: one paragraph, three ticks. Repeating
    // it three times is how a reader learns to skip the paragraphs.
    expect(await screen.findByText(/Generate Key A on Signer A/)).toBeInTheDocument()
    expect(screen.getByText(/Generate Key C on Signer C/)).toBeInTheDocument()
    expect(screen.getAllByText(/generate it on the device itself, offline/i)).toHaveLength(1)
  })

  it('folds the arithmetic under the map away rather than stacking it', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))

    goto('#/map')

    const table = await screen.findByRole('button', { name: /the same thing, as numbers/i })
    expect(table).toHaveAttribute('aria-expanded', 'false')
    await user.click(table)
    expect(screen.getByText(/what each place is enough for/i)).toBeInTheDocument()
  })
})

describe('checking in', () => {
  it('walks the due checks one at a time and records only what was done', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    const doneToday = () =>
      useStore.getState().plans[0].verifications.filter((check) => check.lastVerifiedAt === today())
        .length
    expect(doneToday()).toBe(0)

    goto('#/checkin')
    const progress = await screen.findByText(/^1 of (\d+)/)
    const total = Number(/of (\d+)/.exec(progress.textContent ?? '')![1])
    expect(total).toBeGreaterThan(2)

    await user.click(screen.getByRole('button', { name: 'Done today' }))
    // The answered check folds into the list; focus goes to the next one's
    // name rather than back to the top of the page.
    expect(document.activeElement).toHaveTextContent(/./)
    expect(document.activeElement?.tagName).toBe('H2')
    expect(screen.getByText(/^2 of \d+/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Could not do it' }))
    for (let n = 2; n < total; n += 1)
      await user.click(screen.getByRole('button', { name: 'Later' }))

    // One recorded, one listed as not done, and nothing said about how well it went.
    expect(screen.getByText(/1 recorded as done today, 1 could not be done/)).toBeInTheDocument()
    expect(screen.getByText('Could not be done')).toBeInTheDocument()
    expect(screen.queryByText(/well done|great|congrat/i)).toBeNull()
    expect(doneToday()).toBe(1)
  })
})

describe('taking things away by name', () => {
  it('takes a place away from its chip as a click on its box would, and puts it back', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    goto('#/map')
    const chips = await screen.findByRole('group', { name: 'Take something away' })
    const verdicts = () =>
      screen.getByRole('list', { name: /what happens to each wallet/i }).textContent
    expect(verdicts()).not.toMatch(/unspendable/)
    await user.click(within(chips).getByRole('button', { name: 'Site A' }))
    expect(within(chips).getByRole('button', { name: 'Site A' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(verdicts()).toMatch(/unspendable/)
    await user.click(within(chips).getByRole('button', { name: 'Site A' }))
    expect(verdicts()).not.toMatch(/unspendable/)
  })
})

describe('the plan running ahead of the world', () => {
  it('keeps what an applied change asks for, and ticks it off in the runbook', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    goto('#/overview')
    await user.click(
      await screen.findByRole('button', { name: /apply this change/i }, { timeout: 15000 })
    )

    const open = () => useStore.getState().plans[0].changes.filter((entry) => entry.doneAt === null)
    expect(open().length).toBeGreaterThan(0)

    // Undoing the change takes its errands with it, and redoing brings them back.
    await user.keyboard('{Control>}z{/Control}')
    expect(useStore.getState().plans[0].changes).toHaveLength(0)
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    expect(open().length).toBeGreaterThan(0)
    expect(await screen.findByText(/to make in the world/)).toBeInTheDocument()

    goto('#/runbook')
    const first = open()[0]
    await user.click(
      await screen.findByRole('button', { name: new RegExp(first.text.slice(0, 20)) })
    )
    expect(
      useStore.getState().plans[0].changes.find((entry) => entry.id === first.id)?.doneAt
    ).toBe(today())
  }, 30000)
})

describe('the theme', () => {
  it('starts as the system has it, and repaints the moment one is picked', async () => {
    reset()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Two of three, three sites/ }))
    expect(useStore.getState().preferences.theme).toBe('system')

    // The head script painted the system's choice before the app ran.
    act(() => document.documentElement.setAttribute('data-theme', 'light'))
    await user.click(await screen.findByRole('button', { name: /^Theme: light\. Switch to dark/ }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(useStore.getState().preferences.theme).toBe('dark')

    // The palette names the theme on the screen and changes it the same way.
    await user.keyboard('{Control>}k{/Control}')
    await user.type(
      await screen.findByRole('combobox', { name: /go to/i }),
      'switch to the light theme'
    )
    await user.keyboard('{Enter}')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(useStore.getState().preferences.theme).toBe('light')
  })
})
