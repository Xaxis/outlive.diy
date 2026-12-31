'use client'

import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

type Variant = 'primary' | 'default' | 'ghost' | 'danger'
type Size = 'sm' | 'md'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
}

const VARIANTS: Record<Variant, string> = {
  primary: 'btn-primary',
  default: 'btn-default',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
}

const SIZES: Record<Size, string> = {
  sm: 'min-h-8 px-2.5 py-1 text-[0.8125rem]',
  md: '',
}

export function Button({
  variant = 'default',
  size = 'md',
  icon,
  children,
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn('btn', VARIANTS[variant], SIZES[size], className)}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

/**
 * A round button that is only an icon: stepping, playing, full screen. Its
 * name is said aloud and shown on hover, since the glyph alone says nothing
 * to a screen reader and not always enough to a pointer.
 */
export function IconButton({
  label,
  children,
  className,
  title,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      className={cn(
        'flex size-8 flex-none items-center justify-center rounded-full text-muted transition-colors hover:bg-[rgb(var(--tint)/0.07)] hover:text-strong',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
