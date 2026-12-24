'use client'

import { useState } from 'react'
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  LogOut,
  PlugZap,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { Dialog } from '@/components/ui/Dialog.tsx'
import { Disclosure } from '@/components/ui/Disclosure.tsx'
import {
  MEASURE,
  Callout,
  Panel,
  Section,
  SectionHeading,
  ViewHeader,
} from '@/components/ui/Surface.tsx'
import { SignIn } from '@/components/account/SignIn.tsx'
import { Holdings } from '@/components/account/Holdings.tsx'
import {
  OfferKey,
  Passkeys,
  RedeemKey,
  UnlockWithPasskey,
} from '@/components/account/AddBrowser.tsx'
import { keptPlanIds, useAccount } from '@/lib/account/account.ts'
import { AccountError } from '@/lib/account/client.ts'
import { useStore } from '@/lib/store.ts'
import { OperatorNote } from '@/components/shell/OperatorNote.tsx'

/**
 * The account: optional, and here to do two things a browser alone cannot,
 * which are to let an assistant work on a plan and to open it somewhere else.
 * The page leads with those, says what the account keeps in the same words
 * the docs and the tests use, and keeps every way out (disconnect, sign out,
 * delete) one click from where it is needed.
 */

/** The live origin's, or this one's when running locally. */
const mcpUrl = () =>
  `${typeof window === 'undefined' ? 'https://outlive.diy' : window.location.origin}/mcp`

