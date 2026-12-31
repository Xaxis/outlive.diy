'use client'

import { useMemo } from 'react'
import { ArrowRight, Circle, Compass, TriangleAlert } from 'lucide-react'
import {
  baseWorld,
  buildGraph,
  createContext,
  indexPlan,
  checksDue,
  createVerification,
  evaluateWallet,
  today,
  verdictFor,
} from '@outlive/core'
import {
  MEASURE,
  Card,
  Panel,
  Section,
  SectionHeading,
  ViewHeader,
} from '@/components/ui/Surface.tsx'
import { DiagramOmissions, PlanDiagram } from '@/components/graph/PlanDiagram.tsx'
import { WalletStanding } from '@/components/graph/WalletStanding.tsx'
import { WhatBreaks } from '@/components/graph/WhatBreaks.tsx'
import { PlanAnswer } from '@/components/graph/PlanAnswer.tsx'
import { PlanWorld } from '@/components/world/PlanWorld.tsx'
import { ImproveButton } from '@/components/findings/ImproveButton.tsx'
import { AskClaude } from '@/components/ai/AskClaude.tsx'
import { NextMove } from '@/components/findings/NextMove.tsx'
import { SeverityBar, SeverityDot, SeverityWord } from '@/components/ui/Severity.tsx'
import { Button } from '@/components/ui/Button.tsx'
import { useActivePlan, useStore } from '@/lib/store.ts'
import { useReport, useRunbook, useScenarioResults } from '@/lib/analysis.ts'
import { href, useRoute } from '@/lib/router.ts'
import { planIsStarted, plural, VERIFICATION_KIND } from '@/lib/describe.ts'
import { cn } from '@/lib/cn.ts'

