/**
 * The plan, drawn inside Claude or ChatGPT.
 *
 * MCP Apps: the host shows this page in a sandboxed frame beside a
 * review_plan or what_if answer and talks to it by postMessage, JSON-RPC 2.0.
 * The drawing is the What if page's flat one, from the same graph and the same
 * layout arithmetic, and every verdict on it is the engine's: pressing a box
 * asks the host to call what_if again and draws what comes back. Nothing here
 * reaches the network. The page has no request of its own to make, and the
 * host's frame would refuse one.
 *
 * Every action on the drawing is also a button below it, as on the site,
 * because a box in a picture is not a control a keyboard can find.
 */

import type { Picture } from '@outlive/service/protocol'
import { NODE_HEIGHT, NODE_WIDTH, PADDING, layoutGraph } from '../lib/graph-layout.ts'

const META = 'outlive/picture'
const PROTOCOL = '2026-01-26'
const SITE = 'https://outlive.diy/app/#/map'

type Verdict = Picture['wallets'][number]['verdict']
type Json = Record<string, unknown>

// --- the host ----------------------------------------------------------------

let nextId = 1
const pending = new Map<
  number,
  { resolve: (value: Json) => void; reject: (error: Error) => void }
>()

function post(message: Json) {
  window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*')
}

function request(method: string, params: Json): Promise<Json> {
  const id = nextId++
  post({ id, method, params })
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    setTimeout(() => {
      if (pending.delete(id)) reject(new Error('The assistant’s app did not answer.'))
    }, 60_000)
  })
}

const notify = (method: string, params: Json = {}) => post({ method, params })

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent) return
  const data = event.data as Json | null
  if (!data || data.jsonrpc !== '2.0') return
  const id = typeof data.id === 'number' ? data.id : null
  if (id !== null && !('method' in data)) {
    const waiting = pending.get(id)
    if (!waiting) return
    pending.delete(id)
    if (data.error) waiting.reject(new Error(String((data.error as Json).message ?? 'Refused.')))
    else waiting.resolve((data.result ?? {}) as Json)
    return
  }
  const params = (data.params ?? {}) as Json
  switch (data.method) {
    case 'ui/notifications/tool-result':
      receive(params)
      return
    case 'ui/notifications/tool-input':
      state.busy = true
      render()
      return
    case 'ui/notifications/tool-cancelled':
      state.busy = false
      render()
      return
    case 'ui/notifications/host-context-changed':
      theme(params)
      return
    case 'ui/resource-teardown':
      if (data.id !== undefined) post({ id: data.id, result: {} })
      return
    default:
      if (data.id !== undefined && data.method)
        post({ id: data.id, error: { code: -32601, message: 'Not supported.' } })
  }
})

function theme(context: Json | undefined) {
  const wanted = context?.theme
  if (wanted === 'light' || wanted === 'dark') document.documentElement.dataset.theme = wanted
}

// --- what is drawn ----------------------------------------------------------

const state: { picture: Picture | null; busy: boolean; problem: string | null } = {
  picture: null,
  busy: false,
  problem: null,
}

const WORDS: Record<string, Verdict> = {
  survives: 'safe',
  'no spare': 'degraded',
  unspendable: 'lost',
  'they can spend it': 'exposed',
}

/**
 * A host that drops `_meta` still passes the answer itself, so the verdicts
 * can be shown without the drawing.
 */
function fromAnswer(answer: Json): Picture | null {
  const plan = answer.plan as Picture['plan'] | undefined
  const rows = (answer.wallets ?? answer.walletsToday) as Json[] | undefined
  if (!plan || !Array.isArray(rows)) return null
  return {
    plan,
    world: typeof answer.startingFrom === 'string' ? answer.startingFrom : 'Today',
    situation: null,
    adversary: false,
    takenAway: Array.isArray(answer.takenAway) ? (answer.takenAway as string[]) : [],
    wallets: rows.map((row) => {
      const word = String(row.verdict ?? row.today ?? '')
      return {
        label: String(row.wallet),
        verdict: WORDS[word] ?? 'degraded',
        word,
        waitDays: typeof row.waitDays === 'number' ? row.waitDays : null,
      }
    }),
    graph: { nodes: [], edges: [], layers: [] },
    layerLabels: [],
    things: [],
    breaks: [],
    counts: null,
  }
}

