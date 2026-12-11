'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Check, PlugZap, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { Segmented } from '@/components/ui/Field.tsx'
import { Callout, Panel } from '@/components/ui/Surface.tsx'
import { SignIn } from '@/components/account/SignIn.tsx'
import { RedeemKey } from '@/components/account/AddBrowser.tsx'
import { Holdings } from '@/components/account/Holdings.tsx'
import { keptPlanIds, useAccount } from '@/lib/account/account.ts'
import { accountApi, type ConnectRequest } from '@/lib/account/client.ts'
import { readAccount } from '@/lib/storage.ts'
import { useStore } from '@/lib/store.ts'
import { SITE_ORIGIN } from '@/lib/operator.ts'
import { OperatorNote } from '@/components/shell/OperatorNote.tsx'

/**
 * The consent page an assistant opens. It says who is asking and where access
 * would go (named from the return address, never from what the client calls
 * itself), what the assistant would and would not get, and lets the reader
 * choose read-only, pick which plans it can see, or say no. Nothing is sent
 * until they press a button.
 */
const noSubscription = () => () => undefined

export function ConnectView() {
  // The query never changes while this page is open; read it once the page
  // runs, and nothing on the prerendered document.
  const search = useSyncExternalStore(
    noSubscription,
    () => window.location.search.slice(1),
    () => null
  )
  const params = useMemo(
    () => (search === null ? null : Object.fromEntries(new URLSearchParams(search))),
    [search]
  )
  const [request, setRequest] = useState<ConnectRequest | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const status = useAccount((state) => state.status)
  const problem =
    params && !params.client_id
      ? `This page is where an assistant sends you to approve it. Start from the assistant: add ${SITE_ORIGIN}/mcp as a connector there.`
      : failure

  useEffect(() => {
    if (search === null || !params?.client_id) return
    useStore.getState().hydrate()
    accountApi
      .connectRequest(search)
      .then(async (answer) => {
        setRequest(answer)
        if (answer.signedIn && !readAccount()) {
          // Signed in here before this browser kept a record of it.
          const summary = await accountApi.summary()
          await useAccount.getState().signedIn(summary.id, summary.keyCheck)
        } else await useAccount.getState().start()
        if (!answer.signedIn) useAccount.setState({ status: 'signed-out' })
      })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)))
  }, [search, params])

  return (
    <main id="main" className="mx-auto w-full max-w-2xl px-5 py-10 lg:py-14">
      <p className="eyebrow mb-1">outlive.diy</p>
      <h1 className="text-2xl font-semibold tracking-[-0.015em] text-strong">
        {request ? `Connect ${request.client.destination} to your plans` : 'Connect an assistant'}
      </h1>
      <OperatorNote className="mt-2 text-sm text-muted" />
      {problem ? (
        <div className="mt-6">
          <Callout tone="danger" title="This request cannot be approved">
            <p>{problem}</p>
          </Callout>
        </div>
      ) : !request || !params ? (
        <p className="mt-4 text-sm text-muted">Reading the request…</p>
      ) : (
        <div className="mt-6 space-y-5">
          {status === 'signed-out' || status === 'none' ? (
            <Panel className="p-4">
              <p className="mb-4 text-[0.875rem] leading-relaxed text-muted">
                Sign in to your outlive.diy account, or make one, to connect{' '}
                {request.client.destination}.
              </p>
              <SignIn />
            </Panel>
          ) : null}
          {status === 'loading' ? (
            <p className="text-sm text-muted">Opening your account…</p>
          ) : null}
          {status === 'needs-key' ? (
            <Panel className="p-4">
              <RedeemKey />
            </Panel>
          ) : null}
          {status === 'offline' ? (
            <Callout tone="warn" title="The account could not be reached">
              <p>{useAccount.getState().problem}</p>
            </Callout>
          ) : null}
          {status === 'ready' ? <Consent params={params} request={request} /> : null}
        </div>
      )}
    </main>
  )
}

