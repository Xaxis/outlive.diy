'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Clock, X } from 'lucide-react'
import {
  checksDue,
  createContext,
  createVerification,
  indexPlan,
  today,
  type Plan,
} from '@outlive/core'
import { Button } from '@/components/ui/Button.tsx'
import { MEASURE, ViewHeader } from '@/components/ui/Surface.tsx'
import { useActivePlan, useStore } from '@/lib/store.ts'
import { navigateTo } from '@/lib/router.ts'
import { VERIFICATION_HOW, VERIFICATION_KIND } from '@/lib/describe.ts'

/**
 * Doing the checks, one at a time.
 *
 * Somebody back after six months came for one thing, the checks, and found
 * them two screens down an overview, as rows beside a button. This is the
 * errand list as a sitting: one check on the screen, how to do it in a
 * sentence, and three answers. Done records it today. Couldn't records
 * nothing, because a check that failed has not been passed, and it is listed
 * at the end with where to go about it. Later moves on.
 *
 * The sitting is one list: the check in hand is open, the ones answered say
 * what was recorded, and the rest wait below it, so the reader can see how
 * much is left without a progress bar to fill.
 *
 * The end states what was recorded and what was not, and nothing else. A
 * program whose job is to be unflattering does not say well done.
 */

type Answer = 'done' | 'couldnt' | 'later'

