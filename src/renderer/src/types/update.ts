/** The updater's state (mirrors src/main/updater.ts) */
export interface UpdateState {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error'
  current: string
  version: string | null
  progress: number | null
  releaseUrl: string
  message: string | null
  canInstall: boolean
  checkedAt: number | null
}
