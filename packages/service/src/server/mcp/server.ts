import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { SCHEMA_VERSION, createContext, lettersFor, recoveryRoutes, today } from '@outlive/core'
import type { Ctx } from '../auth.ts'
import { HttpError } from '../http.ts'
import { DAY, MINUTE, spend } from '../limits.ts'
import { grantFor, type Grant } from '../oauth.ts'
import { PICTURE, TOOLS, type Call } from './tools.ts'
import { VIEW_HTML } from './view.generated.ts'
import { PICTURE_META, PICTURE_MIME, PICTURE_URI } from '../../protocol/picture.ts'
import { Refused, openAll, type Held } from './vault.ts'
import { letterMarkdown, recoveryMarkdown, runbookMarkdown } from './documents.ts'

/**
 * The MCP endpoint, after Overlook's: the SDK's web-standard transport,
 * stateless, answering JSON. Each request is authenticated by its bearer
 * token, which also carries the key that opens the account's plans for the
 * length of that request and no longer.
 */

const INSTRUCTIONS = `outlive.diy designs and stress-tests Bitcoin self-custody and inheritance plans without ever touching key material. A plan is structure only: places (roles such as "Home safe" or "Bank box"), people (roles such as "Sister" or "Lawyer"), signing devices, keys with where each key's device and backups are kept, and wallets with their spend paths (how many of which keys, and any timelock). Every answer these tools give comes from the same engine the outlive.diy page uses, so what you tell the reader matches what they see there.

Rules that matter more than anything else here:
- Never ask for, accept or pass seed words, private keys, extended public keys, addresses, balances, PINs or passphrases. If the reader offers any, stop them and say outlive.diy has no place for it, by design. Places and people are roles, never names or street addresses. The tools refuse anything that looks like key material.
- Start with review_plan. Explain what is wrong in plain words, worst first. Never grade the plan or congratulate the reader: no findings means this program could not find a problem, which is a much smaller claim.
- For "what if" questions use what_if, which takes several things away at once, or list_situations for every situation the engine builds.
- To change a plan, prefer explain_finding then apply_fix, or make_next_move: the engine has tried those against the whole analysis. Every change returns errands, the things somebody now has to go and do in the world; tell the reader them. Record a check or tick an errand only when the reader says they did it.
- Every change is saved as a new version the reader can undo on the page, and the page shows them what you changed.`

const READ_ONLY_NOTE =
  '\n\nThis connection can read plans but not change them. If the reader wants changes made, they can reconnect outlive.diy and allow changes on the consent page.'

const PER_MINUTE = { name: 'mcp-minute', limit: 240, windowSeconds: MINUTE }
const PER_DAY = { name: 'mcp-day', limit: 20_000, windowSeconds: DAY }

async function recordActivity(ctx: Ctx, grant: Grant, tool: string, changed: boolean) {
  await ctx.db.query(
    `insert into activity (account_id, grant_id, tool, changed, at) values ($1, $2, $3, $4, $5)`,
    [grant.accountId, grant.id, tool, changed, ctx.now()]
  )
  // A short history is what the account page shows; it is not a log to keep.
  await ctx.db.query(
    `delete from activity where account_id = $1 and id not in (select id from activity where account_id = $1 order by at desc limit 200)`,
    [grant.accountId]
  )
}

