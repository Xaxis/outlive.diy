import { describe, expect, it } from 'vitest'
import {
  analyze,
  baseWorld,
  createContext,
  enumerateScenarios,
  exampleById,
  runScenario,
} from '@outlive/core'
import { listed, storyOf } from './story.ts'

const plan = exampleById('two-of-three')!
const report = analyze(plan)
const ctx = createContext(plan)
const results = enumerateScenarios(ctx).map((scenario) => runScenario(ctx, scenario))
const of = (kind: string) => results.find((result) => result.scenario.kind === kind)!

describe('storyOf', () => {
  it('says nothing is out of reach as the plan stands, and asks nothing of it', () => {
    const story = storyOf(plan, baseWorld(plan), report.findings, null)
    expect(story.took).toBe('Nothing any wallet depends on is out of reach.')
    expect(story.todo).toEqual([])
    expect(story.wallets.map((wallet) => wallet.name)).toEqual(['Vault', 'Daily'])
  })

  it('names the place a fire takes and the key that went with it', () => {
    const fire = results.find(
      (result) =>
        result.scenario.kind === 'location-lost' && result.scenario.label.startsWith('Site A')
    )!
    const story = storyOf(plan, fire.scenario.world, report.findings, fire.scenario.id)
    expect(story.took).toMatch(/^Out of reach: Site A, Key A/)
    expect(story.took).toContain('descriptor')
    expect(story.todo.map((finding) => finding.title)).toContain(
      'Losing Site A makes Vault and Daily unspendable'
    )
    expect(story.todo.every((finding) => finding.scenarioId === fire.scenario.id)).toBe(true)
    // Unspendable says why, in the engine's own words.
    const vault = story.wallets.find((wallet) => wallet.name === 'Vault')!
    expect(vault.verdict).toBe('lost')
    expect(vault.why).toMatch(/configuration|short/)
  })

  it('says what is in their hands when somebody else is asking', () => {
    const coercion = of('coercion')
    const story = storyOf(plan, coercion.scenario.world, report.findings, coercion.scenario.id)
    expect(story.actor).toBe('adversary')
    expect(story.took).toMatch(/^In their hands: Key A/)
    expect(story.wallets.find((wallet) => wallet.name === 'Vault')!.why).toMatch(
      /keys? in their hands, 2 needed/
    )
  })

  it('offers the nearest finding when a situation raised none of its own', () => {
    const copy = results.find(
      (result) =>
        result.scenario.kind === 'config-lost' && result.scenario.label.includes('descriptor')
    )!
    const story = storyOf(plan, copy.scenario.world, report.findings, copy.scenario.id)
    expect(story.todo).toEqual([])
    // About the descriptor, not about Site A, which also names Vault.
    expect(story.related[0]?.title).toBe('Vault has only one copy of its wallet configuration')
  })

  it('offers nothing to do where every wallet survives', () => {
    const calm = results.filter((result) =>
      result.wallets.every((outcome) => outcome.verdict === 'safe')
    )
    expect(calm.length).toBeGreaterThan(0)
    for (const result of calm) {
      const story = storyOf(plan, result.scenario.world, report.findings, result.scenario.id)
      expect(story.related).toEqual([])
    }
    expect(storyOf(plan, baseWorld(plan), report.findings, null).related).toEqual([])
  })

  it('agrees with the engine on every wallet in every situation', () => {
    for (const result of results) {
      const story = storyOf(plan, result.scenario.world, report.findings, result.scenario.id)
      expect(story.wallets.map((wallet) => [wallet.id, wallet.verdict])).toEqual(
        result.wallets.map((outcome) => [outcome.walletId, outcome.verdict])
      )
    }
  })
})

describe('listed', () => {
  it('joins the way a sentence does', () => {
    expect(listed(['A'])).toBe('A')
    expect(listed(['A', 'B'])).toBe('A and B')
    expect(listed(['A', 'B', 'C'])).toBe('A, B and C')
  })
})
