import { describe, expect, it } from 'vitest'
import {
  deriveKey,
  fromBase64Url,
  keyCheck,
  normaliseCode,
  open,
  openPlan,
  randomCode,
  randomKey,
  seal,
  sealPlan,
  stretchCode,
  toBase64Url,
  utf8,
  fromUtf8,
} from './crypto.ts'

describe('sealing', () => {
  it('opens only under the same key and the same context', async () => {
    const key = randomKey()
    const sealed = await seal(key, utf8('a plan'), 'account a')
    expect(fromUtf8(await open(key, sealed, 'account a'))).toBe('a plan')
    await expect(open(randomKey(), sealed, 'account a')).rejects.toThrow()
    await expect(open(key, sealed, 'account b')).rejects.toThrow()
  })

  it('refuses a value with one bit changed', async () => {
    const key = randomKey()
    const sealed = await seal(key, utf8('a plan'), 'c')
    sealed[sealed.length - 1]! ^= 1
    await expect(open(key, sealed, 'c')).rejects.toThrow()
  })

  it('never seals the same plan to the same bytes twice', async () => {
    const key = randomKey()
    expect(toBase64Url(await seal(key, utf8('x'), 'c'))).not.toBe(
      toBase64Url(await seal(key, utf8('x'), 'c'))
    )
  })

  it('binds a plan to its account, its id and its version', async () => {
    const key = randomKey()
    const sealed = await sealPlan(key, 'acc', 'plan', 3, '{"name":"Ours"}')
    expect(await openPlan(key, 'acc', 'plan', 3, sealed)).toBe('{"name":"Ours"}')
    await expect(openPlan(key, 'acc', 'plan', 2, sealed)).rejects.toThrow()
    await expect(openPlan(key, 'acc', 'other', 3, sealed)).rejects.toThrow()
    await expect(openPlan(key, 'other', 'plan', 3, sealed)).rejects.toThrow()
  })
})

describe('keys from secrets', () => {
  it('derives different keys for different purposes', async () => {
    const secret = randomKey()
    const a = await deriveKey(secret, 'one')
    expect(toBase64Url(a)).toBe(toBase64Url(await deriveKey(secret, 'one')))
    expect(toBase64Url(a)).not.toBe(toBase64Url(await deriveKey(secret, 'two')))
  })

  it('stretches a code the same way however it is typed', async () => {
    const a = await stretchCode('AB12-CD34-EF', 'link')
    expect(toBase64Url(await stretchCode('ab12 cd34 ef', 'link'))).toBe(toBase64Url(a))
    expect(normaliseCode('o1l-i')).toBe('0111')
  })

  it('makes codes from the unambiguous alphabet only', () => {
    for (let round = 0; round < 50; round++)
      expect(randomCode(10)).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/)
  })

  it('checks a key without showing it', async () => {
    const key = randomKey()
    const check = await keyCheck(key)
    expect(check).toBe(await keyCheck(key))
    expect(check).not.toBe(await keyCheck(randomKey()))
    expect(check).not.toContain(toBase64Url(key))
  })

  it('round-trips base64url', () => {
    const bytes = randomKey()
    expect(Array.from(fromBase64Url(toBase64Url(bytes)))).toEqual(Array.from(bytes))
    expect(() => fromBase64Url('not base64!')).toThrow()
  })
})
