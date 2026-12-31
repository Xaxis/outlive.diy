'use client'

import { useMemo } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Cpu,
  GitFork,
  KeyRound,
  MapPin,
  Minus,
  Plus,
  UserRound,
  Wallet as WalletIcon,
} from 'lucide-react'
import {
  analyze,
  baseWorld,
  buildGraph,
  compareReports,
  comparePlans,
  describeActions,
  type ActionSubject,
  summariseDelta,
  type Finding,
} from '@outlive/core'
import { Button } from '@/components/ui/Button.tsx'
import { ImproveButton } from '@/components/findings/ImproveButton.tsx'
import { MEASURE, Callout, Panel, SectionHeading, ViewHeader } from '@/components/ui/Surface.tsx'
import { Field, Select } from '@/components/ui/Field.tsx'
import { SeverityDot, SeverityWord } from '@/components/ui/Severity.tsx'
import { PlanDiagram } from '@/components/graph/PlanDiagram.tsx'
import { PlanWorld, useWorldAvailable } from '@/components/world/PlanWorld.tsx'
import { useActivePlan, useComparePlan, useStore } from '@/lib/store.ts'
import { useScenarioResults } from '@/lib/analysis.ts'
import { WorldDiff } from '@/components/graph/WorldDiff.tsx'
import { navigateTo } from '@/lib/router.ts'
import { cn } from '@/lib/cn.ts'

/**
 * Comparing two plans.
 *
 * The useful question is never "is this plan good", which has no answer, but
 * "does moving Key B to the other city close more than it opens". This answers
 * exactly that, by matching findings between the two runs.
 */
const ACTION_ICON: Record<ActionSubject, typeof MapPin> = {
  location: MapPin,
  person: UserRound,
  device: Cpu,
  key: KeyRound,
  wallet: WalletIcon,
  verification: ClipboardCheck,
}