function receive(result: Json) {
  state.busy = false
  const meta = result._meta as Json | undefined
  const next =
    (meta?.[META] as Picture | undefined) ?? fromAnswer((result.structuredContent ?? {}) as Json)
  if (result.isError) {
    const content = result.content as { text?: string }[] | undefined
    state.problem = content?.map((part) => part.text ?? '').join(' ') || 'That did not work.'
  } else if (next) {
    const previous = state.picture
    state.picture = {
      ...next,
      // what_if does not list the situations; keep the ones review_plan did.
      breaks: next.breaks.length ? next.breaks : (previous?.breaks ?? []),
      counts: next.counts ?? previous?.counts ?? null,
    }
    state.problem = null
  }
  render()
}

async function ask(args: Json) {
  const picture = state.picture
  if (!picture || state.busy) return
  state.busy = true
  state.problem = null
  render()
  try {
    receive(
      await request('tools/call', {
        name: 'what_if',
        arguments: { plan: picture.plan.id, ...args },
      })
    )
  } catch (error) {
    state.busy = false
    state.problem = error instanceof Error ? error.message : String(error)
    render()
  }
}

function toggle(label: string) {
  const picture = state.picture
  if (!picture) return
  const taken = new Set(picture.takenAway)
  if (taken.has(label)) taken.delete(label)
  else taken.add(label)
  void ask({
    takeAway: [...taken],
    ...(picture.situation && !picture.adversary ? { situation: picture.situation } : {}),
  })
}

// --- drawing ------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | null | undefined> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes))
    if (value !== null && value !== undefined) element.setAttribute(name, value)
  for (const child of children)
    if (child !== null && child !== undefined && child !== false) element.append(child)
  return element
}

const SVG = 'http://www.w3.org/2000/svg'
function glyph(verdict: Verdict): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  const paths: Record<Verdict, string> = {
    safe: 'M3 8.5l3.2 3L13 4.5',
    degraded: 'M3.5 8h9',
    lost: 'M4 4l8 8M12 4l-8 8',
    exposed: 'M4.5 7.5h7v6h-7zM6 7.5V5a2 2 0 0 1 3.9-.6',
  }
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', paths[verdict])
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '1.8')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

const NOUN: Record<string, string> = {
  wallet: 'wallet',
  path: 'spend path',
  config: 'wallet configuration',
  key: 'key',
  device: 'signing device',
  backup: 'backup',
  share: 'backup share',
  passphrase: 'passphrase',
  pin: 'PIN',
  place: 'place',
  person: 'person',
}

