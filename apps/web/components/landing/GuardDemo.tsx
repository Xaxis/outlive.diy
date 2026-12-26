'use client'

import { useMemo, useState } from 'react'
import { Check, ShieldX, TriangleAlert } from 'lucide-react'
import { BIP39_ENGLISH, inspect } from '@outlive/core'
import { cn } from '@/lib/cn.ts'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/** Twelve words drawn at random, made up on the spot, never anybody's seed. */
function madeUpSeed(): string {
  return Array.from(
    { length: 12 },
    () => BIP39_ENGLISH[Math.floor(Math.random() * BIP39_ENGLISH.length)]
  ).join(' ')
}

/** Something shaped like an extended public key, made up on the spot. */
function madeUpKey(): string {
  return `xpub6${Array.from({ length: 106 }, () => BASE58[Math.floor(Math.random() * 58)]).join('')}`
}

// Every word here is checked: "a hardware wallet" and "a bank safe" run three
// BIP-39 words together and earn a warning, which is not what an example of a
// clean description should show. The landing test holds it to no warning.
const DESCRIPTION =
  'Two of three. Signer A at home with its steel plate, Signer B at a relative’s house, Signer C in a bank box.'

/**
 * The guard every field on this site runs, as a field to try it on.
 *
 * "It refuses key material" is the promise the whole product rests on, and a
 * promise is easier to believe after watching it kept. The samples are made
 * up in the browser when pressed, and nothing typed here goes anywhere.
 */
export function GuardDemo() {
  const [text, setText] = useState('')
  const result = useMemo(() => inspect(text), [text])
  const hit = result.hits.find((entry) => entry.strength === 'refuse') ?? result.hits[0] ?? null

  return (
    <section
      aria-labelledby="guard-demo"
      className="mx-auto w-full max-w-[80rem] px-5 py-16 sm:px-8 lg:py-24"
    >
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,40rem)] lg:gap-16">
        <div>
          <h2
            id="guard-demo"
            className="display max-w-[30rem] text-[2rem] leading-[1.1] sm:text-[2.5rem]"
          >
            Try to give it a seed phrase.
          </h2>
          <p className="mt-5 max-w-[32rem] text-[1.0625rem] leading-relaxed text-muted">
            Every field on this site runs this check, and so does every plan file the moment it is
            opened. A seed phrase, an extended key, a private key or an address is refused before it
            is stored, so none can end up here by accident.
          </p>
        </div>

        <div className="panel p-5 sm:p-6">
          <label htmlFor="guard-try" className="text-[0.8125rem] font-medium text-strong">
            Type or paste anything
          </label>
          <textarea
            id="guard-try"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            placeholder="A seed phrase, an xpub, an address, or a description of where things are"
            className="textarea mt-2 w-full resize-none font-mono text-[0.875rem] leading-relaxed"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ['A made-up seed phrase', madeUpSeed],
                ['A made-up extended key', madeUpKey],
                ['A description', () => DESCRIPTION],
              ] as const
            ).map(([label, make]) => (
              <button
                key={label}
                type="button"
                onClick={() => setText(make())}
                className="rounded-[var(--radius-control)] border border-line bg-surface px-2.5 py-1 text-[0.8125rem] text-body transition-colors hover:border-line-strong hover:text-strong"
              >
                {label}
              </button>
            ))}
          </div>

          <div
            aria-live="polite"
            className={cn(
              'mt-4 flex gap-3 rounded-[var(--radius-control)] px-4 py-3 text-[0.875rem] leading-relaxed',
              !text.trim()
                ? 'bg-sunken text-muted'
                : hit?.strength === 'refuse'
                  ? 'bg-critical/[0.09] text-body'
                  : hit
                    ? 'bg-medium/[0.1] text-body'
                    : 'bg-ok/[0.09] text-body'
            )}
          >
            {!text.trim() ? (
              <p>Whatever you put here is checked as you type, in this page.</p>
            ) : hit?.strength === 'refuse' ? (
              <>
                <ShieldX className="mt-0.5 size-4 flex-none text-critical" aria-hidden />
                <p>
                  <span className="font-semibold text-critical">Refused.</span> {hit.reason}{' '}
                  <span className="text-muted">{hit.instead}</span>
                </p>
              </>
            ) : hit ? (
              <>
                <TriangleAlert className="mt-0.5 size-4 flex-none text-medium" aria-hidden />
                <p>
                  <span className="font-semibold text-medium">Kept, with a warning.</span>{' '}
                  {hit.reason} <span className="text-muted">{hit.instead}</span>
                </p>
              </>
            ) : (
              <>
                <Check className="mt-0.5 size-4 flex-none text-ok" aria-hidden />
                <p>
                  <span className="font-semibold text-ok">Accepted.</span> Roles and places, which
                  is all a plan here holds.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