export function CheckInView() {
  const plan = useActivePlan()
  const edit = useStore((state) => state.edit)
  // The list is fixed when the sitting starts, so recording one does not
  // reshuffle the rest under the reader.
  const [due] = useState(() => (plan ? checksDue(createContext(plan)) : []))
  // Changes the plan is waiting for come first: a check of a setup that has
  // not been changed yet tests the old one.
  const [changes] = useState(() =>
    plan ? plan.changes.filter((entry) => entry.doneAt === null) : []
  )
  const [answers, setAnswers] = useState<Answer[]>([])
  const index = useMemo(() => (plan ? indexPlan(plan) : null), [plan])
  // Answering moves the open check down the list, which takes the buttons
  // with it; focus follows to the new check's name so a keyboard does not
  // land back at the top of the page.
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (answers.length > 0) heading.current?.focus()
  }, [answers.length])

  // The shell shows the start screen when there is no plan.
  if (!plan || !index) return null

  const label = (subject: { type: string; id: string }) => {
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

  interface Item {
    id: string
    eyebrow: string
    title: string
    subject: string | null
    how: string
    record: (draft: Plan) => void
  }
  const items: Item[] = [
    ...changes.map((change) => ({
      id: change.id,
      eyebrow: `a change to make, added ${change.addedAt}`,
      title: change.text,
      subject: null,
      how: 'The plan already says this is done. Mark it done once it is done in the world as well.',
      record: (draft: Plan) => {
        const target = draft.changes.find((entry) => entry.id === change.id)
        if (target) target.doneAt = today()
      },
    })),
    ...due.map((entry) => ({
      id: entry.verification.id,
      eyebrow: entry.lastVerifiedAt === null ? 'never done' : `${entry.overdueDays} days overdue`,
      title: VERIFICATION_KIND[entry.verification.kind],
      subject: label(entry.verification.subject),
      how: VERIFICATION_HOW[entry.verification.kind],
      record: (draft: Plan) => {
        const target = draft.verifications.find((check) => check.id === entry.verification.id)
        if (target) target.lastVerifiedAt = today()
        else
          draft.verifications.push(
            createVerification({
              kind: entry.verification.kind,
              subject: entry.verification.subject,
              lastVerifiedAt: today(),
            })
          )
      },
    })),
  ]

  const at = answers.length
  const current = items[at]

  const answer = (value: Answer) => {
    if (!current) return
    if (value === 'done') edit(current.record)
    setAnswers((list) => [...list, value])
  }

  const header = (
    <ViewHeader
      eyebrow="Put it to work"
      title="Do the checks"
      question="One at a time. Done records it today; anything you could not do stays open."
    />
  )

  if (items.length === 0)
    return (
      <div className={MEASURE.read}>
        {header}
        <p className="max-w-[62ch] text-[0.9375rem] leading-relaxed text-body">
          Nothing is due and no change is waiting. That means every check this program knows about
          has a recent date, not that the plan works: it only knows what you have told it.
        </p>
        <Button className="mt-4" onClick={() => navigateTo('overview')}>
          Back to the overview
        </Button>
      </div>
    )

  const ANSWERED: Record<Answer, { word: string; icon: React.ReactNode }> = {
    done: { word: 'Done today', icon: <Check className="size-4 text-ok" aria-hidden /> },
    couldnt: { word: 'Not done', icon: <X className="size-4 text-critical" aria-hidden /> },
    later: { word: 'Later', icon: <Clock className="size-4 text-muted" aria-hidden /> },
  }

  const row = (entry: Item, position: number) => {
    const answered = answers[position]
    return (
      <li key={entry.id} className="flex items-baseline gap-3 px-4 py-3 sm:px-5">
        <span className="flex w-5 flex-none justify-center self-center text-xs tabular-nums text-muted">
          {answered ? ANSWERED[answered].icon : position + 1}
        </span>
        <span className={`min-w-0 flex-1 text-[0.875rem] ${answered ? 'text-muted' : 'text-body'}`}>
          {entry.title}
          {entry.subject ? <span className="text-muted"> · {entry.subject}</span> : null}
        </span>
        <span className="flex-none text-xs text-muted">
          {answered ? ANSWERED[answered].word : entry.eyebrow}
        </span>
      </li>
    )
  }

  const list = (children: React.ReactNode) => (
    <ol
      aria-label="The checks"
      className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface"
    >
      {children}
    </ol>
  )

  if (!current) {
    const done = items.filter((_, position) => answers[position] === 'done')
    const couldnt = items.filter((_, position) => answers[position] === 'couldnt')
    const later = items.filter((_, position) => answers[position] === 'later')
    return (
      <div className={MEASURE.read}>
        {header}
        <p className="mb-5 text-[0.9375rem] leading-relaxed text-body">
          {done.length} recorded as done today, {couldnt.length} could not be done, {later.length}{' '}
          left for later.
        </p>
        {list(items.map(row))}
        {couldnt.length > 0 ? (
          <div className="mt-6 max-w-[62ch]">
            <h2 className="text-[0.9375rem] font-semibold text-strong">Could not be done</h2>
            <p className="mt-1 text-[0.875rem] leading-relaxed text-muted">
              A check that could not be done is the most useful thing a check can tell you. Nothing
              was recorded for these, so they stay due, and what rests on them is still an
              assumption.
            </p>
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => navigateTo('overview')}>
            Back to the overview
          </Button>
          {couldnt.length > 0 ? (
            <Button onClick={() => navigateTo('findings')}>Read the findings</Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className={MEASURE.read}>
      {header}
      {list(
        items.map((entry, position) =>
          position !== at ? (
            row(entry, position)
          ) : (
            <li
              key={entry.id}
              aria-current="step"
              className="bg-accent/[0.05] px-5 py-6 sm:px-6 sm:py-7"
            >
              <p className="text-xs text-muted">
                {at + 1} of {items.length} · {entry.eyebrow}
              </p>
              <h2
                ref={heading}
                tabIndex={-1}
                className="display mt-1.5 text-[1.5rem] leading-tight outline-none"
              >
                {entry.title}
                {entry.subject ? <span className="text-muted"> · {entry.subject}</span> : null}
              </h2>
              <p className="mt-2.5 max-w-[62ch] text-[0.9375rem] leading-relaxed text-body">
                {entry.how}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  icon={<Check className="size-4" aria-hidden />}
                  onClick={() => answer('done')}
                >
                  Done today
                </Button>
                <Button
                  icon={<X className="size-4" aria-hidden />}
                  onClick={() => answer('couldnt')}
                >
                  Could not do it
                </Button>
                <Button
                  variant="ghost"
                  icon={<Clock className="size-4" aria-hidden />}
                  onClick={() => answer('later')}
                >
                  Later
                </Button>
              </div>
            </li>
          )
        )
      )}
      <button
        type="button"
        onClick={() => navigateTo('overview')}
        className="mt-4 inline-flex items-center gap-1 text-[0.8125rem] text-muted underline underline-offset-2 hover:text-strong"
      >
        Stop here
        <ArrowRight className="size-3" aria-hidden />
      </button>
    </div>
  )
}
