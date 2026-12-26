/**
 * @outlive/core
 *
 * The model, the analysis engine, the input guard and the document generators.
 * No React, no DOM, no storage, no network. Everything the browser front end
 * shows is computed here, which is what makes the front end replaceable and the
 * engine testable.
 */

export * from './model/types.ts'
export * from './model/factory.ts'
export * from './model/schema.ts'
export * from './model/selectors.ts'
export * from './model/examples.ts'
export * from './model/shape.ts'
export * from './model/shape-input.ts'
export * from './model/presets.ts'

export * from './guard/guard.ts'
export { BIP39_ENGLISH } from './guard/bip39-english.ts'

export * from './analysis/availability.ts'
export * from './analysis/context.ts'
export * from './analysis/findings.ts'
export * from './analysis/scenarios.ts'
export * from './analysis/map.ts'
export * from './analysis/graph.ts'
export * from './analysis/timing.ts'
export * from './analysis/implications.ts'
export * from './analysis/analyze.ts'
export { successionBrief, requiredSkill, heirs } from './analysis/succession.ts'
export { checksDue, overdueVerifications, describeKind } from './analysis/staleness.ts'

export * from './documents/runbook.ts'
export * from './documents/recovery.ts'
export * from './documents/successor-letter.ts'

export * from './diff/compare.ts'
export {
  describeActions,
  pendingChanges,
  type PlanAction,
  type ActionSubject,
} from './diff/actions.ts'
export * from './vendors/vendors.ts'
export * from './fixes/fixes.ts'
