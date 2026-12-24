import {
  HOLDINGS,
  WHILE_WORKING,
  WHO_HANDLES,
  whoHandlesSelfHosted,
} from '@outlive/service/protocol'
import { operator } from '@/lib/operator.ts'

/** What an account holds, the same sentences the docs and the tests check. */
export function Holdings({ compact = false }: { compact?: boolean }) {
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
        {HOLDINGS.map((holding) => (
          <div
            key={holding.what}
            className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-6"
          >
            <dt className="text-[0.8125rem] font-medium text-strong">{holding.what}</dt>
            <dd className="text-[0.8125rem] leading-relaxed text-muted">{holding.kept}</dd>
          </div>
        ))}
      </dl>
      {compact ? null : (
        <>
          <p className="text-[0.8125rem] leading-relaxed text-muted">{WHILE_WORKING}</p>
          <p className="text-[0.8125rem] leading-relaxed text-muted">
            {operator ? whoHandlesSelfHosted(operator.name) : WHO_HANDLES}
          </p>
        </>
      )}
    </div>
  )
}
