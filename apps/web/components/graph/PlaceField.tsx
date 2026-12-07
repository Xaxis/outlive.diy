'use client'

import { useMemo } from 'react'
import { CircleDot, FileKey2, KeyRound, Lock, MapPin, Puzzle, ShieldEllipsis } from 'lucide-react'
import { baseWorld, buildGraph, type GraphNode, type GraphNodeKind, type Plan } from '@outlive/core'
import { Scene } from '@/components/scene/Scene.tsx'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { navigateTo } from '@/lib/router.ts'
import { useNarrow } from '@/lib/narrow.ts'
import { cn } from '@/lib/cn.ts'

const ICON: Partial<Record<GraphNodeKind, typeof KeyRound>> = {
  device: CircleDot,
  backup: KeyRound,
  share: Puzzle,
  config: FileKey2,
  passphrase: ShieldEllipsis,
  pin: Lock,
}

const NOUN: Partial<Record<GraphNodeKind, string>> = {
  device: 'signing device',
  backup: 'backup',
  share: 'backup share',
  config: 'wallet configuration',
  passphrase: 'passphrase',
  pin: 'PIN',
}

/** The floor, in floor pixels. */
const PLOT = 150
const PLOT_DEPTH = 110
const PLOT_GAP = 14
const GROUP_GAP = 34
const GROUP_PAD = 10
const LABEL = 30
const CUBE_WIDTH = 124
const CUBE_DEPTH = 30
/** How tall each thing in a stack stands. */
const CUBE = 16
/** Flat, a stack is a list down the plot, one row each. */
const ROW = 22

interface Plot {
  place: GraphNode
  items: GraphNode[]
}

/**
 * What each place holds, as stacks on a floor.
 *
 * The map draws what depends on what, which answers "what does this wallet
 * need". It does not show the question a fire asks, which is "what is in this
 * room". Here each place is a plot, the things kept there stand on it one on
 * another, and places that fail together share one platform. A quorum kept in
 * one city is a tall stack on one platform, visible before anything is read.
 *
 * Height here means how much is in one place, and the caption says so. The
 * contents are the engine's own graph, the edges that say a thing is kept
 * somewhere, so this cannot disagree with the map about where anything is.
 * Pressing a plot draws the world in which that place is lost.
 */
