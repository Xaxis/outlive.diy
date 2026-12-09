/**
 * The sealing format every copy of a plan in an account is stored in, shared
 * by the browser and the service so both write bytes the other can read.
 *
 * One account has one data key. A plan is sealed with it, and the data key is
 * itself kept only sealed under keys that live somewhere the database is not:
 * in the browsers that use the account, and inside the tokens an assistant
 * holds. That is what lets the account page say a copy of the database, alone
 * or with every secret the service is deployed with, opens nothing.
 *
 * WebCrypto, because it is the same API in the browser and in Node, and a
 * format implemented twice is a format that drifts.
 */

const VERSION = 1
const IV_BYTES = 12
export const KEY_BYTES = 32

const subtle = () => globalThis.crypto.subtle

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(length))
}

export function randomKey(): Uint8Array<ArrayBuffer> {
  return randomBytes(KEY_BYTES)
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const utf8 = (text: string): Uint8Array<ArrayBuffer> =>
  encoder.encode(text) as Uint8Array<ArrayBuffer>
export const fromUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes)

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new SealError('Not base64url.')
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export class SealError extends Error {}

async function aesKey(key: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (key.length !== KEY_BYTES) throw new SealError(`A key is ${KEY_BYTES} bytes.`)
  return subtle().importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/**
 * Seal bytes under a key, bound to a context string. The context is
 * authenticated, not stored: a plan sealed for one account and one version
 * will not open as another, so the service cannot hand a browser last week's
 * copy under this week's number, or one account's plan under another's.
 */
export async function seal(
  key: Uint8Array<ArrayBuffer>,
  plaintext: Uint8Array<ArrayBuffer>,
  context: string
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = randomBytes(IV_BYTES)
  const sealed = new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(context) },
      await aesKey(key),
      plaintext
    )
  )
  const out = new Uint8Array(1 + IV_BYTES + sealed.length)
  out[0] = VERSION
  out.set(iv, 1)
  out.set(sealed, 1 + IV_BYTES)
  return out
}

export async function open(
  key: Uint8Array<ArrayBuffer>,
  sealed: Uint8Array,
  context: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (sealed.length < 1 + IV_BYTES + 16 || sealed[0] !== VERSION)
    throw new SealError('Not a sealed value this version can read.')
  try {
    return new Uint8Array(
      await subtle().decrypt(
        { name: 'AES-GCM', iv: sealed.slice(1, 1 + IV_BYTES), additionalData: utf8(context) },
        await aesKey(key),
        sealed.slice(1 + IV_BYTES)
      )
    )
  } catch {
    throw new SealError('The key or the context is wrong, or the value was changed.')
  }
}

/** A key for one purpose, from a secret with enough entropy to need no stretching. */
export async function deriveKey(
  secret: Uint8Array<ArrayBuffer>,
  purpose: string
): Promise<Uint8Array<ArrayBuffer>> {
  const base = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  const bits = await subtle().deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8('outlive.diy'), info: utf8(purpose) },
    base,
    KEY_BYTES * 8
  )
  return new Uint8Array(bits)
}

/**
 * A key from a short code a person reads off one screen and types into
 * another. Ten characters is fifty bits, which is plenty against a service
 * that counts attempts and nowhere near enough against somebody holding the
 * sealed value, so the code is stretched until trying every one is out of
 * reach for anyone in the ten minutes it lives.
 */
export async function stretchCode(code: string, purpose: string): Promise<Uint8Array<ArrayBuffer>> {
  const base = await subtle().importKey('raw', utf8(normaliseCode(code)), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(`outlive.diy ${purpose}`), iterations: 600_000 },
    base,
    KEY_BYTES * 8
  )
  return new Uint8Array(bits)
}

/** Crockford's alphabet: no I, L, O or U, so a code read aloud is a code typed right. */
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
}

export function randomCode(length: number): string {
  // 256 is a multiple of 32, so taking each byte modulo the alphabet is unbiased.
  return Array.from(randomBytes(length), (byte) => CODE_ALPHABET[byte % 32]).join('')
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle().digest('SHA-256', bytes))
}

export async function hmac(
  key: Uint8Array<ArrayBuffer>,
  message: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  const imported = await subtle().importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  return new Uint8Array(await subtle().sign('HMAC', imported, message))
}

/**
 * What a browser and the service compare to agree they hold the same data key,
 * without either showing it: a MAC of a fixed string under the key.
 */
export async function keyCheck(dataKey: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64Url(await hmac(dataKey, utf8('outlive.diy key check')))
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index++) difference |= a[index]! ^ b[index]!
  return difference === 0
}

/** The context a plan is sealed under: the account, the plan and the version it becomes. */
export function planContext(accountId: string, planId: string, version: number): string {
  return `outlive.diy plan ${accountId} ${planId} ${version}`
}

export async function sealPlan(
  dataKey: Uint8Array<ArrayBuffer>,
  accountId: string,
  planId: string,
  version: number,
  json: string
): Promise<string> {
  return toBase64Url(await seal(dataKey, utf8(json), planContext(accountId, planId, version)))
}

export async function openPlan(
  dataKey: Uint8Array<ArrayBuffer>,
  accountId: string,
  planId: string,
  version: number,
  sealed: string
): Promise<string> {
  return fromUtf8(
    await open(dataKey, fromBase64Url(sealed), planContext(accountId, planId, version))
  )
}
