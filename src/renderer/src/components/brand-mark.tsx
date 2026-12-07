import React from 'react'
import { cn } from '@renderer/lib/utils'

/**
 * Netlyfly mark.
 *
 * A geometric monogram built from one continuous signal line inside a softly
 * faceted hexagon. It is drawn with `currentColor`, so the same component works
 * on the dark brand tile, in the horizontal navigation and in light mode.
 */
const BrandMark: React.FC<{ className?: string; glow?: boolean }> = ({ className, glow = false }) => (
  <svg
    viewBox="0 0 40 40"
    role="img"
    aria-label="Netlyfly"
    className={cn('block', glow && 'drop-shadow-[0_0_10px_rgba(255,255,255,0.45)]', className)}
    fill="none"
  >
    <path
      d="M20 3.4 34.8 12v16L20 36.6 5.2 28V12L20 3.4Z"
      stroke="currentColor"
      strokeOpacity="0.5"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
    <path
      d="M14.4 27V13.2L25.6 26.8V13"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="20" cy="20" r="1.45" fill="currentColor" />
  </svg>
)

export default BrandMark