export function PlaceField({ plan, className }: { plan: Plan; className?: string }) {
  const narrow = useNarrow()
  const graph = useMemo(() => buildGraph(plan, baseWorld(plan), { includePeople: false }), [plan])

  const groups = useMemo(() => {
    const byId = new Map(graph.nodes.map((node) => [node.id, node]))
    const plots: Plot[] = graph.nodes
      .filter((node) => node.kind === 'place')
      .map((place) => ({
        place,
        items: graph.edges
          .filter((edge) => edge.to === place.id && edge.kind === 'kept-at')
          .map((edge) => byId.get(edge.from))
          .filter((node): node is GraphNode => Boolean(node && ICON[node.kind])),
      }))
    // Places that fail together, together, in the order the plan lists them.
    const groupOf = (plot: Plot) => {
      const location = plan.locations.find((entry) => entry.id === plot.place.ref?.id)
      return location?.disasterGroup?.trim() || null
    }
    const out: { name: string | null; plots: Plot[] }[] = []
    for (const plot of plots) {
      const name = groupOf(plot)
      const existing = name ? out.find((group) => group.name === name) : undefined
      if (existing) existing.plots.push(plot)
      else out.push({ name, plots: [plot] })
    }
    return out
  }, [graph, plan.locations])

  // Laid out in rows of platforms, each platform a row of plots.
  const tallest = Math.max(1, ...groups.flatMap((group) => group.plots.map((p) => p.items.length)))
  // Deep enough for the flat list as well as the stack, because which one is
  // drawn is the scene's `--depth`, which paper and the flat view set to 0
  // without asking this component. A stack chosen here in script printed as
  // every item lying on one footprint, the top one hiding the rest.
  const plotDepth = Math.max(PLOT_DEPTH, 40 + tallest * ROW)
  const perRow = narrow ? 2 : 6
  const placed = useMemo(() => {
    let x = 0
    let y = 0
    let rowHeight = 0
    let width = 0
    const platforms = groups.map((group) => {
      const count = group.plots.length
      const w = count * PLOT + (count - 1) * PLOT_GAP + GROUP_PAD * 2
      const h = LABEL + plotDepth + GROUP_PAD
      // A new row when this platform would push the row past its plots.
      const used = x === 0 ? 0 : x + w
      if (x > 0 && used > perRow * (PLOT + PLOT_GAP) + GROUP_GAP) {
        x = 0
        y += rowHeight + GROUP_GAP
        rowHeight = 0
      }
      const platform = { group, x, y, w, h }
      x += w + GROUP_GAP
      rowHeight = Math.max(rowHeight, h)
      width = Math.max(width, x - GROUP_GAP)
      return platform
    })
    return { platforms, width: Math.max(width, PLOT), height: y + rowHeight }
  }, [groups, plotDepth, perRow])

  if (groups.length === 0) return null

  const spoken = groups
    .flatMap((group) =>
      group.plots.map(
        (plot) =>
          `${plot.place.label}${group.name ? ` (${group.name})` : ''}: ${
            plot.items.length === 0
              ? 'nothing'
              : plot.items.map((item) => `${item.label}, ${NOUN[item.kind]}`).join('; ')
          }`
      )
    )
    .join('. ')

  return (
    <div className={className}>
      <Scene
        width={placed.width}
        height={placed.height}
        lift={tallest * CUBE + 6}
        label={`What each place holds, stacked on it. Places that fail together share a platform. ${spoken}.`}
        camera={narrow ? { tilt: 40, spin: 0 } : { tilt: 46, spin: -16 }}
        maxScale={1.1}
      >
        {placed.platforms.map(({ group, x, y, w, h }) => (
          <div
            key={group.name ?? group.plots[0].place.id}
            className="pass-3d absolute"
            style={{ left: x, top: y, width: w, height: h }}
          >
            {/* A shared platform, raised a little, says these fail together. */}
            <span
              aria-hidden
              className="cube"
              style={blockStyle({
                stand: group.name && group.plots.length > 1 ? 5 : 2,
                colour: 'var(--c-line-strong)',
                left: 0,
                top: 0,
                width: w,
                height: h,
              })}
            >
              <Faces
                shadow={false}
                className={cn(
                  'rounded-[10px] border',
                  group.name && group.plots.length > 1
                    ? 'border-line-strong bg-raised'
                    : 'border-line bg-surface'
                )}
              />
            </span>
            {/* On the near edge, where no stack can stand in front of it. */}
            <p
              aria-hidden
              className="eyebrow absolute truncate"
              style={{
                left: GROUP_PAD,
                top: h - LABEL + 8,
                width: w - GROUP_PAD * 2,
                transform: `translateZ(calc(var(--depth) * 6px))`,
              }}
            >
              {group.name ?? 'On its own'}
            </p>
            {group.plots.map((plot, index) => {
              const left = GROUP_PAD + index * (PLOT + PLOT_GAP)
              const location = plot.place.ref?.id
              return (
                <button
                  key={plot.place.id}
                  type="button"
                  onClick={() => (location ? navigateTo('map', `location-lost:${location}`) : null)}
                  title={`What if ${plot.place.label} is lost? Opens that world on the map.`}
                  aria-label={`${plot.place.label}: ${plot.items.length} kept here. Show what losing it does.`}
                  className="pass-3d group absolute rounded-[8px] text-left"
                  style={{
                    left,
                    top: GROUP_PAD,
                    width: PLOT,
                    height: plotDepth,
                    transform: 'translateZ(calc(var(--depth) * 6px))',
                  }}
                >
                  <span
                    aria-hidden
                    className="absolute inset-0 rounded-[8px] border border-dashed border-line-strong bg-sunken transition-colors group-hover:border-accent"
                  />
                  <span
                    aria-hidden
                    className="absolute flex items-center gap-1 truncate text-[0.75rem] font-semibold text-strong"
                    style={{ left: 8, right: 8, bottom: 6 }}
                  >
                    <MapPin className="size-3 flex-none text-accent" />
                    <span className="truncate">{plot.place.label}</span>
                  </span>
                  {plot.items.length === 0 ? (
                    <span
                      aria-hidden
                      className="absolute text-[0.6875rem] text-faint"
                      style={{ left: 8, top: 8 }}
                    >
                      nothing kept here
                    </span>
                  ) : null}
                  {plot.items.map((item, level) => {
                    const Icon = ICON[item.kind] ?? KeyRound
                    return (
                      <span
                        key={item.id}
                        aria-hidden
                        className="pass-3d absolute"
                        style={{
                          left: (PLOT - CUBE_WIDTH) / 2,
                          // In depth the stack goes up; flat it goes down the plot.
                          top: `calc(var(--depth) * ${(plotDepth - CUBE_DEPTH) / 2 - 8}px + (1 - var(--depth)) * ${8 + level * ROW}px)`,
                          width: CUBE_WIDTH,
                          height: `calc(var(--depth) * ${CUBE_DEPTH}px + (1 - var(--depth)) * ${ROW - 4}px)`,
                          transform: `translateZ(calc(var(--depth) * ${level * CUBE}px))`,
                        }}
                      >
                        <span
                          className="cube"
                          style={blockStyle({
                            stand: CUBE - 1,
                            // Two greys, so a device and what backs it up
                            // differ in the stack. The accent is not spent here:
                            // it marks focus and the one action per screen.
                            colour:
                              item.kind === 'device'
                                ? 'color-mix(in oklab, var(--c-muted) 75%, var(--c-surface))'
                                : 'var(--c-line-strong)',
                            left: 0,
                            top: 0,
                            width: '100%',
                            height: '100%',
                          })}
                        >
                          <Faces
                            shadow={level === 0}
                            className="flex items-center gap-1.5 rounded-[3px] border border-line-strong bg-raised px-1.5 text-[0.6875rem] text-body"
                            frontClassName="flex items-center gap-1.5 px-1.5 text-[0.625rem] font-medium leading-none text-strong"
                            front={
                              <>
                                <Icon className="size-2.5 flex-none" />
                                <span className="truncate">{item.label}</span>
                              </>
                            }
                          >
                            <Icon className="size-3 flex-none text-accent" />
                            <span className="truncate">{item.label}</span>
                          </Faces>
                        </span>
                      </span>
                    )
                  })}
                </button>
              )
            })}
          </div>
        ))}
      </Scene>
      <p className="mt-2 text-xs text-faint">
        Each stack is what one place holds; places that fail together share a platform. Press a
        place to see what losing it does.
      </p>
    </div>
  )
}
