'use client'

import {
  PASSKEY_PROVIDERS,
  fromBase64Url,
  randomBytes,
  toBase64Url,
} from '@outlive/service/protocol'

/**
 * WebAuthn, used for one thing: asking a passkey for its PRF secret, which
 * seals and opens the account's data key (protocol/passkey.ts). Nothing here
 * signs anybody in, and the service verifies nothing a passkey says, because
 * nothing it holds depends on it: the secret never leaves this page.
 */

export class PasskeyError extends Error {}

export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.create === 'function'
  )
}

interface PrfOutputs {
  enabled?: boolean
  results?: { first?: BufferSource }
}

function prfOf(credential: PublicKeyCredential): PrfOutputs | undefined {
  return (credential.getClientExtensionResults() as { prf?: PrfOutputs }).prf
}

function bytesOf(source: BufferSource): Uint8Array<ArrayBuffer> {
  const view =
    source instanceof ArrayBuffer
      ? new Uint8Array(source)
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
  return new Uint8Array(view)
}

/** The AAGUID sits after the RP id hash (32), the flags (1) and the counter (4). */
function providerOf(response: AuthenticatorAttestationResponse): string | null {
  const data = response.getAuthenticatorData?.()
  if (!data || data.byteLength < 53) return null
  const hex = [...new Uint8Array(data, 37, 16)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  const aaguid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  return PASSKEY_PROVIDERS[aaguid] ?? null
}

function explain(error: unknown): PasskeyError {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError')
    return new PasskeyError('The passkey was not used. Nothing changed.')
  if (name === 'InvalidStateError')
    return new PasskeyError('That passkey manager already holds a passkey for this account.')
  if (name === 'SecurityError')
    return new PasskeyError('Passkeys work only on https://outlive.diy itself.')
  return new PasskeyError(error instanceof Error ? error.message : String(error))
}

/** Ask a passkey for its secret for one of these salts; the browser shows its own prompt. */
export async function passkeySecret(
  allowed: { credentialId: string; salt: string }[]
): Promise<{ credentialId: string; secret: Uint8Array<ArrayBuffer> }> {
  let credential: PublicKeyCredential | null
  try {
    credential = (await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        rpId: location.hostname,
        allowCredentials: allowed.map((entry) => ({
          type: 'public-key' as const,
          id: fromBase64Url(entry.credentialId),
        })),
        userVerification: 'required',
        timeout: 120_000,
        extensions: {
          prf: {
            evalByCredential: Object.fromEntries(
              allowed.map((entry) => [entry.credentialId, { first: fromBase64Url(entry.salt) }])
            ),
          },
        } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null
  } catch (error) {
    throw explain(error)
  }
  if (!credential) throw new PasskeyError('The passkey was not used. Nothing changed.')
  const first = prfOf(credential)?.results?.first
  if (!first)
    throw new PasskeyError(
      'This passkey cannot produce the secret that opens the account (the PRF extension).'
    )
  return { credentialId: toBase64Url(new Uint8Array(credential.rawId)), secret: bytesOf(first) }
}

/**
 * Make a passkey for this account and get its secret. Some authenticators
 * give the secret as they make the passkey; others only say they can, and are
 * asked once more. One that cannot is told to forget the passkey, where the
 * browser allows it, so the reader is not left with one that opens nothing.
 */
export async function createPasskey(
  accountId: string,
  existing: string[]
): Promise<{
  credentialId: string
  salt: string
  secret: Uint8Array<ArrayBuffer>
  provider: string | null
}> {
  const salt = randomBytes(32)
  let credential: PublicKeyCredential | null
  try {
    credential = (await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { id: location.hostname, name: 'outlive.diy' },
        user: {
          id: new TextEncoder().encode(accountId),
          name: 'outlive.diy account',
          displayName: 'outlive.diy account',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: existing.map((id) => ({
          type: 'public-key' as const,
          id: fromBase64Url(id),
        })),
        attestation: 'none',
        timeout: 120_000,
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null
  } catch (error) {
    throw explain(error)
  }
  if (!credential) throw new PasskeyError('The passkey was not made. Nothing changed.')
  const credentialId = toBase64Url(new Uint8Array(credential.rawId))
  const provider = providerOf(credential.response as AuthenticatorAttestationResponse)
  const prf = prfOf(credential)
  if (prf?.results?.first)
    return { credentialId, salt: toBase64Url(salt), secret: bytesOf(prf.results.first), provider }
  if (prf?.enabled) {
    const { secret } = await passkeySecret([{ credentialId, salt: toBase64Url(salt) }])
    return { credentialId, salt: toBase64Url(salt), secret, provider }
  }
  await forgetPasskey(credentialId)
  throw new PasskeyError(
    'This passkey manager cannot produce the secret that opens the account (the PRF extension). iCloud Keychain, Google Password Manager and most security keys can. A code from another browser still works.'
  )
}

/** Ask the passkey manager to drop a passkey the account no longer has, where the browser can. */
export async function forgetPasskey(credentialId: string): Promise<void> {
  const api = window.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>
  }
  await api
    .signalUnknownCredential?.({ rpId: location.hostname, credentialId })
    .catch(() => undefined)
}
