'use client'

import { useEffect, useState } from 'react'
import {
  Box,
  Square,
  Check,
  ChevronDown,
  HardDriveDownload,
  Menu,
  Moon,
  Plus,
  Redo2,
  Save,
  Search,
  Sun,
  Undo2,
} from 'lucide-react'
import { OPEN_PALETTE } from './CommandPalette.tsx'
import { sitePath } from '@/lib/site.ts'
import type { Plan } from '@outlive/core'
import { Button } from '@/components/ui/Button.tsx'
import { Wordmark } from '@/components/brand/Logo.tsx'
import { shownTheme, useStore } from '@/lib/store.ts'
import { href } from '@/lib/router.ts'
import { cn } from '@/lib/cn.ts'
import { useDepth } from '@/lib/depth.ts'

function PlanSwitcher({ plans, activeId }: { plans: Plan[]; activeId: string }) {
  const setActive = useStore((state) => state.setActive)
  const [open, setOpen] = useState(false)
  const active = plans.find((plan) => plan.id === activeId)
  if (!active) return null

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 max-w-[7.5rem] items-center gap-1.5 rounded-[var(--radius-control)] border border-line px-2 py-1 text-xs text-body transition-colors hover:border-line-strong sm:max-w-[16rem]"
        aria-expanded={open}
      >
        <span className="truncate">{active.name}</span>
        {active.kind === 'draft' ? (
          <span className="chip hidden border-accent/50 text-accent sm:inline-flex">draft</span>
        ) : null}
        <ChevronDown className="size-3.5 flex-none text-faint" aria-hidden />
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close plan list"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <ul className="panel absolute left-0 top-full z-20 mt-1 max-h-72 w-72 overflow-y-auto p-1">
            {plans.map((plan) => (
              <li key={plan.id}>
                <button
                  type="button"
                  onClick={() => {
                    setActive(plan.id)
                    setOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs transition-colors hover:bg-[rgb(var(--tint)/0.06)]"
                >
                  <Check
                    className={cn(
                      'size-3.5 flex-none',
                      plan.id === activeId ? 'text-accent' : 'opacity-0'
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate text-body">{plan.name}</span>
                  <span className="text-faint">{plan.kind === 'draft' ? 'draft' : 'current'}</span>
                </button>
              </li>
            ))}
            <li className="mt-1 border-t border-line pt-1">
              <a
                href={href('build')}
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs text-body no-underline transition-colors hover:bg-[rgb(var(--tint)/0.06)]"
              >
                <Plus className="size-3.5 flex-none text-accent" aria-hidden />
                Build a new plan
              </a>
            </li>
          </ul>
        </>
      ) : null}
    </div>
  )
}

/**
 * Whether pictures stand up or lie flat. Beside the theme because it is the
 * same kind of choice: a way of looking, for every picture at once, kept with
 * the browser's preferences and never in the plan. On a phone, where this
 * row has no room, the command palette has it.
 */
function DepthToggle() {
  const [depth, setDepth] = useDepth()
  const deep = depth === '3d'
  return (
    <Button
      variant="ghost"
      size="sm"
      className="hidden sm:inline-flex"
      aria-pressed={deep}
      aria-label={
        deep ? 'The plan in 3D. Show the diagram instead.' : 'The plan as a diagram. Show it in 3D.'
      }
      title={
        deep ? 'The plan in 3D. Show the diagram instead.' : 'The plan as a diagram. Show it in 3D.'
      }
      onClick={() => setDepth(deep ? 'flat' : '3d')}
    >
      {deep ? <Box className="size-4" aria-hidden /> : <Square className="size-4" aria-hidden />}
    </Button>
  )
}

/**
 * Day or night. The page starts as the system has it; one press picks the
 * other one and keeps it.
 */
function ThemeToggle() {
  const theme = useStore((state) => state.preferences.theme)
  const setTheme = useStore((state) => state.setTheme)
  const [shown, setShown] = useState<'dark' | 'light'>('light')
  useEffect(() => {
    const read = () => setShown(shownTheme())
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [theme])
  const next = shown === 'dark' ? 'light' : 'dark'
  const Icon = shown === 'dark' ? Moon : Sun

  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Theme: ${shown}. Switch to ${next}.`}
      title={`Theme: ${shown}. Switch to ${next}.`}
      onClick={() => setTheme(next)}
    >
      <Icon className="size-4" aria-hidden />
    </Button>
  )
}

export function TopBar({
  onToggleSidebar,
  landing = false,
}: {
  onToggleSidebar?: () => void
  /** Outside the app: a way home, a way in, and the theme. */
  landing?: boolean
}) {
  const plans = useStore((state) => state.plans)
  const activeId = useStore((state) => state.activeId)
  const persistence = useStore((state) => state.preferences.persistence)
  const undo = useStore((state) => state.undo)
  const redo = useStore((state) => state.redo)
  const canUndo = useStore((state) => state.past.length > 0)
  const canRedo = useStore((state) => state.future.length > 0)
  const save = useStore((state) => state.save)
  const dirty = useStore((state) => state.dirty)

  return (
    // Exactly as tall as the token the sidebar sticks under. It used to be as
    // tall as its tallest control, 45px, under a sidebar told 48.8, so on a
    // long view the sidebar slid down four pixels and on a short one it could
    // not, and moving between them jumped.
    <header className="sticky top-0 z-40 h-[var(--header-h)] border-b border-line bg-canvas/85 backdrop-blur no-print">
      <div className="flex h-full min-w-0 items-center gap-2 px-3 sm:gap-3 sm:px-5">
        {onToggleSidebar ? (
          <Button
            variant="ghost"
            size="sm"
            className="lg:hidden"
            aria-label="Toggle navigation"
            onClick={onToggleSidebar}
          >
            <Menu className="size-4" aria-hidden />
          </Button>
        ) : null}

        <a href={href('home')} className="no-underline" aria-label="outlive.diy, home">
          <Wordmark />
        </a>

        {plans.length > 0 && !landing ? (
          <>
            <span className="hidden h-4 w-px bg-line sm:block" />
            <PlanSwitcher plans={plans} activeId={activeId} />
          </>
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {landing ? (
            <a
              href={sitePath('app', plans.length > 0 ? '#/overview' : '#/build')}
              className="btn btn-primary mr-1 no-underline"
            >
              {plans.length > 0 ? 'Open your plan' : 'Open the app'}
            </a>
          ) : plans.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}
                aria-keyshortcuts="Meta+K Control+K"
                title="Go to anything (Cmd-K or Ctrl-K)"
                className="mr-1 flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[0.8125rem] text-faint transition-colors hover:border-line-strong hover:text-muted"
              >
                <Search className="size-3.5" aria-hidden />
                {/* The name is the words on the button, so what a screen reader
                    says is what a sighted person would read out (axe's
                    label-content-name-mismatch); on a phone, where the words
                    are hidden, it is said in full. */}
                <span className="sr-only md:hidden">Go to anything</span>
                <span className="hidden md:inline">Go to…</span>
                <kbd
                  aria-hidden
                  className="hidden rounded border border-line px-1 text-[0.6875rem] md:inline"
                >
                  ⌘K
                </kbd>
              </button>
              <a
                href={href('file')}
                className="mr-1 hidden items-center gap-1.5 text-xs text-faint no-underline transition-colors hover:text-muted md:inline-flex"
                title="Where this plan is stored"
              >
                <HardDriveDownload className="size-3.5" aria-hidden />
                {persistence === 'local' ? 'in this browser' : 'in memory only'}
              </a>
              {/* On a phone there is no keyboard shortcut to fall back on, but
                  there is also no room in the row. Saving is the one that has
                  to survive, so undo and redo stand down first. */}
              <span className="hidden items-center gap-1 sm:flex">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={undo}
                  disabled={!canUndo}
                  aria-label="Undo"
                >
                  <Undo2 className="size-4" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={redo}
                  disabled={!canRedo}
                  aria-label="Redo"
                >
                  <Redo2 className="size-4" aria-hidden />
                </Button>
              </span>
              {/* A dot while what this browser holds is newer than any file
                  saved from it: browser storage is one "clear site data" from
                  gone, and a file is the copy that survives it. */}
              <Button
                variant="default"
                size="sm"
                onClick={() => void save()}
                icon={<Save className="size-3.5" aria-hidden />}
                aria-label={dirty ? 'Save: changes not yet saved to a file' : 'Save'}
                title={dirty ? 'Changes not yet saved to a file' : 'Save to a file'}
                className="relative"
              >
                {/* The word goes first on the narrowest phones, where the bar
                    is otherwise wider than the screen; the label above keeps
                    the name. */}
                <span className="max-[379px]:hidden">Save</span>
                {dirty ? (
                  <span
                    aria-hidden
                    className="absolute -right-1 -top-1 size-2.5 rounded-full border-2 border-canvas bg-medium"
                  />
                ) : null}
              </Button>
            </>
          ) : null}
          <DepthToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
