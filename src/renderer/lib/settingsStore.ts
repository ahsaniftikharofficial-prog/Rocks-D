/**
 * settingsStore — module-level singleton that holds the current app settings.
 *
 * Why a module store and not a React context?
 * Because hooks like useVideoFetch need the current fetch_mode at the moment
 * they run, not via prop-drilling or context subscriptions that can be stale.
 * A module-level object is always synchronously accessible.
 *
 * Usage:
 *   import { settingsStore } from '../lib/settingsStore'
 *   const mode = settingsStore.get('fetch_mode') // always current
 */

type SettingsMap = Record<string, unknown>

const DEFAULTS: SettingsMap = {
  fetch_mode:       'default',
  default_quality:  '1080p',
  auto_fetch:       true,
  sound_notifications: true,
  turbo_connections: 16,
  max_concurrent:   3,
  save_path:        '',
  sub_lang:         'en',
  speed_limit:      '',
  concurrent_frags: 4,
  low_cpu_mode:     false,
  embed_metadata:   false,
  embed_chapters:   false,
  auto_open_folder: false,
  container:        'mp4',
  filename_template:'%(title)s',
}

class SettingsStore {
  private data: SettingsMap = { ...DEFAULTS }
  private listeners: Array<() => void> = []

  /** Replace entire settings map (called after API load or save) */
  setAll(s: SettingsMap) {
    this.data = { ...DEFAULTS, ...s }
    this.listeners.forEach(fn => fn())
  }

  /** Read a single setting, falling back to default */
  get<T = unknown>(key: string): T {
    return (this.data[key] ?? DEFAULTS[key]) as T
  }

  /** Subscribe to any change — returns unsubscribe fn */
  subscribe(fn: () => void): () => void {
    this.listeners.push(fn)
    return () => { this.listeners = this.listeners.filter(l => l !== fn) }
  }

  /** Return full snapshot */
  snapshot(): SettingsMap { return { ...this.data } }
}

export const settingsStore = new SettingsStore()
