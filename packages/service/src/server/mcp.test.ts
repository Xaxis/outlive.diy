import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { EXAMPLES, type Plan } from '@outlive/core'
import { browser, connect, keyedBrowser, kit, ORIGIN, type Kit } from './test-kit.ts'
import { keyCheck, openPlan, randomBytes, sealPlan, toBase64Url, utf8 } from '../protocol/crypto.ts'
import { sealForPasskey } from '../protocol/passkey.ts'
import { PICTURE_META, PICTURE_MIME, PICTURE_URI, type Picture } from '../protocol/picture.ts'

let k: Kit
beforeEach(async () => {
  k = await kit()
})
afterEach(async () => {
  await k.close()
})

/** An MCP client of the kind Claude and ChatGPT run, talking to the service in-process. */
async function assistant(token: string) {
  const client = new Client({ name: 'test-assistant', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (input, init) => k.handle(new Request(input, init)),
  })
  await client.connect(transport)
  return client
}

async function callJson(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args })
  const text = (result.content as { type: string; text: string }[])[0]!.text
  if (result.isError) return { error: text }
  return JSON.parse(text)
}

/** A browser that keeps one example plan in its account. */
async function withPlan(exampleIndex = 0) {
  const { b, account, dataKey } = await keyedBrowser(k)
  const plan = EXAMPLES[exampleIndex]!.build() as Plan
  const put = await b.put(`/api/plans/${plan.id}`, {
    baseVersion: 0,
    sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
  })
  expect(put.status).toBe(200)
  return { b, account, dataKey, plan }
}

describe('discovery', () => {
  it('points an unauthenticated assistant at the metadata, which points at the consent page', async () => {
    const response = await k.handle(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        body: '{}',
        headers: { 'Content-Type': 'application/json' },
      })
    )
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`
    )
    const resource = await (
      await k.handle(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`))
    ).json()
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] })
    const server = await (
      await k.handle(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`))
    ).json()
    expect(server).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/connect/`,
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    })
  })

  it('registers only return addresses that reach a known assistant or this computer', async () => {
    const register = (uris: string[]) =>
      k.handle(
        new Request(`${ORIGIN}/oauth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ redirect_uris: uris }),
        })
      )
    expect((await register(['https://chatgpt.com/connector_platform_oauth_redirect'])).status).toBe(
      201
    )
    expect((await register(['http://127.0.0.1:33418/callback'])).status).toBe(201)
    expect((await register(['cursor://anysphere.cursor-mcp/oauth/callback'])).status).toBe(201)
    expect((await register(['https://evil.example/callback'])).status).toBe(400)
    expect((await register(['javascript:alert(1)'])).status).toBe(400)
  })
})

describe('connecting an assistant', () => {
  it('refuses approval from a browser without the account’s key', async () => {
    const { b } = await keyedBrowser(k)
    const wrong = await b.post('/api/oauth/approve', {
      response_type: 'code',
      client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
      dataKey: toBase64Url(new Uint8Array(32)),
    })
    expect(wrong.status).toBe(409)
  })

  it('sends the code back with the state and the issuer, and the code works once', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    const { back, tokens } = await connect(k, b, dataKey)
    expect(back.origin + back.pathname).toBe('https://claude.ai/api/mcp/auth_callback')
    expect(back.searchParams.get('state')).toBe('state-123')
    expect(back.searchParams.get('iss')).toBe(ORIGIN)
    expect(tokens.access_token).toMatch(/^ola_/)
    expect(tokens.scope).toBe('read write')
  })

  it('rotates refresh tokens and ends the connection when a spent one comes back', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    const { clientId, tokens } = await connect(k, b, dataKey)
    const refresh = (token: string) =>
      k.handle(
        new Request(`${ORIGIN}/oauth/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: token,
            client_id: clientId,
          }),
        })
      )
    const first = await refresh(tokens.refresh_token)
    expect(first.status).toBe(200)
    const next = (await first.json()) as { refresh_token: string; access_token: string }
    k.advance(120)
    const second = await refresh(next.refresh_token)
    expect(second.status).toBe(200)
    // The first refresh token, spent two refreshes ago, comes back: a copy exists.
    expect((await refresh(tokens.refresh_token)).status).toBe(400)
    const after = await k.db.query(`select 1 from grants`)
    expect(after).toHaveLength(0)
  })

  it('is listed on the account page and can be disconnected there', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    const { tokens } = await connect(k, b, dataKey)
    const listed = (await b.get('/api/account')).body.assistants
    expect(listed).toEqual([expect.objectContaining({ name: 'Claude', canChange: true })])
    await b.del(`/api/assistants/${listed[0].id}`)
    const response = await k.handle(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
    )
    expect(response.status).toBe(401)
  })
})

