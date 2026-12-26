import {
  analyze,
  CATEGORY_LABEL,
  createContext,
  enumerateScenarios,
  fixesFor,
  runScenario,
  type Plan,
  type Severity,
  type Verdict,
} from '@outlive/core'

export interface Outcome {
  wallet: string
  verdict: Verdict
}

/** What the landing page shows of a plan's worst finding and its fix, small enough to ship in the page. */
export interface ProvenFixData {
  plan: string
  finding: { title: string; severity: Severity; category: string }
  situation: string | null
  before: Outcome[]
  fix: {
    label: string
    closes: { title: string; severity: Severity }[]
    opens: { title: string; severity: Severity }[]
    after: Outcome[]
  } | null
}

/**
 * A plan's worst finding, its best tested structural fix, and what the
 * finding's situation does on each side of that fix.
 *
 * The landing page shows this for the worked example. The search tries every
 * change it knows against the whole analysis, which is too much work to put on
 * the main thread of a page whose first job is drawing a world, so it runs when
 * the page is built. The example ships with the site; the answer cannot go
 * stale without the build that ships it changing too.
 */
export function provenFixFor(plan: Plan): ProvenFixData | null {
  const finding = analyze(plan).findings[0]
  if (!finding) return null
  const fix = fixesFor(plan, finding.id).find((result) => result.fix.kind !== 'record') ?? null
  const label = (id: string) => plan.wallets.find((wallet) => wallet.id === id)?.label ?? 'A wallet'
  const situation = (target: Plan): Outcome[] => {
    if (!finding.scenarioId) return []
    const ctx = createContext(target)
    const scenario = enumerateScenarios(ctx).find((entry) => entry.id === finding.scenarioId)
    if (!scenario) return []
    return runScenario(ctx, scenario).wallets.map((outcome) => ({
      wallet: label(outcome.walletId),
      verdict: outcome.verdict,
    }))
  }
  const brief = (found: { title: string; severity: Severity }) => ({
    title: found.title,
    severity: found.severity,
  })
  return {
    plan: plan.name,
    finding: {
      title: finding.title,
      severity: finding.severity,
      category: CATEGORY_LABEL[finding.category],
    },
    situation: finding.world ?? null,
    before: situation(plan),
    fix: fix
      ? {
          label: fix.fix.label,
          closes: fix.closes.map(brief),
          opens: fix.opens.map(brief),
          after: situation(fix.plan),
        }
      : null,
  }
}