export function OverviewView() {
  const plan = useActivePlan()
  const report = useReport(plan)
  const runbook = useRunbook(plan)
  const results = useScenarioResults(plan)
  const forkAsDraft = useStore((state) => state.forkAsDraft)
  const edit = useStore((state) => state.edit)
  const [, navigate] = useRoute()

  const pending = plan?.changes.filter((entry) => entry.doneAt === null).length ?? 0
  const overdue = useMemo(() => (plan ? checksDue(createContext(plan)) : []), [plan])
  const index = useMemo(() => (plan ? indexPlan(plan) : null), [plan])
  const world = useMemo(() => (plan ? baseWorld(plan) : null), [plan])
  const graph = useMemo(
    () =>
      plan && world && plan.wallets.length > 0
        ? buildGraph(plan, world, { includePeople: true })
        : null,
    [plan, world]
  )

  if (!plan || !report || !index || !world) return null

  if (!planIsStarted(plan)) {
    return (
      <div className={MEASURE.wide}>
        <ViewHeader
          eyebrow="Plan"
          title={plan.name}
          question="Nothing is described yet. Describing it asks about places first, because everything else in a custody plan is a statement about where something is."
        />
        <Card className="p-6">
          <Compass className="size-5 text-accent" aria-hidden />
          <h2 className="mt-3 display text-[1.2rem] leading-tight">Describe what you have</h2>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">
            Seven steps, in an order that makes the answers mean something: what you are protecting
            against, the places, the people, the devices, the keys, the wallets and the checks. Each
            one says why it is being asked, and reads back what your answer did to the analysis. You
            can start anywhere and leave at any point.
          </p>
          <div className="mt-4">
            <Button variant="primary" onClick={() => navigate({ view: 'design', section: null })}>
              Begin
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  // Which key, wallet or person a check is about. Three rows that all say
  // "restore a backup" are three rows nobody can act on.
  const subjectLabel = (subject: { type: string; id: string }): string | null => {
    const found =
      subject.type === 'key'
        ? index.keys.get(subject.id)
        : subject.type === 'wallet'
          ? index.wallets.get(subject.id)
          : subject.type === 'device'
            ? index.devices.get(subject.id)
            : subject.type === 'person'
              ? index.people.get(subject.id)
              : subject.type === 'location'
                ? index.locations.get(subject.id)
                : null
    return found?.label ?? null
  }

  const top = report.findings.slice(0, 4)
  const gates = runbook?.gates.length ?? 0

  // The checks, where a reader looks first when any are due: at the top on a
  // phone, where the side column otherwise lands two screens down, and in the
  // side column on a wide screen.
  const checks = (className: string) => (
    <Section className={className}>
      {/* A plan built a minute ago has checks nobody could have done
            yet. Calling them overdue, each with a warning, read as a
            telling-off; they are due, and the late ones say so. */}
      <SectionHeading
        title="Checks due"
        hint="Never done, or done too long ago: each is still an assumption until it is done."
      />
      {overdue.length === 0 ? (
        <p className="text-sm text-muted">
          {plan.verifications.length === 0
            ? 'Nothing is scheduled to be checked yet, which means nothing here has been tested.'
            : 'Everything scheduled is current.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {overdue.slice(0, 5).map((entry) => (
            <li key={entry.verification.id} className="flex items-start gap-2.5 py-2.5 first:pt-0">
              {entry.lastVerifiedAt === null ? (
                <Circle className="mt-0.5 size-3.5 flex-none text-faint" aria-hidden />
              ) : (
                <TriangleAlert className="mt-0.5 size-3.5 flex-none text-medium" aria-hidden />
              )}
              <span className="min-w-0 flex-1 text-sm leading-snug text-body">
                {VERIFICATION_KIND[entry.verification.kind]}
                {subjectLabel(entry.verification.subject) ? (
                  <span className="text-muted"> · {subjectLabel(entry.verification.subject)}</span>
                ) : null}
                <span className="block text-xs text-faint">
                  {entry.lastVerifiedAt === null
                    ? 'not done yet'
                    : `${entry.overdueDays} days overdue`}
                </span>
              </span>
              {/* The record, where the reminder is. Going to the checks
                    step to find the same row and type today's date was the
                    whole of the chore. */}
              <Button
                size="sm"
                variant="ghost"
                className="-my-1 text-accent"
                aria-label={`${VERIFICATION_KIND[entry.verification.kind]}: done today`}
                onClick={() =>
                  edit((draft) => {
                    const target = draft.verifications.find(
                      (check) => check.id === entry.verification.id
                    )
                    // A check nobody scheduled is added, done today.
                    if (target) target.lastVerifiedAt = today()
                    else
                      draft.verifications.push(
                        createVerification({
                          kind: entry.verification.kind,
                          subject: entry.verification.subject,
                          lastVerifiedAt: today(),
                        })
                      )
                  })
                }
              >
                Done today
              </Button>
            </li>
          ))}
        </ul>
      )}
      {overdue.length > 0 ? (
        // The sitting, rather than a row of buttons: one check at a time with
        // how to do it.
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate({ view: 'checkin', section: null })}
          >
            Check in: {pending > 0 ? `${pending} ${pending === 1 ? 'change' : 'changes'}, ` : ''}
            {overdue.length} {overdue.length === 1 ? 'check' : 'checks'}
          </Button>
          {overdue.length > 5 ? (
            <span className="text-xs text-faint">{overdue.length - 5} more than listed above</span>
          ) : null}
        </div>
      ) : null}
    </Section>
  )

  const verdicts = new Map(
    plan.wallets.map((wallet) => [
      wallet.id,
      verdictFor('availability', evaluateWallet(plan, wallet, world)),
    ])
  )

  return (
    <div className={MEASURE.wide}>
      <ViewHeader
        eyebrow={plan.kind === 'draft' ? 'Draft plan' : 'Current plan'}
        title={plan.name}
        question={`Last changed ${plan.updatedAt}. ${plural(plan.keys.length, 'key')}, ${plural(plan.wallets.length, 'wallet')}, ${plural(plan.locations.length, 'place')}, ${plural(plan.people.length, 'person', 'people')}.`}
        actions={
          <>
            {plan.kind === 'draft' ? (
              <Button onClick={() => navigate({ view: 'compare', section: null })}>
                Compare with the plan
              </Button>
            ) : (
              <Button onClick={() => forkAsDraft(plan.id)}>Try a change as a draft</Button>
            )}
            {report.findings.length > 0 ? <ImproveButton plan={plan} /> : null}
          </>
        }
      />

      {plan.wallets.length > 0 && results.length > 0 ? (
        <PlanAnswer
          wallets={plan.wallets}
          today={verdicts}
          results={results}
          onOpen={(id) => navigate({ view: 'map', section: id })}
        />
      ) : null}

      {/* The plan itself, under the answer: what is where, what each wallet needs, and
          whether each one opens today. Anything pressed in it opens the What
          if page, where taking things away is the point. */}
      {graph ? (
        <section aria-label="Your plan as it stands" className="mb-5">
          <PlanWorld
            plan={plan}
            graph={graph}
            verdicts={verdicts}
            onSelectNode={() => navigate({ view: 'map', section: null })}
            height="min(60vh, 34rem, 100vw)"
            label={`${plan.name}, as it stands: every place, what is kept there, and the wallets that depend on it.`}
            fallback={
              <Panel className="p-4">
                <PlanDiagram
                  graph={graph}
                  height="30rem"
                  onSelect={() => navigate({ view: 'map', section: null })}
                />
                <DiagramOmissions graph={graph} />
              </Panel>
            }
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 no-print">
            <p className="text-xs text-faint">
              Drag to turn it. Anything you press opens What if, where you can take it away.
            </p>
            <a
              href={href('map')}
              className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent no-underline hover:underline"
            >
              Open What if
              <ArrowRight className="size-3.5" aria-hidden />
            </a>
          </div>
        </section>
      ) : null}

      <div className="mt-10 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="space-y-10">
          {/* The plan ran ahead of the world: say so above the next move,
              which would otherwise suggest a fourth change before the first
              three have been made. */}
          {pending > 0 ? (
            <div className="rounded-[var(--radius-card)] bg-medium/[0.1] px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-body">
                  <span className="font-medium text-strong">
                    {pending} {pending === 1 ? 'change' : 'changes'} to make in the world.
                  </span>{' '}
                  The plan says they are done; the backups do not know yet.
                </p>
                <Button size="sm" onClick={() => navigate({ view: 'runbook', section: null })}>
                  See the list
                </Button>
              </div>
            </div>
          ) : null}

          {report.findings.length > 0 ? (
            <section className="rounded-[var(--radius-card)] bg-accent/[0.07] p-6">
              <SectionHeading
                title="Your next move"
                hint="Every change this program knows how to make, tried against the whole analysis. This is the one that closes the most without opening anything critical."
              />
              <NextMove plan={plan} />
            </section>
          ) : null}

          {checks(overdue.length > 0 ? 'lg:hidden' : 'hidden')}

          <Section>
            <SectionHeading
              title="What to deal with first"
              hint="No score. The worst, first."
              actions={
                <a
                  href={href('findings')}
                  className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent no-underline hover:underline"
                >
                  All {report.findings.length}
                  <ArrowRight className="size-3.5" aria-hidden />
                </a>
              }
            />
            <SeverityBar counts={report.counts} />
            {top.length === 0 ? (
              <p className="mt-3 text-sm text-muted">
                Nothing found. Read the staleness section before believing it.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {top.map((finding) => (
                  <li key={finding.id}>
                    <button
                      type="button"
                      onClick={() => navigate({ view: 'findings', section: finding.id })}
                      className="flex w-full items-start gap-2.5 text-left"
                    >
                      <SeverityDot severity={finding.severity} className="mt-[0.45rem]" />
                      <span className="min-w-0 text-[0.9375rem] leading-snug text-body hover:text-strong">
                        {finding.title}
                        <SeverityWord severity={finding.severity} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {plan.wallets.length > 0 && results.length > 0 ? (
            <Section>
              <SectionHeading
                title="What breaks it"
                hint="The situations that cost a wallet, worst first. Each one opens in What if."
              />
              <WhatBreaks
                results={results}
                wallets={plan.wallets}
                onPick={(id) => navigate({ view: 'map', section: id })}
              />
            </Section>
          ) : null}

          <Section>
            <SectionHeading
              title="Where each wallet stands today"
              hint="With nothing wrong, everything in reach, and how long getting there would take."
            />
            {plan.wallets.length === 0 ? (
              <p className="text-sm text-muted">
                No wallets described yet.{' '}
                <a href={href('design', 'wallets')} className="link">
                  Add one
                </a>
                .
              </p>
            ) : (
              <WalletStanding
                plan={plan}
                world={world}
                onSelect={() => navigate({ view: 'map', section: null })}
              />
            )}
          </Section>

          <Section>
            <SectionHeading
              title="Ask Claude"
              hint="Optional, with your own Anthropic key. Sends the plan's structure and findings, with notes removed, straight to Anthropic. Nothing is sent until you ask."
            />
            <AskClaude
              plan={plan}
              freeText
              suggestions={[
                'Review my plan',
                'What should I do first, this week?',
                'Explain my plan to my successor in plain words',
              ]}
            />
          </Section>
        </div>

        <div className="space-y-10">
          {checks(overdue.length > 0 ? 'hidden lg:block' : '')}

          <Section>
            <SectionHeading title="Documents" hint="Print them. They belong on paper." />
            <ul className="-mx-2 text-sm">
              {[
                {
                  view: 'runbook' as const,
                  label: 'Build runbook',
                  note: `${gates} verification gates`,
                },
                {
                  view: 'recovery' as const,
                  label: 'Recovery routes',
                  note: 'one per way it fails',
                },
                { view: 'letter' as const, label: 'Successor letter', note: 'no secrets in it' },
              ].map((item) => (
                <li key={item.view}>
                  <a
                    href={href(item.view)}
                    className={cn(
                      'flex items-baseline justify-between gap-3 rounded-[var(--radius-control)] px-2 py-1.5 no-underline transition-colors',
                      'hover:bg-[rgb(var(--tint)/0.05)]'
                    )}
                  >
                    <span className="text-body">{item.label}</span>
                    <span className="text-xs text-faint">{item.note}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  )
}