describe('the MCP tools', () => {
  it('reads and reviews a plan with the engine’s own answers', async () => {
    const { b, dataKey, plan } = await withPlan()
    const { tokens } = await connect(k, b, dataKey)
    const client = await assistant(tokens.access_token)
    expect(client.getInstructions()).toMatch(/Never ask for, accept or pass seed words/)

    const listed = await callJson(client, 'list_plans')
    expect(listed.plans).toEqual([expect.objectContaining({ id: plan.id, name: plan.name })])
    const review = await callJson(client, 'review_plan')
    expect(review.plan.name).toBe(plan.name)
    expect(review.walletsToday.length).toBe(plan.wallets.length)
    expect(Object.keys(review.findings).sort()).toEqual([
      'critical',
      'high',
      'info',
      'low',
      'medium',
    ])
    const full = await callJson(client, 'get_plan', { plan: plan.name })
    expect(full.keys.length).toBe(plan.keys.length)
  })

  it('offers every tool with all four hints, and none that writes to a read-only connection', async () => {
    const { b, dataKey } = await withPlan()
    const writer = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const tools = (await writer.listTools()).tools
    expect(tools.length).toBeGreaterThanOrEqual(20)
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toMatchObject({
        readOnlyHint: expect.any(Boolean),
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: false,
      })
      expect(tool.description!.length, tool.name).toBeGreaterThan(60)
    }
    const reader = await assistant(
      (await connect(k, b, dataKey, { allowChanges: false })).tokens.access_token
    )
    const readOnly = (await reader.listTools()).tools
    expect(readOnly.every((tool) => tool.annotations?.readOnlyHint)).toBe(true)
    expect(readOnly.map((tool) => tool.name)).toContain('what_if')
    expect(readOnly.map((tool) => tool.name)).not.toContain('apply_fix')
  })

  it('answers what if with the same verdicts the page draws, and changes nothing', async () => {
    const { b, account, dataKey, plan } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const place = plan.locations[0]!.label
    const answer = await callJson(client, 'what_if', { takeAway: [place] })
    expect(answer.takenAway).toEqual([place])
    for (const wallet of answer.wallets)
      expect(['survives', 'no spare', 'unspendable', 'they can spend it']).toContain(wallet.verdict)
    const situations = await callJson(client, 'list_situations', { onlyBreaking: false })
    expect(situations.situations.length).toBeGreaterThan(0)
    const rows = await k.db.query<{ version: number }>(
      `select version from plans where account_id = $1`,
      [account.id]
    )
    expect(rows[0]!.version).toBe(1)
    expect((await callJson(client, 'what_if', { takeAway: ['Nowhere at all'] })).error).toMatch(
      /Nothing called/
    )
  })

  it('hands the host a drawing of the answer, and keeps it out of what the model reads', async () => {
    const { b, dataKey, plan } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const { tools } = await client.listTools()
    for (const name of ['review_plan', 'what_if'])
      expect(tools.find((tool) => tool.name === name)?._meta, name).toMatchObject({
        ui: { resourceUri: PICTURE_URI },
      })
    expect(tools.find((tool) => tool.name === 'get_plan')?._meta?.ui).toBeUndefined()

    const page = await client.readResource({ uri: PICTURE_URI })
    const [html] = page.contents as { mimeType: string; text: string }[]
    expect(html!.mimeType).toBe(PICTURE_MIME)
    expect(html!.text).toMatch(/^<!doctype html>/)
    expect(html!.text).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|<script src/)

    const review = await client.callTool({ name: 'review_plan', arguments: {} })
    const drawn = review._meta?.[PICTURE_META] as Picture
    expect(drawn.plan.name).toBe(plan.name)
    expect(drawn.graph.nodes.length).toBeGreaterThan(5)
    expect(drawn.breaks.length).toBeGreaterThan(0)
    expect(drawn.wallets.map((wallet) => wallet.word)).toEqual(
      (review.structuredContent as { walletsToday: { today: string }[] }).walletsToday.map(
        (wallet) => wallet.today
      )
    )
    const text = (review.content as { text: string }[])[0]!.text
    expect(text).not.toContain('layerLabels')
    expect(text).not.toContain('"edges"')

    const place = plan.locations[0]!.label
    const without = await client.callTool({ name: 'what_if', arguments: { takeAway: [place] } })
    const after = without._meta?.[PICTURE_META] as Picture
    expect(after.takenAway).toEqual([place])
    expect(after.graph.nodes.find((node) => node.label === place)?.available).toBe(false)
    expect(after.wallets.map((wallet) => wallet.word)).toEqual(
      (without.structuredContent as { wallets: { verdict: string }[] }).wallets.map(
        (wallet) => wallet.verdict
      )
    )
  })

  it('says why the findings did not move when what was added is not used yet', async () => {
    const { b, dataKey } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const added = await callJson(client, 'add_to_plan', {
      what: 'place',
      label: 'Bank box',
      placeKind: 'bank-vault',
    })
    expect({ ...added.findings.before, info: 0 }).toEqual({ ...added.findings.after, info: 0 })
    expect(added.whyTheFindingsDidNotChange).toMatch(/Nothing is kept at Bank box yet.*move_to/)
  })

  it('makes a change the browser can open, with its errands, and can undo it', async () => {
    const { b, account, dataKey, plan } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const added = await callJson(client, 'add_to_plan', {
      what: 'place',
      label: 'Bank box',
      placeKind: 'bank-vault',
      travelMinutes: 40,
    })
    expect(added.did).toBe('added the place Bank box')
    const stored = (await b.get('/api/plans')).body.plans[0]
    expect(stored.version).toBe(2)
    const opened = JSON.parse(
      await openPlan(dataKey, account.id, plan.id, stored.version, stored.sealed)
    ) as Plan
    expect(opened.locations.map((place) => place.label)).toContain('Bank box')

    const key = plan.keys.find((entry) => !entry.heldBy && entry.backups.length)!
    const moved = await callJson(client, 'move_to', {
      what: 'backup',
      key: key.label,
      place: 'Bank box',
    })
    expect(moved.errands.length).toBeGreaterThan(0)
    const undone = await callJson(client, 'undo_last_change')
    expect(undone.did).toMatch(/version before/)
    const latest = (await b.get('/api/plans')).body.plans[0]
    const back = JSON.parse(
      await openPlan(dataKey, account.id, plan.id, latest.version, latest.sealed)
    ) as Plan
    expect(back.keys.find((entry) => entry.id === key.id)!.backups[0]!.locationId).toBe(
      key.backups[0]!.locationId
    )
  })

  it('refuses key material wherever an assistant can pass text', async () => {
    const { b, dataKey } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const seed = 'abandon ability able about above absent absorb abstract'
    const refused = await callJson(client, 'add_to_plan', { what: 'place', label: seed })
    expect(refused.error).toMatch(/refused/i)
    const xpub =
      'xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmz'
    expect((await callJson(client, 'what_if', { takeAway: [xpub] })).error).toMatch(/refused/i)
  })

  it('builds a new plan from a shape', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    expect((await callJson(client, 'list_plans')).note).toMatch(/No plans yet/)
    const made = await callJson(client, 'create_plan', {
      name: 'Two of three',
      threshold: 2,
      keys: 3,
      places: [
        { kind: 'home' },
        { kind: 'bank-vault', travelMinutes: 30 },
        { kind: 'trusted-person', far: true },
      ],
    })
    expect(made.built).toBe('2 of 3 across 3 places')
    const review = await callJson(client, 'review_plan')
    expect(review.plan.name).toBe('Two of three')
  })

  it('needs the reader’s word before recording a check or applying a record fix', async () => {
    const { b, dataKey, plan } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const key = plan.keys.find((entry) => entry.backups.length)!
    const missing = await client.callTool({
      name: 'record_check',
      arguments: { check: 'backup-restore', of: key.label },
    })
    expect(missing.isError).toBe(true)
    const recorded = await callJson(client, 'record_check', {
      check: 'backup-restore',
      of: key.label,
      readerSaidSo: true,
    })
    expect(recorded.did).toMatch(/recorded/)
  })

  it('serves the printed documents as Markdown', async () => {
    const { b, dataKey } = await withPlan()
    const client = await assistant((await connect(k, b, dataKey)).tokens.access_token)
    const runbook = await callJson(client, 'get_document', { document: 'runbook' })
    expect(runbook.markdown).toMatch(/^# Build runbook/)
    const recovery = await callJson(client, 'get_document', { document: 'recovery' })
    expect(recovery.markdown).toMatch(/^# Recovery routes/)
    const resources = await client.listResources()
    expect(resources.resources.some((resource) => resource.uri.endsWith('/runbook'))).toBe(true)
    const prompts = await client.listPrompts()
    expect(prompts.prompts.map((prompt) => prompt.name)).toEqual(
      expect.arrayContaining(['review', 'what_if', 'inheritance', 'start'])
    )
  })
})