function Consent({ params, request }: { params: Record<string, string>; request: ConnectRequest }) {
  const plans = useStore((state) => state.plans)
  const remote = useAccount((state) => state.remote)
  const [allowChanges, setAllowChanges] = useState<'read' | 'write'>(
    request.scope.includes('write') ? 'write' : 'read'
  )
  const kept = useMemo(() => keptPlanIds(), [remote]) // eslint-disable-line react-hooks/exhaustive-deps
  const unkept = plans.filter((plan) => !kept.has(plan.id))
  const [toKeep, setToKeep] = useState<Set<string>>(
    () => new Set(kept.size === 0 && unkept[0] ? [unkept[0].id] : [])
  )
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const visible = [
    ...plans.filter((plan) => kept.has(plan.id)),
    ...unkept.filter((plan) => toKeep.has(plan.id)),
  ]

  async function approve() {
    setBusy(true)
    setProblem(null)
    try {
      for (const id of toKeep) await useAccount.getState().keep(id)
      const key = useAccount.getState().dataKey()
      if (!key) throw new Error('This browser does not hold the account’s key.')
      const { redirect } = await accountApi.approve(params, allowChanges === 'write', key)
      window.location.assign(redirect)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }

  async function deny() {
    setBusy(true)
    try {
      const { redirect } = await accountApi.deny(params)
      window.location.assign(redirect)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }

  return (
    <>
      <Panel className="p-4">
        <p className="flex items-center gap-2 text-[0.9375rem] text-strong">
          <PlugZap className="size-4 text-accent" aria-hidden />
          <span>
            Access would go to{' '}
            <strong className="font-semibold">{request.client.destination}</strong>
            {request.client.host ? (
              <span className="text-muted"> ({request.client.host})</span>
            ) : null}
            .
          </span>
        </p>
        {request.client.name !== request.client.destination ? (
          <p className="mt-1 text-[0.8125rem] text-faint">
            It calls itself “{request.client.name}”.
          </p>
        ) : null}

        <div className="mt-4 space-y-2">
          <p className="label">What it may do</p>
          <Segmented
            value={allowChanges}
            onChange={setAllowChanges}
            options={[
              { value: 'read', label: 'Read only' },
              { value: 'write', label: 'Read and change' },
            ]}
          />
          <p className="text-[0.8125rem] leading-relaxed text-muted">
            {allowChanges === 'write'
              ? 'It can review your plans, answer what if, and change them: apply fixes, move things, record checks you tell it you did. Every change is a new version you can undo, and comes with the errands it creates.'
              : 'It can review your plans, list what could go wrong and draft the documents. It cannot change anything.'}
          </p>
        </div>

        <div className="mt-5 space-y-2">
          <p className="label">Which plans it can see</p>
          {plans.length === 0 && remote.length === 0 ? (
            <p className="text-[0.8125rem] text-muted">
              Your account holds no plans yet.{' '}
              {allowChanges === 'write'
                ? 'It can build one with you.'
                : 'Allow changes if you want it to build one with you.'}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {plans.map((plan) => {
                const isKept = kept.has(plan.id)
                return (
                  <li key={plan.id}>
                    <label className="flex items-center gap-2 text-[0.875rem]">
                      <input
                        type="checkbox"
                        checked={isKept || toKeep.has(plan.id)}
                        disabled={isKept || busy}
                        onChange={(event) =>
                          setToKeep((current) => {
                            const next = new Set(current)
                            if (event.target.checked) next.add(plan.id)
                            else next.delete(plan.id)
                            return next
                          })
                        }
                      />
                      <span className="text-strong">{plan.name}</span>
                      <span className="text-[0.75rem] text-faint">
                        {isKept
                          ? 'in your account'
                          : toKeep.has(plan.id)
                            ? 'will be kept in your account'
                            : 'this browser only'}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-[0.8125rem] leading-relaxed text-muted">
            It sees the plans in your account:{' '}
            {visible.length === 0 ? 'none yet' : visible.map((plan) => plan.name).join(', ')}.
            Ticking one keeps it there, sealed in this browser first.
          </p>
        </div>

        <ul className="mt-5 space-y-1 text-[0.8125rem] text-muted">
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
            It never gets your email address, and outlive.diy has no place for seed words, keys or
            addresses.
          </li>
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
            Disconnect it any time from Assistants and account, and its tokens stop working.
          </li>
        </ul>

        {problem ? (
          <p role="alert" className="mt-4 text-[0.8125rem] text-critical">
            {problem}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void approve()}
            icon={<Check className="size-3.5" aria-hidden />}
          >
            Connect {request.client.destination}
          </Button>
          <Button
            disabled={busy}
            onClick={() => void deny()}
            icon={<X className="size-3.5" aria-hidden />}
          >
            Do not connect
          </Button>
        </div>
      </Panel>
      <details className="text-[0.8125rem] text-muted">
        <summary className="cursor-pointer text-body">What your account holds</summary>
        <div className="mt-3">
          <Holdings compact />
        </div>
      </details>
    </>
  )
}
