'use client'

import { Button } from '@/components/ui/Button.tsx'
import { useStore } from '@/lib/store.ts'
import { href } from '@/lib/router.ts'

/**
 * Said once, and then never again.
 *
 * Repeating a disclaimer on every screen teaches people to stop reading
 * disclaimers, which is the opposite of what this one is for. It appears the
 * first time there is a plan to be wrong about, and dismissing it is permanent.
 */
export function ScopeNotice() {
  const acknowledged = useStore((state) => state.preferences.scopeAcknowledged)
  const acknowledge = useStore((state) => state.acknowledgeScope)
  if (acknowledged) return null

  return (
    // On a phone the button goes under the sentence rather than beside it,
    // where it squeezed the sentence into a column a few words wide.
    <div className="no-print mb-6 flex flex-col items-start gap-1 rounded-[var(--radius-control)] bg-sunken px-4 py-2.5 text-[0.8125rem] text-muted sm:flex-row sm:items-center sm:gap-3 sm:py-2">
      <p className="min-w-0 flex-1">
        <span className="font-medium text-strong">Structure, not advice.</span> No findings means
        nothing this program has a rule for, not that the plan is safe. You are responsible for your
        bitcoin:{' '}
        <a href={href('terms')} className="link">
          terms
        </a>
        .
      </p>
      <Button variant="ghost" size="sm" onClick={acknowledge} className="-ml-2.5 sm:ml-0">
        Understood
      </Button>
    </div>
  )
}
