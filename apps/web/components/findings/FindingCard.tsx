'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Network, Wrench } from 'lucide-react'
import { CATEGORY_LABEL, RULES, type Finding, type Plan, type Ref } from '@outlive/core'
import { FindingPicture } from '@/components/findings/FindingPicture.tsx'
import { FixList } from '@/components/findings/FixList.tsx'
import { AskClaude } from '@/components/ai/AskClaude.tsx'
import { SeverityDot, SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { navigateTo } from '@/lib/router.ts'
import { Disclosure } from '@/components/ui/Disclosure.tsx'
import { cn } from '@/lib/cn.ts'

type Labeller = (ref: Ref) => string | null

/** The line a finding is listed as: its severity, its title, and what kind of question it answers. */
export function FindingSummary({ finding, compact }: { finding: Finding; compact?: boolean }) {
  return (
    <>
      <SeverityDot severity={finding.severity} className="mt-[0.45rem]" />
      <span className="min-w-0 basis-full">
        <span
          className={cn(
            'block font-medium leading-snug text-strong',
            compact ? 'text-[0.875rem]' : 'text-[0.9375rem]'
          )}
        >
          {finding.title}
        </span>
        {/* Compact rows sit under a heading that names their severity, so
            they say only what kind of question they answer. */}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-faint">
          {compact ? (
            <span>{CATEGORY_LABEL[finding.category]}</span>
          ) : (
            <>
              <span className="mono">{finding.rule}</span>
              <span aria-hidden>·</span>
              {/* Named, not only coloured. A dot is no encoding at all on a mono
                  printer or to a reader who cannot separate red from orange. */}
              <span data-sev={finding.severity} className="sev-text font-medium">
                {SEVERITY_LABEL[finding.severity]}
              </span>
              <span aria-hidden>·</span>
              <span>{CATEGORY_LABEL[finding.category]}</span>
              {/* Its own line: as one more item it wrapped wherever the
                  width ran out and left a dot hanging at the end of a line. */}
              {finding.world ? <span className="basis-full truncate">{finding.world}</span> : null}
            </>
          )}
        </span>
      </span>
    </>
  )
}

/**
 * Everything under a finding's headline: what is wrong, the tested fixes, the
 * picture of it and where it lives. The same body opens inline on a phone and
 * on paper, and stands beside the list on a wide screen.
 */
export function FindingBody({
  finding,
  plan,
  labelOf,
  onOpenSubject,
  open,
}: {
  finding: Finding
  plan?: Plan
  labelOf: Labeller
  onOpenSubject: (ref: Ref) => void
  /** Whether it is on screen. The fix search tries hundreds of plans, so it runs only then. */
  open: boolean
}) {
  // Once a tested fix is on screen, the general advice above it says the same
  // thing less exactly. It stays in print, where there are no fix buttons.
  const [tested, setTested] = useState(false)
  const onFound = useCallback((count: number) => setTested(count > 0), [])
  const rule = RULES[finding.rule]

  return (
    <>
      <p className="text-body">{finding.detail}</p>

      <div
        className={cn(
          'mt-3 flex gap-2.5 rounded-[var(--radius-control)] bg-sunken p-3.5',
          open && tested && 'hidden print:flex'
        )}
      >
        <Wrench className="mt-0.5 size-3.5 flex-none text-accent" aria-hidden />
        <p className="text-body">{finding.remediation}</p>
      </div>

      {open && plan ? <FixList plan={plan} findingId={finding.id} onFound={onFound} /> : null}
      {open && plan ? <FindingPicture plan={plan} finding={finding} /> : null}
      {/* Where it is and what it is about, in one row under the picture of
          it, rather than as two more sections. */}
      <div className="no-print mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* A finding names what breaks. The map draws where it breaks, in the
            same world this came out of, and getting between the two should not
            be a search through a dropdown of twenty scenarios. */}
        {finding.scenarioId ? (
          <button
            type="button"
            onClick={() => navigateTo('map', finding.scenarioId)}
            className="inline-flex items-center gap-1.5 text-xs text-accent underline underline-offset-2"
          >
            <Network className="size-3.5" aria-hidden />
            Draw this on the map
          </button>
        ) : null}

        {finding.subjects.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-faint">About</span>
            {finding.subjects.map((subject) => {
              const label = labelOf(subject)
              if (!label) return null
              return (
                <button
                  key={`${subject.type}:${subject.id}`}
                  type="button"
                  className="chip transition-colors hover:border-accent hover:text-strong"
                  onClick={() => onOpenSubject(subject)}
                >
                  {label}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      {/* Asking about it, and why the rule exists, last and on one line:
          both are for the reader who wants more, not steps in reading it.
          The rule's reasoning still prints, where there is no toggle. */}
      <div className="no-print mt-3 flex flex-wrap items-start gap-2 border-t border-line pt-2.5">
        {open && plan ? (
          <AskClaude
            plan={plan}
            className="basis-full"
            label="Ask Claude about this"
            question={`Explain the finding "${finding.title}" (${finding.id}) for my plan in plain words: what actually goes wrong, how likely that is for someone like me, and the one or two changes that would fix it, with what each trades off.`}
          />
        ) : null}
        <Disclosure size="aside" title="Why this rule" className="basis-full">
          <p className="text-xs leading-relaxed text-faint">
            <span className="mono">{rule.id}</span> looks for: {rule.looksFor.toLowerCase()}.{' '}
            {rule.because}
          </p>
        </Disclosure>
      </div>
      <p className="mt-3 hidden border-t border-line pt-2.5 text-xs leading-relaxed text-faint print:block">
        <span className="mono">{rule.id}</span> looks for: {rule.looksFor.toLowerCase()}.{' '}
        {rule.because}
      </p>
    </>
  )
}

/** A finding that opens in place: on a phone, and on paper, where every one is open. */
export function FindingCard({
  finding,
  labelOf,
  onOpenSubject,
  defaultOpen,
  plan,
}: {
  finding: Finding
  /** For drawing the finding once it is open. */
  plan?: Plan
  labelOf: Labeller
  onOpenSubject: (ref: Ref) => void
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen ?? false)
  const article = useRef<HTMLElement>(null)

  // Arriving from a link to one particular finding, in a list of twenty-three.
  useEffect(() => {
    if (!defaultOpen) return
    // Optional call: not every environment this renders in implements it,
    // and failing to scroll is never worth throwing over.
    article.current?.scrollIntoView?.({ block: 'center', behavior: 'auto' })
  }, [defaultOpen])

  return (
    <article ref={article} data-sev={finding.severity} className="print-block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-start gap-3.5 px-5 py-4 text-left transition-colors hover:bg-[rgb(var(--tint)/0.03)]"
      >
        <FindingSummary finding={finding} />
        <ChevronRight
          className={cn(
            'no-print mt-1 size-4 flex-none text-faint transition-transform',
            open && 'rotate-90'
          )}
          aria-hidden
        />
      </button>

      {/* Always rendered, hidden when collapsed on screen. A printed findings
          list with everything folded away is a list of headlines, and the
          remediation is the part worth carrying to a desk. */}
      <div
        className={cn(
          'px-5 pb-5 pl-[2.6rem] text-sm leading-relaxed',
          !open && 'hidden print:block'
        )}
      >
        <FindingBody
          finding={finding}
          plan={plan}
          labelOf={labelOf}
          onOpenSubject={onOpenSubject}
          open={open}
        />
      </div>
    </article>
  )
}
