'use client'

import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Fingerprint, KeyRound, MonitorSmartphone, X } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { useAccount } from '@/lib/account/account.ts'
import { passkeysSupported } from '@/lib/account/passkey.ts'

const never = () => () => undefined
/** Whether this browser can make and use passkeys; false while prerendering. */
function useCanPasskey(): boolean {
  return useSyncExternalStore(never, passkeysSupported, () => false)
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function minutesLeft(until: string): number {
  return Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000))
}

/** On a browser that holds the key: show a code another browser can open it with. */
export function OfferKey() {
  const [offer, setOffer] = useState<{ code: string; expiresAt: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!offer) return
    const timer = setInterval(() => tick((value) => value + 1), 15_000)
    return () => clearInterval(timer)
  }, [offer])

  if (offer && minutesLeft(offer.expiresAt) > 0)
    return (
      <div className="space-y-2">
        <p className="text-[0.8125rem] text-muted">
          On the other browser, sign in, open Account and type this code. It works for{' '}
          {minutesLeft(offer.expiresAt)} more minutes, and the service never sees it.
        </p>
        <p
          className="mono select-all text-[1.4rem] font-semibold tracking-[0.18em] text-strong"
          aria-label="Code for the other browser"
        >
          {offer.code}
        </p>
        <Button
          size="sm"
          variant="ghost"
          icon={<X className="size-3.5" aria-hidden />}
          onClick={async () => {
            await useAccount.getState().cancelOffer()
            setOffer(null)
          }}
        >
          Cancel
        </Button>
      </div>
    )
  return (
    <div className="space-y-2">
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      <Button
        size="sm"
        icon={<MonitorSmartphone className="size-3.5" aria-hidden />}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setProblem(null)
          try {
            setOffer(await useAccount.getState().offerKey())
          } catch (error) {
            setProblem(message(error))
          } finally {
            setBusy(false)
          }
        }}
      >
        Add another browser
      </Button>
    </div>
  )
}

/** On a browser that holds the key: the passkeys that can open it in another, and a way to add one. */
export function Passkeys() {
  const passkeys = useAccount((state) => state.summary?.passkeys)
  const supported = useCanPasskey()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  if (!passkeys) return null
  return (
    <div className="space-y-2">
      <h3 className="text-[0.8125rem] font-medium text-strong">Passkeys</h3>
      <p className="text-[0.8125rem] leading-relaxed text-muted">
        A passkey opens your plans in a new browser with your fingerprint, face or device PIN, and
        no code from this one. Your passkey manager keeps it and syncs it to your other devices; the
        account keeps only its key sealed under a secret the passkey alone can produce.
      </p>
      {passkeys.length ? (
        <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[0.875rem]"
            >
              <span>
                <span className="text-strong">{passkey.provider ?? 'A passkey'}</span>
                <span className="ml-2 text-[0.75rem] text-faint">
                  added {new Date(passkey.createdAt).toLocaleDateString()}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  setProblem(null)
                  setAdded(null)
                  try {
                    await useAccount.getState().removePasskey(passkey.id)
                  } catch (error) {
                    setProblem(message(error))
                  }
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="text-[0.8125rem] text-muted">
          {added}
        </p>
      ) : null}
      {supported ? (
        <Button
          size="sm"
          icon={<Fingerprint className="size-3.5" aria-hidden />}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setProblem(null)
            setAdded(null)
            try {
              const { provider } = await useAccount.getState().addPasskey()
              setAdded(
                `Added${provider ? ` to ${provider}` : ''}. A browser where you sign in can now open your plans with it.`
              )
            } catch (error) {
              setProblem(message(error))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Waiting for the passkey…' : 'Add a passkey'}
        </Button>
      ) : (
        <p className="text-[0.8125rem] text-faint">This browser cannot make passkeys.</p>
      )}
    </div>
  )
}

/** On a browser that does not hold the key yet: unlock a passkey that does. */
export function UnlockWithPasskey() {
  const count = useAccount((state) => state.summary?.passkeys.length ?? 0)
  const supported = useCanPasskey()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!count || !supported) return null
  return (
    <div className="mb-5 space-y-3 border-b border-line pb-5">
      <p className="text-[0.8125rem] leading-relaxed text-muted">
        Your plans in the account are sealed with a key this browser does not have yet. A passkey
        you added on another device can open it here.
      </p>
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      <Button
        variant="primary"
        icon={<Fingerprint className="size-3.5" aria-hidden />}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setProblem(null)
          try {
            await useAccount.getState().unlockWithPasskey()
          } catch (error) {
            setProblem(message(error))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Waiting for the passkey…' : 'Open with a passkey'}
      </Button>
    </div>
  )
}

/** On a browser that does not hold the key yet: type the code another one shows. */
export function RedeemKey() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await useAccount.getState().redeem(code)
    } catch (error) {
      setProblem(message(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[0.8125rem] leading-relaxed text-muted">
        Or use a browser that has the key: open Account there and choose{' '}
        <strong className="font-medium text-body">Add another browser</strong>, then type the code
        it shows here. Only your browsers, your passkeys and your connected assistants hold the key.
      </p>
      <div className="space-y-1.5">
        <label htmlFor={id} className="label">
          Code from your other browser
        </label>
        <input
          id={id}
          className="input mono w-full max-w-[16rem] uppercase tracking-[0.15em]"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="XXXX-XXXX-XX"
        />
      </div>
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="primary"
        disabled={busy || code.replace(/[\s-]/g, '').length !== 10}
        icon={<KeyRound className="size-3.5" aria-hidden />}
      >
        {busy ? 'Opening…' : 'Open my account here'}
      </Button>
    </form>
  )
}