export function CompareView() {
  const notify = useStore((state) => state.notify)
  const plan = useActivePlan()
  const other = useComparePlan()
  const plans = useStore((state) => state.plans)
  const setCompare = useStore((state) => state.setCompare)
  const world3d = useWorldAvailable()
  const forkAsDraft = useStore((state) => state.forkAsDraft)
  const adoptDraft = useStore((state) => state.adoptDraft)

  const delta = useMemo(() => {
    if (!plan || !other) return null
    return compareReports(
      analyze(other, { includeScenarios: false }),
      analyze(plan, { includeScenarios: false })
    )
  }, [plan, other])

  const worldsBefore = useScenarioResults(other)
  const worldsAfter = useScenarioResults(plan)
  const wallets = useMemo(() => {
    if (!plan || !other) return []
    const seen = new Set(plan.wallets.map((wallet) => wallet.id))
    return [...plan.wallets, ...other.wallets.filter((wallet) => !seen.has(wallet.id))]
  }, [plan, other])

  const changes = useMemo(() => (plan && other ? comparePlans(other, plan) : []), [plan, other])
  const actions = useMemo(() => (plan && other ? describeActions(other, plan) : []), [plan, other])

  // The two shapes, beside each other. A list of opened and closed findings
  // says what the change cost and what it bought; it does not show what was
  // actually moved, and that is the thing the reader is holding in their head.
  const shapes = useMemo(() => {
    if (!plan || !other) return null
    return {
      before: buildGraph(other, baseWorld(other), { includePeople: true }),
      after: buildGraph(plan, baseWorld(plan), { includePeople: true }),
    }
  }, [plan, other])

  /**
   * When a change closes nothing, the useful next sentence is not "nothing
   * happened". It is which findings about the thing you just changed are still
   * standing, because that is almost always the answer: the problem was
   * somewhere else all along.
   *
   * Matched against the baseline's copy of each finding, not this plan's. A
   * finding often stops naming the object you moved precisely because you moved
   * it, and that is the case worth explaining rather than the one to miss.
   */
  const stillStanding = useMemo(() => {
    if (!delta) return []
    if (delta.resolved.length > 0 || delta.introduced.length > 0) return []
    const touched = new Set(changes.map((change) => change.id))
    if (touched.size === 0) return []
    return delta.unchanged.filter((finding) =>
      finding.subjects.some((subject) => touched.has(subject.id))
    )
  }, [delta, changes])

  if (!plan) return null

  return (
    <div className={MEASURE.wide}>
      <ViewHeader
        eyebrow="What could go wrong"
        title="Compare plans"
        question="Which findings a change closes, and which it opens. That trade is the decision; the individual findings are not."
        actions={
          <>
            {/* With one plan, the page itself offers this and more. */}
            {plan.kind === 'draft' || plans.length < 2 ? null : (
              <Button
                icon={<GitFork className="size-3.5" aria-hidden />}
                onClick={() => forkAsDraft(plan.id)}
              >
                Try a change as a draft
              </Button>
            )}
            {/* The end of the loop: a draft that is better becomes the plan,
                in one click, rather than by retyping it into the original. */}
            {other && plan.kind === 'draft' ? (
              <Button
                variant="primary"
                icon={<Check className="size-3.5" aria-hidden />}
                onClick={() => {
                  adoptDraft(plan.id, other.id)
                  // To the list of what to go and do, which is what adopting
                  // it just created; the comparison has nothing left to show.
                  notify({
                    tone: 'ok',
                    message: `${other.name} now uses this version`,
                    detail: `${actions.filter((action) => action.errand).length} changes to make are in the runbook.`,
                    undoable: true,
                  })
                  navigateTo('runbook')
                }}
              >
                Use this version
              </Button>
            ) : null}
          </>
        }
      />

      {plans.length < 2 ? (
        /* With one plan there is nothing to choose, so no chooser: the two
           ways to make a second one, and what this page will do with it. */
        <section aria-labelledby="nothing-to-compare" className="max-w-[44rem]">
          <h2 id="nothing-to-compare" className="display text-[1.5rem] leading-tight text-strong">
            Nothing to compare against yet
          </h2>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted">
            Try an idea in a draft and come back. This page shows which findings it closes, which it
            opens, what changes in every situation, and the errands it would mean. A tool that makes
            you overwrite the plan you run to try an idea is a tool you stop trying ideas in.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <ImproveButton plan={plan} />
            <Button
              icon={<GitFork className="size-3.5" aria-hidden />}
              onClick={() => forkAsDraft(plan.id)}
            >
              Change a copy by hand
            </Button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-faint">
            &ldquo;Fix all in a draft&rdquo; makes every change it can prove helps, in a copy, and
            opens the comparison. The plan you run is not touched until you choose to use the copy.
          </p>
        </section>
      ) : (
        <Panel className="mb-5 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Baseline" className="min-w-[12rem] flex-1">
              <Select
                value={other?.id ?? null}
                placeholder="Choose a plan to compare against"
                onChange={(id) => setCompare(id)}
                options={plans
                  .filter((entry) => entry.id !== plan.id)
                  .map((entry) => ({ value: entry.id, label: entry.name }))}
              />
            </Field>
            <ArrowRight className="mb-2 size-4 text-faint" aria-hidden />
            <div className="min-w-[12rem] flex-1">
              <p className="label mb-1.5">This plan</p>
              <p className="flex h-[2.1rem] items-center text-sm font-medium text-strong">
                {plan.name}
                {plan.kind === 'draft' ? <span className="chip ml-2">draft</span> : null}
              </p>
            </div>
          </div>
        </Panel>
      )}

      {plans.length < 2 ? null : !other ? (
        <Callout title="Choose a plan above">
          The comparison reads from the one you choose to this one: what this one closes, what it
          opens, and what somebody would have to go and do to get from there to here.
        </Callout>
      ) : !delta ? null : (
        <div className="space-y-5">
          <Panel className="p-4">
            <p className="text-sm font-medium text-strong">{summariseDelta(delta)}</p>
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
              {(['critical', 'high', 'medium', 'low', 'info'] as const).map((severity) => {
                const value = delta.severityDelta[severity]
                if (value === 0) return null
                return (
                  <span key={severity} className="flex items-center gap-1.5" data-sev={severity}>
                    <SeverityDot severity={severity} />
                    {severity}
                    <span className={value < 0 ? 'text-ok' : 'text-critical'}>
                      {value > 0 ? `+${value}` : value}
                    </span>
                  </span>
                )
              })}
            </div>
          </Panel>

          {/* The change as errands, first: what a reader holding the
              baseline would have to go and do to end up with this one. The
              list of fields that differed was true and told nobody anything. */}
          {actions.length > 0 ? (
            <Panel className="p-4">
              <SectionHeading
                title="What you would do"
                hint={`To get from ${other.name} to this, in the world rather than on the page.`}
              />
              <ol className="space-y-2">
                {actions.map((action, index) => {
                  const Icon = ACTION_ICON[action.subject]
                  return (
                    <li key={index} className="flex items-start gap-2.5 text-[0.875rem]">
                      <span className="mono mt-0.5 w-5 flex-none text-right text-xs text-faint">
                        {index + 1}
                      </span>
                      <Icon
                        className={cn(
                          'mt-0.5 size-4 flex-none',
                          action.errand ? 'text-accent' : 'text-faint'
                        )}
                        aria-hidden
                      />
                      <span className={action.errand ? 'text-body' : 'text-muted'}>
                        {action.text}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </Panel>
          ) : null}

          {wallets.length > 0 ? (
            <Panel className="p-4">
              <SectionHeading
                title="What survives what, before and after"
                hint="Every world either plan has, for every wallet, before and after. A green outline is a wallet this change saved in that world; a red one is a wallet it lost."
              />
              <WorldDiff before={worldsBefore} after={worldsAfter} wallets={wallets} />
            </Panel>
          ) : null}

          {/* The two plans as worlds, side by side where there is room: a key
              that moved is a thing standing on a different plinth, which the
              eye finds without being told where to look. Flat, they stack,
              because half a column is not enough to draw a diagram at a size
              anybody can read, and stacking puts each of its columns above
              the same column of the other. */}
          {shapes ? (
            <div className={cn('grid gap-4', world3d && 'xl:grid-cols-2')}>
              <Panel className="p-4">
                <SectionHeading title={other.name} hint="The baseline, as it stands." />
                <PlanWorld
                  plan={other}
                  graph={shapes.before}
                  height="min(52vh, 28rem, 100vw)"
                  label={`${other.name}, the baseline, as a world.`}
                  fallback={<PlanDiagram graph={shapes.before} />}
                />
              </Panel>
              <Panel className="p-4">
                <SectionHeading title={plan.name} hint="This plan, as it stands." />
                <PlanWorld
                  plan={plan}
                  graph={shapes.after}
                  height="min(52vh, 28rem, 100vw)"
                  label={`${plan.name}, this plan, as a world.`}
                  fallback={
                    <PlanDiagram
                      graph={shapes.after}
                      marked={{
                        ids: new Set(changes.map((change) => change.id)),
                        label: 'changed',
                      }}
                    />
                  }
                />
              </Panel>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <Panel className="p-4">
              <SectionHeading title="Closed" hint="Present in the baseline, gone here." />
              <FindingList findings={delta.resolved} tone="ok" />
            </Panel>
            <Panel className="p-4">
              <SectionHeading title="Opened" hint="New in this plan." />
              <FindingList findings={delta.introduced} tone="bad" />
            </Panel>
          </div>

          {stillStanding.length > 0 ? (
            <Panel className="p-4">
              <SectionHeading
                title="Still standing, about what you changed"
                hint="Almost always the answer to why nothing closed: the problem was somewhere else."
              />
              <ul className="space-y-2">
                {stillStanding.map((finding) => (
                  <li key={finding.id} className="flex items-start gap-2">
                    <SeverityDot severity={finding.severity} className="mt-[0.45rem]" />
                    <span className="min-w-0">
                      <span className="block text-[0.8125rem] leading-snug text-body">
                        {finding.title}
                        <SeverityWord severity={finding.severity} />
                      </span>
                      <span className="mono text-xs text-faint">{finding.rule}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  )
}

function FindingList({ findings, tone }: { findings: Finding[]; tone: 'ok' | 'bad' }) {
  if (findings.length === 0) {
    return <p className="text-sm text-muted">None.</p>
  }
  return (
    <ul className="space-y-2">
      {findings.map((finding) => (
        <li key={finding.id} className="flex items-start gap-2">
          {tone === 'ok' ? (
            <Minus className="mt-1 size-3 flex-none text-ok" aria-hidden />
          ) : (
            <Plus className="mt-1 size-3 flex-none text-critical" aria-hidden />
          )}
          <span className="min-w-0">
            <span className="block text-[0.8125rem] leading-snug text-body">{finding.title}</span>
            <span className="mono text-xs text-faint">
              {finding.rule} · {finding.severity}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}
