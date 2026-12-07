type AppTheme = 'system' | 'light' | 'dark'
type AppPalette =
  | 'pearl'
  | 'porcelain'
  | 'paper'
  | 'ash'
  | 'graphite'
  | 'slate'
  | 'stone'
  | 'noir'
  | 'sand'
  | 'sage'
  | 'clay'
  | 'mauve'
  | 'mist'
  | 'ocean'
  | 'forest'
type AppBackdrop = 'pure' | 'soft' | 'grid'
type HomeLayout = 'classic' | 'focus' | 'list' | 'tile' | 'solo'
type HomeCardKey = 'telegram' | 'zapret' | 'warp'
type SidebarPosition = 'left' | 'right' | 'top' | 'bottom'
type CoreSource = 'tgws' | 'zapret' | 'warp' | 'app'

// Unified log line shown in the Logs page. Type is the severity-ish level,
// payload is the text, source distinguishes which subsystem produced it.
interface ControllerLog {
  time: number
  type: 'info' | 'warn' | 'error' | 'debug'
  source: CoreSource
  payload: string
}
