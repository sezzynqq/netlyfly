import React from 'react'
import { cn } from '@renderer/lib/utils'
import type { Profile } from '@renderer/lib/community'

const isImageAvatar = (value: string | null | undefined): value is string =>
  typeof value === 'string' && (value.startsWith('data:image/') || /^https?:\/\//i.test(value))

const sizes = {
  sm: 'size-8 rounded-xl',
  md: 'size-10 rounded-xl',
  lg: 'size-16 rounded-2xl'
} as const

/**
 * Community avatar: a gray silhouette by default, or the uploaded picture.
 * The old emoji/color avatars are intentionally gone.
 */
const CommunityAvatar: React.FC<{
  profile: Pick<Profile, 'avatar' | 'nickname'>
  size?: keyof typeof sizes
  className?: string
}> = ({ profile, size = 'md', className }) => {
  const avatar = profile.avatar
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden bg-[rgb(92,92,92)] text-white shadow-inner ring-1 ring-black/10',
        sizes[size],
        className
      )}
      title={profile.nickname}
    >
      {isImageAvatar(avatar) ? (
        <img
          src={avatar}
          alt={profile.nickname}
          className="size-full object-cover"
          loading="lazy"
          draggable={false}
        />
      ) : (
        <svg viewBox="0 0 48 48" className="size-full" aria-hidden="true">
          <rect width="48" height="48" fill="rgb(92,92,92)" />
          <circle cx="24" cy="17.5" r="8.2" fill="rgb(232,232,232)" />
          <path
            d="M7.5 45c1.1-9.4 8.1-15.5 16.5-15.5S39.4 35.6 40.5 45Z"
            fill="rgb(232,232,232)"
          />
        </svg>
      )}
    </span>
  )
}

export default CommunityAvatar
