import { ArrowRight } from 'lucide-react'
import { SeverityDot, SeverityWord, SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { VERDICT } from '@/lib/verdict.ts'
import { cn } from '@/lib/cn.ts'
import type { Outcome, ProvenFixData } from '@/lib/proven-fix.ts'

/**
 * The worked example's worst finding and the change that fixes it.
 *
 * "Fix what breaks in a click" is a claim; this is the click's answer, from
 * the same search a finding runs when it is opened (`lib/proven-fix.ts`), and
 * the same verdicts the picture above it paints.
 */
export function ProvenFix({ proof }: { proof: ProvenFixData }) {
  const { finding, fix } = proof
  return (
    <section
      aria-labelledby="proven-fix"
      className="mx-auto w-full max-w-[80rem] px-5 pb-16 sm:px-8 lg:pb-24"
    >
      <div className="grid gap-10 border-t border-line pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,40rem)] lg:gap-16 lg:pt-20">
        <div>
          <h2
            id="proven-fix"
            className="display max-w-[30rem] text-[2rem] leading-[1.1] sm:text-[2.5rem]"
          >
            It says what to change, and proves it first.
          </h2>
          <p className="mt-5 max-w-[32rem] text-[1.0625rem] leading-relaxed text-muted">
            Every change it knows how to make is tried against the whole analysis before it is
            offered. You see only the ones that close the problem without opening anything as bad,
            and exactly what each one trades.
          </p>
          <p className="mt-4 max-w-[32rem] text-sm leading-relaxed text-muted">
            There is no score. A custody plan that gets a B is not a thing: you get the worst first,
            and what to do about it.
          </p>
        </div>

        <div className="panel overflow-clip">
          <div className="p-6 sm:p-7">
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-faint">
              <span data-sev={finding.severity} className="sev-text font-semibold">
                {SEVERITY_LABEL[finding.severity]}
              </span>
              <span aria-hidden>·</span>
              <span>{finding.category}</span>
              <span aria-hidden>·</span>
              <span>the worst thing it finds in &ldquo;{proof.plan}&rdquo;</span>
            </p>
            <p className="display mt-2 text-[1.375rem] leading-[1.2] text-strong">
              {finding.title}
            </p>
            {proof.before.length > 0 ? (
              <Outcomes outcomes={proof.before} label={`Each wallet, ${proof.situation ?? ''}`} />
            ) : null}
          </div>

          {fix ? (
            <div className="border-t border-line bg-accent/[0.05] p-6 sm:p-7">
              <p className="text-xs font-medium text-accent">
                A change, tried against the whole analysis
              </p>
              <p className="mt-2 flex items-start gap-2 text-[1.0625rem] font-medium leading-snug text-strong">
                <ArrowRight className="mt-1 size-4 flex-none text-accent" aria-hidden />
                {fix.label}
              </p>
              <ul className="mt-3 space-y-1 pl-6 text-[0.875rem] text-body">
                {fix.closes.slice(0, 4).map((closed) => (
                  <li key={closed.title} className="flex items-start gap-2">
                    <SeverityDot severity={closed.severity} className="mt-[0.45rem]" />
                    <span>
                      <span className="font-medium text-ok">closes</span> {closed.title}
                      <SeverityWord severity={closed.severity} />
                    </span>
                  </li>
                ))}
                {fix.closes.length > 4 ? (
                  <li className="pl-4 text-faint">and {fix.closes.length - 4} more</li>
                ) : null}
                {fix.opens.map((opened) => (
                  <li key={opened.title} className="flex items-start gap-2">
                    <SeverityDot severity={opened.severity} className="mt-[0.45rem]" />
                    <span>
                      <span className="font-medium text-medium">opens</span> {opened.title}
                      <SeverityWord severity={opened.severity} />
                    </span>
                  </li>
                ))}
              </ul>
              {fix.after.length > 0 && proof.situation ? (
                <div className="mt-5 border-t border-line pt-4">
                  <p className="text-xs text-muted">Afterwards, if {proof.situation}:</p>
                  <Outcomes
                    outcomes={fix.after}
                    label={`Each wallet afterwards, ${proof.situation}`}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function Outcomes({ outcomes, label }: { outcomes: Outcome[]; label: string }) {
  return (
    <ul aria-label={label} className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
      {outcomes.map((outcome) => {
        const style = VERDICT[outcome.verdict]
        const Icon = style.icon
        return (
          <li key={outcome.wallet} className="flex items-center gap-1.5 text-[0.9375rem]">
            <Icon className={cn('size-4', style.ink)} strokeWidth={2.5} aria-hidden />
            <span className="font-medium text-strong">{outcome.wallet}</span>
            <span className={cn('font-medium', style.ink)}>{style.label}</span>
          </li>
        )
      })}
    </ul>
  )
}
