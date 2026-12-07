import { useEffect, useRef } from 'react'

interface SnowCanvasProps {
  enabled: boolean
  intensity: number
  theme: 'light' | 'dark'
}

interface Flake {
  x: number
  y: number
  radius: number
  speed: number
  drift: number
  phase: number
  alpha: number
}

/**
 * A calm canvas snowfall. It sits between the ambient background and the
 * application shell, uses a single rAF loop and pauses whenever the document
 * is hidden. Reduced-motion users get a still frame instead of animation.
 */
const SnowCanvas: React.FC<SnowCanvasProps> = ({ enabled, intensity, theme }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !enabled) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const dark = theme === 'dark'

    let width = 0
    let height = 0
    let dpr = 1
    let flakes: Flake[] = []
    let raf: number | null = null
    let last = performance.now()
    let visible = document.visibilityState !== 'hidden'

    const random = (min: number, max: number): number => min + Math.random() * (max - min)

    const makeFlake = (seed = false): Flake => ({
      x: Math.random() * width,
      y: seed ? Math.random() * height : random(-40, -4),
      radius: random(0.7, 2.4),
      speed: random(11, 42),
      drift: random(3, 17),
      phase: Math.random() * Math.PI * 2,
      alpha: random(0.2, dark ? 0.72 : 0.42)
    })

    const resize = (): void => {
      width = window.innerWidth
      height = window.innerHeight
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const density = Math.max(0, Math.min(100, intensity)) / 55
      const count = Math.max(0, Math.min(300, Math.round(((width * height) / 9000) * density)))
      flakes = Array.from({ length: count }, () => makeFlake(true))
    }

    const draw = (dt: number): void => {
      ctx.clearRect(0, 0, width, height)
      for (const flake of flakes) {
        if (!reducedMotion) {
          flake.y += flake.speed * dt
          flake.x += Math.sin(flake.phase + flake.y * 0.012) * flake.drift * dt
          if (flake.y - flake.radius > height + 8) {
            flake.y = random(-30, -2)
            flake.x = Math.random() * width
            flake.phase = Math.random() * Math.PI * 2
          }
          if (flake.x < -16) flake.x = width + 10
          if (flake.x > width + 16) flake.x = -10
        }
        ctx.beginPath()
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2)
        ctx.fillStyle = dark
          ? `rgba(255, 255, 255, ${flake.alpha})`
          : `rgba(96, 96, 100, ${flake.alpha})`
        ctx.fill()
      }
    }

    const frame = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      draw(dt)
      if (!reducedMotion && visible) raf = requestAnimationFrame(frame)
    }

    const start = (): void => {
      if (raf !== null) cancelAnimationFrame(raf)
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }

    const handleVisibility = (): void => {
      visible = document.visibilityState !== 'hidden'
      if (visible) start()
      else if (raf !== null) {
        cancelAnimationFrame(raf)
        raf = null
      }
    }

    resize()
    draw(0.016)
    if (!reducedMotion) start()

    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', handleVisibility)
      if (raf !== null) cancelAnimationFrame(raf)
      ctx.clearRect(0, 0, width, height)
    }
  }, [enabled, intensity, theme])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="nexus-snow pointer-events-none fixed inset-0 z-[5]"
    />
  )
}

export default SnowCanvas