export function ago(when: string | number | null): string {
  if (when === null) return 'never'
  const seconds = Math.round((Date.now() - new Date(when).getTime()) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return `${days} days ago`
}

const TOOL_WORDS: Record<string, string> = {
  list_plans: 'listed your plans',
  review_plan: 'reviewed a plan',
  get_plan: 'read a plan',
  list_findings: 'read the findings',
  explain_finding: 'looked at a finding’s fixes',
  list_situations: 'listed what could go wrong',
  what_if: 'tried a what if',
  recovery_routes: 'read the recovery routes',
  get_document: 'read a document',
  checks_due: 'read the checks due',
  compare_plans: 'compared two plans',
  create_plan: 'made a plan',
  apply_fix: 'applied a fix',
  make_next_move: 'made the next move',
  apply_template: 'added a template',
  add_to_plan: 'added something',
  move_to: 'moved something',
  set_threshold: 'changed a threshold',
  set_purpose: 'changed the purpose',
  remove_from_plan: 'removed something',
  record_check: 'recorded a check',
  mark_done: 'ticked something off',
  undo_last_change: 'undid its last change',
}

export function AccountView() {
  const status = useAccount((state) => state.status)
  const problem = useAccount((state) => state.problem)

  return (
    <div className={MEASURE.read}>
      <ViewHeader
        eyebrow="Connect"
        title="Account and assistants"
        question="Connect Claude or ChatGPT to your plan, and open it from another browser. Everything else works without an account, and your plans stay in this browser unless you keep them in it."
      />
      <OperatorNote className="mb-4 text-sm text-muted" />
      {status === 'none' || status === 'signed-out' ? (
        <SignedOut returning={status === 'signed-out'} />
      ) : null}
      {status === 'loading' ? <p className="text-sm text-muted">Opening your account…</p> : null}
      {status === 'offline' ? (
        <Callout tone="warn" title="The account could not be reached">
          <p>{problem}</p>
          <div className="mt-3">
            <Button
              size="sm"
              icon={<RefreshCw className="size-3.5" aria-hidden />}
              onClick={() => void useAccount.getState().refresh()}
            >
              Try again
            </Button>
          </div>
        </Callout>
      ) : null}
      {status === 'needs-key' ? <NeedsKey /> : null}
      {status === 'ready' ? <Ready /> : null}
    </div>
  )
}

function SignedOut({ returning }: { returning: boolean }) {
  return (
    <div className="space-y-10">
      <Panel className="p-5 sm:p-6">
        <SectionHeading title={returning ? 'Sign in again' : 'Sign in or make an account'} />
        <ul className="mb-4 space-y-1.5 text-[0.875rem] leading-relaxed text-muted">
          <li>
            <strong className="font-medium text-strong">Connect an assistant.</strong> Claude,
            ChatGPT or any MCP client can review your plan, answer what if, and make the fixes the
            engine finds, with the same answers this page gives.
          </li>
          <li>
            <strong className="font-medium text-strong">Open a plan from another browser.</strong>{' '}
            Keep it in your account and it follows you, sealed.
          </li>
          <li>
            <strong className="font-medium text-strong">Nobody else can read it.</strong> Plans are
            sealed in this browser before they leave it, under a key the service does not keep.
          </li>
        </ul>
        <SignIn />
      </Panel>
      <Section>
        <SectionHeading title="What an account holds" />
        <Holdings />
      </Section>
    </div>
  )
}

function NeedsKey() {
  const [resetting, setResetting] = useState(false)
  return (
    <div className="space-y-5">
      <Panel className="p-5 sm:p-6">
        <SectionHeading title="Open your account in this browser" />
        <UnlockWithPasskey />
        <RedeemKey />
        <div className="mt-5 border-t border-line pt-4">
          <Disclosure title="No browser has the key any more?" size="aside">
            <p className="mb-3 text-[0.8125rem] leading-relaxed text-muted">
              You can start the key over. The plans the account holds were sealed under the old one
              and nobody can open them any more, so they are deleted, and every connected assistant
              is disconnected. Plans in this browser are not touched, and you can keep them in the
              account again afterwards.
            </p>
            <Button size="sm" variant="danger" onClick={() => setResetting(true)}>
              Start the key over
            </Button>
          </Disclosure>
        </div>
      </Panel>
      <SignOutRow />
      <ConfirmByAddress
        open={resetting}
        onClose={() => setResetting(false)}
        title="Start the key over"
        description="Type the address this account signs in with. The plans sealed under the old key are deleted from the account and every assistant is disconnected."
        action="Start over"
        run={(email) => useAccount.getState().resetKey(email)}
      />
    </div>
  )
}

function Ready() {
  return (
    <div className="space-y-10">
      <ConnectAssistant />
      <KeptPlans />
      <Assistants />
      <Browsers />
      <Section>
        <SectionHeading title="What your account holds" />
        <Holdings />
      </Section>
      <SignOutRow deletable />
    </div>
  )
}

function ConnectAssistant() {
  const [copied, setCopied] = useState(false)
  const MCP_URL = mcpUrl()
  return (
    <Section>
      <SectionHeading
        title="Connect an assistant"
        hint="The assistant sends you back here to approve it, and you choose whether it may change plans. It sees only the plans you keep in your account."
      />
      <div className="flex flex-wrap items-center gap-2">
        <code className="mono rounded-[var(--radius-control)] border border-line bg-sunken px-2.5 py-1.5 text-[0.875rem] text-strong select-all">
          {MCP_URL}
        </code>
        <Button
          size="sm"
          icon={
            copied ? (
              <Check className="size-3.5" aria-hidden />
            ) : (
              <Copy className="size-3.5" aria-hidden />
            )
          }
          onClick={() => {
            void navigator.clipboard?.writeText(MCP_URL)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <ol className="mt-4 grid gap-3 text-[0.8125rem] leading-relaxed text-muted sm:grid-cols-3">
        <li>
          <p className="font-medium text-strong">Claude</p>
          In Settings, Connectors, add a custom connector with this address, then Connect.
        </li>
        <li>
          <p className="font-medium text-strong">ChatGPT</p>
          In Settings, Apps and connectors, create a connector with this address and OAuth, then
          Connect.
        </li>
        <li>
          <p className="font-medium text-strong">Claude Code and others</p>
          <code className="mono text-xs text-body">
            claude mcp add --transport http outlive {MCP_URL}
          </code>
          , or this address in any MCP client.
        </li>
      </ol>
      <p className="mt-4 text-[0.8125rem] leading-relaxed text-muted">
        Then ask it to review your plan. It is told never to ask for seed words, keys or addresses,
        and everything it passes goes through the same guard as this page.
      </p>
    </Section>
  )
}

function KeptPlans() {
  const plans = useStore((state) => state.plans)
  const remote = useAccount((state) => state.remote)
  const syncing = useAccount((state) => state.syncing)
  const lastSyncAt = useAccount((state) => state.lastSyncAt)
  const problem = useAccount((state) => state.problem)
  const [busy, setBusy] = useState<string | null>(null)
  const kept = keptPlanIds()
  void remote
  const run = async (planId: string, work: () => Promise<void>) => {
    setBusy(planId)
    try {
      await work()
    } catch (error) {
      useStore.getState().notify({
        tone: 'error',
        message: 'That did not work',
        detail: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(null)
    }
  }
  return (
    <Section>
      <SectionHeading
        title="Plans in your account"
        hint="A plan you keep here is sealed in this browser and copied to your account, where your assistants and your other browsers can open it. A change made in either place reaches the other."
        actions={
          <span className="flex items-center gap-1.5 text-xs text-faint" aria-live="polite">
            {syncing ? (
              <RefreshCw className="size-3 animate-spin motion-reduce:animate-none" aria-hidden />
            ) : null}
            {syncing ? 'Syncing' : lastSyncAt ? `Up to date ${ago(lastSyncAt)}` : null}
          </span>
        }
      />
      {problem ? (
        <p role="alert" className="mb-3 text-[0.8125rem] text-critical">
          {problem}
        </p>
      ) : null}
      {plans.length === 0 ? (
        <p className="text-[0.875rem] text-muted">
          There are no plans in this browser yet. Build one, or connect an assistant and ask it to.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
          {plans.map((plan) => {
            const isKept = kept.has(plan.id)
            return (
              <li
                key={plan.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-2 text-[0.875rem]">
                  {isKept ? (
                    <Cloud className="size-4 shrink-0 text-accent" aria-hidden />
                  ) : (
                    <CloudOff className="size-4 shrink-0 text-faint" aria-hidden />
                  )}
                  <span className="truncate text-strong">{plan.name}</span>
                  <span className="text-xs text-faint">
                    {isKept ? 'in your account' : 'this browser only'}
                  </span>
                </span>
                {isKept ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === plan.id}
                    onClick={() => void run(plan.id, () => useAccount.getState().release(plan.id))}
                  >
                    Remove from account
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    disabled={busy === plan.id}
                    onClick={() => void run(plan.id, () => useAccount.getState().keep(plan.id))}
                  >
                    Keep in account
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function Assistants() {
  const summary = useAccount((state) => state.summary)
  if (!summary) return null
  const names = new Map(summary.assistants.map((entry) => [entry.id, entry.name]))
  return (
    <Section>
      <SectionHeading
        title="Connected assistants"
        hint="Each one holds tokens that can open the plans in your account. Disconnecting deletes them here, and the assistant can no longer use them."
      />
      {summary.assistants.length === 0 ? (
        <p className="text-[0.875rem] text-muted">
          None yet. Add the address above to Claude or ChatGPT to connect one.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
          {summary.assistants.map((assistant) => (
            <li
              key={assistant.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
            >
              <span className="text-[0.875rem]">
                <span className="flex items-center gap-1.5 font-medium text-strong">
                  <PlugZap className="size-3.5 text-accent" aria-hidden />
                  {assistant.name}
                </span>
                <span className="text-xs text-faint">
                  {assistant.canChange ? 'Can read and change plans' : 'Can read plans'} · connected{' '}
                  {ago(assistant.connectedAt)} · last used {ago(assistant.lastUsedAt)}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<Unplug className="size-3.5" aria-hidden />}
                onClick={() => void useAccount.getState().disconnect(assistant.id)}
              >
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
      {summary.activity.length ? (
        <div className="mt-4">
          <Disclosure title="What they did recently" size="aside">
            <ul className="space-y-1 text-[0.8125rem] text-muted">
              {summary.activity.slice(0, 25).map((entry, index) => (
                <li key={`${entry.at}-${index}`}>
                  <span className="text-body">
                    {(entry.assistant && names.get(entry.assistant)) ?? 'A disconnected assistant'}
                  </span>{' '}
                  {TOOL_WORDS[entry.tool] ?? entry.tool.replace(/_/g, ' ')}
                  {entry.changed ? ' (changed a plan)' : ''}, {ago(entry.at)}
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      ) : null}
    </Section>
  )
}

function Browsers() {
  const summary = useAccount((state) => state.summary)
  if (!summary) return null
  return (
    <Section>
      <SectionHeading
        title="Where you are signed in"
        hint="A new browser opens your plans with a passkey, or with a code this one shows. The service never sees the key either way."
      />
      <ul className="mb-4 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
        {summary.sessions.map((session) => (
          <li
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[0.875rem]"
          >
            <span>
              <span className="text-strong">{session.label}</span>
              <span className="ml-2 text-xs text-faint">
                {session.current ? 'this browser' : `last used ${ago(session.lastUsedAt)}`}
              </span>
            </span>
            {session.current ? null : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void useAccount.getState().endSession(session.id)}
              >
                Sign it out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="space-y-5">
        <Passkeys />
        <div className="space-y-2 border-t border-line pt-4">
          <h3 className="text-[0.8125rem] font-medium text-strong">A code instead</h3>
          <OfferKey />
        </div>
      </div>
    </Section>
  )
}

function SignOutRow({ deletable = false }: { deletable?: boolean }) {
  const [deleting, setDeleting] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
      <Button
        size="sm"
        icon={<LogOut className="size-3.5" aria-hidden />}
        onClick={() => void useAccount.getState().signOut()}
      >
        Sign out
      </Button>
      <Button size="sm" variant="ghost" onClick={() => useAccount.getState().forget()}>
        Forget the account on this browser
      </Button>
      {deletable ? (
        <>
          <Button
            size="sm"
            variant="danger"
            icon={<Trash2 className="size-3.5" aria-hidden />}
            onClick={() => setDeleting(true)}
          >
            Delete the account
          </Button>
          <ConfirmByAddress
            open={deleting}
            onClose={() => setDeleting(false)}
            title="Delete the account"
            description="Type the address this account signs in with. The account, every plan in it and every connected assistant are deleted at once, and nothing is kept. Plans in this browser are not touched."
            action="Delete everything in the account"
            run={(email) => useAccount.getState().deleteAccount(email)}
          />
        </>
      ) : null}
    </div>
  )
}

function ConfirmByAddress({
  open,
  onClose,
  title,
  description,
  action,
  run,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  action: string
  run: (email: string) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [needsFresh, setNeedsFresh] = useState(false)
  const [busy, setBusy] = useState(false)
  const close = () => {
    setEmail('')
    setProblem(null)
    setNeedsFresh(false)
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        needsFresh ? null : (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="danger"
              disabled={busy || !email.includes('@')}
              onClick={async () => {
                setBusy(true)
                setProblem(null)
                try {
                  await run(email)
                  close()
                } catch (error) {
                  if (error instanceof AccountError && error.code === 'not_fresh')
                    setNeedsFresh(true)
                  else setProblem(error instanceof Error ? error.message : String(error))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {action}
            </Button>
          </>
        )
      }
    >
      {needsFresh ? (
        <div className="space-y-3">
          <p className="text-[0.8125rem] text-muted">
            This needs a sign-in from the last fifteen minutes. Sign in again, then do it.
          </p>
          <SignIn onSignedIn={() => setNeedsFresh(false)} />
        </div>
      ) : (
        <div className="space-y-2">
          <input
            className="input w-full"
            type="email"
            autoComplete="email"
            aria-label="The address this account signs in with"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {problem ? (
            <p role="alert" className="text-[0.8125rem] text-critical">
              {problem}
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  )
}