function buildServer(ctx: Ctx, grant: Grant): McpServer {
  const origin = ctx.config.PUBLIC_ORIGIN
  const server = new McpServer(
    {
      name: 'outlive',
      title: 'outlive.diy',
      version: '1.0.0',
      websiteUrl: origin,
      icons: [{ src: `${origin}/icon.svg`, mimeType: 'image/svg+xml' }],
    },
    { instructions: INSTRUCTIONS + (grant.canChange ? '' : READ_ONLY_NOTE) }
  )

  let cache: Promise<Held[]> | null = null
  const call = (): Call => ({
    db: ctx.db,
    grant,
    now: ctx.now(),
    plans: () => (cache ??= openAll(ctx.db, grant)),
  })

  for (const tool of TOOLS) {
    // A connection that may only read is not offered tools it cannot use.
    if (tool.writes && !grant.canChange) continue
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        // All four hints, always: a client that finds one missing assumes the worst.
        annotations: {
          title: tool.title,
          readOnlyHint: !tool.writes,
          destructiveHint: tool.destructive === true,
          idempotentHint: !tool.writes,
          openWorldHint: false,
        },
        _meta: {
          ...(tool.alwaysLoad ? { 'anthropic/alwaysLoad': true } : {}),
          ...(tool.picture ? { ui: { resourceUri: PICTURE_URI } } : {}),
        },
      },
      async (input: Record<string, unknown>) => {
        try {
          const result = await tool.run(call(), input ?? {})
          if (tool.writes) cache = null
          await recordActivity(
            ctx,
            grant,
            tool.name,
            tool.writes && result.did !== null && result.did !== undefined
          )
          const clean = JSON.parse(JSON.stringify(result)) as Record<string, unknown>
          const drawn = (result as { [PICTURE]?: unknown })[PICTURE]
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(clean, null, 1) }],
            structuredContent: clean,
            ...(drawn ? { _meta: { [PICTURE_META]: drawn } } : {}),
          }
        } catch (error) {
          if (error instanceof Refused)
            return { isError: true, content: [{ type: 'text' as const, text: error.message }] }
          throw error
        }
      }
    )
  }

  // The drawing a host shows beside review_plan and what_if (MCP Apps). The
  // page is built from apps/web/mcp-view/ by tools/mcp-view.mjs; it asks for
  // nothing from the network and is given nothing but the tool results.
  server.registerResource(
    'picture',
    PICTURE_URI,
    {
      title: 'The plan, drawn',
      description:
        'The What if drawing of a plan, with each wallet’s verdict; press a place, key or person to take it away.',
      mimeType: PICTURE_MIME,
    },
    async () => ({
      contents: [
        {
          uri: PICTURE_URI,
          mimeType: PICTURE_MIME,
          // Its "Open in outlive.diy" goes to the copy that drew it, which
          // is outlive.diy itself unless this one is self-hosted.
          text: VIEW_HTML.replaceAll('https://outlive.diy/app/', `${origin}/app/`),
          _meta: { ui: { prefersBorder: true } },
        },
      ],
    })
  )

  const plansTemplate = (suffix: string, mimeType: string, describe: (name: string) => string) =>
    new ResourceTemplate(`outlive://plans/{id}${suffix}`, {
      list: async () => ({
        resources: (await call().plans()).map((held) => ({
          uri: `outlive://plans/${held.id}${suffix}`,
          name: `${held.plan.name}${suffix ? ` (${suffix.slice(1)})` : ''}`,
          description: describe(held.plan.name),
          mimeType,
        })),
      }),
    })

  const heldBy = async (id: unknown) => {
    const held = (await call().plans()).find((entry) => entry.id === id)
    if (!held) throw new Refused('No such plan in this account.')
    return held
  }

  server.registerResource(
    'plan-file',
    plansTemplate(
      '',
      'application/json',
      (name) => `${name} as an outlive.diy plan file, which opens in outlive.diy.`
    ),
    { title: 'Plan file', mimeType: 'application/json' },
    async (uri, { id }) => {
      const held = await heldBy(id)
      const file = {
        schemaVersion: SCHEMA_VERSION,
        generator: 'outlive.diy account',
        savedAt: today(ctx.now()),
        plans: [held.plan],
        activePlanId: held.plan.id,
      }
      return {
        contents: [
          { uri: uri.href, mimeType: 'application/json', text: JSON.stringify(file, null, 2) },
        ],
      }
    }
  )
  server.registerResource(
    'runbook',
    plansTemplate('/runbook', 'text/markdown', (name) => `The build runbook for ${name}.`),
    { title: 'Build runbook', mimeType: 'text/markdown' },
    async (uri, { id }) => {
      const held = await heldBy(id)
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: runbookMarkdown(held.plan, today(ctx.now())),
          },
        ],
      }
    }
  )
  server.registerResource(
    'recovery',
    plansTemplate('/recovery', 'text/markdown', (name) => `The recovery routes for ${name}.`),
    { title: 'Recovery routes', mimeType: 'text/markdown' },
    async (uri, { id }) => {
      const held = await heldBy(id)
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: recoveryMarkdown(held.plan, recoveryRoutes(createContext(held.plan))),
          },
        ],
      }
    }
  )
  server.registerResource(
    'letter',
    plansTemplate('/letter', 'text/markdown', (name) => `The letter to the successor in ${name}.`),
    { title: 'Successor letter', mimeType: 'text/markdown' },
    async (uri, { id }) => {
      const held = await heldBy(id)
      const letter = lettersFor(createContext(held.plan))[0]
      const text = letter
        ? letterMarkdown(letter)
        : 'This plan names no successor, so there is no letter.'
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] }
    }
  )

  const planArg = {
    plan: z
      .string()
      .max(200)
      .optional()
      .describe('Which plan, by name. The most recent otherwise.'),
  }
  const which = (plan?: string) => (plan ? ` the plan "${plan}"` : ' my plan')
  server.registerPrompt(
    'review',
    {
      title: 'Review my custody plan',
      description:
        'A plain-words review: what is wrong, what breaks it, and the first change to make.',
      argsSchema: planArg,
    },
    ({ plan }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use outlive.diy to review${which(plan)}. Start with review_plan. Tell me where each wallet stands, the most serious problems in plain words, what situations break it, and the single change you would make first and the errands it would leave me. Do not grade it.`,
          },
        },
      ],
    })
  )
  server.registerPrompt(
    'what_if',
    {
      title: 'What happens if…',
      description: 'Walk through one thing going wrong, or several at once.',
      argsSchema: {
        ...planArg,
        event: z
          .string()
          .max(300)
          .describe(
            'What goes wrong, in your words: "the house burns down while my sister is abroad".'
          ),
      },
    },
    ({ plan, event }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Using outlive.diy and${which(plan)}: what happens if ${event}? Map it onto the places, devices, keys and people in the plan, run it with what_if, and tell me which wallets survive, which I could not spend, and whether anybody else could. Then tell me how the recovery would go with recovery_routes.`,
          },
        },
      ],
    })
  )
  server.registerPrompt(
    'inheritance',
    {
      title: 'Could my heirs recover it?',
      description:
        'Check the plan from a successor’s side: what they find, what they need, how long it takes.',
      argsSchema: planArg,
    },
    ({ plan }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Using outlive.diy and${which(plan)}, check whether my successor could recover the coins if I died. Use list_situations for the death situation, recovery_routes for how it goes and how long, and get_document letter for what my successor would be told. Tell me what would stop them and what to change.`,
          },
        },
      ],
    })
  )
  server.registerPrompt(
    'start',
    {
      title: 'Build my first plan',
      description:
        'Describe your setup in words and get a plan built from it, without ever sharing a secret.',
    },
    () => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: 'Help me build my Bitcoin custody plan in outlive.diy. Ask me, a few questions at a time, how many keys I have and how many a spend needs, what devices they are on, where each device and backup is kept (as kinds of place, never addresses), and who should be able to recover it. Never ask me for seed words, keys or addresses. Then build it with create_plan and review it.',
          },
        },
      ],
    })
  )
  return server
}

/** The challenge that tells an assistant where to get a token. */
function unauthorised(ctx: Ctx, presented: boolean): Response {
  const metadata = `${ctx.config.PUBLIC_ORIGIN}/.well-known/oauth-protected-resource/mcp`
  return rpcError(401, 'Connect outlive.diy from your assistant to sign in.', {
    'WWW-Authenticate': `Bearer resource_metadata="${metadata}", scope="read write"${presented ? ', error="invalid_token"' : ''}`,
  })
}

/** Bearer tokens, not cookies, so any origin may call; a browser-based MCP client needs this. */
export const MCP_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
}

function rpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }),
    {
      status,
      headers: { 'Content-Type': 'application/json', ...MCP_CORS, ...headers },
    }
  )
}

export async function handleMcp(ctx: Ctx, request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: MCP_CORS })
  const grant = await grantFor(ctx, request)
  if (!grant) return unauthorised(ctx, request.headers.has('authorization'))
  if (request.method !== 'POST')
    return rpcError(405, 'This MCP server is stateless: send every message as a POST.', {
      Allow: 'POST',
    })
  try {
    await spend(ctx.db, ctx.config.emailIndexKey, ctx.now(), [
      { rule: PER_MINUTE, who: grant.id },
      { rule: PER_DAY, who: grant.id },
    ])
  } catch (error) {
    if (error instanceof HttpError) return rpcError(error.status, error.message, error.headers)
    throw error
  }
  const server = buildServer(ctx, grant)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 256 * 1024,
  })
  await server.connect(transport)
  try {
    const response = await transport.handleRequest(request)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(MCP_CORS)) headers.set(key, value)
    // The answer is whole once handled (JSON, not a stream), so the server,
    // and the key it opened, can go with it.
    const body = response.body ? await response.text() : null
    return new Response(body, { status: response.status, headers })
  } finally {
    await server.close()
  }
}