function diagram(picture: Picture, width: number): HTMLElement | null {
  if (!picture.graph.nodes.length) return null
  const layout = layoutGraph(picture.graph)
  // Shrink to the frame down to a size labels can still be read at, then scroll.
  const scale = Math.max(0.62, Math.min(1, (width - 2) / layout.width))
  const taken = new Set(picture.takenAway.map((label) => label.toLowerCase()))
  const takeable = new Set(picture.things.map((thing) => `${thing.kind}:${thing.label}`))
  const stage = el('div', {
    class: 'stage',
    style: `width:${layout.width}px;height:${layout.height}px;transform:scale(${scale})`,
  })

  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('width', String(layout.width))
  svg.setAttribute('height', String(layout.height))
  svg.setAttribute('aria-hidden', 'true')
  for (const edge of layout.edges) {
    const good = picture.adversary ? !edge.live : edge.live
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', edge.path)
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', good ? 'var(--line-strong)' : 'var(--critical)')
    path.setAttribute('stroke-width', edge.live ? '1.25' : '1')
    if (!edge.live) path.setAttribute('stroke-dasharray', '3 3')
    svg.append(path)
  }
  stage.append(svg)

  for (const column of layout.columns)
    stage.append(
      el(
        'p',
        { class: 'column', style: `left:${column.x}px;top:${PADDING}px;width:${NODE_WIDTH}px` },
        picture.layerLabels[column.layer] ?? ''
      )
    )

  for (const node of layout.nodes) {
    const tone = picture.adversary
      ? node.available
        ? 'taken'
        : 'idle'
      : node.available
        ? 'normal'
        : 'lost'
    const removed = taken.has(node.label.toLowerCase())
    const detail = removed
      ? 'taken away'
      : tone === 'lost'
        ? (node.blocker ?? 'out of reach')
        : (node.detail ?? NOUN[node.kind] ?? '')
    const standing = picture.adversary
      ? node.available
        ? 'They have this.'
        : 'Out of their reach.'
      : node.available
        ? 'Within reach.'
        : `Not available: ${node.blocker ?? 'out of reach'}.`
    const style = `left:${node.x}px;top:${node.y}px;width:${NODE_WIDTH}px;height:${NODE_HEIGHT}px`
    const canTake = takeable.has(`${node.kind}:${node.label}`) && !picture.adversary
    const box = canTake
      ? el('button', {
          type: 'button',
          class: 'node',
          style,
          'data-tone': tone,
          'data-key': `node:${node.id}`,
          'aria-pressed': String(removed),
          title: `${node.label}. ${standing} ${removed ? 'Press to put it back.' : 'Press to take it away.'}`,
        })
      : el('div', { class: 'node', style, 'data-tone': tone, title: `${node.label}. ${standing}` })
    box.append(el('span', { class: 'label' }, node.label), el('span', { class: 'detail' }, detail))
    if (box instanceof HTMLButtonElement) {
      box.addEventListener('click', () => toggle(node.label))
      box.disabled = state.busy
    }
    stage.append(box)
  }

  return el(
    'div',
    { class: 'diagram', role: 'group', 'aria-label': 'The plan, drawn' },
    el(
      'div',
      {
        style: `position:relative;width:${layout.width * scale}px;height:${layout.height * scale}px`,
      },
      stage
    )
  )
}