describe('the guarantee', () => {
  it('leaves nothing in the database that names the reader, opens a plan, or replays a code or token', async () => {
    const email = 'very.particular.person@example.com'
    const { b, account, dataKey } = await keyedBrowser(k, email)
    const plan = EXAMPLES[0]!.build() as Plan
    plan.name = 'Grandmother bequest'
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    const { tokens } = await connect(k, b, dataKey)
    const client = await assistant(tokens.access_token)
    await callJson(client, 'add_to_plan', {
      what: 'place',
      label: 'Grandmother cellar',
      placeKind: 'concealed',
    })
    // A passkey, whose secret only its authenticator could compute.
    const passkeySecret = randomBytes(32)
    const credentialId = toBase64Url(randomBytes(32))
    const added = await b.post('/api/passkeys', {
      credentialId,
      salt: toBase64Url(randomBytes(32)),
      sealedKey: toBase64Url(
        await sealForPasskey(passkeySecret, dataKey, account.id, credentialId)
      ),
      provider: 'iCloud Keychain',
      keyCheck: await keyCheck(dataKey),
    })
    expect(added.status).toBe(200)
    await browser(k, { ip: '198.51.100.77' }).post('/api/auth/code', { email })
    const code = k.mailer.sent.at(-1)!.code

    // Every table, every row, every column, as text and as decoded bytes.
    const tables = (
      await k.db.query<{ table_name: string }>(
        `select table_name from information_schema.tables where table_schema = 'public'`
      )
    ).map((row) => row.table_name)
    let dump = ''
    for (const table of tables) {
      for (const row of await k.db.query(`select * from ${table}`)) {
        for (const value of Object.values(row)) {
          if (value instanceof Uint8Array)
            dump += Buffer.from(value).toString('latin1') + Buffer.from(value).toString('base64url')
          else if (Array.isArray(value))
            dump += value
              .map((entry) =>
                entry instanceof Uint8Array
                  ? Buffer.from(entry).toString('base64url')
                  : String(entry)
              )
              .join(' ')
          else dump += ` ${String(value)}`
        }
      }
    }
    const secrets = {
      email,
      'the email’s local part': 'very.particular.person',
      'the plan’s name': 'Grandmother',
      'a place label': plan.locations[0]!.label,
      'the sign-in code': code,
      'the access token': tokens.access_token,
      'the refresh token': tokens.refresh_token,
      'the data key': toBase64Url(dataKey),
      'the grant key': tokens.access_token.split('.').at(-1)!,
      'the passkey’s secret': toBase64Url(passkeySecret),
    }
    for (const [what, secret] of Object.entries(secrets))
      expect(dump.includes(secret), what).toBe(false)
    void utf8
  })
})
