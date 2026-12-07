'use client'

import { useMemo, useState } from 'react'
import { LockOpen, TriangleAlert, X } from 'lucide-react'
import { describeDuration, describeTolerance, type RecoveryRoute } from '@outlive/core'
import { cn } from '@/lib/cn.ts'
import { useNarrow } from '@/lib/narrow.ts'
import { SQUARE_CAMERA } from '@/lib/scene.ts'
import { Scene } from '@/components/scene/Scene.tsx'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'

/**
 * Every recovery route against the time you said you could wait.
 *
 * Laid on a floor: each route that recovers is a bar standing on it, as long
 * as the route takes, and what you said you could wait stands across all of
 * them as a wall. A bar that runs through the wall is a route that takes
 * longer than you said you could bear, which is visible from any angle.
 *
 * The purpose page asks how long you could go without being able to move
 * coins, and the implication beside it names the single slowest route. That is
 * the right sentence and the wrong resolution: a tolerance of a month is met
 * or missed route by route, and whether one route is over it or six are is a
 * different plan. So each route is a bar on one scale, with the tolerance as a
 * line through all of them.
 *
 * The two kinds of time keep the colours the timeline inside each route uses:
 * waiting is imposed and travelling is work. A route with no recovery at all
 * has no bar, because a bar of any length would say it ends. It says so in
 * words and with a cross instead.
 *
 * Every figure is the same floor `timing.ts` computes, so a route whose timing
 * has unknowns is marked "at least" and its bar ends in a dashed edge rather
 * than a solid one.
 */

const DAY_MINUTES = 24 * 60

/** The floor, in floor pixels. */
const LABEL = 220
const TRACK = 560
const NARROW_TRACK = 330
const AXIS = 40
const ROW = 26
const BAR = 14
const LABEL_LINE = 18
/** How tall a route that recovers stands: every one the same, because it is there or it is not. */
const STAND = 9
/** How tall the tolerance stands, above every bar. */
const WALL = 30

/**
 * The order recovery routes are read in, here and in the list under the chart:
 * no route at all first, then whatever somebody else can spend, then the
 * longest. One comparator, so a route is never third in the picture and ninth
 * in the list beneath it.
 */
export function worstFirst(a: RecoveryRoute, b: RecoveryRoute): number {
  const rank = (route: RecoveryRoute) =>
    !route.possible ? 0 : route.exposedWalletIds.length > 0 ? 1 : 2
  const days = (route: RecoveryRoute) => (route.timing?.possible ? route.timing.days : 0)
  return rank(a) - rank(b) || days(b) - days(a)
}

interface Row {
  route: RecoveryRoute
  waitDays: number
  travelDays: number
  /** The whole length on the scale, in days. Same-day travel counts as a fraction. */
  span: number
  floor: boolean
  over: boolean
}

