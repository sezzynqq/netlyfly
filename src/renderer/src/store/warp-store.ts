import { create } from 'zustand'
import { warpStatus } from '@renderer/utils/ipc'

interface WarpStore {
  status: CoreStatus
  setStatus: (s: CoreStatus) => void
}

export const useWarpStore = create<WarpStore>((set) => ({
  status: { state: 'stopped' },
  setStatus: (status): void => set({ status })
}))

let listener: ((event: unknown, payload: CoreStatus) => void) | null = null

export const attachWarpStore = (): (() => void) => {
  // Hard-reset to dodge HMR/StrictMode duplicate listeners.
  window.electron.ipcRenderer.removeAllListeners('warp:status')
  listener = (_e, payload) => useWarpStore.getState().setStatus(payload)
  window.electron.ipcRenderer.on('warp:status', listener)
  warpStatus().then((s) => useWarpStore.getState().setStatus(s)).catch(() => void 0)
  return () => {
    if (listener) {
      window.electron.ipcRenderer.removeListener('warp:status', listener)
      listener = null
    }
  }
}
