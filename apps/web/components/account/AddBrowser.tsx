'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { KeyRound, MonitorSmartphone, X } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { useAccount } from '@/lib/account/account.ts'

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
            setProblem(error instanceof Error ? error.message : String(error))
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
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[0.8125rem] leading-relaxed text-muted">
        Your plans in the account are sealed with a key only your browsers and your connected
        assistants hold, and this browser does not have it yet. On a browser that does, open Account
        and choose <strong className="font-medium text-body">Add another browser</strong>, then type
        the code it shows here.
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