export function RecoveryChart({
  routes,
  toleranceDays,
  onPick,
}: {
  routes: RecoveryRoute[]
  toleranceDays: number
  onPick: (scenarioId: string) => void
}) {
  const [hover, setHover] = useState<string | null>(null)

  const rows = useMemo<Row[]>(() => {
    const out = routes.map((route) => {
      const timing = route.timing
      if (!route.possible || !timing || !timing.possible) {
        return { route, waitDays: 0, travelDays: 0, span: 0, floor: false, over: false }
      }
      const waitDays = timing.steps
        .filter((step) => step.part === 'wait')
        .reduce((worst, step) => Math.max(worst, step.days), 0)
      const travelDays = Math.max(timing.days - waitDays, timing.travelMinutes / DAY_MINUTES)
      const span = waitDays + travelDays
      return {
        route,
        waitDays,
        travelDays,
        span,
        floor: timing.unknowns.length > 0,
        over: timing.days > toleranceDays,
      }
    })
    return out.sort((a, b) => worstFirst(a.route, b.route) || b.span - a.span)
  }, [routes, toleranceDays])

  const longest = Math.max(1, toleranceDays, ...rows.map((row) => row.span))
  const max = longest * 1.08
  const toleranceShown = toleranceDays > 0

  // The floor. On a phone each label sits above its bar at the full width,
  // because a label column beside the bars cut every route's name off where
  // it said what happened.
  const narrow = useNarrow()
  const trackLeft = narrow ? 0 : LABEL
  const track = narrow ? NARROW_TRACK : TRACK
  const floorWidth = trackLeft + track
  const rowDepth = ROW + (narrow ? LABEL_LINE : 0)
  const floorHeight = AXIS + rows.length * rowDepth + 4
  const x = (days: number) => (days / max) * track

  const ticks = useMemo(() => {
    const step = niceStep(max)
    const out: number[] = []
    for (let value = 0; value <= max; value += step) out.push(value)
    return out
  }, [max])

  const hovered = rows.find((row) => row.route.scenarioId === hover) ?? null
  const overCount = rows.filter((row) => row.over).length
  const noRoute = rows.filter((row) => !row.route.possible).length

  return (
    <figure className="card p-4 no-print">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm font-medium text-strong">How long each one takes</span>
        <span className="text-xs text-muted">
          {noRoute > 0 ? `${noRoute} with no route. ` : ''}
          {toleranceShown
            ? overCount === 0
              ? `None past ${describeTolerance(toleranceDays)}, which is what you said you could wait.`
              : `${overCount} past ${describeTolerance(toleranceDays)}, which is what you said you could wait.`
            : 'You said a recovery has to happen the same day.'}
        </span>
      </figcaption>

      <Scene
        width={floorWidth}
        height={floorHeight}
        lift={WALL}
        label="Each recovery route as a bar on one scale of days, with what you said you could wait standing as a wall across all of them. A route with no recovery has no bar."
        // Turned enough that the wall is seen as a wall. Each label touches its
        // bar, so the slope a turn gives a row does not separate them. Not on
        // a phone, where a turned floor of rows is narrowed by its own
        // diagonal to a size nobody reads.
        camera={narrow ? SQUARE_CAMERA : { tilt: 38, spin: -14 }}
        maxScale={1.1}
      >
        {/* The scale, written on the floor above the rows. */}
        {ticks.map((tick) => (
          <span
            key={tick}
            aria-hidden
            className={cn(
              'mono absolute text-[0.625rem] tabular-nums text-faint',
              tick === 0 ? '' : '-translate-x-1/2'
            )}
            style={{ left: trackLeft + x(tick), top: 4 }}
          >
            {tick === 0 ? '0' : `${tick}d`}
          </span>
        ))}
        {ticks.slice(1).map((tick) => (
          <span
            key={`line-${tick}`}
            aria-hidden
            className="absolute w-px bg-line"
            style={{ left: trackLeft + x(tick), top: AXIS, height: floorHeight - AXIS }}
          />
        ))}

        {rows.map((row, index) => {
          const lit = hover === row.route.scenarioId
          const top = AXIS + index * rowDepth
          // Inside the row, which is itself placed on the floor.
          const barTop = (narrow ? LABEL_LINE : 0) + (ROW - BAR) / 2
          return (
            <button
              key={row.route.scenarioId}
              type="button"
              onClick={() => onPick(row.route.scenarioId)}
              onMouseEnter={() => setHover(row.route.scenarioId)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(row.route.scenarioId)}
              onBlur={() => setHover(null)}
              className={cn(
                'pass-3d absolute rounded-[6px] text-left transition-colors',
                // The hovered row lights up and the rest stay as they are:
                // fading them took their labels under 4.5:1.
                lit && 'bg-[rgb(var(--tint)/0.07)]'
              )}
              style={{ left: 0, top, width: floorWidth, height: rowDepth - 2 }}
              aria-label={`${row.route.title}: ${label(row)}`}
            >
              <span
                className={cn(
                  'absolute truncate px-1.5 text-[0.78rem]',
                  // Ended against the start of its bar, so a turned floor,
                  // which slopes every row, cannot separate the two.
                  !narrow && 'text-right',
                  lit ? 'text-strong' : 'text-body'
                )}
                style={
                  narrow
                    ? { left: 0, top: 2, width: floorWidth, lineHeight: `${LABEL_LINE}px` }
                    : { left: 0, top: 0, width: trackLeft - 10, lineHeight: `${rowDepth - 2}px` }
                }
              >
                {row.route.title}
              </span>
              {!row.route.possible ? (
                <span
                  className="absolute flex items-center gap-1 whitespace-nowrap text-[0.6875rem] font-medium text-critical"
                  style={{ left: trackLeft, top: barTop, height: BAR }}
                >
                  <X className="size-3.5" strokeWidth={2.5} aria-hidden />
                  no route
                  {row.route.exposedWalletIds.length > 0 ? (
                    <>
                      <LockOpen className="ml-1.5 size-3" aria-hidden />
                      <span className="max-sm:hidden">and somebody else can spend</span>
                    </>
                  ) : null}
                </span>
              ) : (
                <>
                  {row.waitDays > 0 ? (
                    <span
                      className="cube"
                      style={blockStyle({
                        stand: STAND,
                        colour: 'var(--c-medium)',
                        left: trackLeft,
                        top: barTop,
                        width: Math.max(2, x(row.waitDays)),
                        height: BAR,
                      })}
                    >
                      <Faces className="rounded-l-[3px] bg-[color-mix(in_oklab,var(--c-medium)_80%,var(--c-raised))]" />
                    </span>
                  ) : null}
                  <span
                    className="cube"
                    style={blockStyle({
                      stand: STAND,
                      colour: 'var(--c-accent)',
                      left: trackLeft + x(row.waitDays),
                      top: barTop,
                      width: Math.max(3, x(row.span) - x(row.waitDays)),
                      height: BAR,
                    })}
                  >
                    <Faces
                      className={cn(
                        'rounded-r-[3px] bg-[color-mix(in_oklab,var(--c-accent)_80%,var(--c-raised))]',
                        row.waitDays === 0 && 'rounded-l-[3px]',
                        row.floor && 'border-r-2 border-dashed border-strong'
                      )}
                    />
                  </span>
                  <span
                    className={cn(
                      'absolute flex items-center gap-1 whitespace-nowrap text-[0.6875rem]',
                      row.over ? 'font-medium text-medium' : 'text-faint'
                    )}
                    style={{ left: trackLeft + x(row.span) + 6, top: barTop, height: BAR }}
                  >
                    {row.route.exposedWalletIds.length > 0 ? (
                      <LockOpen className="size-3 text-critical" aria-hidden />
                    ) : null}
                    {row.over ? <TriangleAlert className="size-3" aria-hidden /> : null}
                    {short(row)}
                  </span>
                </>
              )}
            </button>
          )
        })}

        {/* What you said you could wait, standing across every route as a
            wall. A bar that goes through it is a route that takes longer. */}
        {toleranceShown ? (
          <>
            <span
              aria-hidden
              className="tolerance-wall absolute"
              style={{
                left: trackLeft + x(toleranceDays),
                top: AXIS - 4,
                width: WALL,
                height: floorHeight - AXIS + 4,
              }}
            />
            <span
              aria-hidden
              className={cn(
                'absolute whitespace-nowrap rounded bg-surface px-1 text-[0.625rem] font-medium text-body',
                toleranceDays / max > 0.6 ? '-translate-x-full' : '-translate-x-1/2'
              )}
              style={{ left: trackLeft + x(toleranceDays), top: 16 }}
            >
              you: {describeTolerance(toleranceDays).replace(/^within /, '')}
            </span>
          </>
        ) : null}
      </Scene>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[0.6875rem] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-[2px] bg-medium/75" aria-hidden />
          waiting, which nothing shortens
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-[2px] bg-accent/75" aria-hidden />
          travelling
        </span>
        {toleranceShown ? (
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-0 border-l border-dashed border-strong/60" aria-hidden />
            what you said you could wait
          </span>
        ) : null}
        <span className="flex items-center gap-1.5">
          <LockOpen className="size-3 text-critical" aria-hidden />
          somebody else can spend first
        </span>
      </div>

      <p className="mt-2 min-h-[1.25rem] text-xs text-faint" aria-live="polite">
        {hovered
          ? `${hovered.route.title}: ${label(hovered)}. Click to open the route.`
          : 'Point at a route for what it says. Click one to open it below.'}
      </p>
    </figure>
  )
}

function short(row: Row): string {
  const timing = row.route.timing
  if (!timing) return ''
  const text = describeDuration(timing.days, timing.travelMinutes).replace(/^about /, '~')
  return row.floor ? `≥ ${text.replace(/^~/, '')}` : text
}

function label(row: Row): string {
  const route = row.route
  const exposed =
    route.exposedWalletIds.length > 0 ? 'somebody else can spend before you move; ' : ''
  if (!route.possible) return `${exposed}nothing recovers it`
  const timing = route.timing
  const time = timing ? describeDuration(timing.days, timing.travelMinutes) : 'no time recorded'
  return `${exposed}${row.floor ? 'at least ' : ''}${time}${row.over ? ', past what you said you could wait' : ''}`
}

/** A tick step a reader can count in: 1, 2 or 5 of some power of ten, or a week. */
function niceStep(max: number): number {
  const rough = max / 5
  if (rough <= 1) return 1
  if (rough > 4 && rough <= 8) return 7
  const power = 10 ** Math.floor(Math.log10(rough))
  const scaled = rough / power
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power
}
