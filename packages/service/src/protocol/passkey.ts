import { deriveKey, open, seal } from './crypto.ts'

/**
 * A passkey that opens the account's key in a new browser.
 *
 * WebAuthn's PRF extension asks the authenticator for a secret computed from
 * the passkey's own private secret and a salt this service stores. Only that
 * authenticator, after the reader unlocks it, can compute it, and passkey
 * managers sync it with the passkey, so the reader's phone and laptop both
 * can. The data key is sealed under a key derived from that secret, and the
 * service keeps the sealed copy, the salt and the passkey's public id: what a
 * browser needs to ask for the secret, and nothing that opens the copy.
 */

export const MAX_PASSKEYS = 10

/** The context the data key is sealed under, so a copy cannot move to another account or passkey. */
export function passkeyContext(accountId: string, credentialId: string): string {
  return `outlive.diy passkey ${accountId} ${credentialId}`
}

export async function sealForPasskey(
  prfSecret: Uint8Array<ArrayBuffer>,
  dataKey: Uint8Array<ArrayBuffer>,
  accountId: string,
  credentialId: string
): Promise<Uint8Array<ArrayBuffer>> {
  return seal(
    await deriveKey(prfSecret, 'passkey'),
    dataKey,
    passkeyContext(accountId, credentialId)
  )
}

export async function openWithPasskey(
  prfSecret: Uint8Array<ArrayBuffer>,
  sealed: Uint8Array,
  accountId: string,
  credentialId: string
): Promise<Uint8Array<ArrayBuffer>> {
  return open(
    await deriveKey(prfSecret, 'passkey'),
    sealed,
    passkeyContext(accountId, credentialId)
  )
}

/**
 * Which passkey manager made a passkey, by the AAGUID its authenticator
 * reports, so the account page can tell two apart. Only these names are ever
 * stored: anything else is kept as unnamed rather than as text a browser sent.
 */
export const PASSKEY_PROVIDERS: Record<string, string> = {
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome on Mac',
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'iCloud Keychain',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud Keychain',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
}

export const PASSKEY_PROVIDER_NAMES = new Set(Object.values(PASSKEY_PROVIDERS))
