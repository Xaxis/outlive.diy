'use client'

import { useId, useState, type FormEvent } from 'react'
import { ArrowRight, Mail } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { AccountError, accountApi } from '@/lib/account/client.ts'
import { useAccount } from '@/lib/account/account.ts'

/**
 * Sign in or make an account with a code mailed to an address. One form for
 * both: the service answers a new address and a known one the same way, so
 * the page cannot tell either, and does not pretend to.
 */
export function SignIn({ onSignedIn }: { onSignedIn?: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const emailId = useId()
  const codeId = useId()

  async function askForCode(event?: FormEvent) {
    event?.preventDefault()
    // Said when pressed rather than a button greyed out until then, which
    // read as broken and never said why.
    if (!email.includes('@')) {
      setProblem('Type the address the code should go to.')
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await accountApi.askForCode(email)
      setStep('code')
      setCode('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      const { account } = await accountApi.verify(email, code)
      await useAccount.getState().signedIn(account.id, account.keyCheck)
      onSignedIn?.()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      if (error instanceof AccountError && (error.code === 'no_code' || error.code === 'used_up'))
        setStep('email')
    } finally {
      setBusy(false)
    }
  }

  return step === 'email' ? (
    <form onSubmit={askForCode} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <label htmlFor={emailId} className="label">
          Email address
        </label>
        <input
          id={emailId}
          className="input w-full max-w-[24rem]"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
      </div>
      <p className="max-w-[34rem] text-[0.8125rem] leading-relaxed text-muted">
        We send a code to it. The address is used to send that code and is not kept: the account is
        found by a keyed hash of it.
      </p>
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="primary"
        disabled={busy}
        icon={<Mail className="size-3.5" aria-hidden />}
      >
        {busy ? 'Sending…' : 'Send me a code'}
      </Button>
    </form>
  ) : (
    <form onSubmit={verify} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <label htmlFor={codeId} className="label">
          The code sent to {email}
        </label>
        <input
          id={codeId}
          className="input mono w-full max-w-[12rem] tracking-[0.2em]"
          autoComplete="one-time-code"
          inputMode="numeric"
          autoFocus
          maxLength={10}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/[^\d\s-]/g, ''))}
          placeholder="1234 5678"
        />
      </div>
      <p className="max-w-[34rem] text-[0.8125rem] leading-relaxed text-muted">
        It works once, for ten minutes, in this browser only.
      </p>
      {problem ? (
        <p role="alert" className="text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={busy || code.replace(/\D/g, '').length !== 8}
          icon={<ArrowRight className="size-3.5" aria-hidden />}
        >
          {busy ? 'Checking…' : 'Sign in'}
        </Button>
        <Button variant="ghost" onClick={() => void askForCode()} disabled={busy}>
          Send another
        </Button>
        <Button variant="ghost" onClick={() => setStep('email')} disabled={busy}>
          Use another address
        </Button>
      </div>
    </form>
  )
}
