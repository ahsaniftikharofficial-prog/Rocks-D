/**
 * downloadStateStore — module-level singleton that preserves Download page state
 * across React Router navigation.
 *
 * React Router UNMOUNTS the DownloadPage component when you navigate away.
 * All local useState values are destroyed. This store keeps the important state
 * alive between mounts so switching to Movies and back restores everything.
 *
 * Only lightweight UI state lives here — the job list comes from useJobManager
 * which already uses the shared stream singleton.
 */

export interface DownloadPageState {
  url:         string
  batchMode:   boolean
  batchText:   string
  tasks:       string[]
  selQ:        string
  turbo:       boolean
  noWatermark: boolean
  trimOpen:    boolean
  trimStart:   number
  trimEnd:     number
  // video info is serialisable so we persist it too
  videoInfo:   unknown | null
  aspect:      string
  platform:    string
  fetchErr:    string | null
}

const DEFAULT_STATE: DownloadPageState = {
  url:         '',
  batchMode:   false,
  batchText:   '',
  tasks:       ['video'],
  selQ:        '1080p',
  turbo:       false,
  noWatermark: false,
  trimOpen:    false,
  trimStart:   0,
  trimEnd:     0,
  videoInfo:   null,
  aspect:      '16:9',
  platform:    '',
  fetchErr:    null,
}

class DownloadStateStore {
  private state: DownloadPageState = { ...DEFAULT_STATE }

  get(): DownloadPageState { return this.state }

  set(partial: Partial<DownloadPageState>) {
    this.state = { ...this.state, ...partial }
  }

  reset() { this.state = { ...DEFAULT_STATE } }
}

export const downloadStateStore = new DownloadStateStore()
