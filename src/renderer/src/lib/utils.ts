import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { CSSProperties } from 'react'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export const POWER_ON_BANNER_STYLE: CSSProperties = {
  background: 'color-mix(in oklab, var(--success) 9%, var(--popover))',
  borderColor: 'color-mix(in oklab, var(--success) 35%, var(--border))',
  color: 'var(--foreground)'
}

export const POWER_OFF_BANNER_STYLE: CSSProperties = {
  background: 'color-mix(in oklab, var(--destructive) 7%, var(--popover))',
  borderColor: 'color-mix(in oklab, var(--destructive) 35%, var(--border))',
  color: 'var(--foreground)'
}

export const BUNDLED_TGWS_VERSION = '1.6.6'
export const BUNDLED_ZAPRET_VERSION = '1.9.8c'
