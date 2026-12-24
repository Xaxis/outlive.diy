'use client'

import { EyeOff, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { PrintHeader } from '@/components/shell/PrintHeader.tsx'
import { MEASURE, Callout, Panel, ViewHeader } from '@/components/ui/Surface.tsx'
import { useActivePlan } from '@/lib/store.ts'
import { useLetters } from '@/lib/analysis.ts'
import { href } from '@/lib/router.ts'

/**
 * The successor letter.
 *
 * Printed, put in an envelope, and read by somebody who has just lost the
 * person who wrote it. It contains no secret and no location, which is stated
 * on the page so that nobody helpfully adds one.
 */
export function LetterView() {
  const plan = useActivePlan()
  const letters = useLetters(plan)

  if (!plan) return null

  if (letters.length === 0) {
    return (
      <div className={MEASURE.read}>
        <ViewHeader eyebrow="Put it to work" title="Successor letter" />
        <Callout tone="warn" title="Nobody is described who could act">
          A letter needs somebody to be addressed to. Add a person with the role of successor or
          executor under{' '}
          <a href={href('design', 'people')} className="link">
            People
          </a>
          , and this writes itself.
        </Callout>
      </div>
    )
  }

  return (
    <div className={MEASURE.read}>
      <PrintHeader />

      <ViewHeader
        eyebrow="Put it to work"
        title="Successor letter"
        question="One per successor, containing nothing worth stealing. Print it, seal it, and tell them where it is."
        actions={
          <Button
            variant="default"
            onClick={() => window.print()}
            icon={<Printer className="size-3.5" aria-hidden />}
          >
            Print
          </Button>
        }
      />

      <div className="space-y-8">
        {letters.map((letter) => (
          <article key={letter.to} className="print-page print-unframed">
            {/* A sheet, set as a letter rather than a page of the app: the
                serif the headings use, at a reading size, because it is read
                once, under grief, by somebody who did not choose to be
                reading it. What it leaves out is about the letter, not part
                of it, so that stays in the interface's face below a rule. */}
            <Panel className="px-6 py-8 sm:px-12 sm:py-11 print:p-0">
              <header>
                <p className="text-xs text-muted">To be opened after my death</p>
                <h2 className="display mt-2 text-[2rem] leading-tight">For {letter.to}</h2>
              </header>

              <div className="mt-8 max-w-[62ch] space-y-7 font-display text-[1.0625rem] leading-[1.65] text-body [font-optical-sizing:auto]">
                {letter.sections.map((section) => (
                  <section key={section.heading} className="print-block">
                    <h3 className="text-[1.0625rem] font-semibold text-strong">
                      {section.heading}
                    </h3>
                    <div className="mt-1.5 space-y-3">
                      {section.paragraphs.map((paragraph) => (
                        <p key={paragraph}>{paragraph}</p>
                      ))}
                    </div>
                    {section.steps ? (
                      <ol className="mt-3 list-decimal space-y-2 pl-6 marker:text-muted">
                        {section.steps.map((step) => (
                          <li key={step} className="pl-1">
                            {step}
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </section>
                ))}
              </div>

              <footer className="mt-10 max-w-[62ch] border-t border-line pt-5">
                <p className="flex items-center gap-2 text-xs font-semibold text-strong">
                  <EyeOff className="size-3.5 text-accent" aria-hidden />
                  What this letter deliberately does not contain
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-muted">
                  {letter.omissions.map((omission) => (
                    <li key={omission}>{omission}</li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  Do not add any of it. The letter is safe to leave with a solicitor, in a filing
                  cabinet, or with a relative precisely because it is worth nothing on its own.
                </p>
              </footer>
            </Panel>
          </article>
        ))}
      </div>
    </div>
  )
}
