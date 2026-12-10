/**
 * The account service, and the only file in the app that talks to it.
 *
 * Every request goes to this site's own /api, which the deployed policy
 * allows and nothing else on this origin; `make no-network` fails if any
 * other file gains a request or this one names a host. Nothing here is called
 * until the reader signs in: a browser that has never had an account makes no
 * request at all, and the plans that do go are sealed before they get here
 * (lib/account/account.ts), so what crosses is a version number and bytes the
 * service cannot open.
 */

export class AccountError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown> | null
  ) {
    super(message)
  }
}

type ApiPath = `/api/${string}`

async function call<T>(method: string, path: ApiPath, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new AccountError(
      0,
      'offline',
      'outlive.diy’s account service could not be reached. Your plans here are unaffected.',
      null
    )
  }
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok)
    throw new AccountError(
      response.status,
      typeof data?.error === 'string' ? data.error : 'error',
      typeof data?.message === 'string' ? data.message : 'The account service did not answer.',
      data
    )
  return data as T
}

export interface AccountSummary {
  id: string
  createdAt: string
  keyCheck: string | null
  fresh: boolean
  sessions: { id: string; label: string; createdAt: string; lastUsedAt: string; current: boolean }[]
  assistants: {
    id: string
    name: string
    canChange: boolean
    connectedAt: string
    lastUsedAt: string | null
  }[]
  activity: { assistant: string | null; tool: string; changed: boolean; at: string }[]
  linkWaitingUntil: string | null
  passkeys: { id: string; provider: string | null; createdAt: string }[]
}

export interface StoredPasskey {
  id: string
  credentialId: string
  salt: string
  sealedKey: string
  provider: string | null
  createdAt: string
}

export interface RemotePlan {
  id: string
  version: number
  sealed: string
  updatedAt: string
  updatedBy: string
}

export interface ConnectRequest {
  client: { name: string; destination: string; host: string }
  scope: string
  signedIn: boolean
}

const id = (value: string) => encodeURIComponent(value)

export const accountApi = {
  askForCode: (email: string) => call<{ sent: true }>('POST', '/api/auth/code', { email }),
  verify: (email: string, code: string) =>
    call<{ account: { id: string; created: boolean; keyCheck: string | null } }>(
      'POST',
      '/api/auth/verify',
      { email, code }
    ),
  signOut: () => call<{ signedOut: true }>('POST', '/api/auth/signout'),
  summary: () => call<AccountSummary>('GET', '/api/account'),
  adoptKey: (keyCheck: string) =>
    call<{ keyCheck: string }>('POST', '/api/account/key', { keyCheck }),
  resetKey: (confirm: string, keyCheck: string) =>
    call<{ keyCheck: string }>('POST', '/api/account/reset-key', { confirm, keyCheck }),
  deleteAccount: (confirm: string) =>
    call<{ deleted: true }>('DELETE', '/api/account', { confirm }),
  plans: () => call<{ plans: RemotePlan[] }>('GET', '/api/plans'),
  putPlan: (planId: string, baseVersion: number, sealed: string) =>
    call<{ id: string; version: number }>('PUT', `/api/plans/${id(planId)}`, {
      baseVersion,
      sealed,
    }),
  deletePlan: (planId: string) => call<{ deleted: string }>('DELETE', `/api/plans/${id(planId)}`),
  versions: (planId: string) =>
    call<{ versions: Omit<RemotePlan, 'id'>[] }>('GET', `/api/plans/${id(planId)}/versions`),
  offerKey: (sealedKey: string) => call<{ expiresAt: string }>('POST', '/api/link', { sealedKey }),
  cancelOffer: () => call<{ cancelled: true }>('DELETE', '/api/link'),
  fetchOffer: () => call<{ sealedKey: string; triesLeft: number }>('POST', '/api/link/fetch'),
  finishOffer: (keyCheck: string) => call<{ linked: true }>('POST', '/api/link/done', { keyCheck }),
  passkeys: () => call<{ passkeys: StoredPasskey[] }>('GET', '/api/passkeys'),
  addPasskey: (passkey: {
    credentialId: string
    salt: string
    sealedKey: string
    provider: string | null
    keyCheck: string
  }) => call<{ id: string; provider: string | null }>('POST', '/api/passkeys', passkey),
  removePasskey: (passkeyId: string) =>
    call<{ removed: string; credentialId: string | null }>(
      'DELETE',
      `/api/passkeys/${id(passkeyId)}`
    ),
  endSession: (sessionId: string) =>
    call<{ ended: string }>('DELETE', `/api/sessions/${id(sessionId)}`),
  disconnect: (grantId: string) =>
    call<{ disconnected: string }>('DELETE', `/api/assistants/${id(grantId)}`),
  connectRequest: (query: string) => call<ConnectRequest>('GET', `/api/oauth/request?${query}`),
  approve: (params: Record<string, string>, allowChanges: boolean, dataKey: string) =>
    call<{ redirect: string }>('POST', '/api/oauth/approve', { ...params, allowChanges, dataKey }),
  deny: (params: Record<string, string>) =>
    call<{ redirect: string }>('POST', '/api/oauth/deny', params),
}
