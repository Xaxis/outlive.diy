import {
  PHASE_TITLE,
  buildRunbook,
  stepDone,
  type IsoDate,
  type Plan,
  type RecoveryRoute,
  type SuccessorLetter,
} from '@outlive/core'

/**
 * The printed documents as Markdown, for an assistant to show or quote. The
 * words are the engine's; only the layout is decided here. Step ids are kept
 * in the runbook so an assistant can tick one off with mark_done.
 */

export function runbookMarkdown(plan: Plan, on: IsoDate): string {
  const runbook = buildRunbook(plan)
  const lines = [`# Build runbook: ${plan.name}`, '']
  for (const { phase, steps } of runbook.phases) {
    if (steps.length === 0) continue
    lines.push(`## ${PHASE_TITLE[phase]}`, '')
    for (const step of steps) {
      const done = stepDone(plan, step, on)
      lines.push(
        `- [${done ? 'x' : ' '}] **${step.title}**${step.gate ? ' (a check: prove it before relying on it)' : ''} \`${step.id}\``
      )
      if (step.detail) lines.push(`  ${step.detail}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

export function recoveryMarkdown(plan: Plan, routes: RecoveryRoute[]): string {
  const place = (id: string | null) => plan.locations.find((entry) => entry.id === id)?.label
  const lines = [
    `# Recovery routes: ${plan.name}`,
    '',
    `Stated tolerance: ${plan.profile.recoveryToleranceDays} days.`,
    '',
  ]
  for (const route of routes) {
    lines.push(
      `## ${route.title}`,
      '',
      route.situation,
      '',
      `**First move:** ${route.firstMove}`,
      ''
    )
    if (!route.possible) {
      lines.push(
        '**This route does not recover the wallets.**',
        ...route.blockers.map((blocker) => `- ${blocker}`),
        ''
      )
      continue
    }
    if (route.timing)
      lines.push(
        `Takes at least ${route.timing.days} day${route.timing.days === 1 ? '' : 's'}${route.timing.unknowns.length ? ', and more for what the plan does not record' : ''}.`,
        ''
      )
    route.steps.forEach((step, index) => {
      const where = place(step.locationId)
      lines.push(`${index + 1}. **${step.title}**${where ? ` (at ${where})` : ''}. ${step.detail}`)
    })
    lines.push('')
  }
  return lines.join('\n')
}

export function letterMarkdown(letter: SuccessorLetter): string {
  const lines = [`# ${letter.title}`, '', `To: ${letter.to}`, '']
  for (const section of letter.sections) {
    lines.push(`## ${section.heading}`, '')
    for (const paragraph of section.paragraphs) lines.push(paragraph, '')
    if (section.steps) {
      section.steps.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
      lines.push('')
    }
  }
  if (letter.omissions.length)
    lines.push(
      '## What this letter does not contain, on purpose',
      '',
      ...letter.omissions.map((entry) => `- ${entry}`),
      ''
    )
  return lines.join('\n')
}