function render() {
  const root = document.getElementById('root')!
  const focused = document.activeElement?.getAttribute('data-key') ?? null
  const picture = state.picture
  const main = el('main', { 'aria-busy': String(state.busy) })

  if (!picture) {
    main.append(
      el('p', { class: 'eyebrow' }, 'outlive.diy'),
      el('p', { class: 'muted' }, state.busy ? 'Working out the answer…' : 'Waiting for the plan.')
    )
    root.replaceChildren(main)
    return
  }

  const title = picture.takenAway.length
    ? `${picture.situation ? `${picture.world}, and without ` : 'Without '}${picture.takenAway.join(', ')}`
    : picture.world
  main.append(el('p', { class: 'eyebrow' }, `What if · ${picture.plan.name}`), el('h1', {}, title))

  const verdicts = el('div', { class: 'row', role: 'list', 'aria-label': 'Each wallet' })
  for (const wallet of picture.wallets)
    verdicts.append(
      el(
        'span',
        { class: 'verdict', role: 'listitem', 'data-verdict': wallet.verdict },
        glyph(wallet.verdict),
        el('b', {}, wallet.label),
        wallet.word + (wallet.waitDays ? `, after ${wallet.waitDays} days` : '')
      )
    )
  main.append(verdicts)
  if (!picture.wallets.length)
    main.append(
      el(
        'p',
        { class: 'muted' },
        'This plan has no wallets yet, so there is nothing to say survives or not. That is not a clean bill of health.'
      )
    )

  if (picture.counts) {
    const counts = el('p', { class: 'row counts', style: 'margin-top:8px' })
    for (const severity of ['critical', 'high', 'medium', 'low'] as const)
      if (picture.counts[severity])
        counts.append(
          el('span', { 'data-severity': severity }, `${picture.counts[severity]} ${severity}`)
        )
    if (counts.childNodes.length) main.append(counts)
  }

  const width = root.clientWidth || window.innerWidth
  const drawn = diagram(picture, width - 28)
  if (drawn) main.append(drawn)

  if (picture.things.length) {
    main.append(el('h2', {}, 'Take something away'))
    if (picture.adversary)
      main.append(
        el(
          'p',
          { class: 'muted' },
          'This is about what somebody else can take, so taking things away does not apply. Put everything back to ask about you.'
        )
      )
    const chips = el('div', { class: 'row' })
    const taken = new Set(picture.takenAway.map((label) => label.toLowerCase()))
    for (const thing of picture.things) {
      const chip = el(
        'button',
        {
          type: 'button',
          class: 'chip',
          'data-key': `chip:${thing.kind}:${thing.label}`,
          'aria-pressed': String(taken.has(thing.label.toLowerCase())),
        },
        thing.label,
        el('span', { class: 'kind' }, ` ${NOUN[thing.kind]}`)
      )
      chip.disabled = state.busy || picture.adversary
      chip.addEventListener('click', () => toggle(thing.label))
      chips.append(chip)
    }
    main.append(chips)
  }

  if (picture.breaks.length) {
    main.append(el('h2', {}, 'What breaks it'))
    const list = el('ul', { class: 'situations' })
    for (const situation of picture.breaks) {
      const button = el(
        'button',
        {
          type: 'button',
          'data-key': `situation:${situation.id}`,
          'aria-current': String(picture.situation === situation.id),
        },
        situation.what
      )
      button.disabled = state.busy
      button.addEventListener('click', () => void ask({ situation: situation.id }))
      list.append(el('li', {}, button))
    }
    main.append(list)
  }

  if (state.problem) main.append(el('p', { class: 'problem', role: 'alert' }, state.problem))

  const reset = el(
    'button',
    { type: 'button', class: 'link', 'data-key': 'reset' },
    'Put everything back'
  )
  reset.disabled = state.busy || (!picture.takenAway.length && !picture.situation)
  reset.addEventListener('click', () => void ask({ takeAway: [] }))
  const open = el(
    'button',
    { type: 'button', class: 'link', 'data-key': 'open' },
    'Open in outlive.diy'
  )
  open.addEventListener(
    'click',
    () => void request('ui/open-link', { url: SITE }).catch(() => undefined)
  )
  main.append(
    el(
      'footer',
      {},
      el(
        'span',
        { class: 'muted' },
        state.busy
          ? 'Working out the answer…'
          : 'The engine’s answer, as the What if page draws it.'
      ),
      el('span', { class: 'row' }, reset, open)
    )
  )

  root.replaceChildren(main)
  if (focused)
    (root.querySelector(`[data-key="${CSS.escape(focused)}"]`) as HTMLElement | null)?.focus()
}

// --- start ----------------------------------------------------------------------

const style = document.createElement('style')
style.textContent = __VIEW_CSS__
document.head.append(style)
if (!document.documentElement.dataset.theme)
  document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark'
render()

let lastHeight = 0
let lastWidth = 0
new ResizeObserver(() => {
  const height = Math.ceil(document.documentElement.scrollHeight)
  if (height !== lastHeight) {
    lastHeight = height
    notify('ui/notifications/size-changed', { height })
  }
  const width = document.getElementById('root')!.clientWidth
  if (width !== lastWidth) {
    lastWidth = width
    if (state.picture) render()
  }
}).observe(document.body)

void request('ui/initialize', {
  appInfo: { name: 'outlive.diy', version: '1' },
  appCapabilities: {},
  protocolVersion: PROTOCOL,
})
  .then((result) => {
    theme(result.hostContext as Json | undefined)
    notify('ui/notifications/initialized')
  })
  .catch(() => undefined)
